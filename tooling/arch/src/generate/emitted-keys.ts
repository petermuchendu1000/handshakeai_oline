/**
 * What each command EMITS, against what its own descriptor declares — check 14.
 *
 * Check 11 reads the consumer side: a subscriber reading a key the producer does not declare. This is the
 * producer side, and it is the authoritative one, because the emit site is where the truth is. The descriptors
 * are generated from each module's §5.3 payload cell, so a cell that is wrong about its own emitter produces a
 * contract that is wrong about it too — and nothing in the build notices, because `payload` is `.passthrough()`.
 *
 * TWO DIRECTIONS, AND THEY FAIL DIFFERENTLY.
 *
 *   emitted but NOT declared — the document UNDERSTATES the emitter. `.passthrough()` carries the key, so
 *     nothing is rejected and nothing looks wrong; every consumer is simply told the key is not there. This is
 *     what put six reads of `platform.sla_clock.*` on check 11's list while the producer had been sending all of
 *     them since `_emit_clock_event` was written, and what made `quality.agreement.computed` declare three of
 *     the six keys it sends. Quiet, and it spreads: a consumer that believes the contract writes a fallback for
 *     a value that is already there.
 *
 *   declared but NEVER emitted — the document OVERSTATES the emitter, which is the loud one. Zod treats
 *     `z.unknown()` as NON-optional inside an object, so a declared key no emitter sends makes every delivery
 *     fail `PLATFORM.EVENT_PAYLOAD_INVALID`, retry to `maxAttempts` and dead-letter. That is exactly what one
 *     word of prose ("subject") did to five of the seven SLA clock events, and it is why this half is reported
 *     even though it is the rarer of the two.
 *
 * Both sides are read from the repository, so the check runs in `verify` with no database.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { MODULES, REPO_ROOT } from '../docs.js';

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const entry of entries) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (entry.endsWith('.ts')) out.push(path);
  }
  return out;
}

/**
 * The payload keys a generated descriptor declares, by its EXPORT name (`PayHoldReleased`), plus the event type.
 * Read from `packages/contracts/src/<schema>/events.ts`, which the generator writes — so this is the contract as
 * it actually stands, not as a document describes it.
 */
export interface DeclaredEvent {
  readonly exportName: string;
  readonly type: string;
  readonly keys: ReadonlySet<string>;
}

