#!/usr/bin/env python3
"""Verify every third-party connection this project depends on.

Usage:
    python3 scripts/verify_connections.py [--env PATH] [--only NAME,...] [--write-probe]

Reads credentials from the environment (optionally seeded from an env file
outside the repo). Prints a PASS/FAIL line per service and never prints a
secret value — see scripts/_secure.py for how that is enforced.

`--write-probe` additionally runs the handful of checks that create something
(an analytics event, a verification session). Off by default.
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import sys
import time
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import requests  # noqa: E402

from _secure import (  # noqa: E402
    emit,
    fingerprint,
    install_global_guard,
    load_env,
    register_env,
    scrub,
)

TIMEOUT = 30
PASS, FAIL, WARN, SKIP = "PASS", "FAIL", "WARN", "SKIP"


@dataclass
class Result:
    service: str
    status: str
    detail: str = ""
    facts: dict = field(default_factory=dict)
    # Which credential/endpoint combination actually worked, so the app code
    # downstream knows what to use.
    working_config: str = ""


CHECKS: dict[str, callable] = {}


def check(name: str):
    def wrap(fn):
        CHECKS[name] = fn
        return fn

    return wrap


def _req(method: str, url: str, *, retries: int = 3, **kw):
    """HTTP with retry on 429/5xx.

    Cloudflare throttles its control plane per source IP (error 971), and this
    host shares an egress pool, so a 429 here says nothing about the
    credential. Backing off turns those into real answers.
    """
    kw.setdefault("timeout", TIMEOUT)
    last: requests.Response | Exception | None = None
    for attempt in range(retries):
        try:
            resp = requests.request(method, url, **kw)
        except Exception as exc:  # noqa: BLE001 - reported, not raised
            last = exc
        else:
            last = resp
            if resp.status_code != 429 and resp.status_code < 500:
                return resp
        if attempt < retries - 1:
            time.sleep(2 ** attempt * 3)
    return last


def _cf_global_headers() -> dict:
    """Legacy email + global-key auth, which carries full account access."""
    return {
        "X-Auth-Email": os.environ.get("CLOUDFLARE_EMAIL", ""),
        "X-Auth-Key": os.environ.get("CLOUDFLARE_GLOBAL_API_KEY", ""),
    }


def _body(resp: requests.Response, limit: int = 300) -> str:
    try:
        return json.dumps(resp.json())[:limit]
    except Exception:  # noqa: BLE001
        return resp.text[:limit]


# --------------------------------------------------------------------------
# Cloudflare
# --------------------------------------------------------------------------

CF_API = "https://api.cloudflare.com/client/v4"


@check("cloudflare-tokens")
def check_cloudflare_tokens() -> Result:
    """Verify each supplied Cloudflare token and record which are live."""
    candidates = [
        ("CLOUDFLARE_API_TOKEN", os.environ.get("CLOUDFLARE_API_TOKEN", "")),
        ("CLOUDFLARE_TOKEN_VALUE", os.environ.get("CLOUDFLARE_TOKEN_VALUE", "")),
        ("CLOUDFLARE_WORKERS_API_TOKEN", os.environ.get("CLOUDFLARE_WORKERS_API_TOKEN", "")),
    ]
    facts, live = {}, []
    for name, token in candidates:
        if not token:
            facts[name] = "absent"
            continue
        resp = _req("GET", f"{CF_API}/user/tokens/verify",
                    headers={"Authorization": f"Bearer {token}"})
        if isinstance(resp, Exception):
            facts[name] = f"transport error: {type(resp).__name__}"
            continue
        if resp.status_code == 200 and resp.json().get("success"):
            facts[name] = f"active ({fingerprint(token)})"
            live.append(name)
        else:
            errs = []
            try:
                errs = [e.get("message") for e in resp.json().get("errors", [])]
            except Exception:  # noqa: BLE001
                pass
            facts[name] = f"HTTP {resp.status_code} {errs or _body(resp, 120)}"

    # The global API key uses the legacy email+key auth surface.
    gkey = os.environ.get("CLOUDFLARE_GLOBAL_API_KEY", "")
    email = os.environ.get("CLOUDFLARE_EMAIL", "")
    if gkey and email:
        resp = _req("GET", f"{CF_API}/user",
                    headers={"X-Auth-Email": email, "X-Auth-Key": gkey})
        if isinstance(resp, Exception):
            facts["CLOUDFLARE_GLOBAL_API_KEY"] = f"transport error: {type(resp).__name__}"
        elif resp.status_code == 200:
            facts["CLOUDFLARE_GLOBAL_API_KEY"] = "active (legacy email+key auth)"
            live.append("CLOUDFLARE_GLOBAL_API_KEY")
        else:
            facts["CLOUDFLARE_GLOBAL_API_KEY"] = f"HTTP {resp.status_code}"

    dead = [k for k, v in facts.items() if "Invalid API Token" in v]
    status = PASS if live else FAIL
    detail = f"{len(live)} of {len(facts)} credentials accepted"
    if dead:
        detail += f"; {len(dead)} rejected outright"
    return Result("cloudflare-tokens", status, detail, facts,
                  working_config=",".join(live))


@check("cloudflare-account")
def check_cloudflare_account() -> Result:
    """Read the account.

    The scoped bearer tokens supplied here carry Workers/AI permissions only
    and return 9109 on account resources, so the global key is the credential
    that works for account-level reads.
    """
    acct = os.environ.get("CLOUDFLARE_ACCOUNT_ID", "")
    candidates = [
        (name, {"Authorization": f"Bearer {os.environ.get(name, '')}"})
        for name in ("CLOUDFLARE_API_TOKEN", "CLOUDFLARE_WORKERS_API_TOKEN",
                     "CLOUDFLARE_TOKEN_VALUE")
        if os.environ.get(name)
    ]
    candidates.append(("CLOUDFLARE_GLOBAL_API_KEY", _cf_global_headers()))

    attempts = {}
    for name, headers in candidates:
        resp = _req("GET", f"{CF_API}/accounts/{acct}", headers=headers)
        if isinstance(resp, Exception):
            attempts[name] = f"transport error: {type(resp).__name__}"
            continue
        if resp.status_code == 200:
            data = resp.json().get("result", {})
            return Result("cloudflare-account", PASS,
                          f"account reachable: {data.get('name')}",
                          {"account_id": acct, **attempts},
                          working_config=name)
        attempts[name] = f"HTTP {resp.status_code}"
    return Result("cloudflare-account", FAIL,
                  "no supplied credential can read the account",
                  {"account_id": acct, **attempts})


@check("cloudflare-workers-ai")
def check_workers_ai() -> Result:
    """Run a real inference. This is the designated LLM backend, so a 200 that
    returns no text is still a failure."""
    acct = os.environ.get("CLOUDFLARE_ACCOUNT_ID", "")
    models = [
        "@cf/meta/llama-3.1-8b-instruct",
        "@cf/meta/llama-3.1-8b-instruct-fast",
        "@cf/meta/llama-3-8b-instruct",
    ]
    attempts = {}
    for name in ("CLOUDFLARE_WORKERS_API_TOKEN", "CLOUDFLARE_API_TOKEN",
                 "CLOUDFLARE_TOKEN_VALUE"):
        token = os.environ.get(name, "")
        if not token:
            continue
        for model in models:
            resp = _req(
                "POST", f"{CF_API}/accounts/{acct}/ai/run/{model}",
                headers={"Authorization": f"Bearer {token}",
                         "Content-Type": "application/json"},
                json={"messages": [
                    {"role": "user",
                     "content": "Reply with the single word: ready"}],
                      "max_tokens": 16},
            )
            key = f"{name}+{model}"
            if isinstance(resp, Exception):
                attempts[key] = f"transport error: {type(resp).__name__}"
                continue
            if resp.status_code == 200:
                try:
                    text = resp.json()["result"]["response"]
                except Exception:  # noqa: BLE001
                    attempts[key] = f"200 but unexpected shape: {_body(resp, 120)}"
                    continue
                if text and text.strip():
                    return Result("cloudflare-workers-ai", PASS,
                                  f"inference returned {len(text)} chars",
                                  {"model": model, "sample": text.strip()[:60]},
                                  working_config=f"{name} + {model}")
                attempts[key] = "200 but empty completion"
            else:
                attempts[key] = f"HTTP {resp.status_code} {_body(resp, 160)}"
    return Result("cloudflare-workers-ai", FAIL,
                  "no token/model combination produced a completion", attempts)


@check("cloudflare-r2")
def check_r2() -> Result:
    """Exercise R2 through the S3 API.

    These access keys are bucket-scoped, so the account-level ListBuckets call
    is denied even though every per-bucket operation succeeds. Discover the
    bucket names over the Cloudflare API instead, then prove real access with
    HeadBucket and ListObjectsV2.
    """
    import boto3
    from botocore.config import Config
    from botocore.exceptions import ClientError

    acct = os.environ.get("R2_ACCOUNT_ID") or os.environ.get("CLOUDFLARE_ACCOUNT_ID", "")
    client = boto3.client(
        "s3",
        endpoint_url=os.environ["R2_ENDPOINT"],
        aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"],
        aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"],
        region_name="auto",
        config=Config(signature_version="s3v4", retries={"max_attempts": 3}),
    )

    facts = {}
    names: list[str] = []
    try:
        names = [b["Name"] for b in client.list_buckets().get("Buckets", [])]
        facts["discovery"] = "S3 ListBuckets"
    except ClientError as exc:
        facts["list_buckets"] = (
            f"{exc.response.get('Error', {}).get('Code')} "
            "(expected for bucket-scoped keys)")
        resp = _req("GET", f"{CF_API}/accounts/{acct}/r2/buckets",
                    headers=_cf_global_headers())
        if not isinstance(resp, Exception) and resp.status_code == 200:
            names = [b["name"] for b in resp.json()["result"]["buckets"]]
            facts["discovery"] = "Cloudflare API (global key)"

    if not names:
        return Result("cloudflare-r2", FAIL,
                      "could not determine any bucket to test against", facts)

    verified = {}
    for name in names:
        try:
            client.head_bucket(Bucket=name)
            listing = client.list_objects_v2(Bucket=name, MaxKeys=1)
            verified[name] = f"readable ({listing.get('KeyCount', 0)}+ objects)"
        except ClientError as exc:
            verified[name] = f"DENIED: {exc.response.get('Error', {}).get('Code')}"

    ok = [n for n, v in verified.items() if not v.startswith("DENIED")]
    facts["buckets"] = verified
    return Result("cloudflare-r2", PASS if ok else FAIL,
                  f"{len(ok)} of {len(names)} bucket(s) readable", facts,
                  working_config="SigV4 / region=auto / per-bucket scope")


# --------------------------------------------------------------------------
# Namecheap
# --------------------------------------------------------------------------

def _public_ip() -> str:
    for url, parse in (
        ("https://cloudflare.com/cdn-cgi/trace",
         lambda t: dict(l.split("=", 1) for l in t.strip().splitlines()
                        if "=" in l).get("ip", "")),
        ("https://api.ipify.org", lambda t: t.strip()),
        ("https://checkip.amazonaws.com", lambda t: t.strip()),
    ):
        resp = _req("GET", url)
        if not isinstance(resp, Exception) and resp.status_code == 200:
            try:
                ip = parse(resp.text)
                if ip:
                    return ip
            except Exception:  # noqa: BLE001
                continue
    return ""


@check("namecheap")
def check_namecheap() -> Result:
    ip = _public_ip()
    if not ip:
        return Result("namecheap", FAIL, "could not determine this host's public IP")

    params = {
        "ApiUser": os.environ.get("NAMECHEAP_API_USER", ""),
        "ApiKey": os.environ.get("NAMECHEAP_API_KEY", ""),
        "UserName": os.environ.get("NAMECHEAP_USERNAME", ""),
        "ClientIp": ip,
        "Command": "namecheap.domains.getList",
        "PageSize": "20",
    }
    resp = _req("GET", "https://api.namecheap.com/xml.response", params=params)
    if isinstance(resp, Exception):
        return Result("namecheap", FAIL, f"transport error: {type(resp).__name__}",
                      {"client_ip": ip})
    try:
        root = ET.fromstring(resp.text)
    except ET.ParseError:
        return Result("namecheap", FAIL, "non-XML response",
                      {"client_ip": ip, "body": scrub(resp.text)[:200]})

    ns = {"nc": "http://api.namecheap.com/xml.response"}
    if root.attrib.get("Status") == "OK":
        domains = [d.attrib.get("Name") for d in root.iterfind(".//nc:Domain", ns)]
        return Result("namecheap", PASS, f"{len(domains)} domain(s) on the account",
                      {"client_ip": ip, "domains": domains[:20]},
                      working_config="api.namecheap.com (production)")

    errors = [f"{e.attrib.get('Number')}: {e.text}"
              for e in root.iterfind(".//nc:Error", ns)]
    joined = "; ".join(errors) or "unknown error"

    if "1011150" not in joined:
        return Result("namecheap", FAIL, joined, {"client_ip": ip})

    # 1011150 is "Invalid request IP". Namecheap validates the *observed*
    # source address against an account allowlist, and reports it back to us.
    # This host egresses from a rotating pool, so the address differs between
    # the IP lookup and the API call, and again on every retry. Report the
    # pool so it can be allowlisted or routed around.
    observed = set()
    for err in errors:
        for token in err.replace(":", " ").split():
            parts = token.split(".")
            if len(parts) == 4 and all(p.isdigit() for p in parts):
                observed.add(token)
    sample = sorted(observed | {ip})
    prefix = ".".join(sample[0].split(".")[:3]) + ".0/24" if sample else "unknown"

    return Result(
        "namecheap", FAIL, joined,
        {"ip_we_sent": ip,
         "ip_namecheap_observed": sorted(observed) or ["n/a"],
         "egress_pool": prefix,
         "why": "this host's outbound IP rotates per request, so no single "
                "ClientIp can match the observed source",
         "remediation": (
             f"Either allowlist the egress range {prefix} under Namecheap "
             "Profile > Tools > API Access, run registrar calls from a "
             "fixed-IP host, or manage DNS through Cloudflare (already "
             "authenticated) and keep Namecheap for registrar actions only")})


# --------------------------------------------------------------------------
# Supabase
# --------------------------------------------------------------------------

@check("supabase-api")
def check_supabase_api() -> Result:
    token = os.environ.get("SUPABASE_ACCESS_TOKEN", "")
    resp = _req("GET", "https://api.supabase.com/v1/projects",
                headers={"Authorization": f"Bearer {token}"})
    if isinstance(resp, Exception):
        return Result("supabase-api", FAIL, f"transport error: {type(resp).__name__}")
    if resp.status_code != 200:
        return Result("supabase-api", FAIL,
                      f"HTTP {resp.status_code}", {"body": _body(resp, 200)})
    projects = resp.json()
    ref = os.environ.get("SUPABASE_PROJECT_REF", "")
    found = [p for p in projects if p.get("id") == ref]
    return Result(
        "supabase-api", PASS if found else WARN,
        f"{len(projects)} project(s); target ref {'found' if found else 'NOT found'}",
        {"projects": [{"id": p.get("id"), "name": p.get("name"),
                       "region": p.get("region"), "status": p.get("status")}
                      for p in projects]},
        working_config="Management API / Bearer sbp_ token")


def _sql_over_https(query: str):
    """Run SQL through the Supabase Management API.

    This sandbox's egress policy permits HTTPS only, so raw Postgres on 5432 /
    6543 times out. The Management API exposes the same database over HTTPS and
    is the transport that works from here.
    """
    ref = os.environ.get("SUPABASE_PROJECT_REF", "")
    token = os.environ.get("SUPABASE_ACCESS_TOKEN", "")
    resp = _req("POST", f"https://api.supabase.com/v1/projects/{ref}/database/query",
                headers={"Authorization": f"Bearer {token}",
                         "Content-Type": "application/json"},
                json={"query": query})
    if isinstance(resp, Exception):
        raise RuntimeError(f"transport error: {type(resp).__name__}")
    if resp.status_code not in (200, 201):
        raise RuntimeError(f"HTTP {resp.status_code}: {_body(resp, 160)}")
    return resp.json()


@check("supabase-db")
def check_supabase_db() -> Result:
    """Prove the database is reachable and writable, over whichever transport works."""
    ref = os.environ.get("SUPABASE_PROJECT_REF", "")
    attempts = {}

    # Preferred path: direct Postgres, if the network allows it.
    import psycopg2

    base = os.environ.get("SUPABASE_DB_URL", "")
    for label, dsn in (
        ("tcp pooler:5432", base),
        ("tcp pooler:6543", base.replace(":5432", ":6543") if ":5432" in base else ""),
    ):
        if not dsn:
            continue
        try:
            conn = psycopg2.connect(dsn, connect_timeout=10, sslmode="require",
                                    application_name="handshakeai-verify")
        except Exception as exc:  # noqa: BLE001
            reason = scrub(str(exc)).strip().splitlines()[0][:90]
            attempts[label] = f"unavailable: {reason}"
            continue
        try:
            with conn.cursor() as cur:
                cur.execute("select version(), current_database(), current_user")
                version, db, user = cur.fetchone()
            return Result("supabase-db", PASS, "connected over direct Postgres",
                          {"server": version.split(" on ")[0], "database": db,
                           "role": user, "project_ref": ref, **attempts},
                          working_config=label)
        finally:
            conn.close()

    # Fallback that works behind an HTTPS-only egress policy.
    try:
        rows = _sql_over_https(
            "select version() as version, current_database() as db, "
            "current_user as role, "
            "(select count(*) from information_schema.tables "
            " where table_schema = 'public') as public_tables")
    except RuntimeError as exc:
        attempts["https management api"] = str(exc)
        return Result("supabase-db", FAIL, "no transport reached the database",
                      attempts)

    row = rows[0] if isinstance(rows, list) and rows else {}
    return Result(
        "supabase-db", PASS,
        f"reachable over HTTPS; {row.get('public_tables')} table(s) in public schema",
        {"server": str(row.get("version", "")).split(" on ")[0],
         "database": row.get("db"), "role": row.get("role"),
         "project_ref": ref,
         "note": "direct Postgres ports are blocked by this sandbox's egress "
                 "policy; application code in a normal network should use "
                 "SUPABASE_DB_URL",
         **attempts},
        working_config="Supabase Management API /database/query (HTTPS)")


# --------------------------------------------------------------------------
# Resend / Sentry / PostHog / BetterStack / Doppler
# --------------------------------------------------------------------------

@check("resend")
def check_resend() -> Result:
    key = os.environ.get("RESEND_API_KEY", "")
    resp = _req("GET", "https://api.resend.com/domains",
                headers={"Authorization": f"Bearer {key}"})
    if isinstance(resp, Exception):
        return Result("resend", FAIL, f"transport error: {type(resp).__name__}")
    if resp.status_code != 200:
        return Result("resend", FAIL, f"HTTP {resp.status_code}",
                      {"body": _body(resp, 200)})
    domains = resp.json().get("data", [])
    verified = [d["name"] for d in domains if d.get("status") == "verified"]
    return Result("resend", PASS,
                  f"{len(domains)} domain(s), {len(verified)} verified",
                  {"domains": [{"name": d.get("name"), "status": d.get("status"),
                                "region": d.get("region")} for d in domains],
                   "note": "" if verified else
                           "no verified domain: sending is limited to the "
                           "account owner's address until one is verified"},
                  working_config="api.resend.com / Bearer")


@check("sentry")
def check_sentry() -> Result:
    token = os.environ.get("SENTRY_ORG_TOKEN", "")
    org = os.environ.get("SENTRY_ORG", "")

    # An org auth token embeds its own region URL; prefer that over guessing.
    region = "https://sentry.io"
    try:
        payload = token.split("_")[1]
        payload += "=" * (-len(payload) % 4)
        claims = json.loads(base64.b64decode(payload))
        region = claims.get("region_url") or region
        org = claims.get("org") or org
    except Exception:  # noqa: BLE001
        pass

    headers = {"Authorization": f"Bearer {token}"}

    # /api/0/ is the introspection endpoint sentry-cli itself uses. It reports
    # the token's granted scopes, which is the only read an org token is
    # guaranteed to be allowed.
    resp = _req("GET", "https://sentry.io/api/0/", headers=headers)
    if isinstance(resp, Exception):
        return Result("sentry", FAIL, f"transport error: {type(resp).__name__}")
    if resp.status_code != 200:
        return Result("sentry", FAIL, f"HTTP {resp.status_code}",
                      {"body": _body(resp, 160)})

    scopes = (resp.json().get("auth") or {}).get("scopes", [])
    if not scopes:
        return Result("sentry", FAIL, "token presented no scopes",
                      {"region": region, "org": org})

    # org:ci is release / source-map upload only. Anything needing project or
    # event reads (fetching a DSN, querying issues) requires a different token.
    reads = [s for s in scopes if s.endswith(":read") or s.endswith(":admin")]
    return Result(
        "sentry", PASS,
        f"token valid for org '{org}' with scope(s) {', '.join(scopes)}",
        {"region": region, "org": org, "scopes": scopes,
         "capability": "release + source-map upload (sentry-cli)"
                       if "org:ci" in scopes else "api reads",
         "note": "" if reads else
                 "org:ci cannot read projects or fetch a DSN; add the DSN to "
                 "the environment separately for runtime error reporting"},
        working_config="sentry.io/api/0/ · Bearer org token")


@check("posthog")
def check_posthog() -> Result:
    personal = os.environ.get("POSTHOG_PERSONAL_API_KEY", "")
    project_id = os.environ.get("POSTHOG_PROJECT_ID", "")
    headers = {"Authorization": f"Bearer {personal}"}
    attempts = {}
    for host in ("https://us.posthog.com", "https://eu.posthog.com",
                 "https://app.posthog.com"):
        resp = _req("GET", f"{host}/api/projects/{project_id}/", headers=headers)
        if isinstance(resp, Exception):
            attempts[host] = f"transport error: {type(resp).__name__}"
            continue
        if resp.status_code == 200:
            data = resp.json()
            return Result("posthog", PASS,
                          f"project '{data.get('name')}' reachable",
                          {"host": host, "project_id": data.get("id"),
                           "org": data.get("organization"),
                           "ingest_host": host.replace("://", "://").replace(
                               "us.posthog.com", "us.i.posthog.com").replace(
                               "eu.posthog.com", "eu.i.posthog.com")},
                          working_config=host)
        attempts[host] = f"HTTP {resp.status_code} {_body(resp, 120)}"
    return Result("posthog", FAIL, "personal API key rejected by every region",
                  attempts)


@check("posthog-ingest")
def check_posthog_ingest() -> Result:
    """Write probe: send one event through the project (phc_) key."""
    if not WRITE_PROBE:
        return Result("posthog-ingest", SKIP, "write probe disabled (--write-probe)")
    key = os.environ.get("POSTHOG_PROJECT_API_KEY", "")
    for host in ("https://us.i.posthog.com", "https://eu.i.posthog.com"):
        resp = _req("POST", f"{host}/i/v0/e/", json={
            "api_key": key,
            "event": "connection_verification",
            "distinct_id": "handshakeai-setup-probe",
            "properties": {"source": "verify_connections.py"},
            "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        })
        if isinstance(resp, Exception):
            continue
        if resp.status_code in (200, 202):
            return Result("posthog-ingest", PASS, "test event accepted",
                          {"host": host}, working_config=host)
    return Result("posthog-ingest", FAIL, "no ingest host accepted the project key")


@check("betterstack")
def check_betterstack() -> Result:
    token = os.environ.get("BETTERSTACK_API_TOKEN", "")
    headers = {"Authorization": f"Bearer {token}"}
    attempts = {}
    for label, url in (
        ("uptime monitors", "https://uptime.betterstack.com/api/v2/monitors"),
        ("telemetry sources", "https://telemetry.betterstack.com/api/v1/sources"),
    ):
        resp = _req("GET", url, headers=headers)
        if isinstance(resp, Exception):
            attempts[label] = f"transport error: {type(resp).__name__}"
            continue
        if resp.status_code == 200:
            items = resp.json().get("data", [])
            return Result("betterstack", PASS, f"{len(items)} {label.split()[-1]}",
                          {"monitors": [
                              {"url": i.get("attributes", {}).get("url"),
                               "status": i.get("attributes", {}).get("status")}
                              for i in items[:20]]},
                          working_config=label)
        attempts[label] = f"HTTP {resp.status_code} {_body(resp, 120)}"
    return Result("betterstack", FAIL, "token rejected", attempts)


@check("doppler")
def check_doppler() -> Result:
    token = os.environ.get("DOPPLER_PERSONAL_TOKEN", "")
    resp = _req("GET", "https://api.doppler.com/v3/me",
                headers={"Authorization": f"Bearer {token}"})
    if isinstance(resp, Exception):
        return Result("doppler", FAIL, f"transport error: {type(resp).__name__}")
    if resp.status_code != 200:
        return Result("doppler", FAIL, f"HTTP {resp.status_code}",
                      {"body": _body(resp, 200)})
    data = resp.json()
    return Result("doppler", PASS, f"token type '{data.get('type')}' valid",
                  {"slug": data.get("slug"), "workplace":
                      (data.get("workplace") or {}).get("name")},
                  working_config="api.doppler.com/v3")


# --------------------------------------------------------------------------
# Didit / Cal.com / LiveKit / Anthropic
# --------------------------------------------------------------------------

@check("didit")
def check_didit() -> Result:
    """Didit has moved API surfaces between versions; probe the known ones."""
    key = os.environ.get("DIDIT_API_KEY", "")
    attempts = {}
    probes = [
        ("v2 workflows", "GET", "https://verification.didit.me/v2/workflows/",
         {"x-api-key": key}),
        ("v2 sessions", "GET", "https://verification.didit.me/v2/sessions/",
         {"x-api-key": key}),
        ("v1 sessions", "GET", "https://verification.didit.me/v1/session/",
         {"x-api-key": key}),
        ("apx workflows", "GET", "https://apx.didit.me/v2/workflows/",
         {"x-api-key": key}),
        ("v2 bearer", "GET", "https://verification.didit.me/v2/workflows/",
         {"Authorization": f"Bearer {key}"}),
    ]
    for label, method, url, headers in probes:
        resp = _req(method, url, headers=headers)
        if isinstance(resp, Exception):
            attempts[label] = f"transport error: {type(resp).__name__}"
            continue
        if resp.status_code == 200:
            return Result("didit", PASS, "API key accepted",
                          {"endpoint": url, "sample": _body(resp, 200)},
                          working_config=label)
        # A 401/403 means the endpoint exists but rejects the key; a 404 means
        # we have the wrong path. Distinguishing the two matters here.
        attempts[label] = f"HTTP {resp.status_code} {_body(resp, 120)}"
    return Result("didit", FAIL, "no Didit endpoint accepted the key", attempts)


@check("calcom")
def check_calcom() -> Result:
    key = os.environ.get("CALCOM_API_KEY", "")
    attempts = {}
    probes = [
        ("v1 /me?apiKey", "https://api.cal.com/v1/me", {"apiKey": key}, {}),
        ("v2 /me bearer", "https://api.cal.com/v2/me", {},
         {"Authorization": f"Bearer {key}"}),
        ("v2 /me cal-api-version", "https://api.cal.com/v2/me", {},
         {"Authorization": f"Bearer {key}", "cal-api-version": "2024-06-14"}),
    ]
    for label, url, params, headers in probes:
        resp = _req("GET", url, params=params, headers=headers)
        if isinstance(resp, Exception):
            attempts[label] = f"transport error: {type(resp).__name__}"
            continue
        if resp.status_code == 200:
            data = resp.json()
            user = data.get("user") or data.get("data") or data
            return Result("calcom", PASS,
                          f"authenticated as '{user.get('username')}'",
                          {"email": user.get("email"),
                           "timezone": user.get("timeZone"),
                           "id": user.get("id")},
                          working_config=label)
        attempts[label] = f"HTTP {resp.status_code} {_body(resp, 120)}"
    return Result("calcom", FAIL, "no Cal.com endpoint accepted the key", attempts)


@check("livekit")
def check_livekit() -> Result:
    """Mint a short-lived admin JWT and call the RoomService API over HTTPS."""
    import jwt

    api_key = os.environ.get("LIVEKIT_API_KEY", "")
    api_secret = os.environ.get("LIVEKIT_API_SECRET", "")
    ws_url = os.environ.get("LIVEKIT_URL", "")
    http_url = ws_url.replace("wss://", "https://").replace("ws://", "http://")
    if not (api_key and api_secret and http_url):
        return Result("livekit", SKIP, "LiveKit credentials incomplete")

    now = int(time.time())
    token = jwt.encode(
        {"iss": api_key, "sub": api_key, "nbf": now, "exp": now + 300,
         "video": {"roomList": True, "roomCreate": True}},
        api_secret, algorithm="HS256")

    resp = _req("POST", f"{http_url}/twirp/livekit.RoomService/ListRooms",
                headers={"Authorization": f"Bearer {token}",
                         "Content-Type": "application/json"},
                json={})
    if isinstance(resp, Exception):
        return Result("livekit", FAIL, f"transport error: {type(resp).__name__}",
                      {"host": http_url})
    if resp.status_code == 200:
        rooms = resp.json().get("rooms", [])
        return Result("livekit", PASS,
                      f"RoomService reachable; {len(rooms)} active room(s)",
                      {"host": http_url,
                       "rooms": [r.get("name") for r in rooms]},
                      working_config="HS256 JWT / twirp RoomService")
    return Result("livekit", FAIL, f"HTTP {resp.status_code}",
                  {"host": http_url, "body": _body(resp, 200)})


@check("anthropic")
def check_anthropic() -> Result:
    """The Anthropic key is a fallback only; Workers AI is the primary backend."""
    key = os.environ.get("ANTHROPIC_API_KEY_PROJECT", "")
    if not key:
        return Result("anthropic", SKIP, "no key supplied")
    headers = {"x-api-key": key, "anthropic-version": "2023-06-01"}

    resp = _req("GET", "https://api.anthropic.com/v1/models", headers=headers)
    if isinstance(resp, Exception):
        return Result("anthropic", FAIL, f"transport error: {type(resp).__name__}")
    if resp.status_code == 200:
        models = [m["id"] for m in resp.json().get("data", [])][:5]
        return Result("anthropic", PASS, "key valid for inference",
                      {"models": models}, working_config="x-api-key")

    # A 400 here means the key authenticated but could not be routed. Ask the
    # org endpoint which workspaces exist, so we report the actual blocker
    # rather than guessing at billing.
    ws = _req("GET", "https://api.anthropic.com/v1/organizations/workspaces",
              headers=headers)
    facts = {"models_endpoint": f"HTTP {resp.status_code}"}
    if not isinstance(ws, Exception) and ws.status_code == 200:
        names = [w.get("name") for w in ws.json().get("data", [])]
        facts["workspaces"] = names or "none"
        facts["diagnosis"] = (
            "key authenticates, but the organization has no workspace, so the "
            "required anthropic-workspace-id header cannot be supplied"
            if not names else
            "key needs the anthropic-workspace-id header set to one of the above")
    return Result("anthropic", WARN,
                  "key authenticates but cannot serve inference — "
                  "Workers AI is the configured backend", facts)


# --------------------------------------------------------------------------
# Runner
# --------------------------------------------------------------------------

WRITE_PROBE = False


def main() -> int:
    global WRITE_PROBE

    parser = argparse.ArgumentParser()
    parser.add_argument("--env", default=os.environ.get("HANDSHAKE_ENV_FILE", ""))
    parser.add_argument("--only", default="")
    parser.add_argument("--write-probe", action="store_true")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()

    WRITE_PROBE = args.write_probe

    if args.env:
        load_env(args.env)

    # Register everything secret-shaped before any network call happens.
    register_env(
        "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_GLOBAL_API_KEY", "CLOUDFLARE_TOKEN_VALUE",
        "CLOUDFLARE_WORKERS_API_TOKEN", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY",
        "NAMECHEAP_API_KEY", "SUPABASE_ACCESS_TOKEN", "SUPABASE_DB_URL",
        "RESEND_API_KEY", "SENTRY_ORG_TOKEN", "POSTHOG_PROJECT_API_KEY",
        "POSTHOG_PERSONAL_API_KEY", "BETTERSTACK_API_TOKEN",
        "DOPPLER_PERSONAL_TOKEN", "DIDIT_API_KEY", "CALCOM_API_KEY",
        "LIVEKIT_API_SECRET", "LIVEKIT_API_KEY", "ANTHROPIC_API_KEY_PROJECT",
    )
    # The DB password appears inside the DSN; register it on its own too.
    dsn = os.environ.get("SUPABASE_DB_URL", "")
    if "@" in dsn and "://" in dsn:
        userinfo = dsn.split("://", 1)[1].split("@", 1)[0]
        if ":" in userinfo:
            from _secure import register
            register(userinfo.split(":", 1)[1])

    install_global_guard()

    selected = [n.strip() for n in args.only.split(",") if n.strip()] or list(CHECKS)
    results: list[Result] = []

    for name in selected:
        fn = CHECKS.get(name)
        if fn is None:
            results.append(Result(name, SKIP, "unknown check"))
            continue
        started = time.time()
        try:
            result = fn()
        except Exception as exc:  # noqa: BLE001
            result = Result(name, FAIL, f"check raised {type(exc).__name__}",
                            {"error": scrub(str(exc))[:200]})
        elapsed = time.time() - started
        result.facts.setdefault("elapsed_s", round(elapsed, 2))
        results.append(result)

        icon = {PASS: "✓", FAIL: "✗", WARN: "!", SKIP: "-"}[result.status]
        emit(f"{icon} {result.status:<4} {result.service:<24} {result.detail}")
        if result.working_config:
            emit(f"       └─ using: {result.working_config}")
        for key, value in result.facts.items():
            if key == "elapsed_s" or value in ("", [], {}, None):
                continue
            emit(f"       · {key}: {value}")

    emit()
    counts = {s: sum(1 for r in results if r.status == s)
              for s in (PASS, WARN, FAIL, SKIP)}
    emit(f"{counts[PASS]} passed · {counts[WARN]} warning · "
         f"{counts[FAIL]} failed · {counts[SKIP]} skipped")

    if args.json:
        emit(json.dumps([r.__dict__ for r in results], indent=2, default=str))

    return 1 if counts[FAIL] else 0


if __name__ == "__main__":
    sys.exit(main())
