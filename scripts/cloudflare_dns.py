"""Cloudflare DNS client and declarative reconciler.

DNS for every zone is managed here rather than at the registrar. A zone's
desired state lives in `dns/<zone>.yaml`; `plan` diffs it against the live
zone and `apply` converges it.

Design notes that matter if you change this:

- Records are matched within a `(type, name)` group. Most types legitimately
  hold several values for one name (round-robin A records, multiple MX or
  TXT), so a group is reconciled as a set keyed by content.
- When a group holds exactly one record on each side, the record is *updated*
  in place instead of being deleted and recreated. That keeps a CNAME or a
  single A record continuously resolvable while its value changes.
- Deletions only ever happen inside a `(type, name)` group the desired state
  mentions. A group absent from the file is left alone unless `--prune` is
  passed, so a partial state file cannot silently empty a zone.
"""

from __future__ import annotations

import os
import time
from dataclasses import dataclass, field

import requests

CF_API = "https://api.cloudflare.com/client/v4"

# Cloudflare rejects an explicit TTL on a proxied record; 1 means "automatic".
AUTO_TTL = 1

# Types whose records carry a priority field.
PRIORITY_TYPES = {"MX", "SRV", "URI"}

# Types Cloudflare can proxy. Everything else is DNS-only regardless of flag.
PROXYABLE_TYPES = {"A", "AAAA", "CNAME"}


class CloudflareError(RuntimeError):
    """An error returned by the Cloudflare API, with its error codes intact."""

    def __init__(self, message: str, codes: list[int] | None = None):
        super().__init__(message)
        self.codes = codes or []


@dataclass(frozen=True)
class Record:
    """One DNS record, normalised so live and desired records compare equal."""

    type: str
    name: str
    content: str
    ttl: int = AUTO_TTL
    proxied: bool = False
    priority: int | None = None
    comment: str = ""
    record_id: str = ""

    @property
    def key(self) -> tuple[str, str]:
        """The group a record belongs to."""
        return (self.type, self.name)

    def payload(self) -> dict:
        body = {
            "type": self.type,
            "name": self.name,
            "content": self.content,
            # A proxied record must be sent with the automatic TTL.
            "ttl": AUTO_TTL if self.proxied else self.ttl,
        }
        if self.type in PROXYABLE_TYPES:
            body["proxied"] = self.proxied
        if self.type in PRIORITY_TYPES and self.priority is not None:
            body["priority"] = self.priority
        if self.comment:
            body["comment"] = self.comment
        return body

    def differs_from(self, other: "Record") -> list[str]:
        """Which mutable fields differ. Content and name are identity, not diff."""
        changed = []
        if self.effective_ttl() != other.effective_ttl():
            changed.append(f"ttl {other.effective_ttl()}->{self.effective_ttl()}")
        if self.type in PROXYABLE_TYPES and self.proxied != other.proxied:
            changed.append(f"proxied {other.proxied}->{self.proxied}")
        if self.type in PRIORITY_TYPES and self.priority != other.priority:
            changed.append(f"priority {other.priority}->{self.priority}")
        if self.content != other.content:
            changed.append("content")
        if self.comment and self.comment != other.comment:
            changed.append("comment")
        return changed

    def effective_ttl(self) -> int:
        return AUTO_TTL if self.proxied else self.ttl

    def describe(self) -> str:
        bits = [f"{self.type:<6} {self.name}", f"-> {self.content}"]
        if self.proxied:
            bits.append("(proxied)")
        elif self.ttl != AUTO_TTL:
            bits.append(f"ttl={self.ttl}")
        if self.priority is not None:
            bits.append(f"prio={self.priority}")
        return " ".join(bits)


@dataclass
class Change:
    action: str  # create | update | delete
    record: Record
    reason: str = ""


@dataclass
class Plan:
    zone: str
    changes: list[Change] = field(default_factory=list)

    @property
    def empty(self) -> bool:
        return not self.changes

    def summary(self) -> str:
        counts = {a: sum(1 for c in self.changes if c.action == a)
                  for a in ("create", "update", "delete")}
        return (f"{counts['create']} to create, {counts['update']} to update, "
                f"{counts['delete']} to delete")


