/**
 * `e2e.j2_lab_lifecycle` — journey 2 of `32` §4, the suite `32` §12.3 and `33` §7.9 name.
 *
 * §12.3: "Lead to complete: phases in order; invoice lines equal usage; deletion certificate on L-20 after
 * retention".
 *
 * ---------------------------------------------------------------------------------------------------------------
 * HOW FAR THE JOURNEY GETS TODAY. The first half of journey 2 is what `_world.ts` builds, so this suite asserts
 * that world rather than rebuilding it, and then drives journey 2's own remaining steps:
 *
 *   §4.2 Inquiry to tenant .............. RUNS (`labs.CreateProject` with a new tenant; the L-01 lead form is a
 *                                         different entry point to the same aggregate and is not driven here)
 *   §4.3 Scoping, SOW, signature ........ RUNS, both signatures, project reaches `panel_forming`
 *   §4.4 Standards, workflow, Rule Lock . RUNS (version approved by both sides, release published and effective)
 *   §4.5 Panel spec, engagement, offers . RUNS as far as the engagement being opened with a public listing;
 *                                         OFFERS are blocked (`staffing.ComposeOffer`, see j1)
 *   §4.6 Production ..................... UNREACHABLE: no offer, no placement, no worked item
 *   §4.7 Delivery batch and acceptance .. UNREACHABLE: a batch needs finalised items
 *   §4.8 Invoice and collection ......... BLOCKED: `labs.usage_records` is written from production events
 *   §4.9 Diligence ...................... not part of §12.3's assertions
 *   §4.10 Close-out and the certificate . BLOCKED: the certificate is written by `platform.execute_retention`
 *                                         over delivered content that does not exist
 *
 * The phase machine is the one part of journey 2 that can be asserted end to end today, and it is asserted from
 * `labs.project_phase_changes` — the append-only record — not from the project's current phase.
 */
import { beforeAll, expect, it } from 'vitest';
import * as labs from '@pantheons/labs';
import { describeJourney, refusal, report, Steps, type Journey } from './_harness';
import { getWorld, type Persona, type World } from './_world';

/** §4.11 rows the world's own build exercises, asserted here because journey 2 is what builds it. */
interface Row {
  readonly n: number;
  /** The row's producer events; a row naming several is satisfied by any one of them, which is its granularity. */
  readonly events: readonly string[];
  readonly consumers: readonly string[];
  readonly knownBroken?: readonly { readonly prefix: string; readonly why: string }[];
}

const ROWS: readonly Row[] = [
  { n: 1, events: ['labs.lab_org.created'], consumers: ['iam.'], knownBroken: [{ prefix: 'support.', why: '§4.11 row 1 names 24 `support.on_lab_org_created`; no support. consumer is registered for the event, so a new lab org gets no account team (24 §4, L-21). `handoffs.test.ts` `e2e.handoff_j2_01` asserts the same gap from the registry.' }] },
  { n: 2, events: ['labs.sow.signed'], consumers: ['staffing.'], knownBroken: [{ prefix: 'delivery.', why: '§4.11 row 2 names 21 `planScheduleFromSow`; the consumer IS registered and dead-letters LABS.FORBIDDEN, so a signed SOW produces no delivery schedule. See e2e.j1_practitioner_lifecycle_relay_clean.' }] },
  { n: 4, events: ['labs.standard_release.published', 'labs.standard_release.effective'], consumers: ['work.'], knownBroken: [{ prefix: 'quality.', why: '§4.11 row 4 names 16 `onReleaseEffective`; no quality. consumer is registered for either release event, so the strata of a new Standard release are never rebuilt (16 §5.4).' }] },
  { n: 6, events: ['labs.engagement.opened'], consumers: ['staffing.', 'content.'], knownBroken: [{ prefix: 'record.', why: '§4.11 row 6 names 19 `CreateSectorDefault`; the consumer IS registered and dead-letters RECORD.INPUT_INVALID on 13\'s payload, so a new engagement gets no default Record description (C11).' }] },
];

