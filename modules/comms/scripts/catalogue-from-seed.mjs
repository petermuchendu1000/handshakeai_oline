import fs from 'node:fs';
const sql = fs.readFileSync(process.argv[2], 'utf8');
const start = sql.indexOf('as (values');
const end = sql.indexOf('\n)\ninsert into comms.notification_types');
const body = sql.slice(start + 'as (values'.length, end);
// strip comments
const lines = body.split('\n').map((l) => {
  // remove -- comments not inside quotes
  let out = '', inq = false;
  for (let i = 0; i < l.length; i++) {
    const c = l[i];
    if (c === "'") inq = !inq;
    if (!inq && c === '-' && l[i + 1] === '-') break;
    out += c;
  }
  return out;
});
const text = lines.join('\n');
// tokenize tuples
const tuples = [];
let i = 0;
while (i < text.length) {
  if (text[i] === '(') {
    let depth = 0, inq = false, j = i, cur = '', fields = [];
    for (; j < text.length; j++) {
      const c = text[j];
      if (c === "'" ) { inq = !inq; cur += c; continue; }
      if (!inq && c === '(') { depth++; if (depth === 1) continue; }
      if (!inq && c === ')') { depth--; if (depth === 0) { fields.push(cur.trim()); break; } }
      if (!inq && c === ',' && depth === 1) { fields.push(cur.trim()); cur = ''; continue; }
      cur += c;
    }
    tuples.push(fields);
    i = j + 1;
  } else i++;
}
const val = (s) => {
  if (s === 'null') return null;
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^-?\d+$/.test(s)) return Number(s);
  if (s.startsWith("'")) {
    const inner = s.slice(1, -1).replace(/''/g, "'");
    if (inner.startsWith('{') && inner.endsWith('}')) return inner === '{}' ? [] : inner.slice(1, -1).split(',');
    return inner;
  }
  throw new Error('bad ' + s);
};
const cols = ['key','audience','recipientRule','category','priorityClass','defaultChannels','allowedChannels','lockedChannels','isLockScreenPrivate','isActionNeeded','triggerEvents','resolveOnEvents','conditionQuery','factsQuery','linkedPageId','commitments','requiredVariables','dedupeWindowSeconds','digestible','status'];
const rows = tuples.map((t) => { if (t.length !== 20) throw new Error('len ' + t.length + ' ' + t[0]); return Object.fromEntries(t.map((f, k) => [cols[k], val(f)])); });
const derived = rows.map((r) => ({
  ...r,
  inAppGroup: !r.allowedChannels.includes('in_app') ? null : r.isActionNeeded ? 'action_needed' : ['pay','standing','engagements'].includes(r.category) ? r.category : 'other',
  respectsQuietHours: !['p0_auth_security','p1_rights'].includes(r.priorityClass),
}));
fs.writeFileSync(process.argv[3], JSON.stringify(derived, null, 1));
process.stdout.write(`${derived.length} rows, ${new Set(derived.map((r) => r.key)).size} keys\n`);
