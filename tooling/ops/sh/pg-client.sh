#!/usr/bin/env bash
# Install the PostgreSQL client tools whose major version matches the server (pg_dump must be >=
# the server's major, 33 §10.2). Usage: pg-client.sh <major>   e.g. pg-client.sh 17
# Uses the PGDG apt repository on Ubuntu runners; prints the bin directory on stdout.
source "$(dirname "$0")/lib.sh"

major="${1:?usage: pg-client.sh <major>}"
[[ "$major" =~ ^[0-9]{2}$ ]] || die "invalid PostgreSQL major version: $major"
bindir="/usr/lib/postgresql/$major/bin"
if [[ ! -x "$bindir/pg_dump" ]]; then
  log "installing postgresql-client-$major from apt.postgresql.org"
  sudo apt-get update -qq >&2
  sudo apt-get install -y -qq postgresql-common >&2
  sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y >&2
  sudo apt-get install -y -qq "postgresql-client-$major" >&2
fi
"$bindir/pg_dump" --version >&2
echo "$bindir"
