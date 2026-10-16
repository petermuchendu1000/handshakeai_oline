/**
 * The manifest checks of 33 §2.5 as a pure function (unit-tested with small manifests).
 */
import type { ModuleManifest } from '@pantheons/kernel';
import type { RegistryEvent } from './generate/registry.js';
import type { PayloadReadScan, PayloadShape } from './generate/payload-reads.js';
import type { RecordedReasonCode } from './generate/reason-codes.js';
import type { TemplatedAction } from './generate/decision-actions.js';
import type { DeclaredEvent, EmitSite, UnreadableEmit } from './generate/emitted-keys.js';

export interface Finding {
  readonly check: string;
  readonly severity: 'error' | 'warning';
  readonly module: string;
  readonly message: string;
}

export interface CheckContext {
  readonly kernelCommands: ReadonlySet<string>;
  readonly reasonFamilies: ReadonlySet<string>;
  readonly pageIds: ReadonlySet<string>;
  readonly permissionPattern: RegExp;
  /** Optional: the 31 §3 registry for the documentation-drift warnings. */
  readonly registry?: readonly RegistryEvent[];
  /**
   * Optional, for check 9: the Decision Record subject types `standing.decision_subject_types` registers, and the
   * `subject: { type: '…' }` literals each module's source passes.
   */
  readonly subjectTypes?: {
    readonly registered: ReadonlySet<string>;
    readonly used: ReadonlyMap<string, ReadonlySet<string>>;
  };
  /**
   * Optional, for check 10: the query names `@pantheons/contracts/<owner>/descriptors.ts` publishes, and every
   * `queryDescriptor({ name: '<other>.<Query>' … })` a module declares for a query it does not own.
   */
  readonly upstreamDescriptors?: {
    readonly published: ReadonlySet<string>;
    readonly local: readonly { readonly module: string; readonly name: string; readonly owner: string; readonly file: string }[];
    /** `<module>|<query name>` the check reports as a warning: the shrinking backlog it was introduced against. */
    readonly known?: readonly string[];
  };
  /**
   * Optional, for check 11: every payload key each module's `src/subscribers.ts` reads, the key tree each owner's
   * generated descriptor declares, and the reads the scanner could see happening but could not name a key for.
   */
  readonly payloadReads?: {
    readonly scan: PayloadReadScan;
    /** `<module>|<event type>|<key path>` reported as a warning: the shrinking backlog it was introduced against. */
    readonly known?: readonly string[];
  };
  /**
   * Optional, for check 12: the Decision Record actions `standing.decision_action_types` registers, and the
   * `action: 'FAMILY/verb'` literals each module's source records.
   */
  readonly decisionActions?: {
    readonly registered: ReadonlySet<string>;
    readonly used: ReadonlyMap<string, ReadonlySet<string>>;
    /** `<module>|<action>` reported as a warning: the shrinking backlog it was introduced against. */
    readonly known?: readonly string[];
    /** Actions composed at run time, which no static check can resolve; reported rather than skipped. */
    readonly templated?: readonly TemplatedAction[];
  };
  /**
   * Optional, for check 13: every `reasonCode` recorded at a `recordDecision` call, and the families each
   * action's catalogue row admits.
   */
  readonly reasonCodes?: {
    readonly recorded: readonly RecordedReasonCode[];
    readonly families: ReadonlyMap<string, ReadonlySet<string>>;
    /** `<module>|<reason code>` reported as a warning: the shrinking backlog it was introduced against. */
    readonly known?: readonly string[];
  };
  /**
   * Optional, for check 14: the payload keys each `ctx.emit(Descriptor, { … })` call sends, and the keys that
   * descriptor declares. The producer side of check 11 — and the authoritative one, because the emit site is
   * where the truth is and the descriptor is generated from a document that can be wrong about it.
   */
  readonly emittedKeys?: {
    readonly declared: ReadonlyMap<string, DeclaredEvent>;
    readonly sites: readonly EmitSite[];
    /** `<module>|<event type>|<key>` reported as a warning: the shrinking backlog it was introduced against. */
    readonly known?: readonly string[];
    /** Emits whose payload is not an object literal; reported rather than skipped. */
    readonly unreadable?: readonly UnreadableEmit[];
  };
}

/**
 * Walk a key path into a declared payload shape. Returns the path truncated at the first key the owner does not
 * declare, or null when the whole path is declared. The walk stops at a scalar, an array and a `z.unknown()` field:
 * `linked_hold_ids.map` and `subject.id` (where 26 publishes `subject` without a shape) are JavaScript members of a
 * declared value, not further payload keys, and nothing below them can be checked against the document.
 */
