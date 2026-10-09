/** SQL for templates and template versions (22 §2.2, §3.1). */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';
import type { Channel } from '../domain/catalogue';
import { RELEASE_AUTHOR, type ReleaseTemplate } from '../domain/release-templates';
import type { FactSpecRow } from '../domain/render';

export interface VersionRow {
  readonly id: string;
  readonly templateId: string;
  readonly versionNo: number;
  readonly locale: string;
  readonly status: 'draft' | 'in_review' | 'published' | 'superseded' | 'retired';
  readonly subject: string | null;
  readonly preheader: string | null;
  readonly headline: string | null;
  readonly bodySource: string;
  readonly factsSpec: FactSpecRow[];
  readonly factsQuery: string;
  readonly ctaLabel: string | null;
  readonly ctaRoute: string | null;
  readonly declaredVariables: Record<string, string>;
  readonly copyGateKeys: string[];
  readonly lintResult: Record<string, unknown>;
  readonly lintRuleVersion: number;
  readonly lintStatus: 'errors' | 'warnings' | 'pass';
  readonly warningsNote: string | null;
  readonly isAiDrafted: boolean;
  readonly contentSha256: string | null;
  readonly changeNote: string;
  readonly createdBy: string;
  readonly submittedAt: Date | null;
  readonly publishedAt: Date | null;
  readonly publishedBy: string | null;
  readonly approverRole: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly channel: Channel;
  readonly typeKey: string;
  readonly typeId: string;
  readonly isRightsTemplate: boolean;
}

const VERSION_COLUMNS = `v.id, v.template_id as "templateId", v.version_no as "versionNo", v.locale, v.status, v.subject, v.preheader,
  v.headline, v.body_source as "bodySource", v.facts_spec as "factsSpec", v.facts_query as "factsQuery", v.cta_label as "ctaLabel",
  v.cta_route as "ctaRoute", v.declared_variables as "declaredVariables", v.copy_gate_keys as "copyGateKeys",
  v.lint_result as "lintResult", v.lint_rule_version as "lintRuleVersion", v.lint_status as "lintStatus",
  v.warnings_note as "warningsNote", v.is_ai_drafted as "isAiDrafted", v.content_sha256 as "contentSha256",
  v.change_note as "changeNote", v.created_by as "createdBy", v.submitted_at as "submittedAt", v.published_at as "publishedAt",
  v.published_by as "publishedBy", v.approver_role as "approverRole", v.created_at as "createdAt", v.updated_at as "updatedAt",
  t.channel, nt.key as "typeKey", nt.id as "typeId", t.is_rights_template as "isRightsTemplate"`;

const FROM = `from comms.template_versions v join comms.templates t on t.id = v.template_id
  join comms.notification_types nt on nt.id = t.notification_type_id`;

export async function versionById(tx: DbTransaction, id: string): Promise<VersionRow | null> {
  const rows = await sqlOf(tx).unsafe<VersionRow[]>(`select ${VERSION_COLUMNS} ${FROM} where v.id = $1`, [id]);
  return rows[0] ?? null;
}

export async function publishedVersion(tx: DbTransaction, typeId: string, channel: Channel, locale = 'en'): Promise<VersionRow | null> {
  const rows = await sqlOf(tx).unsafe<VersionRow[]>(
    `select ${VERSION_COLUMNS} ${FROM} where t.notification_type_id = $1 and t.channel = $2 and t.status = 'active'
        and v.status = 'published' and v.locale = $3`,
    [typeId, channel, locale],
  );
  return rows[0] ?? null;
}

export async function versionsOfTemplate(tx: DbTransaction, templateId: string): Promise<VersionRow[]> {
  return sqlOf(tx).unsafe<VersionRow[]>(`select ${VERSION_COLUMNS} ${FROM} where v.template_id = $1 order by v.version_no desc`, [templateId]);
}

export interface TemplateListRow {
  readonly templateId: string;
  readonly typeKey: string;
  readonly channel: Channel;
  readonly linkedPageId: string;
  readonly commitments: string[];
  readonly category: string;
  readonly status: string;
  readonly isRightsTemplate: boolean;
  readonly currentVersionNo: number | null;
  readonly currentApproverRole: string | null;
  readonly latestVersionId: string | null;
  readonly latestVersionNo: number | null;
  readonly latestStatus: string | null;
  readonly latestLintStatus: string | null;
  readonly lastSentAt: Date | null;
  readonly typeStatus: string;
}

