/** Output mappers shared by module 13's queries (descriptor shapes in `@pantheons/contracts/labs`). Not a query file. */
import type { ProjectRow } from '../infra/projects-repo';
import type { EngagementRow } from '../infra/engagements-repo';
import type { ReleaseRow } from '../infra/standards-repo';
import type { InvoiceRow } from '../infra/billing-repo';

export function projectSummary(p: ProjectRow) {
  return {
    projectId: p.id,
    labOrgId: p.labOrgId,
    name: p.name,
    codeName: p.codeName,
    phase: p.phase,
    phaseEnteredAt: p.phaseEnteredAt,
    isPaused: p.isPaused,
    pauseDecideByAt: p.pauseDecideByAt,
    securityTier: p.securityTier,
    archivedAt: p.archivedAt,
    createdAt: p.createdAt,
  };
}

export function engagementChip(e: EngagementRow) {
  return {
    engagementId: e.id,
    title: e.title,
    status: e.status,
    noticeDays: e.noticeDays,
    rateMinor: e.rateMinor.toString(),
    rateUnit: e.rateUnit,
    currency: e.currency,
    monitoringPolicy: e.monitoringPolicy,
    windDownBilling: e.windDownBilling,
  };
}

export function releaseInfo(r: ReleaseRow | null) {
  if (!r) return null;
  return {
    releaseId: r.id,
    changeType: r.changeType,
    reasonForPractitioners: r.reasonForPractitioners,
    publishedAt: r.publishedAt,
    effectiveAt: r.effectiveAt,
    graceEndsAt: r.graceEndsAt,
    status: r.status,
    withdrawalReason: r.withdrawalReason,
  };
}

export function invoiceRow(i: InvoiceRow) {
  return {
    invoiceId: i.id,
    invoiceNumber: i.invoiceNumber,
    kind: i.kind,
    status: i.status,
    periodStartOn: i.periodStartOn,
    periodEndOn: i.periodEndOn,
    currency: i.currency,
    subtotalMinor: i.subtotalMinor.toString(),
    taxMinor: i.taxMinor.toString(),
    totalMinor: i.totalMinor.toString(),
    amountPaidMinor: i.amountPaidMinor.toString(),
    issuedAt: i.issuedAt,
    dueOn: i.dueOn,
    paidAt: i.paidAt,
    hostedInvoiceUrl: i.hostedInvoiceUrl,
    pdfAvailable: i.pdfFileId !== null,
    correctsInvoiceId: i.correctsInvoiceId,
  };
}
