#!/usr/bin/env python3
"""Manage DNS through Cloudflare.

    python3 scripts/dns.py zones
    python3 scripts/dns.py records pantheonsai.com
    python3 scripts/dns.py export pantheonsai.com            # write dns/<zone>.yaml
    python3 scripts/dns.py plan   dns/pantheonsai.com.yaml
    python3 scripts/dns.py apply  dns/pantheonsai.com.yaml --confirm

`plan` is always safe to run: it only reads. `apply` refuses to change
anything without `--confirm`, and refuses to delete records outside the
`(type, name)` groups named in the state file unless `--prune` is passed too.
"""

from __future__ import annotations

import argparse
import os
import pathlib
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import yaml  # noqa: E402

from _secure import emit, install_global_guard, load_env  # noqa: E402
from cloudflare_dns import (  # noqa: E402
    CloudflareDNS,
    CloudflareError,
    apply_plan,
    build_plan,
    normalise,
    to_state,
)

STATE_DIR = pathlib.Path(__file__).resolve().parents[1] / "dns"


def load_state(path: pathlib.Path) -> tuple[str, list]:
    doc = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    zone = doc.get("zone")
    if not zone:
        raise SystemExit(f"{path}: missing top-level 'zone'")
    entries = doc.get("records") or []
    return zone, [normalise(zone, entry) for entry in entries]


def cmd_zones(client: CloudflareDNS, args) -> int:
    zones = client.zones()
    emit(f"{len(zones)} zone(s)")
    for zone in sorted(zones, key=lambda z: z["name"]):
        managed = (STATE_DIR / f"{zone['name']}.yaml").exists()
        emit(f"  {zone['name']:<30} {zone['status']:<10} "
             f"{'managed' if managed else '-'}")
    return 0


def cmd_records(client: CloudflareDNS, args) -> int:
    records = client.records(args.zone)
    emit(f"{args.zone}: {len(records)} record(s)")
    for record in sorted(records, key=lambda r: (r.name, r.type)):
        emit(f"  {record.describe()}")
    return 0


def cmd_export(client: CloudflareDNS, args) -> int:
    records = client.records(args.zone)
    doc = to_state(records, args.zone)
    out = pathlib.Path(args.out) if args.out else STATE_DIR / f"{args.zone}.yaml"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(
        "# Desired DNS state. Edit, then:\n"
        f"#   python3 scripts/dns.py plan {out}\n"
        f"#   python3 scripts/dns.py apply {out} --confirm\n"
        + yaml.safe_dump(doc, sort_keys=False, default_flow_style=False),
        encoding="utf-8")
    emit(f"wrote {len(doc['records'])} record(s) to {out}")
    return 0


def _show_plan(plan) -> None:
    if plan.empty:
        emit(f"{plan.zone}: already in the desired state")
        return
    emit(f"{plan.zone}: {plan.summary()}")
    marks = {"create": "+", "update": "~", "delete": "-"}
    for change in plan.changes:
        suffix = f"   ({change.reason})" if change.reason else ""
        emit(f"  {marks[change.action]} {change.record.describe()}{suffix}")


def cmd_plan(client: CloudflareDNS, args) -> int:
    zone, desired = load_state(pathlib.Path(args.state))
    plan = build_plan(zone, desired, client.records(zone), prune=args.prune)
    _show_plan(plan)
    return 0


def cmd_apply(client: CloudflareDNS, args) -> int:
    zone, desired = load_state(pathlib.Path(args.state))
    plan = build_plan(zone, desired, client.records(zone), prune=args.prune)
    _show_plan(plan)
    if plan.empty:
        return 0
    if not args.confirm:
        emit("\nnothing applied — re-run with --confirm")
        return 0

    applied, failures = apply_plan(client, plan)
    emit(f"\napplied {applied} of {len(plan.changes)} change(s)")
    for failure in failures:
        emit(f"  FAILED {failure}")
    return 1 if failures else 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--env", default=os.environ.get("HANDSHAKE_ENV_FILE", ""))
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("zones", help="list zones on the account")

    p_records = sub.add_parser("records", help="list a zone's live records")
    p_records.add_argument("zone")

    p_export = sub.add_parser("export", help="write a zone's live state to a file")
    p_export.add_argument("zone")
    p_export.add_argument("--out", default="")

    for name, help_text in (("plan", "show what apply would change"),
                            ("apply", "converge a zone onto its state file")):
        p = sub.add_parser(name, help=help_text)
        p.add_argument("state")
        p.add_argument("--prune", action="store_true",
                       help="also delete records whose (type, name) group is "
                            "absent from the state file")
        if name == "apply":
            p.add_argument("--confirm", action="store_true",
                           help="actually make the changes")

    args = parser.parse_args()
    if args.env:
        load_env(args.env)
    install_global_guard()

    handlers = {"zones": cmd_zones, "records": cmd_records, "export": cmd_export,
                "plan": cmd_plan, "apply": cmd_apply}
    try:
        return handlers[args.command](CloudflareDNS(), args)
    except CloudflareError as exc:
        emit(f"cloudflare error: {exc}")
        return 1


if __name__ == "__main__":
    sys.exit(main())
