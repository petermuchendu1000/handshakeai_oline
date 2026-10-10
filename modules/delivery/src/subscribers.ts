/**
 * Events Delivery consumes (21 §5.4; normative for the registry, 35 R-032). `platform.deliver_event` runs each handler
 * in its own transaction as `systemActor(<consumer>)` with the consumer receipt first, so a redelivery is a no-op.
 * Handlers map the event to Delivery's own commands.
 */
import { executeCommand, isSystem, ok, subscribe, toUuid, type AnyCommandDefinition, type AnyEventDescriptor, type CommandEnvironment, type DomainEvent, type Result } from '@pantheons/kernel';
import { LabsProjectPhaseChanged, LabsSowSigned } from '@pantheons/contracts/labs';
import { PlatformSigningKeyCompromised } from '@pantheons/contracts/platform';
import { QualityAgreementComputed, QualityInvestigationFindingRecorded, QualityItemFinalised } from '@pantheons/contracts/quality';
import { PlanScheduleFromSow } from './commands/schedule';
import { AdvanceSchedulePhase, NoteFindingRecorded, NoteItemFinalised, ResumeBatchAgreement } from './commands/event-handlers';
import { ResignBatchManifests } from './commands/retention';

type Step = readonly [AnyCommandDefinition, unknown];
type Plan = Step | readonly Step[] | null;

const id = (v: unknown): string => toUuid(String(v));
const cmd = (c: unknown) => c as AnyCommandDefinition;
void isSystem;

async function run(env: CommandEnvironment, plan: Plan): Promise<Result<void>> {
  if (plan === null) return ok();
  const steps: readonly Step[] = Array.isArray(plan[0]) ? (plan as readonly Step[]) : [plan as Step];
  for (const [command, input] of steps) {
    const r = await executeCommand(command, env, input);
    if (!r.ok) return r;
  }
  return ok();
}

function on<D extends AnyEventDescriptor>(descriptor: D, plan: (e: DomainEvent<D['type'], Record<string, unknown>>) => Plan) {
  const consumer = `delivery.on_${descriptor.type.split('.').slice(1).join('_')}`;
  return subscribe<D, CommandEnvironment>(descriptor, consumer, { version: descriptor.version, ordered: false, maxAttempts: 10 }, async (env, event) =>
    run(env, plan(event as unknown as DomainEvent<D['type'], Record<string, unknown>>)),
  );
}

export const subscribers = [
  on(LabsSowSigned, (e) => [cmd(PlanScheduleFromSow), { projectId: id(e.payload['project_id']), sowVersionId: id(e.payload['sow_version_id']) }]),
  on(LabsProjectPhaseChanged, (e) => [cmd(AdvanceSchedulePhase), { projectId: id(e.payload['project_id']), toPhase: String(e.payload['to_phase']) }]),
  on(QualityItemFinalised, (e) => [cmd(NoteItemFinalised), { itemId: id(e.payload['item_id']), versionNo: Number(e.payload['version_no'] ?? 1) }]),
  on(QualityAgreementComputed, (e) => (e.payload['scope_kind'] === 'batch' && e.payload['delivery_batch_id'] ? [cmd(ResumeBatchAgreement), { batchId: id(e.payload['delivery_batch_id']), runId: id(e.payload['run_id']) }] : null)),
  on(QualityInvestigationFindingRecorded, (e) => [cmd(NoteFindingRecorded), { subjectPractitionerId: id(e.payload['subject_practitioner_id']), outcome: String(e.payload['outcome']) }]),
  on(PlatformSigningKeyCompromised, (e) => (e.payload['purpose'] === 'artifact' ? [cmd(ResignBatchManifests), { keyRef: String(e.payload['key_ref']) }] : null)),
] as const;
