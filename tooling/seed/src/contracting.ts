/**
 * Contracting a seeded project: the L-02 scope, the L-03 statement of work, and both signatures (13 §3.3, §3.4,
 * §3.6, §3.7, §4.2, §4.3; blueprint L-02, L-03).
 *
 * `labs.OpenEngagement` refuses until the project's phase allows and the SOW is signed (13 §4.8 item 2, §3.13:
 * "project phase in `panel_forming`, `pilot`, `production`; … SOW signed"). Nothing but this path produces either:
 * the phase machine (13 §3.4) moves `scoping → contracting` only inside `SendSow`, and `contracting →
 * panel_forming` only inside `SignSow`/`ApplySignatureEnvelopeResult` on full execution. A seeder that creates a
 * project and then defines an engagement therefore leaves the project in `scoping` with no SOW, and every
 * engagement it defines is unopenable. `DefineEngagement` also copies `wind_down_billing` from the signed SOW
 * version (13 §4.8 item 1, `35` R-104), so the SOW must be signed *before* the engagement is defined, not merely
 * before it is opened — otherwise the engagement silently carries the `absorbed` default whatever the lab agreed.
 *
 * Every row here is a command's output, as 90 §7.2 requires. Raw SQL is used only to read back the scope id and
 * the per-step `lock_version` that `SaveScopeStep` demands (L-02 co-editing, 13 §4.2 item 1) and the content hash
 * a signature is bound to — reads, never writes.
 *
 * The clause text is deliberately plain and obviously synthetic (33 §3.5 "Fictional only"). It must also survive
 * `SendSow`'s banned-word and placeholder lint (13 §4.3 item 2, `@pantheons/lexicon`), so it carries no bracketed
 * placeholder and none of the banned terms.
 */
import { DraftSowVersion, SaveScopeStep, SendSow, SignSow, StartScopeReview, SubmitScopeForReview } from '@pantheons/labs';
import type { ActorContext } from '@pantheons/kernel';
import type { SeedRuntime } from './composition';
import { StepFailure } from './steps';

/** The nine sections `SendSow` requires, with text that passes the lint (13 §4.3 item 2, `SOW_SECTIONS`). */
const SOW_BODY = {
  clauses: [
    {
      clause_key: 'scope',
      section: 'scope' as const,
      heading: 'Scope',
      legal_text:
        'Pantheons AI provides preference comparison work on the sample items of this sample project. The brief type is the pairwise comparison named in the project scope, judged against the Standard version in force for the project.',
      plain_summary: 'We compare two sample responses per item and say which one follows the Standard better.',
    },
    {
      clause_key: 'panel-requirements',
      section: 'panel_requirements' as const,
      heading: 'Panel requirements',
      legal_text:
        'The panel is drawn from practitioners verified in the field recorded in the project scope, each holding a current practice declaration and the credential requirements recorded there. Verification is by document review against the issuing register.',
      plain_summary: 'Everyone on the panel is verified in the field the scope names, and still practising.',
    },
    {
      clause_key: 'quality',
      section: 'quality' as const,
      heading: 'Quality',
      legal_text:
        'A delivery is accepted when it meets the agreement coefficient and the reference verdict accuracy recorded in this document. A batch that does not meet them is reworked at our cost and redelivered.',
      plain_summary: 'We state the bar, and we rework a batch that misses it at our own cost.',
    },
    {
      clause_key: 'standards-governance',
      section: 'standards_governance' as const,
      heading: 'Standards governance',
      legal_text:
        'The lab may change the Standard by approving and releasing a new version. Practitioners receive the published reason and a grace period before a released version applies to new briefs, and work already open stays on the version it was pinned to.',
      plain_summary: 'Standard changes are announced with a reason and a grace period, and never applied backwards.',
    },
    {
      clause_key: 'security-data',
      section: 'security_data' as const,
      heading: 'Security and data',
      legal_text:
        'Project content is held at the security tier and in the data region recorded for the project, segregated from every other tenant, and deleted after the content retention period stated in this document. A security incident affecting project content is reported to the lab within the breach notice window stated here.',
      plain_summary: 'Your content stays in its own tenant, in the stated region, and is deleted on the stated clock.',
    },
    {
      clause_key: 'practitioner-terms',
      section: 'practitioner_terms' as const,
      heading: 'Practitioner terms',
      legal_text:
        'Practitioners receive at least the notice days stated in this document before an engagement ends, and wind-down pay for any shortfall. Their rate is locked for the engagement and is never reduced. Work time is counted from focused time on an open brief; no screen capture, camera or keystroke recording is used.',
      plain_summary: 'Notice, wind-down pay, a locked rate, and no surveillance of the person.',
    },
    {
      clause_key: 'commercials',
      section: 'commercials' as const,
      heading: 'Commercials',
      legal_text:
        'The lab pays the unit prices recorded in this document, invoiced on the stated cadence and due within the stated payment terms in days. An invoice dispute never changes what a practitioner is paid.',
      plain_summary: 'Unit prices, monthly invoices, and practitioner pay that is independent of your invoice.',
    },
    {
      clause_key: 'ending-early',
      section: 'ending_early' as const,
      heading: 'Ending the project early',
      legal_text:
        'If the lab ends the project with less notice than the practitioner notice period stated in this document, the wind-down pay estimated here becomes payable for the panel then in place, billed as stated in the wind-down billing term.',
      plain_summary: 'Ending early with short notice costs wind-down pay for the panel in place, as estimated here.',
    },
    {
      clause_key: 'provenance-ip',
      section: 'provenance_ip' as const,
      heading: 'Provenance and IP',
      legal_text:
        'Each practitioner warrants that submitted work is their own and contains no material belonging to a former employer or client. Dataset documentation stating method, panel composition and Standard version is delivered with each batch.',
      plain_summary: 'Work is original, and each batch arrives with its documentation.',
    },
  ],
};