const DEFINE_EVENT = /export const ([A-Za-z0-9_]+) = defineEvent\(\{/g;

export function declaredEvents(): Map<string, DeclaredEvent> {
  const out = new Map<string, DeclaredEvent>();
  for (const m of MODULES) {
    const file = join(REPO_ROOT, `packages/contracts/src/${m.schema}/events.ts`);
    let src: string;
    try {
      src = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    for (const hit of src.matchAll(DEFINE_EVENT)) {
      const exportName = hit[1] as string;
      const body = balanced(src, (hit.index ?? 0) + hit[0].length - 1, '{', '}');
      if (body === null) continue;
      const type = /type:\s*'([^']+)'/.exec(body)?.[1] ?? '';
      const payloadAt = body.indexOf('payload: z.object(');
      if (payloadAt < 0) continue;
      const obj = balanced(body, body.indexOf('{', payloadAt), '{', '}');
      if (obj === null) continue;
      out.set(exportName, { exportName, type, keys: new Set(topLevelKeys(obj)) });
    }
  }
  return out;
}

/** The substring from `open` to its matching close, inclusive of neither. `from` must index the opener. */
function balanced(src: string, from: number, open: string, close: string): string | null {
  if (src[from] !== open) return null;
  let depth = 0;
  for (let i = from; i < src.length; i++) {
    const ch = src[i];
    if (ch === open) depth += 1;
    else if (ch === close) {
      depth -= 1;
      if (depth === 0) return src.slice(from + 1, i);
    }
  }
  return null;
}

/**
 * Keys of an object literal's own level, plus the keys of any object inside a spread at that level — because
 * `...(cond ? { k: v } : {})` is how every optional payload field in this codebase is written, and those keys
 * ARE emitted. Strings and comments are skipped so a colon inside either is never read as a key.
 *
 * Exported for its own unit tests: this is the one piece of check 14 that can be quietly wrong in both directions
 * — missing a conditionally spread key leaves a real undeclared field invisible, and collecting a nested object's
 * member invents a field no event sends. Both happened while it was being written.
 */
export function topLevelKeys(body: string, resolve?: (name: string) => readonly string[] | null): string[] {
  const keys: string[] = [];
  let depth = 0;
  let i = 0;
  // A spread's own object sits two levels in: `...` then `(` then `{`. Its keys ARE emitted, so they count;
  // anything deeper is a NESTED object's key and is not a payload key of its own. Without that bound the scan
  // reported `amount_minor` and `currency` out of a money object as if the event emitted them.
  let spreadAt: number | null = null;
  // The last SIGNIFICANT character — the last one that was not whitespace and not inside a comment. A key may only
  // follow an opener or a comma; `met ? ok : no` would otherwise make `ok` a key. Carried forward as the scan goes
  // rather than looked for backwards, because a look-behind over raw text reads the tail of a `// comment` as an
  // expression and so loses the first key after any commented line.
  let prev: string | null = null;
  while (i < body.length) {
    const ch = body[i] as string;
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '/' && body[i + 1] === '/') {
      const nl = body.indexOf('\n', i);
      if (nl < 0) break;
      i = nl + 1;
      continue;
    }
    if (ch === '/' && body[i + 1] === '*') {
      const end = body.indexOf('*/', i);
      i = end < 0 ? body.length : end + 2;
      continue;
    }
    const atKeyPosition = prev === null || prev === '{' || prev === ',' || prev === '(';
    const collectable = depth === 0 || (spreadAt !== null && depth === spreadAt + 2);
    if (collectable && atKeyPosition) {
      // Tried BEFORE the string branch: a quoted key (`'old-rate': x`) is a string, and skipping it as one is how
      // the scan lost every key that is not a bare identifier.
      const rest = body.slice(i);
      const m = /^([A-Za-z_$][\w$]*)\s*:/.exec(rest) ?? /^'([^']+)'\s*:/.exec(rest) ?? /^"([^"]+)"\s*:/.exec(rest);
      if (m) {
        keys.push(m[1] as string);
        i += m[0].length;
        prev = 'v';
        continue;
      }
      // A SHORTHAND property — `{ …, status }` — is a key with no colon to find it by, and `profile`'s background
      // check helper writes `status` exactly that way. Only at a key position, so the `ok` of `x ? ok : no` and
      // any other bare identifier in a value is never taken for one.
      const short = /^([A-Za-z_$][\w$]*)\s*(?=[,}]|$)/.exec(rest);
      if (short) {
        keys.push(short[1] as string);
        i += short[0].length;
        prev = 'v';
        continue;
      }
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      i = skipString(body, i);
      prev = 'v';
      continue;
    }
    if (ch === '{' || ch === '(' || ch === '[') {
      depth += 1;
      i += 1;
      prev = ch;
      continue;
    }
    if (ch === '}' || ch === ')' || ch === ']') {
      depth -= 1;
      if (spreadAt !== null && depth <= spreadAt) spreadAt = null;
      i += 1;
      prev = 'v';
      continue;
    }
    if (body.startsWith('...', i)) {
      spreadAt = depth;
      i += 3;
      prev = '.';
      // `{ ...base, rework_round }` — the spread of a NAMED object. Its keys are emitted just as surely as the
      // literal ones, and with no resolver they were simply invisible: `work.brief.resubmitted` spreads the whole
      // shared submission payload that way, so every key of it went unchecked against the descriptor.
      if (collectable && resolve) {
        const named = /^([A-Za-z_$][\w$]*)\s*(?=[,}]|$)/.exec(body.slice(i));
        if (named) {
          const resolved = resolve(named[1] as string);
          if (resolved) keys.push(...resolved);
        }
      }
      continue;
    }
    prev = ch;
    i += 1;
  }
  return keys;
}

function skipString(src: string, from: number): number {
  const quote = src[from];
  for (let i = from + 1; i < src.length; i++) {
    if (src[i] === '\\') {
      i += 1;
      continue;
    }
    if (src[i] === quote) return i + 1;
  }
  return src.length;
}

/** One `ctx.emit(Descriptor, { … })` call: what it sends, and where. */
export interface EmitSite {
  readonly module: string;
  readonly file: string;
  readonly line: number;
  readonly exportName: string;
  readonly keys: ReadonlySet<string>;
}

/** An emit whose payload is not an object literal, so no static read can say what it sends. Reported, not skipped. */
export interface UnreadableEmit {
  readonly module: string;
  readonly file: string;
  readonly line: number;
  readonly exportName: string;
  readonly expression: string;
}

