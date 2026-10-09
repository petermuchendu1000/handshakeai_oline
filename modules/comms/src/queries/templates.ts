/** A-30 and rendering queries (22 §5.2): ListTemplates, PreviewTemplate, RenderPractitionerNotice, RenderAuthEmail. */
import { ListTemplates, PreviewTemplate, RenderAuthEmail, RenderPractitionerNotice } from '@pantheons/contracts/comms';
import { defineQuery, fail, ok } from '@pantheons/kernel';
import { authTypeKey, renderAuthEmail } from '../domain/auth-email';
import { COMMS_ERRORS } from '../domain/errors';
import { lintTemplate } from '../domain/lint';
import { bodyHash, MissingFactError, renderMessage, sampleFacts, type FactValue } from '../domain/render';
import { KNOWN_ROUTES } from '../domain/routes';
import { typeById, typeByKey } from '../infra/catalogue-repo';
import { sendCapacity } from '../infra/budget-repo';
import { readNumber } from '../infra/parameters';
import { listTemplates, publishedVersion, versionById, versionsOfTemplate } from '../infra/templates-repo';
import { hasAnyStaffRole, TEMPLATE_READERS } from '../commands/authorize';
import { APP_ORIGINS } from '../commands/notify-core';

export const listTemplatesQuery = defineQuery(ListTemplates, {
  authorize: (actor) => hasAnyStaffRole(actor, TEMPLATE_READERS) || actor.kind === 'system',
  handler: async (ctx, input) => {
    const rows = await listTemplates(ctx.tx);
    const filtered = rows.filter((r) =>
      input.filter === 'needs_review' ? r.latestStatus === 'in_review' : input.filter === 'rights' ? r.isRightsTemplate : input.filter === 'unpublished' ? r.currentVersionNo === null : true,
    );
    return ok(filtered.map((r) => ({ templateId: r.templateId, typeKey: r.typeKey, channel: r.channel, linkedPageId: r.linkedPageId, commitments: r.commitments, isRightsTemplate: r.isRightsTemplate, status: r.status, typeStatus: r.typeStatus, currentVersionNo: r.currentVersionNo, approverRole: r.currentApproverRole, latestVersionId: r.latestVersionId, latestVersionNo: r.latestVersionNo, latestStatus: r.latestStatus, lintStatus: r.latestLintStatus, lastSentAt: r.lastSentAt ? r.lastSentAt.toISOString() : null })));
  },
});

export const previewTemplateQuery = defineQuery(PreviewTemplate, {
  authorize: (actor) => hasAnyStaffRole(actor, TEMPLATE_READERS) || actor.kind === 'system',
  handler: async (ctx, input) => {
    const v = await versionById(ctx.tx, input.templateVersionId);
    if (v === null) return fail(COMMS_ERRORS.notFound);
    const type = await typeById(ctx.tx, v.typeId);
    const lint = lintTemplate({ channel: v.channel, subject: v.subject, preheader: v.preheader, headline: v.headline, body: v.bodySource, factsSpec: v.factsSpec, ctaLabel: v.ctaLabel, ctaRoute: v.ctaRoute, declaredVariables: v.declaredVariables, copyGateKeys: v.copyGateKeys }, { type: type ?? { key: v.typeKey, audience: 'practitioner', category: 'account', requiredVariables: [], isLockScreenPrivate: false, commitments: [] }, knownRoutes: KNOWN_ROUTES });
    let rendered = null;
    try {
      const m = renderMessage({ version: v, facts: { ...sampleFacts(v.declaredVariables), code: '123456', valid_minutes: 10 }, locale: 'en', timeZone: ctx.actor.timeZone, origin: type?.audience === 'lab_member' ? APP_ORIGINS.labs : type?.audience === 'staff' ? APP_ORIGINS.ops : APP_ORIGINS.app, factsAsOf: ctx.now });
      rendered = { subject: m.subject, headline: m.headline, preheader: m.preheader, text: m.textBody, facts: [...m.facts], ctaLabel: m.ctaLabel, ctaUrl: m.ctaUrl };
    } catch (error) {
      if (!(error instanceof MissingFactError)) throw error;
    }
    const history = await versionsOfTemplate(ctx.tx, v.templateId);
    return ok({
      version: { id: v.id, templateId: v.templateId, typeKey: v.typeKey, channel: v.channel, versionNo: v.versionNo, status: v.status, subject: v.subject, preheader: v.preheader, headline: v.headline, bodySource: v.bodySource, factsSpec: v.factsSpec, ctaLabel: v.ctaLabel, ctaRoute: v.ctaRoute, declaredVariables: v.declaredVariables, copyGateKeys: v.copyGateKeys, changeNote: v.changeNote, isAiDrafted: v.isAiDrafted, createdBy: v.createdBy, createdAt: v.createdAt.toISOString(), updatedAt: v.updatedAt.toISOString(), publishedBy: v.publishedBy, approverRole: v.approverRole, isRightsTemplate: v.isRightsTemplate, requiredVariables: type?.requiredVariables ? [...type.requiredVariables] : [] },
      lint: { status: lint.status, findings: [...lint.findings], ruleVersion: lint.ruleVersion },
      rendered,
      history: history.map((h) => ({ id: h.id, versionNo: h.versionNo, status: h.status, lintStatus: h.lintStatus, isAiDrafted: h.isAiDrafted, changeNote: h.changeNote, createdAt: h.createdAt.toISOString(), approverRole: h.approverRole })),
    });
  },
});

