/**
 * Event payload reads as data, for check 11: which keys each module's subscribers read out of an upstream event's
 * payload, against the keys the owner's generated descriptor declares.
 *
 * `packages/contracts/src/<owner>/events.ts` is generated from 31 §3 and the producer's §5.3 table, and every
 * payload object ends in `.passthrough()` because those tables list key fields only (31 §2.1 "shortened"). That
 * keeps a consumer working when a producer adds a field, and it is also what turns a misspelled or renamed key from
 * a validation failure into a silent `undefined`: `p['fraud_finding_id']` on `standing.appeal.decided` (the contract
 * field is `fraud_finding_dr_id`) left pay's forfeiture branch permanently unreachable, with nothing in the audit
 * trail to say it had been skipped. Most subscribers also widen the envelope to `Record<string, unknown>` before
 * indexing it, so `tsc` sees nothing either. This module reads both sides out of the repository so the module-graph
 * check fails first.
 *
 * It parses `modules/<m>/src/subscribers.ts` with the TypeScript parser rather than matching text, because the reads
 * take a dozen shapes (`e.payload.foo`, `p['foo']`, destructuring, a payload handed to a local helper). Every shape
 * it cannot follow is reported as an `OpaquePayloadRead` rather than passed over, so the check can say what it does
 * not cover instead of implying it covers everything.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import type { AnyEventDescriptor } from '@pantheons/kernel';
import { eventsBySchema } from '@pantheons/contracts';
import { z } from 'zod';
import { MODULES, REPO_ROOT } from '../docs.js';

/** One payload key path a subscriber reads, e.g. `['subject', 'type']`. */
export interface PayloadRead {
  /** The consuming module's schema. */
  readonly module: string;
  /** Repository-relative file. */
  readonly file: string;
  readonly line: number;
  /** The owner's event type, e.g. `standing.appeal.decided`. */
  readonly eventType: string;
  readonly path: readonly string[];
}

/** A read the parser can see happening but cannot name a key for. */
export interface OpaquePayloadRead {
  readonly module: string;
  readonly file: string;
  readonly line: number;
  /** The event type when known, else `''` (a shared helper reached from several subscriptions). */
  readonly eventType: string;
  readonly reason: string;
}

export interface PayloadReadScan {
  readonly reads: readonly PayloadRead[];
  readonly opaque: readonly OpaquePayloadRead[];
  /** `<event type>` → the payload field tree the owner's descriptor declares. */
  readonly declared: ReadonlyMap<string, PayloadShape>;
}

/** A payload object's fields: the key, whether it may be null/absent, and the nested object when it is one. */
export interface PayloadField {
  readonly nullable: boolean;
  readonly optional: boolean;
  /** The object shape underneath, when the field is an object (or an array of them); null when it is a scalar. */
  readonly nested: PayloadShape | null;
  /** True when the field is an array, so a `.map`/`.length` on it is a JavaScript member, not a payload key. */
  readonly isArray: boolean;
  /** True when the document gives the field no shape (`z.unknown()`), so nothing below it can be checked. */
  readonly unknownShape: boolean;
}
export type PayloadShape = ReadonlyMap<string, PayloadField>;

// ---- The declared side: the generated descriptors ----------------------------------------------------------------

type ZodAny = z.ZodType & { def?: { type?: string; shape?: Record<string, unknown>; innerType?: unknown; element?: unknown } };

/** Unwrap optional/nullable/default/readonly/lazy wrappers down to the object or array underneath. */
function unwrap(schema: unknown): { inner: ZodAny; nullable: boolean; optional: boolean } {
  let inner = schema as ZodAny;
  let nullable = false;
  let optional = false;
  for (let i = 0; i < 20; i += 1) {
    const type = inner?.def?.type;
    if (type === 'nullable') nullable = true;
    else if (type === 'optional') optional = true;
    else if (type !== 'default' && type !== 'readonly' && type !== 'nonoptional' && type !== 'prefault' && type !== 'catch') break;
    const next = inner?.def?.innerType;
    if (next === undefined) break;
    inner = next as ZodAny;
  }
  return { inner, nullable, optional };
}

function isArrayOf(schema: unknown): boolean {
  return unwrap(schema).inner?.def?.type === 'array';
}

function isUnknown(schema: unknown): boolean {
  const type = unwrap(schema).inner?.def?.type;
  return type === 'unknown' || type === 'any';
}