const EMIT_CALL = /\bemit\(\s*([A-Z][A-Za-z0-9_]*)\s*,/g;

/** The first index at or after `from` that is neither whitespace nor inside a comment. */
function skipTrivia(src: string, from: number): number {
  let i = from;
  while (i < src.length) {
    const ch = src[i] as string;
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '/' && src[i + 1] === '/') {
      const nl = src.indexOf('\n', i);
      if (nl < 0) return src.length;
      i = nl + 1;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i);
      if (end < 0) return src.length;
      i = end + 2;
      continue;
    }
    return i;
  }
  return i;
}

/**
 * The object literal a name is bound to in the SAME file, or null. Three forms, which is every form the emitters
 * use: `const base = { … }`, `const ref = (…) => ({ … })` and `function ref(…) { … return { … } }`.
 *
 * Deliberately file-local and deliberately shallow: a payload composed across files or built in a branch stays
 * unreadable and is REPORTED as such, which is the honest answer. Resolving these three turns seven of the eight
 * events that reported "payload not an object literal" — six of them `profile`'s background checks, whose payload
 * is one shared arrow — into payloads the check can actually read.
 */
function localObjectLiteral(src: string, name: string, before?: number): string | null {
  // The NEAREST binding above the use, not the first in the file: `base` is a local inside a handler and a file may
  // hold several handlers. Falls back to the first when the name is bound only below (a hoisted function).
  const decl = lastBefore(new RegExp(`\\b(?:const|let|var)\\s+${name}\\b[^=;{]*=\\s*`, 'g'), src, before);
  if (decl !== null) {
    const at = (decl.index ?? 0) + decl[0].length;
    if (src[skipTrivia(src, at)] === '{') return balanced(src, skipTrivia(src, at), '{', '}');
    // An arrow: concise body `=> ({ … })`, or a block body whose first `return` is the literal.
    const arrow = src.indexOf('=>', at);
    if (arrow >= 0) return objectAtArrow(src, arrow + 2);
  }
  const fn = lastBefore(new RegExp(`\\bfunction\\s+${name}\\s*\\(`, 'g'), src, before);
  if (fn !== null) {
    const ret = src.indexOf('return', (fn.index ?? 0) + fn[0].length);
    if (ret >= 0) {
      const o = skipTrivia(src, ret + 'return'.length);
      if (src[o] === '{') return balanced(src, o, '{', '}');
    }
  }
  return null;
}

/** The last match starting before `before`, or the first match when there is none (and when `before` is absent). */
function lastBefore(re: RegExp, src: string, before?: number): RegExpExecArray | null {
  let chosen: RegExpExecArray | null = null;
  let first: RegExpExecArray | null = null;
  for (const m of src.matchAll(re) as unknown as Iterable<RegExpExecArray>) {
    if (first === null) first = m;
    if (before === undefined || (m.index ?? 0) < before) chosen = m;
  }
  return chosen ?? first;
}

function objectAtArrow(src: string, from: number): string | null {
  let i = skipTrivia(src, from);
  if (src[i] === '(') i = skipTrivia(src, i + 1);
  if (src[i] === '{') {
    const body = balanced(src, i, '{', '}');
    if (body === null) return null;
    // A concise body's `{` IS the object. A block body's is not, and its literal follows the first `return`.
    const ret = /\breturn\b/.exec(body);
    if (ret === null) return body;
    const o = skipTrivia(body, (ret.index ?? 0) + 'return'.length);
    return body[o] === '{' ? balanced(body, o, '{', '}') : null;
  }
  return null;
}