export interface ContractProjectInput {
  readonly projectId: string;
  /** Lab member with `projects:write` and `sow:approve` (role `lab_admin`), `aal2`, bound to the project's tenant. */
  readonly labActor: ActorContext;
  /** Staff `delivery_lead` (`projects:write`, `sow:write`). */
  readonly deliveryLeadActor: ActorContext;
  /** Staff `legal_approver` (`sow:approve`) — the company signatory, who signs last (13 §4.3 items 4–5). */
  readonly companySignatoryActor: ActorContext;
  /** The 11 taxonomy field ids the panel is drawn from (scope step `fields_credentials`). */
  readonly fieldIds: readonly string[];
  /** `03` brief-type codes (scope step `brief_types`). */
  readonly briefTypeCodes: readonly string[];
  readonly sectorLabel: string;
  readonly currency: string;
  /** Planned dates in the project's time zone; they select the C2 notice minimum `SendSow` enforces. */
  readonly plannedStartOn: string;
  readonly plannedEndOn: string;
  /** Must be at least the C2 minimum for the planned length, and at least the engagement's own `noticeDays`. */
  readonly practitionerNoticeDays: number;
  readonly labEndingNoticeDays: number;
  readonly contentRetentionDays: number;
  readonly securityTier: 'standard' | 'restricted';
  /** Projection inputs for the "Ending early" estimate (13 §4.3 item 1, `35` R-103). */
  readonly plannedPanelSize: number;
  readonly expectedHoursPerWeek: number;
  readonly plannedRateMinor: string;
  readonly windDownBilling: 'absorbed' | 'billed_at_cost';
}

export interface ContractedProject {
  readonly scopeId: string;
  readonly sowId: string;
  readonly sowVersionId: string;
  readonly contentSha256: string;
}

/** Unwraps a Result, failing the step with the module's own code and details (same shape as `StepContext.expect`). */
function expect<T>(label: string, result: { ok: true; value: T } | { ok: false; error: { code: string; details?: unknown } }): T {
  if (!result.ok) throw new StepFailure(`${label} → ${result.error.code}${result.error.details ? ` ${JSON.stringify(result.error.details)}` : ''}`);
  return result.value;
}

/**
 * Takes a seeded project from `scoping` to `panel_forming` with a signed initial SOW, through the real commands:
 * `SaveScopeStep` ×6 → `SubmitScopeForReview` → `StartScopeReview` → `DraftSowVersion` → `SendSow` →
 * `SignSow` (lab) → `SignSow` (company signatory).
 *
 * The project must have been created **with a scope** (`labs.CreateProject` `withScope: true`, or
 * `labs.CreateProjectScope`, or `labs.ConvertLead`): no MVP command adds a scope to a project that has none, and
 * `DraftSowVersion` for an initial SOW refuses without one (13 §3.3, §3.6).
 */