function shapeOf(schema: unknown): PayloadShape | null {
  const { inner } = unwrap(schema);
  const type = inner?.def?.type;
  // An array of objects: `remedies[{…}]` is read as `remedies[0].remedy_id`, so expose the element's shape.
  if (type === 'array') return shapeOf(inner.def?.element);
  if (type !== 'object' && type !== 'interface') return null;
  const raw = inner.def?.shape;
  if (raw === undefined) return null;
  const out = new Map<string, PayloadField>();
  for (const [key, value] of Object.entries(raw)) {
    const { nullable, optional } = unwrap(value);
    out.set(key, { nullable, optional, nested: shapeOf(value), isArray: isArrayOf(value), unknownShape: isUnknown(value) });
  }
  return out;
}

/** `<event type>` → its payload field tree, for every descriptor in the registry. */
export function declaredPayloads(): Map<string, PayloadShape> {
  const out = new Map<string, PayloadShape>();
  for (const list of Object.values(eventsBySchema)) {
    for (const e of list as readonly AnyEventDescriptor[]) out.set(e.type, shapeOf(e.payload) ?? new Map());
  }
  return out;
}

/**
 * `<exported descriptor name>` → event type, read straight out of the generated contracts. Names are owner-prefixed
 * (`StandingAppealDecided`), so one flat map is unambiguous.
 */
export function descriptorExportNames(): Map<string, string> {
  const out = new Map<string, string>();
  for (const [schema, list] of Object.entries(eventsBySchema)) {
    const source = readFileSync(join(REPO_ROOT, `packages/contracts/src/${schema}/events.ts`), 'utf8');
    const byType = new Map((list as readonly AnyEventDescriptor[]).map((e) => [e.type, e]));
    for (const hit of source.matchAll(/export const ([A-Za-z0-9_]+) = defineEvent\(\{\s*\n\s*type: '([^']+)'/g)) {
      const [, name, type] = hit as unknown as [string, string, string];
      if (byType.has(type)) out.set(name, type);
    }
  }
  return out;
}

// ---- The reading side: the subscriber sources --------------------------------------------------------------------

/** What a local binding holds, once it has been traced back to an event envelope. */
type Root = 'event' | 'payload';

/** Names a parameter or variable may carry for the event envelope / its payload, when nothing else types it. */
const EVENT_NAMES = /^(e|ev|evt|event)$/;
const PAYLOAD_NAMES = /^(p|payload|pl)$/;

interface HelperFacts {
  /** Key paths read from a payload or event parameter of this helper. */
  readonly reads: { line: number; path: string[] }[];
  readonly opaque: { line: number; reason: string }[];
  /** Other local helpers this one hands a payload/event to. */
  readonly calls: Set<string>;
  /** True when at least one parameter was recognised as an envelope or payload. */
  readonly takesPayload: boolean;
}

interface FileScan {
  /** Descriptor sites: the event type, and the helper names / inline functions whose reads belong to it. */
  readonly sites: { eventType: string; line: number; helpers: Set<string>; inline: string[] }[];
  readonly helpers: Map<string, HelperFacts>;
}

const isFunctionLike = (n: ts.Node): n is ts.ArrowFunction | ts.FunctionExpression | ts.FunctionDeclaration =>
  ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isFunctionDeclaration(n);

/** `e.payload`, or a parenthesised/asserted form of it. */
function stripWrappers(node: ts.Expression): ts.Expression {
  let n: ts.Expression = node;
  for (let i = 0; i < 10; i += 1) {
    if (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n) || ts.isSatisfiesExpression(n) || ts.isTypeAssertionExpression(n)) n = n.expression;
    // `(event.payload ?? {}) as Record<string, unknown>`
    else if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) n = n.left;
    else break;
  }
  return n;
}

/** The literal key of a `.foo` / `['foo']` access, or null when it is computed. */
function accessKey(node: ts.PropertyAccessExpression | ts.ElementAccessExpression): string | null {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  const arg = node.argumentExpression;
  if (ts.isStringLiteralLike(arg)) return arg.text;
  if (ts.isNumericLiteral(arg)) return '[]'; // an array index; the element shape is exposed under the field itself
  return null;
}