export function emitSites(): { readonly sites: EmitSite[]; readonly unreadable: UnreadableEmit[] } {
  const sites: EmitSite[] = [];
  const unreadable: UnreadableEmit[] = [];
  for (const m of MODULES) {
    for (const file of sourceFiles(join(REPO_ROOT, `modules/${m.schema}/src`))) {
      const src = readFileSync(file, 'utf8');
      const rel = file.startsWith(REPO_ROOT) ? file.slice(REPO_ROOT.length).replace(/^[/\\]/, '') : file;
      const resolverAt =
        (before: number) =>
        (name: string): readonly string[] | null => {
          const obj = localObjectLiteral(src, name, before);
          return obj === null ? null : topLevelKeys(obj);
        };
      for (const hit of src.matchAll(EMIT_CALL)) {
        // A comment can sit between the descriptor and the payload — `staffing`'s waitlist emit explains its date
        // handling right there — so trivia is skipped before asking whether the payload is a literal at all.
        const at = skipTrivia(src, (hit.index ?? 0) + hit[0].length);
        const line = src.slice(0, at).split('\n').length;
        const exportName = hit[1] as string;
        if (src[at] === '{') {
          const obj = balanced(src, at, '{', '}');
          if (obj === null) continue;
          sites.push({ module: m.schema, file: rel, line, exportName, keys: new Set(topLevelKeys(obj, resolverAt(at))) });
          continue;
        }
        // Not a literal: a name bound to one in this file (`base`), or a local helper that returns one (`ref(…)`).
        const named = /^([A-Za-z_$][\w$]*)/.exec(src.slice(at));
        const obj = named === null ? null : localObjectLiteral(src, named[1] as string, at);
        if (obj !== null) {
          sites.push({ module: m.schema, file: rel, line, exportName, keys: new Set(topLevelKeys(obj, resolverAt(at))) });
          continue;
        }
        unreadable.push({ module: m.schema, file: rel, line, exportName, expression: src.slice(at, at + 60).split('\n')[0] ?? '' });
      }
    }
  }
  return { sites, unreadable };
}

/**
 * The backlog this check was introduced against: `<module>|<export>|<key>` emitted and not declared when the
 * check landed. WARNINGS so the check can exist today; anything new is an error.
 *
 * Each needs its owner's §5.3 payload cell corrected and `pnpm --filter @pantheons/arch generate` re-run — never
 * a hand edit to a generated file, and never a key removed from the emitter to make the check pass: the emitter
 * is the truth, the cell is the thing that is wrong. A field the emitter spreads conditionally
 * (`...(x ? { k } : {})`) is written in the cell with a parenthetical containing "null" and "when", which is what
 * makes the generated field `.nullable().optional()` (`tooling/arch/src/generate/registry.ts`).
 */
export const KNOWN_UNDECLARED_EMITTED_KEYS: readonly string[] = [
  // Seven of the eighteen this check found on its first run are already gone, fixed in the same commit, because
  // their §5.3 cells said the payload in PROSE the generator cannot read — `old/new rate`, `old/new
  // planned_end_on`, `scopes summary` — so the fields were simply absent from the contract:
  //   staffing.placement.rate_raised  old_rate, new_rate      (cell said "old/new rate")
  //   staffing.placement.extended     old_planned_end_on, new_planned_end_on
  //   quality.agreement.computed      scope_kind, delivery_batch_id, snapshot_count
  // That `staffing.placement.rate_raised` one explains a finding on the OTHER side of the contract:
  // `modules/work/src/subscribers.ts` reads `rate` from it and finds nothing, which is on check 11's list, and
  // the producer has always sent `old_rate`/`new_rate` instead. The two halves were the same defect seen twice.
  //
  // Two more were found and fixed when the scanner learned to read shorthand properties, named spreads and a
  // payload bound to a local name — each of which had been hiding keys from it rather than reporting them:
  //   pay.pay_run.approved      totals       (a shorthand property; cell said "totals per currency" in prose)
  //   work.brief.resubmitted    pay_subject  (spread in via `...base`, which the scan could not see into)
  //
  // The eleven below are the same shape and are warnings so this check can exist today; anything NEW is an
  // error. Each needs its owner's §5.3 payload cell corrected and `pnpm --filter @pantheons/arch generate`
  // re-run. Two are emitted conditionally and so need the "(null when …)" parenthetical that makes the field
  // `.nullable().optional()`; the rest are sent on every path of their single emit site.
  'comms|comms.message.bounced|priority_class',
  'comms|comms.message.failed|subject_id',
  'comms|comms.message.failed|subject_type',
  'comms|comms.send_budget.threshold_reached|period_start',
  'ledger|ledger.metric_computation.completed|computations',
  // Conditional: one of the two emit sites sends it.
  'pay|pay.reconciliation.exception_raised|practitioner_id',
  // Conditional: one of the three emit sites sends it.
  'standing|standing.account_review.decided|release_hold_ids',
  'work|work.work_session.closed|estimate_max_seconds',
  'work|work.work_session.closed|estimate_min_seconds',
  'work|work.work_session.closed|purpose',
  'work|work.work_session.closed|rate',
];