/** Synchronous, read-only: a deciding module calls it inside its own transaction (03 §2.6 rule 2, 22 §4.2). */
export const renderPractitionerNoticeQuery = defineQuery(RenderPractitionerNotice, {
  authorize: (actor) => actor.kind === 'system' || actor.kind === 'staff',
  handler: async (ctx, input) => {
    const type = await typeByKey(ctx.tx, input.typeKey);
    if (type === null) return fail(COMMS_ERRORS.notFound);
    const v = await publishedVersion(ctx.tx, type.id, 'email');
    if (v === null) return fail(COMMS_ERRORS.templateMissing);
    try {
      const m = renderMessage({ version: v, facts: input.facts as Record<string, FactValue>, locale: input.locale, timeZone: input.timeZone, origin: APP_ORIGINS.app, factsAsOf: ctx.now });
      return ok({ templateVersionId: v.id, subject: m.subject, textBody: m.textBody, htmlBody: m.htmlBody, facts: [...m.facts], bodySha256: await bodyHash(m) });
    } catch (error) {
      if (error instanceof MissingFactError) return fail({ ...COMMS_ERRORS.factsUnavailable, details: { variable: error.variable } });
      throw error;
    }
  },
});

/** 10's Send Email Hook renders sign-in emails with 22's published template (35 R-165, COM-14). */
export const renderAuthEmailQuery = defineQuery(RenderAuthEmail, {
  authorize: (actor) => actor.kind === 'system',
  handler: async (ctx, input) => {
    const type = await typeByKey(ctx.tx, authTypeKey(input.actionType));
    if (type === null) return fail(COMMS_ERRORS.templateMissing);
    const v = await publishedVersion(ctx.tx, type.id, 'email');
    if (v === null) return fail(COMMS_ERRORS.templateMissing);
    const ttl = await readNumber(ctx, 'iam.otp_ttl_seconds');
    const headroom = await readNumber(ctx, 'comms.resend_nudge_headroom');
    const r = await renderAuthEmail({ version: v, code: input.code, link: input.link, validMinutes: ttl.ok ? Math.round(ttl.value / 60) : 10, locale: input.locale, senderLine: 'Because you asked to sign in to Pantheons AI.' });
    const cap = await sendCapacity(ctx.tx, headroom.ok ? headroom.value : 20, ctx.now);
    const p0 = cap.find((c) => c.priorityClass === 'p0_auth_security');
    const p2 = cap.find((c) => c.priorityClass === 'p2_transactional');
    const capacity = p0 === undefined ? 'ok' : p0.dayRemaining <= 0 || p0.monthRemaining <= 0 ? 'exhausted' : (p2?.dayRemaining ?? 1) <= 0 ? 'reserve_only' : 'ok';
    return ok({ subject: r.subject, text: r.text, html: r.html, templateVersionId: v.id, bodySha256: r.redactedSha256, capacity });
  },
});
