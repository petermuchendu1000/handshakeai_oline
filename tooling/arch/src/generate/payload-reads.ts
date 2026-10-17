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
import type { z } from 'zod';
import { MODULES, REPO_ROOT } from '../docs.js';

/**
 * How the read treats an absent or null value.
 *   `narrowed` the value goes through a local helper whose body tests `typeof` or `null` (`id`, `str`, `int`, …)
 *   `tested`   the read is itself a condition, or an operand of `??` / `||` / `&&` / `typeof` / `===`
 *   `raw`      neither: null or undefined travels on into whatever the handler does next
 * A `raw` read of a nullable field is the shape of the three `iam.account_deletion.completed.practitioner_id`
 * defects: `String(event.payload.practitioner_id)` became the string `"null"`, which `toUuid` threw on and
 * `z.uuid()` rejected through ten retries. `String`, `Number`, `BigInt` and `toUuid` coerce; they do not narrow.
 */
export type ReadGuard = 'narrowed' | 'tested' | 'raw';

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
  readonly guard: ReadGuard;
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
  if (type !== 'object') return null;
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
  readonly reads: { line: number; path: string[]; guard: ReadGuard }[];
  readonly opaque: { line: number; reason: string }[];
  /**
   * A read whose key is one of this helper's own parameters — `payload(e)[sourceKey]` in a factory such as pay's
   * `fixedUnit(sourceType, paySubject, sourceKey)`. The key is a string literal at the call site, so it resolves
   * there rather than being written off as unreadable.
   */
  readonly computed: { line: number; prefix: string[]; param: string; guard: ReadGuard }[];
  /** Other local helpers this one hands a payload/event to. */
  readonly calls: Set<string>;
  /** Positional string literals this helper passes to another local helper, for the same resolution. */
  readonly callArgs: { callee: string; literals: [number, string][] }[];
  /** True when at least one parameter was recognised as an envelope or payload. */
  readonly takesPayload: boolean;
}

