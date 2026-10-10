/**
 * The manifest checks of 33 §2.5 as a pure function (unit-tested with small manifests).
 */
import type { ModuleManifest } from '@pantheons/kernel';
import type { RegistryEvent } from './generate/registry.js';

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

  return findings;
}