export async function listTemplates(tx: DbTransaction): Promise<TemplateListRow[]> {
  return sqlOf(tx)<TemplateListRow[]>`
    select t.id as "templateId", nt.key as "typeKey", t.channel, nt.linked_page_id as "linkedPageId", nt.commitments, nt.category,
           t.status, t.is_rights_template as "isRightsTemplate", cv.version_no as "currentVersionNo",
           cv.approver_role as "currentApproverRole", lv.id as "latestVersionId", lv.version_no as "latestVersionNo",
           lv.status as "latestStatus", lv.lint_status as "latestLintStatus", nt.status as "typeStatus",
           (select max(m.sent_at) from comms.messages m where m.template_version_id = cv.id) as "lastSentAt"
      from comms.templates t
      join comms.notification_types nt on nt.id = t.notification_type_id
      left join comms.template_versions cv on cv.id = t.current_version_id
      left join lateral (select v.* from comms.template_versions v where v.template_id = t.id order by v.version_no desc limit 1) lv on true
     order by nt.key, t.channel`;
}

export interface TemplateRow {
  readonly id: string;
  readonly notificationTypeId: string;
  readonly channel: Channel;
  readonly shellKey: string;
  readonly isRightsTemplate: boolean;
  readonly currentVersionId: string | null;
  readonly status: string;
  readonly lockVersion: number;
}

export async function templateById(tx: DbTransaction, id: string): Promise<TemplateRow | null> {
  const rows = await sqlOf(tx)<TemplateRow[]>`
    select id, notification_type_id as "notificationTypeId", channel, shell_key as "shellKey", is_rights_template as "isRightsTemplate",
           current_version_id as "currentVersionId", status, lock_version as "lockVersion"
      from comms.templates where id = ${id}`;
  return rows[0] ?? null;
}

export interface DraftContent {
  readonly subject: string | null;
  readonly preheader: string | null;
  readonly headline: string | null;
  readonly bodySource: string;
  readonly factsSpec: readonly FactSpecRow[];
  readonly factsQuery: string;
  readonly ctaLabel: string | null;
  readonly ctaRoute: string | null;
  readonly declaredVariables: Readonly<Record<string, string>>;
  readonly copyGateKeys: readonly string[];
  readonly lintResult: Record<string, unknown>;
  readonly lintRuleVersion: number;
  readonly lintStatus: 'errors' | 'warnings' | 'pass';
  readonly isAiDrafted: boolean;
  readonly changeNote: string;
}

export async function insertDraft(w: DbTransaction, templateId: string, createdBy: string, c: DraftContent): Promise<{ id: string; versionNo: number }> {
  const sql = sqlOf(w);
  const rows = await sql<{ id: string; versionNo: number }[]>`
    insert into comms.template_versions (template_id, version_no, subject, preheader, headline, body_source, facts_spec,
      facts_query, cta_label, cta_route, declared_variables, copy_gate_keys, lint_result, lint_rule_version, lint_status,
      is_ai_drafted, change_note, created_by)
    values (${templateId}, coalesce((select max(version_no) from comms.template_versions where template_id = ${templateId}), 0) + 1,
      ${c.subject}, ${c.preheader}, ${c.headline}, ${c.bodySource}, ${sql.json(c.factsSpec as never)}, ${c.factsQuery}, ${c.ctaLabel},
      ${c.ctaRoute}, ${sql.json(c.declaredVariables as never)}, ${c.copyGateKeys as string[]}, ${sql.json(c.lintResult as never)},
      ${c.lintRuleVersion}, ${c.lintStatus}, ${c.isAiDrafted}, ${c.changeNote}, ${createdBy})
    returning id, version_no as "versionNo"`;
  return rows[0] as { id: string; versionNo: number };
}

export async function updateDraft(w: DbTransaction, versionId: string, updatedAt: Date, c: DraftContent): Promise<boolean> {
  const sql = sqlOf(w);
  const r = await sql`
    update comms.template_versions set subject = ${c.subject}, preheader = ${c.preheader}, headline = ${c.headline},
      body_source = ${c.bodySource}, facts_spec = ${sql.json(c.factsSpec as never)}, facts_query = ${c.factsQuery},
      cta_label = ${c.ctaLabel}, cta_route = ${c.ctaRoute}, declared_variables = ${sql.json(c.declaredVariables as never)},
      copy_gate_keys = ${c.copyGateKeys as string[]}, lint_result = ${sql.json(c.lintResult as never)},
      lint_rule_version = ${c.lintRuleVersion}, lint_status = ${c.lintStatus}, is_ai_drafted = ${c.isAiDrafted}, change_note = ${c.changeNote}
     where id = ${versionId} and status = 'draft' and date_trunc('milliseconds', updated_at) = date_trunc('milliseconds', ${updatedAt}::timestamptz)`;
  return r.count === 1;
}