function scanFile(module: string, file: string, source: ts.SourceFile, descriptorTypeOf: (e: ts.Expression) => string | null): FileScan {
  const helpers = new Map<string, HelperFacts>();
  const sites: FileScan['sites'] = [];
  const lineOf = (n: ts.Node): number => source.getLineAndCharacterOfPosition(n.getStart(source)).line + 1;

  /** Analyse one function body for reads rooted at its payload/event parameters, and at any bindings derived from them. */
  function analyse(fn: ts.SignatureDeclaration & { body?: ts.ConciseBody }, name: string): HelperFacts {
    const facts: HelperFacts = { reads: [], opaque: [], calls: new Set(), takesPayload: false };
    const roots = new Map<string, Root>();
    let takesPayload = false;
    /** Register an envelope/payload parameter, by its type annotation when it has one and by name otherwise. */
    const registerParams = (params: readonly ts.ParameterDeclaration[]): void => {
      for (const param of params) {
        const typeText = param.type ? param.type.getText(source) : '';
        if (!ts.isIdentifier(param.name)) continue;
        const pname = param.name.text;
        if (/DomainEvent/.test(typeText) || (typeText === '' && EVENT_NAMES.test(pname))) {
          roots.set(pname, 'event');
          takesPayload = true;
        } else if (/Record<string,\s*unknown>/.test(typeText) || /^P$/.test(typeText) || (typeText === '' && PAYLOAD_NAMES.test(pname))) {
          roots.set(pname, 'payload');
          takesPayload = true;
        }
      }
    };
    registerParams(fn.parameters);
    if (fn.body === undefined) return { ...facts, takesPayload };

    /** Is this expression the event envelope, a payload object, or neither? */
    const classify = (expr: ts.Expression): Root | null => {
      const n = stripWrappers(expr);
      if (ts.isIdentifier(n)) return roots.get(n.text) ?? null;
      // `payload(e)` / `payloadOf(event)` — a local accessor that returns `e.payload`.
      if (ts.isCallExpression(n) && n.arguments.length >= 1 && ts.isIdentifier(n.expression) && /^payload/i.test(n.expression.text)) {
        const arg = n.arguments[0];
        return arg !== undefined && ts.isExpression(arg) && classify(arg) === 'event' ? 'payload' : null;
      }
      // `e.payload`
      if (ts.isPropertyAccessExpression(n) && n.name.text === 'payload') return classify(n.expression) === 'event' ? 'payload' : null;
      return null;
    };

    /** Walk out from a payload expression through chained accesses, recording the key path. */
    const record = (start: ts.Node, prefix: readonly string[]): void => {
      let node: ts.Node = start;
      const path = [...prefix];
      for (;;) {
        const parent: ts.Node | undefined = node.parent;
        if (parent === undefined) break;
        if (ts.isParenthesizedExpression(parent) || ts.isAsExpression(parent) || ts.isNonNullExpression(parent) || ts.isSatisfiesExpression(parent)) {
          node = parent;
          continue;
        }
        if ((ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) && parent.expression === node) {
          const key = accessKey(parent);
          if (key === null) {
            facts.opaque.push({ line: lineOf(parent), reason: `computed key on ${['payload', ...path].join('.')} (the key is not a literal)` });
            return;
          }
          path.push(key);
          node = parent;
          continue;
        }
        break;
      }
      if (path.length > 0) facts.reads.push({ line: lineOf(start), path });
      else if (ts.isCallExpression(node.parent ?? start) === false) {
        // The whole payload object escapes without a key being named (spread, Object.keys, JSON.stringify…).
        const p = node.parent;
        if (p !== undefined && (ts.isSpreadAssignment(p) || ts.isSpreadElement(p))) facts.opaque.push({ line: lineOf(p), reason: 'the whole payload is spread; no key is named' });
      }
    };

    const visit = (node: ts.Node): void => {
      // `const p = payload(e)` / `const p = e.payload as X` / `const { a, b } = e.payload`
      if (ts.isVariableDeclaration(node) && node.initializer !== undefined) {
        const kind = classify(node.initializer);
        if (kind === 'payload') {
          if (ts.isIdentifier(node.name)) roots.set(node.name.text, 'payload');
          else if (ts.isObjectBindingPattern(node.name)) {
            for (const el of node.name.elements) {
              if (el.dotDotDotToken !== undefined) {
                facts.opaque.push({ line: lineOf(el), reason: 'rest element in a payload destructuring; no key is named' });
                continue;
              }
              const key = el.propertyName ?? el.name;
              if (ts.isIdentifier(key) || ts.isStringLiteral(key)) facts.reads.push({ line: lineOf(el), path: [key.text] });
              else facts.opaque.push({ line: lineOf(el), reason: 'computed key in a payload destructuring' });
            }
          }
        } else if (kind === 'event' && ts.isIdentifier(node.name)) roots.set(node.name.text, 'event');
        else if (kind === 'event' && ts.isObjectBindingPattern(node.name)) {
          for (const el of node.name.elements) {
            const key = el.propertyName ?? el.name;
            if ((ts.isIdentifier(key) || ts.isStringLiteral(key)) && key.text === 'payload' && ts.isIdentifier(el.name)) roots.set(el.name.text, 'payload');
          }
        }
        // A binding taken from a payload key keeps its path, so `subj['type']` is `subject.type`.
        const init = stripWrappers(node.initializer);
        if ((ts.isPropertyAccessExpression(init) || ts.isElementAccessExpression(init)) && ts.isIdentifier(node.name)) {
          const chain = pathOf(init);
          if (chain !== null) nestedRoots.set(node.name.text, chain);
        }
      }
      // A payload or envelope handed to another function.
      if (ts.isCallExpression(node)) {
        const callee = ts.isIdentifier(node.expression) ? node.expression.text : null;
        for (const arg of node.arguments) {
          const kind = classify(arg);
          if (kind === null) continue;
          if (callee !== null && !/^payload/i.test(callee)) facts.calls.add(callee);
          else if (callee === null) facts.opaque.push({ line: lineOf(node), reason: 'a payload is passed to a call this scan cannot name' });
        }
      }
      // Reads.
      if (ts.isIdentifier(node) && !(node.parent !== undefined && ts.isPropertyAccessExpression(node.parent) && node.parent.name === node)) {
        const kind = roots.get(node.text);
        if (kind === 'payload') record(node, []);
        const nested = nestedRoots.get(node.text);
        if (nested !== undefined) record(node, nested);
      }
      if (ts.isPropertyAccessExpression(node) && node.name.text === 'payload' && classify(node.expression) === 'event') record(node, []);
      // `payload(e)['key']` — the accessor call is itself the payload object.
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && /^payload/i.test(node.expression.text) && classify(node) === 'payload') record(node, []);
      // A nested function (a factory's returned handler, a `.map` callback, a plan builder) sees the enclosing
      // roots, so the walk continues in the same scope; its own envelope/payload parameters are added to them.
      if (isFunctionLike(node) && node !== fn) registerParams(node.parameters);
      ts.forEachChild(node, visit);
    };

    /** The payload key path an access chain names, when its base is a payload root. */
    const nestedRoots = new Map<string, string[]>();
    function pathOf(node: ts.Expression): string[] | null {
      const parts: string[] = [];
      let n: ts.Expression = stripWrappers(node);
      for (let i = 0; i < 12; i += 1) {
        if (ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n)) {
          const key = accessKey(n);
          if (key === null) return null;
          parts.unshift(key);
          n = stripWrappers(n.expression);
          continue;
        }
        break;
      }
      if (parts.length === 0) return null;
      return classify(n) === 'payload' ? parts : null;
    }

    // `visit`, not `forEachChild`: a factory's body *is* a function (`(a, b) => async (env, e) => …`), and its
    // parameters have to be registered before the walk descends into it.
    visit(fn.body);
    return { ...facts, takesPayload: takesPayload || facts.reads.length > 0 };
  }

  let anon = 0;
  /** Register a function expression under a synthetic name and return it. */
  const registerInline = (fn: ts.SignatureDeclaration & { body?: ts.ConciseBody }): string => {
    const name = `<inline@${lineOf(fn)}#${(anon += 1)}>`;
    helpers.set(name, analyse(fn, name));
    return name;
  };

  // Named local functions and `const f = (…) => …`, so a descriptor site can pick up the helper it calls.
  const topLevel = (node: ts.Node): void => {
    if (ts.isFunctionDeclaration(node) && node.name !== undefined) helpers.set(node.name.text, analyse(node, node.name.text));
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer !== undefined) {
      const init = node.initializer;
      if (isFunctionLike(init)) helpers.set(node.name.text, analyse(init, node.name.text));
    }
    ts.forEachChild(node, topLevel);
  };
  topLevel(source);

  // Descriptor sites: any call whose first argument is an event descriptor.
  const findSites = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.arguments.length > 0) {
      const first = node.arguments[0];
      const eventType = first !== undefined ? descriptorTypeOf(first) : null;
      if (eventType !== null) {
        const site = { eventType, line: lineOf(node), helpers: new Set<string>(), inline: [] as string[] };
        if (ts.isIdentifier(node.expression)) site.helpers.add(node.expression.text);
        for (const arg of node.arguments.slice(1)) {
          const a = stripWrappers(arg);
          if (isFunctionLike(a)) site.inline.push(registerInline(a));
          else if (ts.isCallExpression(a) && ts.isIdentifier(a.expression)) site.helpers.add(a.expression.text);
          else if (ts.isIdentifier(a)) site.helpers.add(a.text);
        }
        sites.push(site);
      }
    }
    ts.forEachChild(node, findSites);
  };
  findSites(source);
  void module;
  void file;
  return { sites, helpers };
}

