/**
 * Prints the PG* environment variables for one PostgreSQL connection URL, one `NAME=value` per line, for
 * `pgtap-tap.sh` to export. pg_prove hands its `-d` value to psql as a plain database name rather than as a URI
 * (measured: a URI there made psql fall back to the default socket and fail), so the connection has to reach
 * psql through the variables it reads instead.
 *
 *   node pg-env.mjs postgresql://postgres:postgres@127.0.0.1:54322/postgres
 *
 * The password is printed only when the URL carries one, so a `.pgpass` or trust setup is left alone. A value
 * holding a newline would break the `NAME=value` line format and is rejected rather than truncated.
 */
const raw = process.argv[2];
if (raw === undefined) {
  process.stderr.write('pg-env.mjs: a PostgreSQL connection URL is required\n');
  process.exit(2);
}

let url;
try {
  url = new URL(raw);
} catch {
  process.stderr.write(`pg-env.mjs: ${raw} is not a URL\n`);
  process.exit(2);
}
if (!/^postgres(ql)?:$/.test(url.protocol)) {
  process.stderr.write(`pg-env.mjs: ${url.protocol} is not a PostgreSQL URL scheme\n`);
  process.exit(2);
}

const vars = {
  PGHOST: url.hostname,
  PGPORT: url.port === '' ? '5432' : url.port,
  PGUSER: decodeURIComponent(url.username) === '' ? 'postgres' : decodeURIComponent(url.username),
  PGDATABASE: decodeURIComponent(url.pathname.replace(/^\//, '')) === '' ? 'postgres' : decodeURIComponent(url.pathname.replace(/^\//, '')),
  ...(url.password === '' ? {} : { PGPASSWORD: decodeURIComponent(url.password) }),
};

for (const [name, value] of Object.entries(vars)) {
  if (/[\r\n]/.test(value)) {
    process.stderr.write(`pg-env.mjs: ${name} holds a line break\n`);
    process.exit(2);
  }
  process.stdout.write(`${name}=${value}\n`);
}