function undeclaredPrefix(shape: PayloadShape, path: readonly string[]): string[] | null {
  let cur: PayloadShape | null = shape;
  const walked: string[] = [];
  for (const part of path) {
    if (cur === null) return null;
    if (part === '[]') continue;
    const field = cur.get(part);
    if (field === undefined) return [...walked, part];
    walked.push(part);
    if (field.isArray || field.unknownShape) cur = null;
    else cur = field.nested;
  }
  return null;
}

/** The nullability of the last declared key on a path, or null when the path is not fully declared. */
function nullableLeaf(shape: PayloadShape, path: readonly string[]): boolean | null {
  let cur: PayloadShape | null = shape;
  let nullable: boolean | null = null;
  for (const part of path) {
    if (cur === null) return null; // the path continued past a scalar: a member of the value, not a key
    if (part === '[]') continue;
    const field = cur.get(part);
    if (field === undefined) return null;
    nullable = field.nullable || field.optional;
    if (field.isArray || field.unknownShape) cur = null;
    else cur = field.nested;
  }
  return nullable;
}

/** 19 REC-3: the pay events the ladder exception (P4) lets 19 hear. Their handlers never write pay into Record facts. */
const REC3_LADDER_EXCEPTIONS: ReadonlySet<string> = new Set(['pay.rate_method.published']);

const MODULE_NUMBER_TO_SCHEMA = (manifests: readonly ModuleManifest[]): Map<number, string> => new Map(manifests.map((m) => [m.moduleNumber, m.schema]));

