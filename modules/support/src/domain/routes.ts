/**
 * The contact-route catalogue (24 §2.3), declared in code and mirrored into `support.contact_routes` by the release
 * sync (support.SyncContactRoutes, 35 R-143). Targets are parameters, never literals here (00 §12.3).
 */
export const ROUTES_CATALOGUE_VERSION = 1;

export type Audience = 'practitioner' | 'lab' | 'visitor' | 'system';
export type Team = 'support' | 'advocacy' | 'finance' | 'delivery' | 'security' | 'privacy' | 'content' | 'welfare';
export type RedirectKind = 'none' | 'welfare_request' | 'pay_query_suggest' | 'standing_pages' | 'privacy_request' | 'account_recovery' | 'lab_issue_suggest';
export type Priority = 'p1' | 'p2' | 'p3' | 'p4';

export interface ContactRoute {
  readonly key: string;
  readonly audience: Audience;
  readonly alsoAudiences: readonly Audience[];
  readonly labelKey: string;
  readonly slaClockCode: string | null;
  readonly priorityRequired: boolean;
  readonly defaultPriority: Priority | null;
  readonly defaultTeam: Team;
  readonly breachEscalationRole: string;
  readonly contextLinkKinds: readonly string[];
  readonly redirectKind: RedirectKind;
  readonly aiAnswerAllowed: boolean;
  readonly allowsAal1Session: boolean;
  readonly visibleOnPageIds: readonly string[];
  readonly sortOrder: number;
}

const LAB_LINKS = ['project', 'delivery_batch', 'lab_issue', 'invoice', 'webhook_endpoint', 'incident'] as const;

const r = (key: string, audience: Audience, alsoAudiences: readonly Audience[], labelKey: string, slaClockCode: string | null, defaultTeam: Team, breachEscalationRole: string, contextLinkKinds: readonly string[], redirectKind: RedirectKind, aiAnswerAllowed: boolean, visibleOnPageIds: readonly string[], sortOrder: number, extra: Partial<Pick<ContactRoute, 'priorityRequired' | 'defaultPriority' | 'allowsAal1Session'>> = {}): ContactRoute => ({
  key, audience, alsoAudiences, labelKey, slaClockCode, defaultTeam, breachEscalationRole, contextLinkKinds, redirectKind, aiAnswerAllowed, visibleOnPageIds, sortOrder,
  priorityRequired: extra.priorityRequired ?? false, defaultPriority: extra.defaultPriority ?? null, allowsAal1Session: extra.allowsAal1Session ?? false,
});

const lab = (key: string, team: Team, role: string, sort: number, redirect: RedirectKind = 'none'): ContactRoute =>
  r(key, 'lab', [], `L-25.category.${key}`, 'SLA-SUPPORT-LAB-P3', team, role, LAB_LINKS, redirect, false, ['L-25'], sort, { priorityRequired: true, defaultPriority: 'p3' });

