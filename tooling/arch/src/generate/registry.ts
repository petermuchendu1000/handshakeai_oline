/**
 * The canonical event registry (31 §3) joined with the producers' §5.3 payload tables.
 */
import { EVENT_NAME, MODULES, SCHEMA_BY_NO, codeTokens, eventNamesInCell, readDoc, section, splitTopLevel, stripParens, tables, type ModuleSchema } from '../docs.js';

export interface PayloadField {
  name: string;
  optional: boolean;
  nullable: boolean;
  array: boolean;
  enumValues: string[] | null;
  nested: PayloadField[] | null;
}

export interface ParsedPayload {
  fields: PayloadField[];
  /** Comma-separated parts the parser could not read as a field (prose such as "totals per currency"). */
  prose: string[];
}

export interface RegistryEvent {
  type: string;
  version: number;
  producerNo: number;
  producer: ModuleSchema;
  orderingKey: string | null;
  /** Payload cell from 31 §3 and from the producer's §5.3 (null when the producer's table lacks the event). */
  registryPayload: string;
  producerPayload: string | null;
  payload: ParsedPayload;
  payloadSource: 'producer §5.3' | '31 §3' | 'none';
  consumersCell: string;
  consumers: number[];
  ownConsumer: boolean;
  auditOnly: boolean;
  ledgerView: boolean;
  in03: string;
}

function balanced(text: string, open: string, close: string): number {
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === open) depth += 1;
    if (text[i] === close) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * One payload field as the documents write it: `name`, `name?`, `name[]`, `name{a, b}`,
 * `name[{a, b}]`, `name[] {a, b}`, optionally followed by a parenthetical remark. Returns null for prose.
 */