interface FileScan {
  /** Descriptor sites: the event type, and the helpers / inline functions whose reads belong to it. */
  readonly sites: { eventType: string; line: number; entries: { name: string; literals: [number, string][] }[] }[];
  readonly helpers: Map<string, HelperFacts>;
  /** Parameter names, in order, of each local helper, so a positional literal resolves to a parameter. */
  readonly params: Map<string, string[]>;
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

/** The positional string-literal arguments of a call, so a factory's key parameter resolves at its call site. */
function literalArgs(call: ts.CallExpression): [number, string][] {
  const out: [number, string][] = [];
  call.arguments.forEach((a, i) => {
    const n = stripWrappers(a);
    if (ts.isStringLiteralLike(n)) out.push([i, n.text]);
  });
  return out;
}

function scanFile(module: string, file: string, source: ts.SourceFile, descriptorTypeOf: (e: ts.Expression) => string | null): FileScan {
  const helpers = new Map<string, HelperFacts>();
  const params = new Map<string, string[]>();
  const sites: FileScan['sites'] = [];
  const lineOf = (n: ts.Node): number => source.getLineAndCharacterOfPosition(n.getStart(source)).line + 1;

  /**
   * Local one-liners that turn an `unknown` payload value into a value or null — `const id = (v: unknown) => typeof
   * v === 'string' && v.length > 0 ? toUuid(v) : null`. A read through one of these is guarded; the test is the
   * helper's own body, not its name, so a helper that only coerces (`String`, `Number`) is not counted.
   */
  const narrowing = new Set<string>();
  const candidates = new Map<string, string>();
  const collect = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer !== undefined && isFunctionLike(node.initializer)) {
      candidates.set(node.name.text, node.initializer.getText(source));
    }
    if (ts.isFunctionDeclaration(node) && node.name !== undefined) candidates.set(node.name.text, node.getText(source));
    ts.forEachChild(node, collect);
  };
  collect(source);
  // A helper narrows when it can answer null and decides that by a type test, directly or through another such
  // helper (`realId` → `id`); taken to a fixpoint so the order of declarations does not matter.
  for (let pass = 0; pass < 4; pass += 1) {
    for (const [name, text] of candidates) {
      if (narrowing.has(name) || text.length > 600 || !/\b(null|undefined)\b/.test(text)) continue;
      if (/\btypeof\b/.test(text) || /===\s*(null|undefined)/.test(text) || [...narrowing].some((n) => new RegExp(`\\b${n}\\(`).test(text))) narrowing.add(name);
    }
  }

  /** Analyse one function body for reads rooted at its payload/event parameters, and at any bindings derived from them. */
  function analyse(fn: ts.SignatureDeclaration & { body?: ts.ConciseBody }): HelperFacts {
    const facts: HelperFacts = { reads: [], opaque: [], computed: [], calls: new Set(), callArgs: [], takesPayload: false };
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
    const ownParams = new Set<string>();
    const collectOwn = (params: readonly ts.ParameterDeclaration[]): void => {
      for (const prm of params) if (ts.isIdentifier(prm.name)) ownParams.add(prm.name.text);
    };
    collectOwn(fn.parameters);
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

    /** How an absent or null value is treated at the point the read lands (see `ReadGuard`). */
    const guardOf = (read: ts.Node): ReadGuard => {
      let node: ts.Node = read;
      for (let i = 0; i < 8; i += 1) {
        const parent: ts.Node | undefined = node.parent;
        if (parent === undefined) break;
        if (ts.isParenthesizedExpression(parent) || ts.isAsExpression(parent) || ts.isNonNullExpression(parent) || ts.isSatisfiesExpression(parent)) {
          node = parent;
          continue;
        }
        if (ts.isCallExpression(parent) && parent.arguments.includes(node as ts.Expression)) {
          return ts.isIdentifier(parent.expression) && narrowing.has(parent.expression.text) ? 'narrowed' : 'raw';
        }
        if (ts.isBinaryExpression(parent)) {
          const k = parent.operatorToken.kind;
          if (k === ts.SyntaxKind.QuestionQuestionToken || k === ts.SyntaxKind.BarBarToken || k === ts.SyntaxKind.AmpersandAmpersandToken
              || k === ts.SyntaxKind.EqualsEqualsEqualsToken || k === ts.SyntaxKind.ExclamationEqualsEqualsToken
              || k === ts.SyntaxKind.EqualsEqualsToken || k === ts.SyntaxKind.ExclamationEqualsToken) return 'tested';
        }
        if (ts.isTypeOfExpression(parent) || ts.isPrefixUnaryExpression(parent)) return 'tested';
        if (ts.isConditionalExpression(parent) && parent.condition === node) return 'tested';
        if (ts.isIfStatement(parent) && parent.expression === node) return 'tested';
        // `const origin = p['origin']; if (origin === null || …) return …` — the guard is a later statement, so the
        // binding's own name is looked for in a test inside the same function. Textual, and deliberately generous:
        // this decides a warning, never an error.
        if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) {
          const name = parent.name.text;
          const body = (fn.body as ts.Node | undefined)?.getText(source) ?? '';
          const tested = new RegExp(`(typeof\\s+${name}\\b|\\b${name}\\s*(===|!==|==|!=)\\s*(null|undefined)|\\(\\s*!${name}\\b|\\|\\|\\s*!${name}\\b|&&\\s*!${name}\\b|\\b${name}\\s*(\\?\\?|\\?))`);
          return tested.test(body) ? 'tested' : 'raw';
        }
        break;
      }
      return 'raw';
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
            const arg = ts.isElementAccessExpression(parent) ? parent.argumentExpression : null;
            if (arg !== null && ts.isIdentifier(arg) && ownParams.has(arg.text)) facts.computed.push({ line: lineOf(parent), prefix: [...path], param: arg.text, guard: guardOf(parent) });
            else facts.opaque.push({ line: lineOf(parent), reason: `computed key on ${['payload', ...path].join('.')}: the key is not a literal and does not come from a parameter of this handler` });
            return;
          }
          path.push(key);
          node = parent;
          continue;
        }
        break;
      }
      if (path.length > 0) facts.reads.push({ line: lineOf(start), path, guard: guardOf(node) });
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
              if (ts.isIdentifier(key) || ts.isStringLiteral(key)) facts.reads.push({ line: lineOf(el), path: [key.text], guard: el.initializer === undefined ? 'raw' : 'tested' });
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
          if (callee !== null && !/^payload/i.test(callee)) {
            facts.calls.add(callee);
            facts.callArgs.push({ callee, literals: literalArgs(node) });
          } else if (callee === null) facts.opaque.push({ line: lineOf(node), reason: 'a payload is passed to a call this scan cannot name' });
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
      if (isFunctionLike(node) && node !== fn) {
        registerParams(node.parameters);
        collectOwn(node.parameters);
      }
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
  const paramNames = (fn: ts.SignatureDeclaration): string[] => fn.parameters.map((prm) => (ts.isIdentifier(prm.name) ? prm.name.text : ''));
  /** Register a function expression under a synthetic name and return it. */
  const registerInline = (fn: ts.SignatureDeclaration & { body?: ts.ConciseBody }): string => {
    const name = `<inline@${lineOf(fn)}#${(anon += 1)}>`;
    helpers.set(name, analyse(fn));
    params.set(name, paramNames(fn));
    return name;
  };

  // Named local functions and `const f = (…) => …`, so a descriptor site can pick up the helper it calls.
  const topLevel = (node: ts.Node): void => {
    if (ts.isFunctionDeclaration(node) && node.name !== undefined) {
      helpers.set(node.name.text, analyse(node));
      params.set(node.name.text, paramNames(node));
    }
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer !== undefined) {
      const init = node.initializer;
      if (isFunctionLike(init)) {
        helpers.set(node.name.text, analyse(init));
        // A factory's key parameter sits on the outer signature (`fixedUnit(a, b, sourceKey)`), the handler's
        // envelope on the inner one; both are needed, so the two parameter lists are concatenated.
        const inner = isFunctionLike(init.body as ts.Node) ? paramNames(init.body as unknown as ts.SignatureDeclaration) : [];
        params.set(node.name.text, [...paramNames(init), ...inner]);
      }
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
        const entries: { name: string; literals: [number, string][] }[] = [];
        if (ts.isIdentifier(node.expression)) entries.push({ name: node.expression.text, literals: literalArgs(node) });
        for (const arg of node.arguments.slice(1)) {
          const a = stripWrappers(arg);
          if (isFunctionLike(a)) entries.push({ name: registerInline(a), literals: [] });
          else if (ts.isCallExpression(a) && ts.isIdentifier(a.expression)) entries.push({ name: a.expression.text, literals: literalArgs(a) });
          else if (ts.isIdentifier(a)) entries.push({ name: a.text, literals: [] });
        }
        sites.push({ eventType, line: lineOf(node), entries });
      }
    }
    ts.forEachChild(node, findSites);
  };
  findSites(source);
  void module;
  void file;
  return { sites, helpers, params };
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
    /** A helper's positional literals as `parameter name → literal`. */
    const bind = (name: string, literals: readonly [number, string][]): Map<string, string> => {
      const names = scan.params.get(name) ?? [];
      return new Map(literals.flatMap(([i, v]) => (names[i] !== undefined && names[i] !== '' ? [[names[i] as string, v] as [string, string]] : [])));
    };
    for (const site of scan.sites) {
      const seen = new Set<string>();
      const queue = site.entries.map((x) => ({ name: x.name, bound: bind(x.name, x.literals) }));
      while (queue.length > 0) {
        const item = queue.shift() as { name: string; bound: Map<string, string> };
        const mark = `${item.name}|${[...item.bound].join(',')}`;
        if (seen.has(mark)) continue;
        seen.add(mark);
        const facts = scan.helpers.get(item.name);
        if (facts === undefined) continue;
        for (const r of facts.reads) reads.push({ module: m.schema, file: rel, line: r.line, eventType: site.eventType, path: r.path, guard: r.guard });
        for (const c of facts.computed) {
          const key = item.bound.get(c.param);
          if (key === undefined) opaque.push({ module: m.schema, file: rel, line: c.line, eventType: site.eventType, reason: `computed key on ${['payload', ...c.prefix].join('.')}: it comes from the parameter \`${c.param}\`, which no call site passes as a string literal` });
          else reads.push({ module: m.schema, file: rel, line: c.line, eventType: site.eventType, path: [...c.prefix, key], guard: c.guard });
        }
        for (const o of facts.opaque) opaque.push({ module: m.schema, file: rel, line: o.line, eventType: site.eventType, reason: o.reason });
        for (const c of facts.calls) {
          const passed = facts.callArgs.filter((a) => a.callee === c).flatMap((a) => a.literals);
          queue.push({ name: c, bound: new Map([...item.bound, ...bind(c, passed)]) });
        }
      }
    }
  }
  // De-duplicate: a helper reached from several sites repeats its reads once per event, which is intended, but the
  // same (event, key, line) triple can also be reached twice through two wrappers.
  const key = (r: PayloadRead): string => `${r.module}|${r.file}|${r.line}|${r.eventType}|${r.path.join('.')}|${r.guard}`;
  const uniqueReads = [...new Map(reads.map((r) => [key(r), r])).values()];
  const okey = (o: OpaquePayloadRead): string => `${o.module}|${o.file}|${o.line}|${o.eventType}|${o.reason}`;
  const uniqueOpaque = [...new Map(opaque.map((o) => [okey(o), o])).values()];
  return { reads: uniqueReads, opaque: uniqueOpaque, declared };
}