export const CONTACT_ROUTES: readonly ContactRoute[] = [
  r('safety_welfare', 'practitioner', [], 'E-53.topic.safety_welfare', null, 'welfare', 'welfare_lead', ['brief'], 'welfare_request', false, ['E-53'], 5),
  r('pay', 'practitioner', [], 'E-53.topic.pay', 'SLA-SUPPORT-URGENT', 'finance', 'finance_approver', ['statement', 'pay_line', 'pay_dispute'], 'pay_query_suggest', true, ['E-53'], 10),
  r('good_standing', 'practitioner', [], 'E-53.topic.good_standing', 'SLA-SUPPORT-URGENT', 'advocacy', 'practitioner_advocate', ['account_review', 'appeal', 'ending_notice', 'decision_record'], 'standing_pages', false, ['E-53', 'E-39', 'E-41', 'E-43'], 20),
  r('briefs_workspace', 'practitioner', [], 'E-53.topic.briefs_workspace', 'SLA-SUPPORT-HUMAN', 'support', 'delivery_lead', ['brief', 'submission', 'review', 'challenge'], 'none', true, ['E-53'], 30),
  r('qualifications', 'practitioner', [], 'E-53.topic.qualifications', 'SLA-SUPPORT-HUMAN', 'support', 'vetting_reviewer', ['application', 'qualification_attempt'], 'none', true, ['E-53'], 40),
  r('account_security', 'practitioner', [], 'E-53.topic.account_security', 'SLA-SUPPORT-HUMAN', 'support', 'security_admin', ['message'], 'none', true, ['E-53'], 50),
  r('account_access', 'practitioner', ['visitor'], 'S-04.topic.account_access', 'SLA-SUPPORT-URGENT', 'security', 'security_admin', [], 'account_recovery', false, ['S-04', 'E-53'], 60, { allowsAal1Session: true }),
  r('engagement_question', 'practitioner', [], 'E-53.topic.engagement_question', 'SLA-SUPPORT-HUMAN', 'delivery', 'delivery_lead', ['offer', 'engagement', 'engagement_notice', 'ending_notice'], 'none', false, ['E-17', 'E-25'], 70),
  r('something_else', 'practitioner', [], 'E-53.topic.something_else', 'SLA-SUPPORT-HUMAN', 'support', 'support_agent', ['error_ref', 'incident', 'record_entry', 'reference_letter'], 'none', true, ['E-53', 'S-07'], 80),
  r('privacy', 'practitioner', ['lab', 'visitor'], 'E-49.topic.privacy', 'SLA-PRIVACY-RESPONSE', 'privacy', 'data_owner', ['data_export', 'privacy_request'], 'privacy_request', false, ['E-49', 'S-14'], 90),
  r('visitor_general', 'visitor', [], 'M-16.topic.visitor_general', 'SLA-SUPPORT-HUMAN', 'support', 'support_agent', [], 'none', true, ['M-16'], 100),
  r('accessibility', 'visitor', ['practitioner', 'lab'], 'S-19.topic.accessibility', 'SLA-SUPPORT-HUMAN', 'support', 'support_agent', [], 'none', false, ['S-19'], 110),
  r('security_report', 'visitor', [], 'S-21.topic.security_report', 'SLA-SUPPORT-URGENT', 'security', 'security_admin', [], 'none', false, ['S-21'], 120),
  r('broken_link', 'visitor', ['practitioner', 'lab'], 'S-06.topic.broken_link', null, 'content', 'content_designer', [], 'none', false, ['S-06'], 130),
  lab('lab_delivery', 'delivery', 'delivery_lead', 200),
  lab('lab_quality', 'delivery', 'delivery_lead', 210, 'lab_issue_suggest'),
  lab('lab_standard', 'delivery', 'delivery_lead', 220),
  lab('lab_security', 'security', 'security_admin', 230),
  lab('lab_billing', 'finance', 'finance_approver', 240),
  lab('lab_access', 'delivery', 'delivery_lead', 250),
  lab('lab_other', 'delivery', 'delivery_lead', 260),
  r('system_rights_message_undelivered', 'system', [], 'A-31.route.system_rights_message_undelivered', 'SLA-SUPPORT-URGENT', 'support', 'support_agent', ['message', 'account_review', 'ending_notice'], 'none', false, [], 300),
  r('system_webhook_disabled', 'system', [], 'A-31.route.system_webhook_disabled', 'SLA-SUPPORT-LAB-P3', 'delivery', 'delivery_lead', ['webhook_endpoint'], 'none', false, ['L-25'], 310),
];

const BY_KEY = new Map(CONTACT_ROUTES.map((x) => [x.key, x]));

export function routeByKey(key: string): ContactRoute | undefined {
  return BY_KEY.get(key);
}

export function routeServes(route: Pick<ContactRoute, 'audience' | 'alsoAudiences'>, audience: Audience): boolean {
  return route.audience === audience || route.alsoAudiences.includes(audience);
}

/** Lab tickets run the tier clock of their priority (24 §2.3); other routes their own clock. */
export function tierClockCode(route: Pick<ContactRoute, 'slaClockCode' | 'audience'>, priority: Priority | null, audience: Audience): string | null {
  if (audience === 'lab' && priority !== null) return `SLA-SUPPORT-LAB-${priority.toUpperCase()}`;
  return route.slaClockCode;
}

/** The parameter that holds a clock's target (24 §2.3). */
export const CLOCK_TARGET_PARAMETER: Readonly<Record<string, string>> = {
  'SLA-SUPPORT-HUMAN': 'support.human_reply_business_hours',
  'SLA-SUPPORT-URGENT': 'support.urgent_reply_business_hours',
  'SLA-SUPPORT-LAB-P1': 'support.lab_p1_response_hours',
  'SLA-SUPPORT-LAB-P2': 'support.lab_p2_response_business_hours',
  'SLA-SUPPORT-LAB-P3': 'support.lab_p3_response_business_hours',
  'SLA-SUPPORT-LAB-P4': 'support.lab_p4_response_business_hours',
};

/** Visibility of a new lab ticket by category (24 §2.2 tickets.visibility). */
export function labVisibility(routeKey: string): 'lab_org' | 'lab_security' | 'lab_finance' {
  return routeKey === 'lab_security' ? 'lab_security' : routeKey === 'lab_billing' ? 'lab_finance' : 'lab_org';
}

/** Link kinds a lab ticket may carry (C20, I-8); mirrors support.ticket_links_guard. */
export const LAB_LINK_KINDS: readonly string[] = ['project', 'delivery_batch', 'lab_issue', 'invoice', 'webhook_endpoint', 'incident', 'error_ref', 'privacy_request', 'message'];

/** Incident component tags per route (24 §4.12). */
export const ROUTE_COMPONENTS: Readonly<Record<string, readonly string[]>> = {
  pay: ['pay_runs', 'pay_pages'],
  briefs_workspace: ['workspace', 'work_log'],
  lab_delivery: ['client_portal', 'deliveries_api'],
  lab_quality: ['client_portal', 'deliveries_api'],
  lab_standard: ['client_portal'],
  lab_security: ['client_portal'],
  lab_billing: ['client_portal'],
  lab_access: ['client_portal'],
  lab_other: ['client_portal'],
};