describeJourney('e2e.j2_lab_lifecycle', 'journey 2: a lab lead to a completed project (32 §4)', () => {
  let world: World;
  let j: Journey;
  let steps: Steps;
  let phases: readonly { from_phase: string | null; to_phase: string; cause: string | null }[] = [];
  let invoiceRefusal = '';
  let usageCount = 0;
  let certificateCount = 0;
  let panelSpecNote = '';

  beforeAll(async () => {
    world = await getWorld();
    j = world.j;
    steps = new Steps(j);
    const p = (key: string): Persona => world.personas[key] as Persona;
    report('e2e.j2_lab_lifecycle:');

    // §4.1's phase machine, read from the append-only record of changes rather than the current phase.
    phases = await j.sql<{ from_phase: string | null; to_phase: string; cause: string | null }>(
      `select from_phase, to_phase, cause from labs.project_phase_changes where project_id = $1 order by recorded_at, id`,
      [world.projectId],
    );

    // §4.5's panel spec. `staffing.ConfirmPanelSpec` is §4.11 row 3's producer; nothing in the world has created a
    // spec, and no command in 14 proposes one, so the row is recorded rather than asserted.
    const specs = await j.sql<{ id: string; status: string }>(`select id, status from staffing.panel_specs order by created_at desc limit 1`);
    panelSpecNote = specs[0] === undefined ? 'no staffing.panel_specs row exists and no command in 14 creates one' : `panel spec ${specs[0].id} ${specs[0].status}`;

    // §4.8's invoice. An invoice is issued from `labs.usage_allocations`, which are drawn from
    // `labs.usage_records` written by the production events of §4.6. With no production there is nothing to bill,
    // and this records exactly that, through the command rather than by inspection.
    await steps.step('invoice', async () => {
      usageCount = Number((await j.sql<{ n: string }>(`select count(*)::text as n from labs.usage_records where lab_org_id = $1`, [world.labOrgId]))[0]?.n ?? '0');
      const drafts = await j.sql<{ id: string }>(`select id from labs.invoices where lab_org_id = $1 order by created_at desc limit 1`, [world.labOrgId]);
      const invoiceId = drafts[0]?.id;
      if (invoiceId === undefined) {
        invoiceRefusal = 'no labs.invoices row exists: nothing has drafted an invoice, because there is no usage to bill';
        return;
      }
      const issued = await j.command(labs.IssueInvoice, p('finance-preparer').actor, { invoiceId });
      invoiceRefusal = issued.ok ? '' : refusal('labs.IssueInvoice', issued);
    });

    certificateCount = Number(
      (await j.sql<{ n: string }>(`select count(*)::text as n from platform.deletion_receipts where kind <> 'account_deletion'`))[0]?.n ?? '0',
    );
  }, 1_800_000);

  it('e2e.j2_lab_lifecycle — lead to complete: how far the journey runs today (32 §4, §12.3)', () => {
    report(`    phase changes: ${phases.map((r) => `${r.from_phase ?? '∅'}→${r.to_phase}`).join(', ')}`);
    report(`    ${panelSpecNote}`);
    report(`    usage records: ${usageCount}; invoice: ${invoiceRefusal || 'issued'}; non-account deletion receipts: ${certificateCount}`);
    expect(phases.length, 'the project recorded no phase change at all, so journey 2 did not start').toBeGreaterThan(0);
  });

  it('e2e.j2_lab_lifecycle_phases_in_order — §4.1\'s phase machine ran in order, and every change is contiguous with the one before it', () => {
    // §12.3's "phases in order", asserted on the append-only record: each change starts where the last one ended.
    // `labs.CreateProject` starts the project in `scoping` and records no change for it, so the first RECORDED
    // change leaves `scoping`.
    expect(phases[0]?.from_phase, 'the first recorded phase change does not start at `scoping`, which §4.1 makes the entry phase of a project with a scope').toBe('scoping');
    for (let i = 1; i < phases.length; i += 1) {
      expect(phases[i]?.from_phase, `phase change ${i} starts at ${String(phases[i]?.from_phase)} but the change before it ended at ${String(phases[i - 1]?.to_phase)}; §4.1's machine admits no jump`).toBe(phases[i - 1]?.to_phase);
    }
    // The two transitions journey 2 reaches: scoping → contracting (`SendSow`) → panel_forming (`SignSow`,
    // fully executed). §4.1's later phases (pilot, production, winding_down, complete) are the skipped test.
    expect(phases.map((r) => r.to_phase)).toEqual(['contracting', 'panel_forming']);
  });

  it.each(ROWS.map((r) => [r.n, r.events.join(' / '), r] as const))(
    'e2e.j2_lab_lifecycle_handoff_%i — %s reaches the consumers §4.11 names that are registered, and the ones it names that are broken are still broken',
    async (_n, label, row) => {
      const all = await j.receipts();
      const forRow = all.filter((r) => row.events.includes(r.eventType));
      const emitted = forRow.length === 0 ? 0 : Number((await j.sql<{ n: string }>(`select count(*)::text as n from platform.outbox_events where type = any($1::text[])`, [[...row.events]]))[0]?.n ?? '0');
      expect(emitted, `journey 2 emitted no ${label}, so §4.11 row ${row.n} was not exercised`).toBeGreaterThan(0);
      // A row naming several producer events is satisfied per consumer by any one of them (its own granularity),
      // so the assertion is "processed at least one", and the counts are reported so a miss is still visible.
      for (const prefix of row.consumers) {
        const processed = forRow.filter((r) => r.consumer.startsWith(prefix) && r.status === 'processed');
        expect(
          processed.length,
          `${prefix}* processed none of the ${emitted} ${label} events (receipts: ${forRow.map((r) => `${r.consumer}@${r.eventType}:${r.status}`).join(', ')})`,
        ).toBeGreaterThan(0);
        report(`    row ${row.n}: ${prefix}* processed ${processed.length} of ${emitted} (${[...new Set(processed.map((r) => r.eventType))].join(', ')})`);
      }
      for (const broken of row.knownBroken ?? []) {
        const processed = forRow.filter((r) => r.consumer.startsWith(broken.prefix) && r.status === 'processed').length;
        expect(
          processed,
          `${broken.prefix}* now processes ${label}, so the gap this row records is closed — delete it and update §4.11. Recorded as: ${broken.why}`,
        ).toBe(0);
        report(`    row ${row.n}: ${broken.prefix}* still broken — ${broken.why.slice(0, 110)}…`);
      }
    },
  );

  /**
   * §4.11 row 5 (`labs.workflow_version.saved` → 16 `onWorkflowSaved`, the review policy).
   *
   * NOT DRIVEN: nothing in the world saves a `labs.workflow_versions` row, and the review policy journey 1 needs
   * is activated directly by `quality.ActivateReviewPolicy` instead. §4.4 makes the workflow the lab's own
   * authoring step (L-12), which this suite does not reach because it has no lab-side workflow content to author.
   * OWED: either journey 2's §4.4 should drive `labs.SaveWorkflowVersion` with content the documents specify, or
   * §4.11 row 5 belongs to a lab-authoring suite rather than the lifecycle one.
   */
  it.skip(
    'e2e.j2_lab_lifecycle_handoff_5 — §4.11 row 5 (labs.workflow_version.saved → 16 onWorkflowSaved) — NOT DRIVEN: the world authors no workflow version, and no document states the workflow content a journey should save (OWED to 32 §4.4)',
    () => {
      expect.fail('not driven: no workflow version content is specified');
    },
  );

  it('e2e.j2_lab_lifecycle_rule_lock — the Standard release is effective and a brief configuration is pinned to a validated version (C3)', async () => {
    const [release] = await j.sql<{ status: string; effective_at: string | null }>(
      `select status, effective_at::text from labs.standard_releases where id = $1`,
      [world.standardReleaseId],
    );
    report(`    standard release ${world.standardReleaseId}: ${release?.status ?? 'missing'}, effective ${release?.effective_at ?? 'null'}`);
    expect(release?.status, 'the Standard release never became effective, so Rule Lock has no version to pin to (C3)').toBe('effective');
    // §4.4's Rule Lock: the engagement-scoped brief configuration records the Standard version it was validated
    // against, so a later release cannot change what an open brief is judged by.
    const [config] = await j.sql<{ validated_standard_version_id: string | null }>(
      `select validated_standard_version_id from work.brief_config_versions where id = $1`,
      [world.prodConfigVersionId],
    );
    expect(config?.validated_standard_version_id, 'the production brief configuration is pinned to no Standard version, so C3 Rule Lock has nothing to hold').toBe(world.standardVersionId);
  });

  it('e2e.j2_lab_lifecycle_invoice_lines_equal_usage — with no usage there is no invoice, and the equality §12.3 asserts has nothing to compare', async () => {
    // §12.3's "invoice lines equal usage". Asserted in the only direction the data allows, and the zero is
    // asserted rather than assumed: if usage appears, this test fails and the real comparison must be written.
    expect(usageCount, `labs.usage_records now holds ${usageCount} rows for this tenant; journey 2 can reach §4.8 and this test must compare invoice lines with usage allocations instead of asserting the absence`).toBe(0);
    expect(invoiceRefusal, 'an invoice was issued with no usage behind it').not.toBe('');
    const lines = await j.sql<{ n: string }>(`select count(*)::text as n from labs.invoice_lines`);
    expect(lines[0]?.n, 'invoice lines exist with no usage records behind them, which is the CF-01 failure §12.3 is about').toBe('0');
    report(`    ${invoiceRefusal}`);
  });

  it('e2e.j2_lab_lifecycle_deletion_certificate — no content-retention certificate exists yet, because no delivered content does', () => {
    // §12.3's "deletion certificate on L-20 after retention" and §4.11 row 18. `platform.execute_retention`
    // writes the receipt the L-20 certificate renders; it erases delivered batch content, and there is none.
    expect(certificateCount, `platform.deletion_receipts now holds ${certificateCount} non-account receipts; journey 2 reaches §4.10 and this test must assert the certificate's content instead of its absence`).toBe(0);
  });

  /**
   * §4.6 Production, §4.7 the delivery batch and its acceptance, §4.8 the invoice, §4.10 close-out and the L-20
   * certificate — journey 2's whole second half.
   *
   * BLOCKED BY: `staffing.ComposeOffer` → `STAFFING.DEPENDENCY_UNAVAILABLE {"cause":"offer_facts_unsourced"}` over
   * twelve `14` §4.7 `OfferTerms` fields no command can fill (asserted in
   * `e2e.j1_practitioner_lifecycle_offer_blocked`), compounded by
   * `vetting.ConvertApplicationIntent` → `VETTING.C1_STEP_TEMPLATE_INVALID`, which stops a practitioner reaching
   * a panel at all. With no placement there is no worked item, so no `quality.item.finalised`, so no
   * `delivery.batch.prepared`, no acceptance, no usage record, no invoice line and no delivered content for
   * retention to erase.
   */
  it.skip(
    'e2e.j2_lab_lifecycle_production_onward — §4.6–§4.8 and §4.10 (production, delivery batch, acceptance, invoice, close-out, L-20 deletion certificate) — BLOCKED BY staffing.ComposeOffer (offer_facts_unsourced, twelve unfillable OfferTerms fields) and vetting.ConvertApplicationIntent (VETTING.C1_STEP_TEMPLATE_INVALID): no placement, so no worked item, so no batch, no usage and no invoice',
    () => {
      expect.fail('unreachable: see e2e.j1_practitioner_lifecycle_offer_blocked and e2e.j1_practitioner_lifecycle_application_blocked');
    },
  );

  /**
   * §4.11 row 3 (`staffing.panel_spec.confirmed` → 13 `onPanelSpecConfirmed`, the pilot guard).
   *
   * NOT DRIVEN, and not because of a defect: nothing in `staffing`'s command surface creates a
   * `staffing.panel_specs` row, so there is no `panelSpecId` for `staffing.ConfirmPanelSpec` to confirm. §4.5
   * names the spec as the thing a delivery lead confirms after the SOW is signed, so either a command to propose
   * one is missing from 14 or §4.5 means a spec that `onSowSigned` writes. OWED to `14`/`32` §4.5: which.
   */
  it.skip(
    'e2e.j2_lab_lifecycle_handoff_3 — §4.11 row 3 (staffing.panel_spec.confirmed → 13 pilot guard) — BLOCKED BY no command in 14 creating a staffing.panel_specs row, so ConfirmPanelSpec has nothing to confirm (OWED: 14 adds the proposing command, or 32 §4.5 names the one that writes the spec)',
    () => {
      expect.fail('unreachable: no panel spec can be created');
    },
  );
});