/**
 * The undeclared payload reads that existed when check 11 was written, as a **shrinking backlog**: each is a key a
 * subscriber reads that the owning module's generated descriptor does not declare.
 *
 * WHAT "NOT DECLARED" DOES AND DOES NOT MEAN. An undeclared read hands the handler `undefined` only when the
 * producer does not SEND the key. `payload` is `.passthrough()` and the envelope carries `parsed.data`, so a key the
 * producer emits without declaring arrives at the consumer intact and the read works (checked against this repo's
 * zod 4.6.5, not assumed). The two cases are opposite in consequence and were conflated when this list was triaged
 * by hand: one is a dead handler, the other is a contract that merely understates itself. Check 14 is what tells
 * them apart, and it now reports ZERO emitted-but-undeclared keys, so every entry below really is a key its
 * producer does not send — with one coverage limit worth naming: check 14 reads `ctx.emit(…)` call sites under each
 * module's `src`, so events emitted by a DATABASE function (26's SLA clock events through `_emit_clock_event`) are
 * outside it and still need the eye.
 *
 * Each is reported as a warning rather than failing the build, because fixing one is the
 * owning module's call — sometimes a renamed key, sometimes a field the producer genuinely does not publish and the
 * consumer has to query for instead. A *new* undeclared read is an error, and an entry that no longer matches any
 * read is itself a warning, so fixing one never breaks the build. **Nothing is added to this list.**
 *
 * Key: `<consuming module>|<event type>|<key path>` (not a line number, which churns).
 *
 * Triaged on 11 October 2026 against each owner's §5.3 table. The verdicts, by what the fix is:
 *
 * *A renamed or mis-numbered key; the value is there under another name.*
 *   `content|ops.commitment.claimability_changed|*`  FIXED, and the verdict recorded here was true when written and
 *     is not any more. It read: 23 reads `commitment_id ?? code` and `claimability ?? status`, so `code` is always
 *     `''`, the `^C(1–22)$` test fails and **the commitment claimability cache is never written**. 23 now reads 25's
 *     own `commitment_code` and `to` FIRST, so the cache is written and M-01's claim chips have their source; the
 *     four old spellings were left as fallbacks for a while and are now deleted, because no producer has ever sent
 *     one (`ops/commands/register.ts` emits the four declared keys and nothing else). All four entries gone.
 *   `content|labs.engagement.opened|field_id`        13 publishes `field_ids` (plural, an array).
 *   `work|staffing.placement.started|locked_rate.unit` 14 publishes the unit beside it, as `rate_unit`.
 *   `pay|work.work_session.closed|brief_id` and `field_id`, `project_id`, `rate_quote_id`, and
 *     `pay|work.brief.submitted|field_id`            deliberate forward reads, already explained in 17's handler:
 *     15 holds none of them (R-021) and `AccrueWorkTime` resolves the field from 14 and the quote from 17's own
 *     card lookup. Harmless, and the clearest example of what `.passthrough()` buys; left as written, on the list so
 *     the next reader does not have to rediscover that they are intentional (ADR-0041).
 *     `estimate_min_seconds` and `estimate_max_seconds` were on this line too, and did not belong: 15 DOES hold
 *     them and `emitSessionClosed` has always sent them. The cell simply said "estimate range" in prose the
 *     generator cannot read, so 17 was reading two values the contract denied. Declared, and both entries gone.
 *
 * *A key no producer publishes; the consumer needs a query or the owner needs to publish it.*
 *   `delivery|quality.agreement.computed|scope_kind`, `delivery_batch_id`  RESOLVED, and the verdict recorded here
 *     was wrong. It read: "`scope_kind === 'batch'` is never true, so **`delivery.ResumeBatchAgreement` has never
 *     run**". 16 emits both keys (`compute-core.ts` sets `scopeKind = run.batchId ? 'batch' : …` and spreads
 *     `delivery_batch_id` beside it); only the §5.3 cell — "scopes summary" — left them out of the descriptor, and
 *     passthrough carried them to the handler the whole time. Nothing was dead: the guard is reachable whenever a
 *     batch-scoped run completes. The cell now names all six keys, so the contract agrees with the wire.
 *   `content|quality.agreement.computed|snapshot_id`, `supersedes_snapshot_id`  same event; the stale-ceiling audit
 *     note is never written.
 *   `labs|delivery.batch.*|project_id`, `engagement_id`; `labs|quality.item.finalised|*`  21 and 16 publish
 *     `batch_id` / `item_id` only; 13 has to resolve the project and engagement from those.
 *   `labs|quality.lab_issue.resolved|clause_key`, `summary`; `platform|*|lab_org_id`;
 *     `iam|comms.message.bounced|recipient_address_sha256`, `contact_point_id`;
 *     `ops|ledger.metric_computation.completed|breach_rate_bps` (now `25` §11 Q-25-18 and `20` §11 Q-20.14: 20
 *     publishes no figure at all, so the A-27 breach-rate alert has never fired);
 *     `standing|pay.late_compensation.issued|remedy_id`;
 *     `profile|staffing.offer.accepted|requires_background_check` (now `13` §11 Q-25: nothing anywhere stores or
 *     publishes the fact, and 12's checklist hard-codes `false` on the same gap); `work|quality.*|*`;
 *     `work|standing.restriction.imposed|in_flight_policy`; `support|iam.lab_member.suspended|user_id`;
 *     `comms|iam.auth_email.sent|email_action_type`  all the same shape: the handler's condition can never be met,
 *     or it calls its command with a missing argument. `profile|staffing.offer.accepted` and
 *     `work|quality.challenge.assigned` are the two whose whole handler is unreachable.
 *
 * *A dead alternative in a guarded fallback; the handler works, the second read never fires.*
 *   `iam|staffing.placement.ended|practitioner_id`, `vetting|quality.review.approved|practitioner_id` and its five
 *     siblings (12's `practitionerOf` falls back to the envelope subject), `vetting|platform.sla_clock.breached|
 *     subject_id`/`subject_type` (read after `subject.id`/`subject.type`, which 26 does publish),
 *     `ops|work.work_session.closed|brief_id`, `work|staffing.placement.*|rate`. Cosmetic, but each one is a place
 *     a reader can mistake for a contract.
 */