/**
 * Every payload key every module's `src/subscribers.ts` reads, with the event it reads it from.
 *
 * A subscription is any call whose first argument is an event descriptor imported from `@pantheons/contracts`; the
 * reads attributed to it are those of the inline handler(s) at that call site, of the local wrapper the site calls
 * (`on`, `apply`, `refresh`, a `fixedUnit(…)` factory), and transitively of any local helper one of those hands the
 * payload or the envelope to. A helper shared by several subscriptions has its keys required of every event that
 * reaches it, which is the behaviour the handler itself has.
 */
export function scanPayloadReads(): PayloadReadScan {
  const declared = declaredPayloads();
  const exportNames = descriptorExportNames();
  const reads: PayloadRead[] = [];
  const opaque: OpaquePayloadRead[] = [];

  for (const m of MODULES) {
    const rel = `modules/${m.schema}/src/subscribers.ts`;
    const abs = join(REPO_ROOT, rel);
    let text: string;
    try {
      text = readFileSync(abs, 'utf8');
    } catch {
      continue;
    }
    const source = ts.createSourceFile(abs, text, ts.ScriptTarget.ES2022, true);

    // Which local names and namespaces hold contract descriptors.
    const named = new Map<string, string>(); // local name → event type
    const namespaces = new Set<string>();
    const importWalk = (node: ts.Node): void => {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text.startsWith('@pantheons/contracts')) {
        const clause = node.importClause;
        if (clause?.namedBindings !== undefined) {
          if (ts.isNamespaceImport(clause.namedBindings)) namespaces.add(clause.namedBindings.name.text);
          else for (const el of clause.namedBindings.elements) {
            const type = exportNames.get((el.propertyName ?? el.name).text);
            if (type !== undefined) named.set(el.name.text, type);
          }
        }
      }
      ts.forEachChild(node, importWalk);
    };
    importWalk(source);

    const descriptorTypeOf = (expr: ts.Expression): string | null => {
      const n = stripWrappers(expr);
      if (ts.isIdentifier(n)) return named.get(n.text) ?? null;
      if (ts.isPropertyAccessExpression(n) && ts.isIdentifier(n.expression) && namespaces.has(n.expression.text)) return exportNames.get(n.name.text) ?? null;
      // `subscribe<typeof X, …>(X, …)` passes the identifier, already covered.
      return null;
    };

    const scan = scanFile(m.schema, rel, source, descriptorTypeOf);
    for (const site of scan.sites) {
      const seen = new Set<string>();
      const queue = [...site.helpers, ...site.inline];
      while (queue.length > 0) {
        const name = queue.shift() as string;
        if (seen.has(name)) continue;
        seen.add(name);
        const facts = scan.helpers.get(name);
        if (facts === undefined) continue;
        for (const r of facts.reads) reads.push({ module: m.schema, file: rel, line: r.line, eventType: site.eventType, path: r.path });
        for (const o of facts.opaque) opaque.push({ module: m.schema, file: rel, line: o.line, eventType: site.eventType, reason: o.reason });
        for (const c of facts.calls) queue.push(c);
      }
    }
  }
  // De-duplicate: a helper reached from several sites repeats its reads once per event, which is intended, but the
  // same (event, key, line) triple can also be reached twice through two wrappers.
  const key = (r: PayloadRead): string => `${r.module}|${r.file}|${r.line}|${r.eventType}|${r.path.join('.')}`;
  const uniqueReads = [...new Map(reads.map((r) => [key(r), r])).values()];
  const okey = (o: OpaquePayloadRead): string => `${o.module}|${o.file}|${o.line}|${o.eventType}|${o.reason}`;
  const uniqueOpaque = [...new Map(opaque.map((o) => [okey(o), o])).values()];
  return { reads: uniqueReads, opaque: uniqueOpaque, declared };
}