export function runChecks(manifests: readonly ModuleManifest[], ctx: CheckContext): Finding[] {
  const findings: Finding[] = [];
  const add = (check: string, module: string, message: string, severity: 'error' | 'warning' = 'error'): void => {
    findings.push({ check, severity, module, message });
  };

  // Who publishes what, at which versions.
  const publishers = new Map<string, { module: string; versions: Set<number> }[]>();
  for (const m of manifests) {
    for (const e of m.publishes) {
      const list = publishers.get(e.type) ?? [];
      const own = list.find((p) => p.module === m.schema);
      if (own) own.versions.add(e.version);
      else list.push({ module: m.schema, versions: new Set([e.version]) });
      publishers.set(e.type, list);
    }
  }

  // 1. Every consumed event is published by exactly one module, at a version it publishes.
  for (const m of manifests) {
    for (const c of m.consumes) {
      const list = publishers.get(c.type) ?? [];
      if (list.length === 0) add('1 consumed-event-has-one-producer', m.schema, `consumes ${c.type}, which no manifest publishes`);
      else if (list.length > 1) add('1 consumed-event-has-one-producer', m.schema, `consumes ${c.type}, published by ${list.map((p) => p.module).join(' and ')}`);
      else if (!list[0]?.versions.has(c.version)) add('1 consumed-event-has-one-producer', m.schema, `consumes ${c.type} v${c.version}; ${list[0]?.module} publishes v${[...(list[0]?.versions ?? [])].join(', v')}`);
    }
  }

  // 2. Every published event has at least one consumer or is audit-only.
  const consumed = new Set(manifests.flatMap((m) => m.consumes.map((c) => c.type)));
  for (const m of manifests) {
    for (const e of m.publishes) {
      if (!e.auditOnly && !consumed.has(e.type)) add('2 published-event-has-consumer', m.schema, `${e.type} has no subscriber in any manifest and is not marked audit-only`);
    }
  }

  // 3. Only kernel commands are called across modules; the synchronous command graph is acyclic.
  const edges = new Map<string, Set<string>>();
  for (const m of manifests) {
    for (const c of m.commands) {
      for (const call of c.calls) {
        const target = call.split('.')[0] ?? '';
        if (target === m.schema) continue;
        if (!ctx.kernelCommands.has(call)) add('3 only-kernel-commands-cross-modules', m.schema, `${c.name} calls ${call}, which is not a kernel command (03 §2.6 rule 3)`);
        const set = edges.get(m.schema) ?? new Set<string>();
        set.add(target);
        edges.set(m.schema, set);
      }
    }
  }
  const kernelOwners = new Set([...ctx.kernelCommands].map((k) => k.split('.')[0] ?? ''));
  for (const owner of kernelOwners) {
    for (const t of edges.get(owner) ?? []) {
      if (!kernelOwners.has(t)) add('3 only-kernel-commands-cross-modules', owner, `a kernel owner's commands call into ${t}; kernel commands must call no module (03 §2.6 rule 5)`);
    }
  }
  const visiting = new Set<string>();
  const done = new Set<string>();
  const cycles: string[][] = [];
  const dfs = (node: string, path: string[]): void => {
    if (done.has(node)) return;
    if (visiting.has(node)) {
      cycles.push([...path.slice(path.indexOf(node)), node]);
      return;
    }
    visiting.add(node);
    for (const next of edges.get(node) ?? []) dfs(next, [...path, node]);
    visiting.delete(node);
    done.add(node);
  };
  for (const node of edges.keys()) dfs(node, []);
  for (const cycle of cycles) add('3 command-graph-acyclic', cycle[0] ?? '', `synchronous command cycle ${cycle.join(' → ')}`);

  // 4. Names follow 00 §6.
  for (const m of manifests) {
    const s = m.schema;
    for (const c of m.commands) if (!new RegExp(`^${s}\\.[A-Z][A-Za-z0-9]*$`).test(c.name)) add('4 naming', s, `command ${c.name}`);
    for (const q of m.queries) if (!new RegExp(`^${s}\\.[A-Z][A-Za-z0-9]*$`).test(q.name)) add('4 naming', s, `query ${q.name}`);
    for (const e of m.publishes) if (!new RegExp(`^${s}\\.[a-z_]+\\.[a-z_]+$`).test(e.type)) add('4 naming', s, `event ${e.type} is not ${s}.<aggregate>.<verb>`);
    for (const j of m.jobs) {
      if (!new RegExp(`^${s}\\.[a-z][a-z0-9_]*$`).test(j.name) && !/^[A-Z][A-Za-z]*Workflow$/.test(j.name)) add('4 naming', s, `job ${j.name} is not ${s}.<verb_noun> or a <Name>Workflow`);
    }
    for (const f of m.flags) if (!new RegExp(`^${s}\\.[a-z_]+$`).test(f.key)) add('4 naming', s, `flag ${f.key} is not ${s}.<feature_snake>`);
    for (const p of m.permissions) if (!ctx.permissionPattern.test(p)) add('4 naming', s, `permission ${p} is not <resource>:<verb>`);
    for (const p of m.parameters.owns) {
      const commitment = /^C(?:[1-9]|1[0-9]|2[0-2])\./.test(p);
      if (commitment && s !== 'ops') add('4 naming', s, `commitment parameter ${p} declared outside ops`);
      if (!commitment && !new RegExp(`^${s}\\.[a-z0-9_.]+$`).test(p)) add('4 naming', s, `parameter ${p} is not ${s}.<name_snake>`);
    }
  }

  // 5. Every consequential command declares a reason-code family that 18's seed contains.
  for (const m of manifests) {
    for (const c of m.commands) {
      // RecordDecision is the DR itself; it records the caller's family.
      if (!c.consequential || c.name === 'standing.RecordDecision') continue;
      if (c.reasonFamily === null) add('5 consequential-has-seeded-family', m.schema, `${c.name} records a DR but its document names no reason-code family`);
      else if (!ctx.reasonFamilies.has(c.reasonFamily)) add('5 consequential-has-seeded-family', m.schema, `${c.name} uses family ${c.reasonFamily}, which 18's seed (R-112) does not contain`);
    }
  }

  // 6. Every page ID exists in the blueprint.
  for (const m of manifests) {
    const pages = new Set([...m.pages.primary, ...m.pages.contributes, ...m.commands.flatMap((c) => c.pages), ...m.queries.flatMap((q) => q.pages)]);
    for (const p of pages) if (!ctx.pageIds.has(p)) add('6 page-ids-exist', m.schema, `page ${p} is not in design_research/blueprint/00_README.md`);
  }

  // 7. Forbidden subscriptions named by module documents.
  for (const m of manifests) {
    for (const c of m.consumes) {
      if (m.schema === 'pay' && c.type.startsWith('labs.invoice.')) add('7 forbidden-subscriptions', m.schema, `pay subscribes to ${c.type} (PAY-I19, 13 L19)`);
      // REC-3 keeps pay off the Record; its one named exception is the level ladder (GetPublicPaySheet),
      // whose handler on pay.rate_method.published only checks ladder coverage and revalidates caches.
      if (m.schema === 'record' && c.type.startsWith('pay.') && !REC3_LADDER_EXCEPTIONS.has(c.type)) add('7 forbidden-subscriptions', m.schema, `record subscribes to ${c.type} (REC-3)`);
    }
  }

  // 8. Documentation drift (warnings): 31 §3's informational Consumers column vs subscriber declarations,
  //    and ordering keys that are not payload fields.
  if (ctx.registry) {
    const schemaByNo = MODULE_NUMBER_TO_SCHEMA(manifests);
    const consumersOf = new Map<string, Set<string>>();
    for (const m of manifests) for (const c of m.consumes) consumersOf.set(c.type, (consumersOf.get(c.type) ?? new Set()).add(m.schema));
    for (const e of ctx.registry) {
      const listed = new Set(e.consumers.map((n) => schemaByNo.get(n) ?? String(n)));
      if (e.ownConsumer) listed.add(e.producer);
      const actual = consumersOf.get(e.type) ?? new Set<string>();
      const missing = [...listed].filter((x) => !actual.has(x));
      const extra = [...actual].filter((x) => !listed.has(x));
      if (missing.length > 0 || extra.length > 0) {
        add('8 docs-drift consumer-columns', e.producer, `${e.type}: 31 §3 lists [${[...listed].sort().join(', ')}], subscriber tables give [${[...actual].sort().join(', ')}]`, 'warning');
      }
      if (e.orderingKey && e.payload.fields.length > 0 && !e.payload.fields.some((f) => f.name === e.orderingKey)) {
        add('8 docs-drift ordering-key', e.producer, `${e.type}: ordering key ${e.orderingKey} (31 §3) is not a payload field of the producer's §5.3`, 'warning');
      }
    }
  }
  // 9. Every Decision Record subject type a module passes is registered in standing.decision_subject_types
  //    (18 §2.2 subject_type; the ledger has a foreign key to that registry). Without this check the failure is a
  //    run-time check/FK violation inside record_decision, which reads as an unrelated internal error.
  if (ctx.subjectTypes) {
    const { registered, used } = ctx.subjectTypes;
    if (registered.size === 0) {
      add('9 dr-subject-type-registered', 'standing', 'no migration seeds standing.decision_subject_types; the subject-type registry is missing');
    } else {
      for (const [schema, types] of used) {
        for (const type of [...types].sort()) {
          if (!registered.has(type)) {
            add('9 dr-subject-type-registered', schema, `records a Decision Record against subject type '${type}', which standing.decision_subject_types does not register; add it in a reference migration (35 R-112 pattern) or the DR insert fails`);
          }
        }
      }
    }
  }

  // 10. No module declares its own descriptor for a query another module owns (R-021, 37 §18).
  //     The registry resolves by NAME and validates the answer against the OWNER's descriptor
  //     (`QueryRegistry.caller` → `executeQuery`), so a local copy is never checked against the contract: it only
  //     decides the type the caller sees. When the two disagree the call still succeeds and the caller reads
  //     `undefined` behind a non-optional type (silently wrong money, levels, disclosure flags) or re-parses the
  //     owner's answer against its own shape and reports a healthy owner as unavailable. Three separate defects of
  //     this class have shipped, so the only safe local descriptor is one the owner does not publish yet.
  if (ctx.upstreamDescriptors) {
    const { published, local } = ctx.upstreamDescriptors;
    const known = new Set(ctx.upstreamDescriptors.known ?? []);
    const stillThere = new Set<string>();
    const seen = new Set<string>();
    for (const d of [...local].sort((a, b) => `${a.module}${a.name}`.localeCompare(`${b.module}${b.name}`))) {
      const key = `${d.module}|${d.name}|${d.file}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (published.has(d.name)) {
        const backlogged = known.has(`${d.module}|${d.name}`);
        if (backlogged) stillThere.add(`${d.module}|${d.name}`);
        add(
          '10 upstream-descriptor-is-the-owners',
          d.module,
          `${d.file} declares a local descriptor for ${d.name}, which ${d.owner} publishes: import it from @pantheons/contracts/${d.owner} instead. The registry validates the answer against the owner's descriptor, so a local shape that drifts is a run-time defect and not a type error${backlogged ? ' (on the known backlog in tooling/arch/src/generate/local-descriptors.ts; delete the entry once it is imported)' : ''}`,
          backlogged ? 'warning' : 'error',
        );
      } else {
        add(
          '10 upstream-descriptor-has-no-contract',
          d.module,
          `${d.file} declares a local descriptor for ${d.name}, which @pantheons/contracts/${d.owner} does not publish: ${d.owner} owes a descriptor in packages/contracts/src/${d.owner}/descriptors.ts. Until it exists the shape cannot be checked against the owner and the call answers ${d.owner.toUpperCase()}.QUERY_NOT_REGISTERED or drifts unseen`,
          'warning',
        );
      }
    }
    for (const entry of [...known].sort()) {
      if (!stillThere.has(entry)) add('10 upstream-descriptor-backlog-stale', entry.split('|')[0] ?? '', `${entry} is on the known backlog in tooling/arch/src/generate/local-descriptors.ts but no longer declared: delete the entry`, 'warning');
    }
  }

  // 11. Every payload key a subscriber reads exists in the owning module's generated descriptor for that event.
  //     `packages/contracts/src/<owner>/events.ts` is generated from 31 §3 and the producer's §5.3 table, and every
  //     payload object ends in `.passthrough()` because those tables list key fields only (31 §2.1). Passthrough is
  //     deliberate — a producer may add a field without breaking its consumers (ADR-0041) — and it is also what
  //     turns a renamed or misspelled key from a validation failure into a silent `undefined`. Most subscribers
  //     widen the envelope to `Record<string, unknown>` before indexing it, so `tsc` sees nothing either, and the
  //     handler then takes the wrong branch, or calls its command with a missing argument and dead-letters. This has
  //     shipped repeatedly: `pay.on_appeal_decided` read `fraud_finding_id` from `standing.appeal.decided` (the
  //     field is `fraud_finding_dr_id`) so the forfeiture branch was unreachable, and `pay.on_account_review_decided`
  //     read a `finding` 18 has never published so every closed review auto-released held pay.
  if (ctx.payloadReads) {
    const { scan } = ctx.payloadReads;
    const known = new Set(ctx.payloadReads.known ?? []);
    const stillThere = new Set<string>();
    // One expression may be reached by several events (a shared helper such as 12's `practitionerOf`). A key is only
    // missing when *no* event that reaches the expression declares it; when some do, the read is polymorphic and the
    // guarded fallback it usually sits in is legitimate, so it is a warning.
    // Grouped by the *key path at a source position*, not by read: one position is read several times in one
    // expression (`typeof p.x === 'string' && p.x.length > 0 ? p.x : null` is three reads of `x`), and a guard on
    // any of them guards the position.
    type Expr = { module: string; file: string; line: number; path: readonly string[]; missing: Map<string, Set<string>>; declared: Set<string>; guards: Set<string>; nullable: boolean };
    const exprs = new Map<string, Expr>();
    for (const r of scan.reads) {
      const shape = scan.declared.get(r.eventType);
      if (shape === undefined) continue; // not an event this registry owns
      const key = `${r.module}|${r.file}|${r.line}|${r.path.join('.')}`;
      const e = exprs.get(key) ?? { module: r.module, file: r.file, line: r.line, path: r.path, missing: new Map<string, Set<string>>(), declared: new Set<string>(), guards: new Set<string>(), nullable: false };
      const prefix = undeclaredPrefix(shape, r.path);
      if (prefix === null) {
        e.declared.add(r.eventType);
        e.guards.add(r.guard);
        if (nullableLeaf(shape, r.path) === true) e.nullable = true;
      } else {
        const name = prefix.join('.');
        e.missing.set(name, (e.missing.get(name) ?? new Set<string>()).add(r.eventType));
      }
      exprs.set(key, e);
    }
    const ordered = [...exprs.values()].sort((a, b) => `${a.file}${String(a.line).padStart(5, '0')}${a.path.join('.')}`.localeCompare(`${b.file}${String(b.line).padStart(5, '0')}${b.path.join('.')}`));
    // The nullable half of the class: a declared field that may be null or absent, read where null travels on.
    // Three deliveries of `iam.account_deletion.completed` with a null `practitioner_id` crashed or dead-lettered
    // this way, one of them stopping a C15 erasure for every lab-member and staff closure. `guard` is a syntactic
    // reading (see `ReadGuard`), so this is a warning: it cannot see every guard, and a command whose own input is
    // nullable does not need one.
    for (const e of ordered) {
      if (!e.nullable || e.guards.has('tested') || e.guards.has('narrowed') || e.guards.size === 0) continue;
      add('11 nullable-payload-read-unguarded', e.module, `${e.file}:${e.line} reads ${[...e.declared].sort().join(', ')} → \`${e.path.join('.')}\` with no null check; the owner declares it nullable or optional, so null or undefined travels into whatever this handler does next (\`String(null)\` is the string "null", which is what dead-lettered three C15 erasers)`, 'warning');
    }
    const saidPoly = new Set<string>();
    for (const e of ordered) {
      for (const [missing, events] of e.missing) {
        const sorted = [...events].sort();
        if (e.declared.size > 0) {
          const polyKey = `${e.module}|${e.file}|${e.line}|${missing}`;
          if (saidPoly.has(polyKey)) continue;
          saidPoly.add(polyKey);
          const carry = [...e.declared].sort();
          add('11 payload-key-not-on-every-event', e.module, `${e.file}:${e.line} reads \`${missing}\`, which ${sorted.join(', ')} ${sorted.length > 1 ? 'do' : 'does'} not declare (${carry.join(', ')} ${carry.length > 1 ? 'do' : 'does'}): a shared handler reading a key only some of its events carry. Fine behind a fallback; a defect if the fallback is what the other events need`, 'warning');
          continue;
        }
        for (const eventType of sorted) {
          const entry = `${e.module}|${eventType}|${missing}`;
          const backlogged = known.has(entry);
          if (backlogged) stillThere.add(entry);
          const shape = scan.declared.get(eventType);
          const declares = shape ? [...shape.keys()].join(', ') : '';
          add(
            '11 payload-key-is-declared-by-the-owner',
            e.module,
            `${e.file}:${e.line} reads \`${missing}\` from ${eventType}, which declares [${declares}]. The payload schema is \`.passthrough()\`, so the read is a silent \`undefined\` rather than a validation error and \`tsc\` cannot see it: fix the key, or query the owner for what the event does not carry. Never add a field to an event to make a consumer compile — the field goes in the owner's §5.3 table and \`pnpm --filter @pantheons/arch generate\` writes the contract${backlogged ? ' (on the known backlog in tooling/arch/src/generate/payload-reads.ts; delete the entry once it is fixed)' : ''}`,
            backlogged ? 'warning' : 'error',
          );
        }
      }
    }
    for (const entry of [...known].sort()) {
      if (!stillThere.has(entry)) add('11 payload-read-backlog-stale', entry.split('|')[0] ?? '', `${entry} is on the known backlog in tooling/arch/src/generate/payload-reads.ts but no subscriber reads it any more: delete the entry`, 'warning');
    }
    // What the scan can see happening but cannot name. A gate that hides these is worse than no gate.
    for (const o of scan.opaque) {
      add('11 payload-read-unreadable', o.module, `${o.file}:${o.line} (${o.eventType || 'shared handler'}): ${o.reason}. This read is NOT checked against the owner's descriptor`, 'warning');
    }
  }

  // 12. Every Decision Record action a module records is in `standing.decision_action_types` (18 §2.2).
  //     The sibling of check 9, which does this for subject types. `RecordDecision` validates `action` against
  //     that catalogue and answers `STANDING.UNKNOWN_ACTION` for anything else; no consequential command may write
  //     without its DR, so an uncatalogued action does not degrade the command — it makes it impossible. The
  //     failure arrives at run time, often inside a subscriber or a job, as a code naming neither the action nor
  //     the catalogue, which is how 22 of them went unnoticed. They are the warning backlog below; a new one is an
  //     error, because a catalogue row is cheap to add at the time the action is written and archaeology later is
  //     not.
  if (ctx.decisionActions) {
    const { registered, used } = ctx.decisionActions;
    const known = new Set(ctx.decisionActions.known ?? []);
    const stillThere = new Set<string>();
    if (registered.size === 0) {
      add('12 dr-action-catalogued', 'standing', 'no migration seeds standing.decision_action_types; the action catalogue is missing');
    } else {
      for (const [schema, actions] of [...used].sort(([a], [b]) => a.localeCompare(b))) {
        for (const action of [...actions].sort()) {
          if (registered.has(action)) continue;
          const entry = `${schema}|${action}`;
          const backlogged = known.has(entry);
          if (backlogged) stillThere.add(entry);
          add(
            '12 dr-action-catalogued',
            schema,
            `records the Decision Record action '${action}', which standing.decision_action_types does not register: the command answers STANDING.UNKNOWN_ACTION and can never write. Add a catalogue row in a reference migration (35 R-112 pattern), with the policy columns taken from this module's §1.3${backlogged ? ' (on the known backlog in tooling/arch/src/generate/decision-actions.ts; delete the entry once the migration lands)' : ''}`,
            backlogged ? 'warning' : 'error',
          );
        }
      }
      for (const entry of [...known].sort()) {
        if (!stillThere.has(entry)) {
          add('12 dr-action-backlog-stale', entry.split('|')[0] ?? '', `${entry} is on the known backlog in tooling/arch/src/generate/decision-actions.ts but is no longer an uncatalogued action: delete the entry`, 'warning');
        }
      }
    }
    // What the scan can see happening but cannot name. 14's five per-notice `ENG-END/*` actions were built this
    // way, were absent from the catalogue, and appeared on no backlog, so check 12 reported module 14 clean
    // while no ending notice could be issued at all.
    for (const t of ctx.decisionActions.templated ?? []) {
      add(
        '12 dr-action-unreadable',
        t.module,
        `${t.file}:${t.line} records \`action: ${t.expression}\`, built at run time. ${t.family === null ? 'Which action it records is NOT checked against standing.decision_action_types' : `Only the family \`${t.family}\` is fixed; which \`${t.family}/*\` actions it records is NOT checked against standing.decision_action_types`} — list them in the owning module's reference migration and they become checkable`,
        'warning',
      );
    }
  }

  // 13. Every Decision Record reason code is `FAMILY/code`, and its family is one the action admits (18 §2.2).
  //     `standing.record_decision` splits `reasonCode` on `/` and looks the halves up in the published taxonomy,
  //     then checks the family against the action's `allowed_families`. A code without its family splits to an
  //     empty code, matches nothing, and the command fails `STANDING.REASON_CODE_NOT_CURRENT` — it cannot write
  //     at all, exactly as with an uncatalogued action, and the error names the string without saying what is
  //     wrong with it. Five literals were in that state. Whether the code EXISTS in the taxonomy is left to a
  //     database-backed check; see the header of `generate/reason-codes.ts` for why.
  if (ctx.reasonCodes) {
    const { recorded, families } = ctx.reasonCodes;
    const known = new Set(ctx.reasonCodes.known ?? []);
    const stillThere = new Set<string>();
    for (const r of recorded) {
      if (r.code === null) {
        add(
          '13 dr-reason-code-unreadable',
          r.module,
          `${r.file}:${r.line} records a Decision Record with \`reasonCode: ${r.expression}\`, which is not a literal. Its shape is NOT checked against standing.record_decision's FAMILY/code split, nor its family against ${r.action === null ? "the action's" : `\`${r.action}\`'s`} allowed_families`,
          'warning',
        );
        continue;
      }
      const entry = `${r.module}|${r.code}`;
      const backlogged = known.has(entry);
      // The halves are checked against the database's own keys: `ck_reason_code_families__code` is
      // `^[A-Z][A-Z0-9-]{1,31}$` and `ck_reason_codes__code` is `^[a-z][a-z0-9_]{1,63}$`, so an UPPERCASE code
      // such as `TIME-CREDIT-OUTAGE` could not be seeded even if someone wanted to.
      const wellFormed = /^[A-Z][A-Z0-9-]{1,31}\/[a-z][a-z0-9_]{1,63}$/.test(r.code);
      /**
       * A DEFAULT is judged more loosely than a value at the call, on purpose.
       *
       * At a `recordDecision` call the string goes to the recorder as written, so it must be `FAMILY/code`. A
       * default may instead be the bare code that its recording site composes a family onto — 16's commands do
       * exactly that through `reasonIn(action, code)`, so `'qualified'` there is correct and prefixing it would
       * produce `REFEREE/REFEREE/qualified`. Which of the two a given default is cannot be decided statically.
       * What CAN be decided is that a value which is neither a valid bare code nor a valid `FAMILY/code` is
       * wrong under either reading: `TIME-CORR-REVIEWED`, `CONFIG-PUBLISH` and `TIME-CREDIT-OUTAGE` all put a
       * hyphen where the slash belongs, and the taxonomy can hold no such row.
       */
      const malformed = r.kind === 'default' ? !wellFormed && !/^[a-z][a-z0-9_]{1,63}$/.test(r.code) : !wellFormed;
      if (malformed) {
        if (backlogged) stillThere.add(entry);
        add(
          '13 dr-reason-code-shape',
          r.module,
          `${r.file}:${r.line} ${r.kind === 'default' ? `defaults a Decision Record \`reasonCode\` to '${r.code}'` : `records \`reasonCode: '${r.code}'\``}, which standing.record_decision splits on '/' into the family '${r.code.split('/')[0]}' and the code '${r.code.split('/')[1] ?? ''}'. Nothing matches, so the command fails STANDING.REASON_CODE_NOT_CURRENT and can never write. Write it as FAMILY/code, the family matching ck_reason_code_families__code and the code ck_reason_codes__code${r.action === null ? '' : `, with a family \`${r.action}\` admits`}${backlogged ? ' (on the known backlog in tooling/arch/src/generate/reason-codes.ts; delete the entry once it is fixed)' : ''}`,
          backlogged ? 'warning' : 'error',
        );
        continue;
      }
      if (r.action === null) continue;
      const allowed = families.get(r.action);
      // An action absent from the catalogue is check 12's finding, not this one's: reporting it twice would make
      // one defect look like two and the family cannot be checked against a row that does not exist.
      if (allowed === undefined) continue;
      const family = r.code.split('/')[0] as string;
      if (!allowed.has(family)) {
        if (backlogged) stillThere.add(entry);
        add(
          '13 dr-reason-code-family',
          r.module,
          `${r.file}:${r.line} records \`${r.action}\` with the reason code '${r.code}', whose family '${family}' is not in that action's allowed_families [${[...allowed].sort().join(', ')}]. standing.record_decision fails it REASON_CODE_FAMILY_MISMATCH${backlogged ? ' (on the known backlog in tooling/arch/src/generate/reason-codes.ts)' : ''}`,
          backlogged ? 'warning' : 'error',
        );
      }
    }
    for (const entry of [...known].sort()) {
      if (!stillThere.has(entry)) {
        add('13 dr-reason-code-backlog-stale', entry.split('|')[0] ?? '', `${entry} is on the known backlog in tooling/arch/src/generate/reason-codes.ts but no recorded reason code matches it any more: delete the entry`, 'warning');
      }
    }
  }


  // ---------------------------------------------------------------------------------------------------------
  // 14. A command emits a payload key its own descriptor does not declare (producer side of check 11).
  //
  // The descriptors are generated from each module's §5.3 payload cell, so a cell that is wrong about its own
  // emitter produces a contract that is wrong about it too — and `payload` is `.passthrough()`, so the key
  // travels and nothing anywhere fails. The consumer is simply told the key is not there, and writes a fallback
  // for a value that already arrived. That is what put six reads of the SLA clock events on check 11's list
  // while `platform._emit_clock_event` had been sending all of them since it was written.
  //
  // The fix is NEVER to drop the key from the emitter to quieten this, and never to hand-edit a generated file:
  // the emit site is the truth, the §5.3 cell is what is wrong, and `pnpm --filter @pantheons/arch generate`
  // writes the contract from the corrected cell. A field the emitter spreads conditionally is written in the
  // cell with a parenthetical containing "null" and "when", which is what makes the field
  // `.nullable().optional()`.
  if (ctx.emittedKeys) {
    const known = new Set(ctx.emittedKeys.known ?? []);
    const stillThere = new Set<string>();
    for (const site of ctx.emittedKeys.sites) {
      const declared = ctx.emittedKeys.declared.get(site.exportName);
      if (declared === undefined) continue;
      for (const key of [...site.keys].sort()) {
        if (declared.keys.has(key)) continue;
        const entry = `${site.module}|${declared.type}|${key}`;
        const backlogged = known.has(entry);
        if (backlogged) stillThere.add(entry);
        add(
          '14 emitted-key-not-declared',
          site.module,
          `${site.file}:${site.line} emits \`${key}\` on ${declared.type}, which its own descriptor does not declare (it declares [${[...declared.keys].sort().join(', ')}]). The payload is \`.passthrough()\`, so the key travels and nothing fails — every consumer is simply told it is not there. Correct the owner's §5.3 payload cell and re-run \`pnpm --filter @pantheons/arch generate\`; never drop the key from the emitter and never hand-edit a generated file${backlogged ? ' (on the known backlog in tooling/arch/src/generate/emitted-keys.ts; delete the entry once the cell is fixed)' : ''}`,
          backlogged ? 'warning' : 'error',
        );
      }
    }
    for (const entry of [...known].sort()) {
      if (!stillThere.has(entry)) {
        add('14 emitted-key-backlog-stale', entry.split('|')[0] ?? '', `${entry} is on the known backlog in tooling/arch/src/generate/emitted-keys.ts but is no longer emitted undeclared: delete the entry`, 'warning');
      }
    }
    for (const u of ctx.emittedKeys.unreadable ?? []) {
      add('14 emitted-payload-unreadable', u.module, `${u.file}:${u.line} emits ${u.exportName} with a payload that is not an object literal (\`${u.expression.trim().slice(0, 60)}\`), so no static check can say which keys it sends`, 'warning');
    }
  }


  return findings;
}