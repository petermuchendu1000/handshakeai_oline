import {
  formatDecisionRecordRef,
  formatTypedId,
  instant,
  ok,
  fail,
  type FlagsClient,
  type IdGenerator,
  type ParameterReader,
  type RecordDecisionInput,
  type RecordedDecision,
  type DecisionRecorder,
  type AuditRecord,
  type AuditRecorder,
  type DbTransaction,
  type Result,
  type ResolvedParameter,
  recordDecisionInputSchema,
  toUuid,
  isCommitmentParameterKey,
} from '@pantheons/kernel';

/** Records Decision Records in memory; validates the input like 18 does at the schema level. */
export class FakeDecisionRecorder implements DecisionRecorder {
  readonly decisions: (RecordDecisionInput & { decisionRecordId: string; ref: string })[] = [];
  readonly #ids: IdGenerator;

  constructor(ids: IdGenerator) {
    this.#ids = ids;
  }

  async recordDecision(input: RecordDecisionInput): Promise<Result<RecordedDecision>> {
    const parsed = recordDecisionInputSchema.safeParse(input);
    if (!parsed.success) return fail({ code: 'STANDING.UNKNOWN_ACTION', category: 'precondition', details: { issues: parsed.error.issues.length } });
    const recorded = { decisionRecordId: formatTypedId('dcr', this.#ids.newId()), ref: formatDecisionRecordRef('2026-10-16', this.decisions.length + 1) };
    this.decisions.push({ ...input, ...recorded });
    return ok(recorded);
  }
}

/**
 * Records audit rows in memory with the role they were written as (RecordAudit runs as writer or system).
 *
 * The id fields go through `toUuid` because the real recorder does (`@pantheons/db` `recordAuditRow` ->
 * `platform.record_audit`, where all nine are `uuid`). A fake that accepted any string would be easier to satisfy
 * than the database: a caller passing a typed `dcr_…` would pass here and fail in production, and a test asserting
 * on `rows` would see a value the database never stores. `toUuid` accepts either form and throws on neither-form,
 * which is exactly what the parameter does.
 */
export class FakeAuditRecorder implements AuditRecorder {
  readonly rows: (AuditRecord & { id: string; role: DbTransaction['role'] })[] = [];
  readonly #ids: IdGenerator;

  constructor(ids: IdGenerator) {
    this.#ids = ids;
  }

  async recordAudit(tx: DbTransaction, record: AuditRecord): Promise<string> {
    const uuidOrNull = (value: string | null | undefined): string | null => (value === null || value === undefined ? null : toUuid(value));
    const normalised: AuditRecord = {
      ...record,
      objectId: uuidOrNull(record.objectId) as AuditRecord['objectId'],
      ...(record.decisionRecordId === undefined ? {} : { decisionRecordId: uuidOrNull(record.decisionRecordId) }),
      ...(record.subjectPractitionerId === undefined ? {} : { subjectPractitionerId: uuidOrNull(record.subjectPractitionerId) }),
      ...(record.labOrgId === undefined ? {} : { labOrgId: uuidOrNull(record.labOrgId) }),
      ...(record.projectId === undefined ? {} : { projectId: uuidOrNull(record.projectId) }),
    };
    if (tx.role === 'authenticated' || tx.role === 'anon') {
      // platform.record_audit derives the actor from the claims for request roles; mirror that.
      const id = this.#ids.newId();
      this.rows.push({ ...normalised, actorKind: tx.actor.kind, actorUserId: tx.actor.userId, id, role: tx.role });
      return id;
    }
    const id = this.#ids.newId();
    this.rows.push({ ...normalised, id, role: tx.role });
    return id;
  }
}

/**
 * Parameters from a fixture (33 §7.3 item 4: `withParameters({ 'C4.appeal_sla_business_days': 10 })`).
 * A missing key fails closed with `PLATFORM.PARAMETER_MISSING` (26 §4.5 step 1).
 */
export function withParameters(values: Readonly<Record<string, unknown>>, effectiveFrom = '2026-01-01T00:00:00.000Z'): ParameterReader {
  return {
    async getParameter<T>(key: string): Promise<Result<ResolvedParameter<T>>> {
      if (!(key in values)) return fail({ code: 'PLATFORM.PARAMETER_MISSING', category: 'precondition', details: { key } });
      return ok({ key, value: values[key] as T, versionNo: 1, effectiveFrom: instant(effectiveFrom), source: isCommitmentParameterKey(key) ? 'commitment' : 'config' });
    },
  };
}

/** Flags from a fixture; unknown keys evaluate to false. */
export function withFlags(values: Readonly<Record<string, boolean | string>> = {}): FlagsClient {
  return {
    async evaluate<K extends string>(keys: readonly K[]) {
      return Object.fromEntries(keys.map((k) => [k, values[k] ?? false])) as Record<K, boolean | string>;
    },
  };
}

/** Every state of a release flag, for `describe.each(flagStates('labs.workflow_designer'))` (33 §12.2 item 4). */
export function flagStates(key: string): { name: string; flags: FlagsClient }[] {
  return [
    { name: `${key}=off`, flags: withFlags({ [key]: false }) },
    { name: `${key}=on`, flags: withFlags({ [key]: true }) },
  ];
}