export async function contractProject(rt: SeedRuntime, input: ContractProjectInput, note: (text: string) => void): Promise<ContractedProject> {
  const scopes = await rt.sql<{ id: string }>(`select id from labs.project_scopes where project_id = $1`, [input.projectId]);
  const scopeId = scopes[0]?.id;
  if (!scopeId) {
    throw new StepFailure(
      `project ${input.projectId} has no labs.project_scopes row, and no MVP command adds one to an existing project: create it with labs.CreateProject { withScope: true } (13 §3.3)`,
    );
  }

  const answers: Record<string, Record<string, unknown>> = {
    objective: { dataPurpose: 'preference', targetBehaviour: 'Prefer the sample response that follows the sample Standard more accurately.', recurrence: 'recurring', sectorDisclosure: input.sectorLabel },
    brief_types: { briefTypeCodes: [...input.briefTypeCodes] },
    fields_credentials: { fieldIds: [...input.fieldIds], minYearsInPractice: 3, currentPracticeRequired: true },
    volume_timeline: { itemsTotal: 600, itemsPerWeek: 50, startOn: input.plannedStartOn, deadlineOn: input.plannedEndOn, rampPreference: 'steady', recruitNewPanel: true },
    quality_targets: { agreementTargetBps: 7000, referenceVerdicts: 'build_in_pilot', reviewDepthBps: 2000, authenticityLevel: 'standard' },
    security_tier: { tier: input.securityTier, retentionDays: input.contentRetentionDays },
  };
  for (const [stepKey, stepAnswers] of Object.entries(answers)) {
    const rows = await rt.sql<{ lock_version: number }>(`select lock_version from labs.project_scope_steps where scope_id = $1 and step_key = $2`, [scopeId, stepKey]);
    const saved = expect(
      `labs.SaveScopeStep(${stepKey})`,
      await rt.command(SaveScopeStep, input.labActor, { scopeId, stepKey: stepKey as never, answers: stepAnswers, lockVersion: rows[0]?.lock_version ?? 0 }),
    );
    if (!saved.isComplete) throw new StepFailure(`labs.SaveScopeStep(${stepKey}) left the step incomplete: ${saved.missing.join(', ')}`);
  }
  expect('labs.SubmitScopeForReview', await rt.command(SubmitScopeForReview, input.labActor, { scopeId }));
  expect('labs.StartScopeReview', await rt.command(StartScopeReview, input.deliveryLeadActor, { scopeId }));
  note(`scope ${scopeId} submitted and in review`);

  const drafted = expect(
    'labs.DraftSowVersion',
    await rt.command(DraftSowVersion, input.deliveryLeadActor, {
      projectId: input.projectId,
      kind: 'initial',
      title: 'Sample statement of work',
      body: SOW_BODY,
      terms: {
        currency: input.currency,
        priceModel: 'per_item',
        unitPrices: { pairwise_item: { unit: 'item', unit_price_minor: '400' } },
        priceTotalMinor: '240000',
        billingCadence: 'monthly',
        paymentTermsDays: 30,
        plannedItemsCount: 600,
        plannedStartOn: input.plannedStartOn,
        plannedEndOn: input.plannedEndOn,
        agreementTargetBps: 7000,
        reviewDepthBps: 2000,
        acceptanceCriteria: { agreement_target_bps: 7000, reference_verdict_accuracy_bps: 8000 },
        autoAcceptDays: 10,
        securityTier: input.securityTier,
        contentRetentionDays: input.contentRetentionDays,
        breachNoticeHours: 72,
        practitionerNoticeDays: input.practitionerNoticeDays,
        monitoringPolicy: 'output_only',
        labEndingNoticeDays: input.labEndingNoticeDays,
        windDownBilling: input.windDownBilling,
        payShareDisclosure: 'ledger_only',
        reworkAtOurCost: true,
        requiredLabSignatures: 1,
      },
      windDown: { plannedPanelSize: input.plannedPanelSize, expectedHoursPerWeek: input.expectedHoursPerWeek, plannedRateMinor: input.plannedRateMinor },
    }),
  );
  if (drafted.windDownEstimateMinor === null) {
    throw new StepFailure('labs.DraftSowVersion could not compute the C2 wind-down estimate from pay.CalculateWindDown(projection), and SendSow is blocked without it (13 §4.3 item 1)');
  }
  note(`sow ${drafted.sowId} v${drafted.versionNo}, wind-down estimate ${drafted.windDownEstimateMinor}`);

  const sent = expect('labs.SendSow', await rt.command(SendSow, input.deliveryLeadActor, { sowVersionId: drafted.sowVersionId }));

  // The signature is bound to the hash the signer was shown (13 §2.2 `sow_signatures.signed_content_sha256`), and
  // `reauthAt` must be fresh against the command's own clock (`labs.signature_reauth_max_age_seconds`), so it is
  // read from the injected clock rather than the Node wall clock (working agreement, hazard 1).
  const labSigned = expect(
    'labs.SignSow(lab signer)',
    await rt.command(SignSow, input.labActor, {
      sowVersionId: drafted.sowVersionId,
      typedName: 'Sample Lab Admin',
      signerTitle: 'Sample authorised signatory',
      displayedContentSha256: sent.contentSha256,
      reauthAt: rt.clock.peek(),
    }),
  );
  const executed = expect(
    'labs.SignSow(company signatory)',
    await rt.command(SignSow, input.companySignatoryActor, {
      sowVersionId: drafted.sowVersionId,
      typedName: 'Sample Company Signatory',
      signerTitle: 'Sample director',
      displayedContentSha256: sent.contentSha256,
      reauthAt: rt.clock.peek(),
    }),
  );
  if (!executed.executed) {
    throw new StepFailure(`labs.SignSow left the SOW unexecuted after the lab signature ${labSigned.signatureId} and the countersignature (13 §4.3 item 5, L11)`);
  }

  const phase = await rt.sql<{ phase: string; current_sow_id: string | null }>(`select phase, current_sow_id from labs.projects where id = $1`, [input.projectId]);
  if (phase[0]?.phase !== 'panel_forming') {
    throw new StepFailure(`a fully executed initial SOW must leave the project in panel_forming (13 §3.4), not ${phase[0]?.phase ?? 'missing'}`);
  }
  note(`sow signed, project phase ${phase[0]?.phase}`);
  return { scopeId, sowId: drafted.sowId, sowVersionId: drafted.sowVersionId, contentSha256: sent.contentSha256 };
}