class CloudflareDNS:
    """Thin, retrying Cloudflare DNS client.

    Authenticates with a scoped API token. The account's global key would also
    work but carries far more authority than DNS management needs, so it is
    deliberately not the default.
    """

    def __init__(self, token: str | None = None, *, timeout: int = 30,
                 session: requests.Session | None = None):
        self.token = token or os.environ.get("CLOUDFLARE_DNS_API_TOKEN") \
            or os.environ.get("CLOUDFLARE_API_TOKEN", "")
        if not self.token:
            raise CloudflareError(
                "no API token: set CLOUDFLARE_DNS_API_TOKEN or CLOUDFLARE_API_TOKEN")
        self.timeout = timeout
        self.session = session or requests.Session()
        self.session.headers.update({
            "Authorization": f"Bearer {self.token}",
            "Content-Type": "application/json",
        })
        self._zone_ids: dict[str, str] = {}

    def _call(self, method: str, path: str, *, retries: int = 4, **kw):
        """Call the API, retrying throttles.

        Cloudflare throttles its control plane per source IP (error 971) and
        returns 429. That says nothing about the credential, so it is retried
        rather than surfaced as an auth failure.
        """
        url = f"{CF_API}{path}"
        for attempt in range(retries):
            resp = self.session.request(method, url, timeout=self.timeout, **kw)
            if resp.status_code == 429 or resp.status_code >= 500:
                if attempt < retries - 1:
                    time.sleep(2 ** attempt * 3)
                    continue
            try:
                body = resp.json()
            except ValueError:
                raise CloudflareError(f"non-JSON response (HTTP {resp.status_code})")
            if not body.get("success"):
                errors = body.get("errors", [])
                codes = [e.get("code") for e in errors]
                messages = "; ".join(
                    str(e.get("message")) for e in errors) or f"HTTP {resp.status_code}"
                raise CloudflareError(messages, codes)
            return body
        raise CloudflareError("exhausted retries against a throttled API")

    def _paginate(self, path: str, params: dict | None = None):
        params = dict(params or {})
        params.setdefault("per_page", 100)
        page = 1
        while True:
            params["page"] = page
            body = self._call("GET", path, params=params)
            yield from body["result"]
            info = body.get("result_info") or {}
            if page >= (info.get("total_pages") or 1):
                return
            page += 1

    # -- zones -------------------------------------------------------------

    def zones(self) -> list[dict]:
        return list(self._paginate("/zones"))

    def zone_id(self, name: str) -> str:
        if name not in self._zone_ids:
            body = self._call("GET", "/zones", params={"name": name})
            if not body["result"]:
                raise CloudflareError(f"zone not found on this account: {name}")
            self._zone_ids[name] = body["result"][0]["id"]
        return self._zone_ids[name]

    # -- records -----------------------------------------------------------

    def records(self, zone: str) -> list[Record]:
        out = []
        for raw in self._paginate(f"/zones/{self.zone_id(zone)}/dns_records"):
            out.append(Record(
                type=raw["type"],
                name=raw["name"],
                content=raw["content"],
                ttl=raw.get("ttl", AUTO_TTL),
                proxied=bool(raw.get("proxied", False)),
                priority=raw.get("priority"),
                comment=raw.get("comment") or "",
                record_id=raw["id"],
            ))
        return out

    def create(self, zone: str, record: Record) -> Record:
        body = self._call("POST", f"/zones/{self.zone_id(zone)}/dns_records",
                          json=record.payload())
        return Record(**{**record.__dict__, "record_id": body["result"]["id"]})

    def update(self, zone: str, record: Record) -> None:
        if not record.record_id:
            raise CloudflareError(f"cannot update {record.name}: no record id")
        self._call("PUT",
                   f"/zones/{self.zone_id(zone)}/dns_records/{record.record_id}",
                   json=record.payload())

    def delete(self, zone: str, record: Record) -> None:
        if not record.record_id:
            raise CloudflareError(f"cannot delete {record.name}: no record id")
        self._call("DELETE",
                   f"/zones/{self.zone_id(zone)}/dns_records/{record.record_id}")