export const KNOWN_UNDECLARED_PAYLOAD_READS: readonly string[] = [
  'comms|iam.auth_email.sent|email_action_type',
  'content|labs.engagement.closed|field_id',
  'content|labs.engagement.opened|field_id',
  'content|quality.agreement.computed|snapshot_id',
  'content|quality.agreement.computed|supersedes_snapshot_id',
  'iam|comms.message.bounced|contact_point_id',
  'iam|comms.message.bounced|recipient_address_sha256',
  'iam|staffing.placement.ended|practitioner_id',
  'labs|delivery.batch.accepted|engagement_id',
  'labs|delivery.batch.accepted|project_id',
  'labs|delivery.batch.rework_requested|engagement_id',
  'labs|delivery.batch.rework_requested|project_id',
  'labs|delivery.batch.superseded|engagement_id',
  'labs|delivery.batch.superseded|project_id',
  'labs|quality.item.finalised|engagement_id',
  'labs|quality.item.finalised|project_id',
  'labs|quality.lab_issue.resolved|clause_key',
  'labs|quality.lab_issue.resolved|summary',
  'ops|ledger.metric_computation.completed|breach_rate_bps',
  'ops|work.work_session.closed|brief_id',
  'pay|work.brief.submitted|field_id',
  'pay|work.work_session.closed|brief_id',
  'pay|work.work_session.closed|field_id',
  'pay|work.work_session.closed|project_id',
  'pay|work.work_session.closed|rate_quote_id',
  'platform|delivery.batch.content_deleted|lab_org_id',
  'platform|labs.project.phase_changed|lab_org_id',
  'profile|staffing.offer.accepted|requires_background_check',
  'standing|pay.late_compensation.issued|remedy_id',
  'support|iam.lab_member.suspended|user_id',
  'vetting|quality.review.approved|practitioner_id',
  'vetting|quality.review.rework_requested|practitioner_id',
  'vetting|staffing.panel_membership.waitlisted|practitioner_id',
  'vetting|work.brief.reported|practitioner_id',
  'vetting|work.brief.returned|practitioner_id',
  'vetting|work.brief.voided|practitioner_id',
  'work|quality.challenge.assigned|referee_practitioner_id',
  'work|quality.review.started|engagement_id',
  // The four `work|staffing.placement.*` entries are gone: check 11 reported them stale ("no subscriber reads it
  // any more"), and the reads really have been fixed. `modules/work/src/subscribers.ts` now reads `locked_rate`
  // as the declared `{ amount_minor, currency }` sibling of `rate_unit` instead of the nested `locked_rate.unit`
  // that found nothing on every placement, and `staffing.placement.rate_raised` passes `rate: null` and reads
  // nothing at all, because that payload carries `old_rate`/`new_rate` and no unit — so there is no complete rate
  // in it to read and `RaiseEligibilityRate` queries 14 for one. The reasoning is in that file's own comment at
  // the `rateFrom` helper; this note only records why four entries left the list.
  'work|standing.restriction.imposed|in_flight_policy',
];