export async function submitVersion(w: DbTransaction, versionId: string, contentSha256: string): Promise<boolean> {
  const r = await sqlOf(w)`update comms.template_versions set status = 'in_review', content_sha256 = ${contentSha256}, submitted_at = now()
                           where id = ${versionId} and status = 'draft' and lint_status <> 'errors'`;
  return r.count === 1;
}

export async function supersedeVersion(w: DbTransaction, versionId: string, fromStatus: 'in_review' | 'published'): Promise<boolean> {
  const r = await sqlOf(w)`update comms.template_versions set status = 'superseded', superseded_at = now() where id = ${versionId} and status = ${fromStatus}`;
  return r.count === 1;
}

export async function publishVersion(w: DbTransaction, versionId: string, publishedBy: string, approverRole: 'comms_editor' | 'legal_approver', warningsNote: string | null): Promise<boolean> {
  const sql = sqlOf(w);
  const v = (await sql<{ templateId: string }[]>`select template_id as "templateId" from comms.template_versions where id = ${versionId}`)[0];
  if (!v) return false;
  await sql`update comms.template_versions set status = 'superseded', superseded_at = now() where template_id = ${v.templateId} and status = 'published'`;
  const r = await sql`update comms.template_versions set status = 'published', published_at = now(), published_by = ${publishedBy},
                        approver_role = ${approverRole}, warnings_note = ${warningsNote}
                       where id = ${versionId} and status = 'in_review'`;
  if (r.count !== 1) return false;
  await sql`update comms.templates set current_version_id = ${versionId} where id = ${v.templateId}`;
  return true;
}

export async function retireTemplate(w: DbTransaction, templateId: string): Promise<boolean> {
  const sql = sqlOf(w);
  await sql`update comms.template_versions set status = 'retired' where template_id = ${templateId} and status = 'published'`;
  const r = await sql`update comms.templates set status = 'retired' where id = ${templateId} and status = 'active'`;
  return r.count === 1;
}

/** Queued or deferred messages still pointing at a template (RetireTemplate guard). */
export async function queuedMessagesOfTemplate(tx: DbTransaction, templateId: string): Promise<number> {
  const rows = await sqlOf(tx)<{ n: number }[]>`
    select count(*)::int as n from comms.messages m join comms.template_versions v on v.id = m.template_version_id
     where v.template_id = ${templateId} and m.status in ('queued','deferred')`;
  return rows[0]?.n ?? 0;
}

/**
 * Release sync (22 §2.2): installs version 1 of a type's template for a channel when the type has none yet, and
 * submits it when lint passes. Existing templates are never touched (content changes go through A-30).
 */
export async function installReleaseTemplate(w: DbTransaction, typeId: string, t: ReleaseTemplate): Promise<'installed' | 'submitted' | 'exists'> {
  const sql = sqlOf(w);
  const existing = await sql<{ id: string }[]>`select id from comms.templates where notification_type_id = ${typeId} and channel = ${t.channel}`;
  if (existing.length > 0) return 'exists';
  const tpl = await sql<{ id: string }[]>`
    insert into comms.templates (notification_type_id, channel, shell_key, is_rights_template, owner_staff_id, created_by)
    values (${typeId}, ${t.channel}, ${t.shellKey}, ${t.isRights}, ${RELEASE_AUTHOR}, ${RELEASE_AUTHOR}) returning id`;
  const templateId = (tpl[0] as { id: string }).id;
  const created = await insertDraft(w, templateId, RELEASE_AUTHOR, {
    subject: t.subject, preheader: t.preheader, headline: t.headline, bodySource: t.bodySource, factsSpec: t.factsSpec, factsQuery: t.factsQuery,
    ctaLabel: t.ctaLabel, ctaRoute: t.ctaRoute, declaredVariables: t.declaredVariables, copyGateKeys: [], lintResult: t.lintJson,
    lintRuleVersion: t.lintRuleVersion, lintStatus: t.lint.status, isAiDrafted: false, changeNote: 'Release-authored first version (22 §2.2, S-24..S-30)',
  });
  if (t.contentSha256 === null) return 'installed';
  return (await submitVersion(w, created.id, t.contentSha256)) ? 'submitted' : 'installed';
}

/** The static support address (22 §4.8, 35 R-149), ensured by the release sync. */
export async function ensureStaticSupportRoute(w: DbTransaction, address: string, spamThreshold: number): Promise<void> {
  await sqlOf(w)`
    insert into comms.reply_routes (route_kind, static_address, target_module, target_type, spam_score_threshold)
    select 'static_inbound', ${address}, 'support', 'support_inbox', ${spamThreshold}
     where not exists (select 1 from comms.reply_routes where route_kind = 'static_inbound' and static_address = ${address})`;
}