# --------------------------------------------------------------------------
# Reconciliation
# --------------------------------------------------------------------------

def normalise(zone: str, entry: dict) -> Record:
    """Turn one entry from a state file into a Record.

    `name: "@"` means the zone apex, and a bare label is treated as a
    subdomain of the zone, so state files stay readable.
    """
    name = str(entry.get("name", "@")).strip()
    if name in ("@", "", zone):
        fqdn = zone
    elif name.endswith(f".{zone}"):
        fqdn = name
    else:
        fqdn = f"{name}.{zone}"

    rtype = str(entry["type"]).upper()
    proxied = bool(entry.get("proxied", False)) and rtype in PROXYABLE_TYPES
    return Record(
        type=rtype,
        name=fqdn.lower(),
        content=str(entry["content"]),
        ttl=AUTO_TTL if proxied else int(entry.get("ttl", AUTO_TTL)),
        proxied=proxied,
        priority=entry.get("priority") if rtype in PRIORITY_TYPES else None,
        comment=str(entry.get("comment", "")),
    )


def build_plan(zone: str, desired: list[Record], live: list[Record],
               *, prune: bool = False) -> Plan:
    """Diff desired against live. Pure — makes no API calls."""
    plan = Plan(zone=zone)

    desired_groups: dict[tuple[str, str], list[Record]] = {}
    for record in desired:
        desired_groups.setdefault(record.key, []).append(record)

    live_groups: dict[tuple[str, str], list[Record]] = {}
    for record in live:
        live_groups.setdefault(record.key, []).append(record)

    for key, want in desired_groups.items():
        have = live_groups.get(key, [])

        # A one-to-one group is updated in place so the name never stops
        # resolving while its value changes.
        if len(want) == 1 and len(have) == 1:
            changed = want[0].differs_from(have[0])
            if changed:
                target = Record(**{**want[0].__dict__,
                                   "record_id": have[0].record_id})
                plan.changes.append(Change("update", target, ", ".join(changed)))
            continue

        by_content = {r.content: r for r in have}
        for record in want:
            existing = by_content.pop(record.content, None)
            if existing is None:
                plan.changes.append(Change("create", record, "absent"))
                continue
            changed = record.differs_from(existing)
            if changed:
                target = Record(**{**record.__dict__,
                                   "record_id": existing.record_id})
                plan.changes.append(Change("update", target, ", ".join(changed)))
        # Leftovers in a managed group are values the state file dropped.
        for leftover in by_content.values():
            plan.changes.append(Change("delete", leftover, "not in desired state"))

    if prune:
        for key, have in live_groups.items():
            if key not in desired_groups:
                for record in have:
                    plan.changes.append(
                        Change("delete", record, "pruned: group not in state file"))

    order = {"create": 0, "update": 1, "delete": 2}
    plan.changes.sort(key=lambda c: (order[c.action], c.record.name, c.record.type))
    return plan


def apply_plan(client: CloudflareDNS, plan: Plan) -> tuple[int, list[str]]:
    """Execute a plan. Returns (applied count, failures)."""
    applied, failures = 0, []
    for change in plan.changes:
        try:
            if change.action == "create":
                client.create(plan.zone, change.record)
            elif change.action == "update":
                client.update(plan.zone, change.record)
            else:
                client.delete(plan.zone, change.record)
            applied += 1
        except CloudflareError as exc:
            failures.append(f"{change.action} {change.record.describe()}: {exc}")
    return applied, failures


def to_state(records: list[Record], zone: str) -> dict:
    """Render live records as a state-file document."""
    entries = []
    for record in sorted(records, key=lambda r: (r.name, r.type, r.content)):
        name = "@" if record.name == zone else record.name[: -len(zone) - 1]
        entry: dict = {"type": record.type, "name": name, "content": record.content}
        if record.type in PROXYABLE_TYPES:
            entry["proxied"] = record.proxied
        if not record.proxied and record.ttl != AUTO_TTL:
            entry["ttl"] = record.ttl
        if record.priority is not None:
            entry["priority"] = record.priority
        if record.comment:
            entry["comment"] = record.comment
        entries.append(entry)
    return {"zone": zone, "records": entries}