function parseField(part: string): PayloadField | null {
  const original = part.trim();
  let rest = original.replace(/`/g, '').trim().replace(/^(?:plus|and)\s+/, '');
  const head = /^([a-z_][a-z0-9_]*)/.exec(rest);
  if (!head) return null;
  const name = head[1] ?? '';
  rest = rest.slice(name.length);
  let optional = false;
  let array = false;
  let nestedText: string | null = null;
  let paren = '';
  for (;;) {
    if (rest.startsWith('[]')) {
      array = true;
      rest = rest.slice(2);
    } else if (rest.startsWith('[{')) {
      const end = balanced(rest.slice(1), '{', '}');
      if (end < 0 || rest[end + 2] !== ']') return null;
      array = true;
      nestedText = rest.slice(2, end + 1);
      rest = rest.slice(end + 3);
    } else if (rest.startsWith('{')) {
      const end = balanced(rest, '{', '}');
      if (end < 0) return null;
      nestedText = rest.slice(1, end);
      rest = rest.slice(end + 1);
    } else if (rest.startsWith('(')) {
      const end = balanced(rest, '(', ')');
      if (end < 0) return null;
      paren = rest.slice(0, end + 1);
      rest = rest.slice(end + 1);
    } else if (rest.startsWith('?')) {
      optional = true;
      rest = rest.slice(1);
    } else if (/^\s/.test(rest)) {
      rest = rest.trimStart();
    } else {
      break;
    }
  }
  if (rest.length > 0) return null;
  const parenTokens = codeTokens(/\(.*\)/.exec(original)?.[0] ?? '');
  const enumValues = parenTokens.length >= 2 && parenTokens.every((t) => /^[a-z][a-z0-9_]*$/.test(t)) ? parenTokens : null;
  let nested: PayloadField[] | null = null;
  if (nestedText !== null) {
    const parts = splitTopLevel(nestedText, ',').map((p) => parseField(p));
    if (parts.some((p) => p === null)) return null;
    nested = parts as PayloadField[];
  }
  // "(reviews only)", "(when …)", "(if …)": present only in some cases.
  const conditional = /\b(only|when|if)\b/.test(paren);
  return { name, optional: optional || conditional, nullable: /\bnull\b/.test(paren), array, enumValues, nested };
}

/** Reads a "Payload (key fields)" cell. */
export function parsePayloadCell(cell: string): ParsedPayload {
  const fields: PayloadField[] = [];
  const prose: string[] = [];
  const text = cell.replace(/\*\(new\)\*/g, '').trim();
  if (text === '' || text === '—' || text === '-') return { fields, prose };
  const parts = splitTopLevel(text, ';').flatMap((p) => splitTopLevel(p, ','));
  for (const rawPart of parts) {
    // "`35` R-051 contract: work_session_id" → the field after the label.
    const colon = rawPart.lastIndexOf(':');
    const part = colon >= 0 && !rawPart.slice(colon + 1).includes('`35`') ? rawPart.slice(colon + 1).trim() || rawPart : rawPart;
    const alternatives = splitTopLevel(part, ' or ');
    const parsed = alternatives.map((a) => parseField(a));
    if (parsed.every((p) => p !== null)) {
      for (const p of parsed) fields.push(alternatives.length > 1 ? { ...p, optional: true } : p);
    } else {
      // A part such as "`credential_type_id` (`35` R-051)" still parses; free prose does not.
      const lead = /^`([a-z_][a-z0-9_]*)(\?)?`/.exec(part.trim());
      if (lead && !/\s/.test((lead[1] ?? '').trim())) {
        fields.push({ name: lead[1] ?? '', optional: lead[2] === '?', nullable: /\bnull\b/.test(part), array: false, enumValues: null, nested: null });
      } else {
        prose.push(part.trim());
      }
    }
  }
  const seen = new Set<string>();
  return { fields: fields.filter((f) => (seen.has(f.name) ? false : (seen.add(f.name), true))), prose };
}

function consumerNumbers(cell: string): { consumers: number[]; own: boolean; auditOnly: boolean; ledgerView: boolean } {
  const withoutParens = stripParens(cell.replace(/\(20\)/g, ' LEDGERVIEW '));
  const consumers = [...withoutParens.matchAll(/\b(1\d|2[0-6])\b/g)].map((m) => Number(m[1]));
  return {
    consumers: [...new Set(consumers)],
    own: /\bown\b/.test(withoutParens),
    auditOnly: /a\/a only/.test(cell),
    ledgerView: /\(20\)/.test(cell),
  };
}

/** Producer §5.3 tables: event name → payload cell and version. */
function producerTable(no: number): Map<string, { payload: string; version: number | null }> {
  const out = new Map<string, { payload: string; version: number | null }>();
  for (const table of tables(section(readDoc(no), /^### 5\.3 /))) {
    const eventCol = table.header.findIndex((h) => /^Event/i.test(h));
    const payloadCol = table.header.findIndex((h) => /^Payload/i.test(h));
    const versionCol = table.header.findIndex((h) => /^Version/i.test(h));
    if (eventCol < 0 || payloadCol < 0) continue;
    for (const row of table.rows) {
      const names = eventNamesInCell(row[eventCol] ?? '');
      const version = versionCol >= 0 ? Number.parseInt(row[versionCol] ?? '', 10) : Number.NaN;
      for (const name of names) {
        if (!out.has(name)) out.set(name, { payload: row[payloadCol] ?? '', version: Number.isFinite(version) ? version : null });
      }
    }
  }
  return out;
}

/**
 * The payload field named by an "Ordering key (aggregate · id)" cell. "project_id (run_id when unscoped)",
 * "subject (type, id) of the DR", "commitment_code / param_key": the first key named.
 * `app.uuid_v5('<schema>.<aggregate>', natural_key)`: the natural key is the last argument (R-020).
 */
export function orderingKeyOf(cell: string): string | null {
  const afterDot = cell.split('·').slice(1).join('·');
  const v5 = /uuid_v5\(([^)]*)\)/.exec(afterDot);
  if (v5) {
    const last = (v5[1] ?? '').split(',').at(-1) ?? '';
    return /[a-z_][a-z0-9_]*/.exec(last.replace(/['`]/g, ' '))?.[0] ?? null;
  }
  const keyTokens = [...stripParens(afterDot).replace(/`/g, ' ').matchAll(/[a-z_][a-z0-9_]*/g)].map((m) => m[0]);
  return keyTokens[0] ?? null;
}

export function readEventRegistry(): RegistryEvent[] {
  const doc = readDoc('31_audit_ledger_events_jobs.md');
  const table = tables(section(doc, /^## 3\. System-wide event catalogue/))[0];
  if (!table) throw new Error('31 §3 registry table not found');
  const producerTables = new Map(MODULES.map((m) => [m.no, producerTable(m.no)]));
  const events: RegistryEvent[] = [];
  for (const row of table.rows) {
    const type = codeTokens(row[0] ?? '')[0] ?? '';
    if (!EVENT_NAME.test(type)) throw new Error(`31 §3 row without an event name: ${row[0]}`);
    const producerNo = Number.parseInt(row[1] ?? '', 10);
    const producer = SCHEMA_BY_NO.get(producerNo);
    if (!producer) throw new Error(`31 §3 ${type}: unknown producer ${row[1]}`);
    const orderingKey = orderingKeyOf(row[3] ?? '');
    const registryPayload = row[2] ?? '';
    const fromProducer = producerTables.get(producerNo as (typeof MODULES)[number]['no'])?.get(type) ?? null;
    const producerPayload = fromProducer?.payload ?? null;
    const producerParsed = producerPayload !== null ? parsePayloadCell(producerPayload) : null;
    const registryParsed = parsePayloadCell(registryPayload);
    let payload: ParsedPayload = { fields: [], prose: [] };
    let payloadSource: RegistryEvent['payloadSource'] = 'none';
    if (producerParsed && producerParsed.fields.length > 0) {
      payload = producerParsed;
      payloadSource = 'producer §5.3';
    } else if (registryParsed.fields.length > 0) {
      payload = registryParsed;
      payloadSource = '31 §3';
    }
    const c = consumerNumbers(row[4] ?? '');
    events.push({
      type,
      version: fromProducer?.version ?? 1,
      producerNo,
      producer,
      orderingKey,
      registryPayload,
      producerPayload,
      payload,
      payloadSource,
      consumersCell: row[4] ?? '',
      consumers: c.consumers,
      ownConsumer: c.own,
      auditOnly: c.auditOnly,
      ledgerView: c.ledgerView,
      in03: (row[5] ?? '').trim(),
    });
  }
  return events;
}

/** Events named in a producer's §5.3 that the 31 §3 registry does not contain (docs drift). */
export function producerOnlyEvents(registry: readonly RegistryEvent[]): { producer: ModuleSchema; type: string }[] {
  const known = new Set(registry.map((e) => e.type));
  const out: { producer: ModuleSchema; type: string }[] = [];
  for (const m of MODULES) {
    for (const type of producerTable(m.no).keys()) if (!known.has(type)) out.push({ producer: m.schema, type });
  }
  return out;
}
