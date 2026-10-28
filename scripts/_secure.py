"""Secret handling primitives.

Two guarantees this module exists to provide:

1. Secrets are read from the environment only. Nothing here ever writes a
   secret to disk, a log, or a command line.
2. Every string that leaves a verification script passes through `scrub()`,
   which replaces any registered secret value with a placeholder. That makes
   leaking a secret via an error message or an API echo structurally hard
   rather than a matter of remembering to be careful.
"""

from __future__ import annotations

import hashlib
import os
import re
import sys

# Values shorter than this are not worth redacting (and matching them would
# mangle unrelated output); real credentials are comfortably longer.
_MIN_SECRET_LEN = 8

_REGISTRY: list[str] = []


def load_env(path: str) -> int:
    """Load KEY=VALUE lines from `path` into os.environ. Returns count loaded.

    Values already present in the environment win, so an externally injected
    secret is never silently overwritten by the file.
    """
    if not os.path.exists(path):
        raise FileNotFoundError(f"credential file not found: {path}")

    mode = os.stat(path).st_mode & 0o777
    if mode & 0o077:
        raise PermissionError(
            f"credential file {path} is group/world readable (mode {mode:o}); "
            "run: chmod 600 on it"
        )

    loaded = 0
    with open(path, encoding="utf-8") as fh:
        for raw in fh:
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, value = line.partition("=")
            key, value = key.strip(), value.strip().strip('"').strip("'")
            os.environ.setdefault(key, value)
            loaded += 1
    return loaded


def register(*values: str | None) -> None:
    """Mark values as secret so `scrub()` will strip them from any output."""
    for value in values:
        if value and len(value) >= _MIN_SECRET_LEN and value not in _REGISTRY:
            _REGISTRY.append(value)


def register_env(*keys: str) -> None:
    for key in keys:
        register(os.environ.get(key))


def secret(key: str, *, required: bool = True) -> str:
    """Fetch a secret from the environment and register it for redaction."""
    value = os.environ.get(key, "")
    if required and not value:
        raise KeyError(f"missing required environment variable: {key}")
    register(value)
    return value


def fingerprint(value: str) -> str:
    """A stable, non-reversible identifier for a secret.

    Lets us prove two places hold the same credential, and that the value we
    loaded is the one we expect, without ever showing the value.
    """
    if not value:
        return "<empty>"
    digest = hashlib.sha256(value.encode()).hexdigest()[:10]
    return f"len={len(value)} sha256:{digest}"


def scrub(text: object) -> str:
    """Replace every registered secret in `text` with a redaction marker."""
    out = str(text)
    for value in sorted(_REGISTRY, key=len, reverse=True):
        if value in out:
            out = out.replace(value, "«REDACTED»")
    # Catch-all for credential shapes we may not have registered (for example a
    # token minted mid-run, or a value an API returns in a slightly different
    # form). Cheap insurance against the one case we failed to anticipate.
    out = re.sub(
        r"\b(sk-ant-[\w-]{12,}|sbp_[0-9a-f]{20,}|re_[\w-]{16,}|phx_[\w]{20,}|"
        r"cf(?:ut|at|k)_[\w]{20,}|sntrys_[\w=+/-]{30,}|cal_live_[0-9a-f]{20,}|"
        r"dp\.pt\.[\w]{20,})\b",
        "«REDACTED»",
        out,
    )
    return out


def emit(text: object = "") -> None:
    """The only sanctioned way to write to stdout in these scripts."""
    print(scrub(text))


def install_global_guard() -> None:
    """Route stdout/stderr through `scrub` for the rest of the process.

    Belt and braces: a third-party library that prints a request header, or an
    unhandled traceback carrying a URL with an embedded key, still cannot emit
    a raw secret.
    """

    class _ScrubbedStream:
        def __init__(self, wrapped):
            self._wrapped = wrapped

        def write(self, data):
            return self._wrapped.write(scrub(data))

        def flush(self):
            return self._wrapped.flush()

        def isatty(self):
            return self._wrapped.isatty()

        def __getattr__(self, name):
            return getattr(self._wrapped, name)

    sys.stdout = _ScrubbedStream(sys.stdout)
    sys.stderr = _ScrubbedStream(sys.stderr)
