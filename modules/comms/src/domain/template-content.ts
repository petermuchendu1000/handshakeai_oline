/**
 * The first template version of every catalogue type (S-24 to S-30 and the round-2 types of 22 §2.2). These are the
 * release-authored drafts the seed migration installs (`created_by` = the nil UUID, the release) and submits for
 * review when lint passes; a comms editor (and Legal for rights types) publishes them in A-30, so the two-person rule
 * holds. Copy follows the playbook lexicon: the fact first, no thank-you headlines, no urgency, numbers only from facts.
 * Variables name fields of the type's facts query (22 §4.1 step 3); routes are the blueprint routes with `{var}`
 * for path parameters.
 */
import type { FactFormat } from './render';

export type FactRow = readonly [label: string, variable: string, format?: FactFormat];

export interface TemplateContent {
  readonly subject: string;
  readonly preheader: string;
  readonly headline: string;
  readonly body: string;
  readonly facts: readonly FactRow[];
  readonly cta: string;
  readonly route: string;
  /** Push and SMS text (≤ 90 chars). Lock-screen-private types use the generic notice line. */
  readonly push?: string;
}

const c = (subject: string, headline: string, preheader: string, body: string, facts: readonly FactRow[], cta: string, route: string, push?: string): TemplateContent =>
  push === undefined ? { subject, headline, preheader, body, facts, cta, route } : { subject, headline, preheader, body, facts, cta, route, push };

export const LOCK_SCREEN_TEXT = 'You have a notice. Open the app to read it.';

export const TEMPLATE_CONTENT: Readonly<Record<string, TemplateContent>> = {
  // ===== S-25 application =====
  'vetting.application_received': c(
    "We've got your application for {panel_name}",
    'Application received for {panel_name}',
    'Your application for {panel_name} is in. Expected decision by {expected_decision_on}.',
    'Each step shows how long it takes and whether it is paid. A person decides your application; the facts above show who.',
    [['Panel', 'panel_name'], ['Expected decision by', 'expected_decision_on', 'date'], ['Decided by', 'decider_role']],
    'See your application', '/applications/{application_id}'),
  'vetting.step_needs_action': c(
    'One step left: {step_name}', 'One step left: {step_name}', '{step_name} is still open on your application.',
    'This step is needed before a person can review your application. It shows how long it takes and whether it is paid.',
    [['Step', 'step_name'], ['Estimated time', 'step_estimate'], ['Paid', 'step_paid_label']],
    'Continue', '/applications/{application_id}'),
  'vetting.waiting_update': c(
    'Update on your application: decision now expected {expected_decision_on}', 'Decision now expected {expected_decision_on}',
    'Your application is still with a person. Expected decision: {expected_decision_on}.',
    'Nothing is needed from you right now. The reason for the date is below.',
    [['Where it is', 'stage_label'], ['Expected decision by', 'expected_decision_on', 'date'], ['Reason', 'delay_reason']],
    'See status', '/applications/{application_id}'),
  'vetting.information_requested': c(
    'We need {requested_items} for your application', 'Information needed: {requested_items}', 'A reviewer asked for {requested_items} by {respond_by_on}.',
    'Add it on your application page. We never ask for documents by email reply.',
    [['Requested', 'requested_items'], ['Respond by', 'respond_by_on', 'date']],
    'Add the information', '/applications/{application_id}'),
  'vetting.qualification_ready': c(
    'Paid qualification for {panel_name}: {estimate_range}, {rate}', 'Your paid qualification for {panel_name} is ready',
    'Paid qualification for {panel_name}: {rate}, about {estimate_range}.',
    'Take it when you are ready. There is no timer pressure, and your Work log records the time you spend.',
    [['Rate', 'rate'], ['Estimate', 'estimate_range'], ['Paid up to', 'time_cap'], ['Window closes', 'window_closes_on', 'date']],
    'Start when ready', '/qualifications'),
  'vetting.decision_declined': c(
    'Our decision on your {panel_name} application', 'Our decision on your {panel_name} application',
    'A person decided your application. Score band {band_label}; you can ask for a review until {review_deadline_on}.',
    'The specific reasons and what would change the outcome are on your result page. You can ask for a review: a person who was not involved will look again.',
    [['Score band', 'band_label'], ['Main reason', 'reason_category'], ['Decided by', 'decider_role'], ['Ask for a review by', 'review_deadline_on', 'date']],
    'See the reasons and ask for a review', '/qualifications/{qualification_attempt_id}/result'),
  'vetting.decision_admitted': c(
    "You're on the {panel_name} panel", "You're on the {panel_name} panel", 'You are admitted to {panel_name}. Expected briefs: {panel_outlook}.',
    'Your panel page shows what happens next and the published outlook for work. We do not promise work beyond that outlook.',
    [['Score band', 'band_label'], ['Decided by', 'decider_role'], ['Panel outlook', 'panel_outlook']],
    'See your panel', '/panels'),
  'vetting.decision_waitlisted': c(
    'You qualified; the {panel_name} panel is full this month', 'You qualified for {panel_name}', 'You qualified. Expected opening: {expected_opening}.',
    'We do not admit more practitioners than the work supports. Your place and the expected opening are on your application page.',
    [['Score band', 'band_label'], ['Expected opening', 'expected_opening']],
    'See expected wait', '/applications/{application_id}'),
  'vetting.decision_review_outcome': c(
    'Outcome of your review', 'Outcome of your review: {outcome_label}', 'The review of your application decision is complete: {outcome_label}.',
    'The reviewer was not involved in the original decision. Their reasoning is on your result page in their own words.',
    [['Original band', 'original_band_label'], ['Outcome', 'outcome_label'], ['Reviewed by', 'reviewer_role']],
    'Read the outcome', '/qualifications/{qualification_attempt_id}/result'),
  'vetting.checklist_reopened': c(
    'A step on your application needs attention again', 'A step needs attention again: {step_name}', '{step_name} was reopened on your application.',
    'The reason is on your application page.', [['Step', 'step_name'], ['Reason', 'reason_text']], 'Open your application', '/applications/{application_id}'),
  'vetting.qualification_submitted': c(
    'Qualification submitted: result expected by {result_due_on}', 'Qualification submitted', 'Your qualification is with a person. Result expected by {result_due_on}.',
    'Your time on it is recorded in your Work log and paid as stated.', [['Panel', 'panel_name'], ['Result expected by', 'result_due_on', 'date']], 'See your qualification', '/qualifications'),
  'vetting.qualification_ended': c(
    'Your qualification for {panel_name} has ended', 'Qualification ended: {panel_name}', 'Your qualification attempt for {panel_name} ended: {end_reason}.',
    'Any time you spent is still recorded in your Work log.', [['Panel', 'panel_name'], ['Ended because', 'end_reason']], 'See your qualifications', '/qualifications'),
  'vetting.qualification_result': c(
    'Your qualification result for {panel_name}', 'Qualification result: {panel_name}', 'Your result for {panel_name} is ready: score band {band_label}.',
    'Your result page shows how it was scored and who reviewed it.', [['Panel', 'panel_name'], ['Score band', 'band_label'], ['Reviewed by', 'reviewer_role']], 'See your result', '/qualifications/{qualification_attempt_id}/result'),
  'vetting.screening_update': c(
    'Screening conversation: {conversation_on}', 'Screening conversation on {conversation_on}', 'Your screening conversation is on {conversation_on}.',
    'A person runs the conversation and a person decides. Details are on the conversation page.', [['When', 'conversation_on', 'datetime'], ['Status', 'status_label']], 'Open the conversation', '/qualifications/{qualification_attempt_id}/conversation'),

  // ===== S-26 engagement =====
  'staffing.offer': c(
    'Offer: {engagement_title}, {rate}, about {length_label}', 'Offer: {engagement_title}', 'Offer for {engagement_title}: {rate}, {notice_days} days of notice. Respond by {respond_by_at}.',
    'Read the full terms before you accept. Declining has no effect on your Standing.',
    [['Rate', 'rate'], ['Hours per week', 'hours_per_week'], ['Notice', 'notice_label'], ['Client sector', 'client_sector'], ['Respond by', 'respond_by_at', 'datetime']],
    'Review the offer', '/offers/{offer_id}', 'Offer: {engagement_title}, {rate}. Open to review.'),
  'staffing.offer_reminder': c(
    'Your offer for {engagement_title} is open until {respond_by_at}', 'Your offer is open until {respond_by_at}', 'Your offer for {engagement_title} is open until {respond_by_at}.',
    'There is no pressure to accept. Declining has no effect on your Standing.',
    [['Rate', 'rate'], ['Notice', 'notice_label'], ['Respond by', 'respond_by_at', 'datetime']],
    'Review the offer', '/offers/{offer_id}', 'Your offer is open until {respond_by_at}.'),
  'staffing.offer_withdrawn': c(
    'The offer for {engagement_title} was withdrawn', 'Offer withdrawn: {engagement_title}', 'The offer for {engagement_title} is no longer open.',
    'The reason is on the offer page. This has no effect on your Standing.', [['Engagement', 'engagement_title'], ['Reason', 'reason_text']], 'See the offer', '/offers/{offer_id}'),
  'staffing.engagement_starts': c(
    '{engagement_title} starts {starts_on}', '{engagement_title} starts {starts_on}', 'Your engagement starts on {starts_on}.',
    'Your engagement page has the standards version, your contacts and the first briefs.',
    [['Starts', 'starts_on', 'date'], ['Standards version', 'standard_version'], ['Contact', 'contact_name']],
    'Open the engagement', '/engagements/{engagement_id}'),
  'staffing.placement_extended': c(
    '{engagement_title} is extended to {end_on}', 'Engagement extended to {end_on}', 'Your engagement {engagement_title} now runs to {end_on}.',
    'Your rate stays as agreed.', [['New end date', 'end_on', 'date'], ['Rate', 'rate']], 'Open the engagement', '/engagements/{engagement_id}'),
  'labs.standards_change_notice': c(
    'Notice: {engagement_title} standards change on {effective_on}', 'Standards change on {effective_on}', 'The standards for {engagement_title} change on {effective_on}, with {grace_days} days of grace.',
    'Changes never apply to work you have already done. The old version applies until {effective_on}.\n\nWhy: {reason_text}',
    [['Effective', 'effective_on', 'date'], ['Grace period', 'grace_days'], ['Affects past work', 'affects_past_work']],
    'See what changed', '/engagements/{engagement_id}/standards', 'Standards change on {effective_on} for {engagement_title}. See what changed.'),
  'lab.standards_change': c(
    'Standards change effective: version {standard_version}', 'Standards version {standard_version} is effective', 'Version {standard_version} took effect after practitioner notice.',
    'The changelog shows which items were done under each version.', [['Version', 'standard_version'], ['Effective', 'effective_on', 'date'], ['Grace applied', 'grace_days']],
    'See changelog', '/projects/{project_id}/standards'),
  'labs.standards_change_withdrawn': c(
    'The standards change for {engagement_title} is withdrawn', 'Standards change withdrawn', 'The standards change announced for {engagement_title} will not take effect.',
    'You keep working to the current version.', [['Engagement', 'engagement_title'], ['Withdrawn on', 'withdrawn_on', 'date']],
    'See the standards', '/engagements/{engagement_id}/standards'),
  'labs.engagement_notice': c(
    'Notice: change to {engagement_title} from {effective_on}', 'Change to your engagement from {effective_on}', 'A change to {engagement_title} takes effect on {effective_on}, after {notice_days} days of notice.',
    'Rates are never reduced during an engagement.\n\nWhy: {reason_text}',
    [['Change', 'change_summary'], ['Effective', 'effective_on', 'date'], ['Notice', 'notice_days']],
    'See the notice', '/engagements/{engagement_id}/notices'),
  'labs.engagement_notice_withdrawn': c(
    'The notice for {engagement_title} is withdrawn', 'Notice withdrawn', 'The change announced for {engagement_title} will not happen.',
    'Your terms stay as they were.', [['Engagement', 'engagement_title'], ['Withdrawn on', 'withdrawn_on', 'date']], 'See your notices', '/engagements/{engagement_id}/notices'),
  'staffing.ending_notice': c(
    'Notice: {engagement_title} ends on {end_on}', '{engagement_title} ends on {end_on}', 'Your engagement ends on {end_on} after {notice_days} days of notice. Wind-down pay: {wind_down_amount}.',
    'The full notice, its reasons and who to talk to are on your notice page. If the reason concerns your work, you can ask for a review.',
    [['Last working day', 'end_on', 'date'], ['Notice', 'notice_days'], ['Wind-down pay', 'wind_down_amount'], ['Reason', 'reason_category'], ['Contact', 'contact_name']],
    'Read your notice', '/standing/notices/{ending_notice_id}', LOCK_SCREEN_TEXT),
  'staffing.ending_notice_amended': c(
    'Amended notice: {engagement_title} ends on {end_on}', 'Your ending notice is amended', 'Your amended notice: last day {end_on}, {notice_days} days of notice, wind-down pay {wind_down_amount}.',
    'The changes and their reasons are on your notice page.',
    [['Last working day', 'end_on', 'date'], ['Notice', 'notice_days'], ['Wind-down pay', 'wind_down_amount'], ['Reason', 'reason_category'], ['Contact', 'contact_name']],
    'Read your notice', '/standing/notices/{ending_notice_id}', LOCK_SCREEN_TEXT),
  'staffing.ending_notice_withdrawn': c(
    'Your ending notice for {engagement_title} is withdrawn', 'Ending notice withdrawn', 'The ending notice for {engagement_title} is withdrawn. Your engagement continues.',
    'Nothing changes to your terms.', [['Engagement', 'engagement_title'], ['Withdrawn on', 'withdrawn_on', 'date']], 'See the notice', '/standing/notices/{ending_notice_id}', LOCK_SCREEN_TEXT),
  'staffing.engagement_ended': c(
    '{engagement_title} has ended: your last pay and record', '{engagement_title} has ended', 'Last pay {last_pay_amount} on {last_pay_on}. A Practice Record entry was added.',
    'Your statement shows every line, including wind-down pay where it applies.',
    [['Last pay', 'last_pay_amount'], ['Paid on', 'last_pay_on', 'date'], ['Wind-down pay', 'wind_down_amount'], ['Record entry', 'record_entry_label']],
    'See your statement', '/pay/statements/{cycle_id}'),
  'staffing.panel_outlook_changed': c(
    'No briefs on {panel_name} this week; expected next: {expected_next}', 'Panel outlook changed: {panel_name}', 'Expected next briefs on {panel_name}: {expected_next}.',
    'This is our current estimate from the panel outlook. It changes when client plans change.', [['Expected next', 'expected_next'], ['Panel', 'panel_name']],
    'See panel outlook', '/panels'),
  'staffing.panel_left': c(
    'You have left the {panel_name} panel', 'You left {panel_name}', 'Your membership of {panel_name} has ended.', 'Your Practice Record stays yours.',
    [['Panel', 'panel_name'], ['Ended on', 'ended_on', 'date']], 'Go to home', '/home'),
  // Double opt-in (14 §3.4): the CTA is the confirm ROUTE, which is the only thing that moves the subscription out
  // of pending_confirmation. It used to point at /panels/{field_slug}/notify — the form itself — so the link could
  // never confirm anything and every subscription was deleted by staffing.purge_unconfirmed_waitlist.
  // `confirm_token` is the keyed MAC of the subscription id; `staffing.GetWaitlistContact` mints it at send time.
  'staffing.waitlist_confirm': c(
    'Confirm your email for {panel_name} briefs', 'Confirm your email', 'Confirm you want one email when briefs open on {panel_name}.',
    'We send one email when briefs open on this panel, and nothing else. If you do nothing, the address is deleted and you hear nothing from us.',
    [['Panel', 'panel_name']], 'Confirm my email', '/waitlist/confirm?token={confirm_token}'),
  'staffing.waitlist_opening': c(
    'Briefs are open on {panel_name}', 'Briefs are open on {panel_name}', 'Briefs are now open on {panel_name}.',
    'This is the one email you asked for. You are not subscribed to anything else.', [['Panel', 'panel_name'], ['Opened on', 'opened_on', 'date']], 'See open briefs', '/briefs'),
  'staffing.referral_update': c(
    'Referral update: {referral_status}', 'Referral update: {referral_status}', 'A referral changed status: {referral_status}.', 'Details are on your referrals page.',
    [['Status', 'referral_status']], 'See referrals', '/referrals'),

  // ===== S-27 pay =====
  'pay.statement_ready': c(
    'Your pay statement for {period_label}: {total_amount}', 'Statement ready: {period_label}, {total_amount}', 'Your pay statement for {period_label} is ready: {total_amount}.',
    'Check it against your Work log. If a line looks wrong you can raise a pay query until {dispute_window_closes_on}.',
    [['Period', 'period_label'], ['Total', 'total_amount'], ['Pay date', 'pay_on', 'date'], ['Query window closes', 'dispute_window_closes_on', 'date']],
    'See your statement', '/pay/statements/{cycle_id}'),
  'pay.paid': c(
    'Paid: {amount} sent on {sent_on}', 'Paid: {amount}', '{amount} was sent on {sent_on} to your account ending {account_last4}.',
    'Arrival depends on your bank.', [['Amount', 'amount'], ['Method', 'method_label'], ['Sent', 'sent_on', 'date'], ['Expected arrival', 'expected_arrival_on', 'date']],
    'View payment', '/pay', 'Paid: {amount} sent on {sent_on}.'),
  'pay.pay_delayed': c(
    'Your pay for {period_label} is late. New date: {new_pay_on}', 'Your pay is late. New date: {new_pay_on}', 'Your pay for {period_label} moves to {new_pay_on}. Late-pay compensation: {compensation_amount}.',
    'We are sorry this is late. Why: {reason_text}\n\nThe compensation is added to this payment. Nothing is needed from you.',
    [['Original date', 'original_pay_on', 'date'], ['New date', 'new_pay_on', 'date'], ['Compensation', 'compensation_amount']],
    'Track this payment', '/pay/late', 'Your pay is late. New date: {new_pay_on}, with compensation.'),
  'pay.payout_setup_needed': c(
    'Add your pay details so we can pay you on {pay_on}', 'Add your pay details', '{amount_waiting} is due on {pay_on}. Add pay details to receive it.',
    'Your pay is held safely until then. Nothing is forfeited.', [['Amount waiting', 'amount_waiting'], ['Pay date', 'pay_on', 'date'], ['Setup time', 'setup_estimate']],
    'Set up pay details', '/pay/setup'),
  'pay.payout_failed': c(
    "We couldn't pay into your account ending {account_last4}", "We couldn't pay into your account", '{amount} could not be paid into your account ending {account_last4}.',
    'The money stays with us, safe. We send it again on the next business day after you fix your details.',
    [['Amount', 'amount'], ["Bank's reason", 'bank_reason'], ['What to fix', 'fix_hint']], 'Update pay details', '/pay/setup', "We couldn't pay into your account. Update your details."),
  'pay.payout_method_needs_attention': c(
    'Your pay details need attention', 'Your pay details need attention', 'Your pay details need attention before the next pay date.',
    'The reason is on your pay setup page.', [['Issue', 'issue_label'], ['Next pay date', 'pay_on', 'date']], 'Check pay details', '/pay/setup'),
  'pay.dispute_update': c(
    'Update on your pay query {dispute_ref}', 'Pay query {dispute_ref}: {status_label}', 'Your pay query {dispute_ref} is now {status_label}.',
    'The reasoning is on your query page.', [['Amount held aside', 'held_amount'], ['Status', 'status_label'], ['Decided by', 'decider_role']],
    'See the query', '/pay/disputes/{dispute_id}'),
  'pay.hold_forfeited': c(
    'Outcome of the hold on {held_amount}', 'Held pay: {outcome_label}', 'The hold on {held_amount} has an outcome: {outcome_label}.',
    'The decision, its reasons and how to ask for a review are on your query page.', [['Amount', 'held_amount'], ['Outcome', 'outcome_label'], ['Decision record', 'dr_ref']],
    'See the decision', '/pay/disputes/{dispute_id}'),
  'pay.tax_document_ready': c(
    'Your {tax_year} tax document is ready', '{tax_year} tax document ready', 'Your {document_type} for {tax_year} is ready to download.', 'Download it from your pay pages.',
    [['Document', 'document_type'], ['Year', 'tax_year']], 'Download', '/pay/tax-documents'),
  'pay.tax_form_status': c(
    'Your tax form needs attention: {status_label}', 'Tax form: {status_label}', 'Your tax form status: {status_label}.', 'Your pay setup page shows what to do.',
    [['Status', 'status_label'], ['By', 'due_on', 'date']], 'Check tax form', '/pay/setup'),
  'pay.pay_rail_changed': c(
    'Change to how we pay you from {effective_on}', 'Pay method change from {effective_on}', 'The way we pay you changes on {effective_on}.',
    'Your pay setup page explains the change and any fee.', [['Effective', 'effective_on', 'date'], ['Change', 'change_summary']], 'See pay setup', '/pay/setup'),
  'security.payout_method_changed': c(
    'Your pay details were changed', 'Your pay details were changed', 'Your pay details changed on {changed_at}.',
    'If you did not make this change, open your security settings now and contact a person.', [['Changed', 'changed_at', 'datetime'], ['New account ending', 'account_last4']],
    'Check security', '/settings/security'),

  // ===== S-28 Standing =====
  'standing.account_review_opened': c(
    'Notice: a review of your account', 'A review of your account', 'An account review is open. Respond by {review_due_on}.',
    'The specific reason and evidence are on your notice page. You can ask for a review; a person who was not involved in this decision will decide.',
    [['What is restricted', 'restriction_scope'], ['Pay', 'pay_effect'], ['Reason', 'reason_category'], ['Respond by', 'review_due_on', 'date'], ['Decision record', 'dr_ref']],
    'Read the notice', '/standing/reviews/{account_review_id}', LOCK_SCREEN_TEXT),
  'standing.restriction_imposed': c(
    'Notice: a restriction on your account', 'A restriction on your account', 'A restriction applies to your account while it is reviewed. Respond by {review_due_on}.',
    'The reason, the evidence and how to ask for a review are on your notice page.',
    [['What is restricted', 'restriction_scope'], ['Pay', 'pay_effect'], ['Reason', 'reason_category'], ['Review due by', 'review_due_on', 'date'], ['Decision record', 'dr_ref']],
    'Read the notice', '/standing/reviews/{account_review_id}', LOCK_SCREEN_TEXT),
  'standing.information_requested': c(
    'We need {requested_items} for your account review by {respond_by_on}', 'Information needed for your account review', 'Your reviewer asked for {requested_items} by {respond_by_on}.',
    'Upload it securely on your review page, never by email reply. The page says why each item is needed.',
    [['Requested', 'requested_items'], ['Upload by', 'respond_by_on', 'date']], 'Upload securely', '/standing/reviews/{account_review_id}', LOCK_SCREEN_TEXT),
  'standing.response_due_soon': c(
    'Your response is due by {respond_by_on}', 'Response due by {respond_by_on}', 'Your account review response is due by {respond_by_on}.',
    'You can still add information on your review page.', [['Respond by', 'respond_by_on', 'date']], 'Open your review', '/standing/reviews/{account_review_id}', LOCK_SCREEN_TEXT),
  'standing.review_request_received': c(
    "We've received your review request", 'Review request received', 'Your review request {appeal_ref} is in. Decision due by {decision_due_on}.',
    'A person who was not involved in the original decision will decide. You can add evidence until {evidence_until_on}.',
    [['Reference', 'appeal_ref'], ['Decided by', 'reviewer_role'], ['Decision due by', 'decision_due_on', 'date']],
    'See your request', '/standing/reviews/{account_review_id}/appeal', LOCK_SCREEN_TEXT),
  'standing.appeal_extension_requested': c(
    'Your reviewer asked to extend the decision date', 'Extension requested for your review', 'Your reviewer asked to move the decision date to {proposed_due_on}.',
    'The reason is on your request page, where you can respond.', [['Current due date', 'decision_due_on', 'date'], ['Proposed date', 'proposed_due_on', 'date']],
    'See your request', '/standing/reviews/{account_review_id}/appeal', LOCK_SCREEN_TEXT),
  'standing.review_outcome': c(
    'Outcome of your account review', 'Outcome of your account review: {outcome_label}', 'Your account review has an outcome: {outcome_label}, effective {effective_on}.',
    "The reviewer's reasoning is on your outcome page in their own words, with what remains possible. Your Practice Record stays yours.",
    [['Outcome', 'outcome_label'], ['Effective', 'effective_on', 'date'], ['Pay released', 'pay_released'], ['Reviewed by', 'reviewer_role']],
    'Read the outcome', '/standing/reviews/{account_review_id}/outcome', 'The outcome of your review is ready.'),
  'standing.standing_restored': c(
    'Your account is in Good Standing', 'Your account is in Good Standing', 'Your account is in Good Standing from {effective_on}.',
    'Any held pay is released as shown.', [['Effective', 'effective_on', 'date'], ['Pay released', 'pay_released']], 'Go to Standing', '/standing', LOCK_SCREEN_TEXT),
  'standing.review_late': c(
    'Your review is taking longer than promised', 'Your review is late', 'Your review is past its due date of {original_due_on}. New expected date: {new_due_on}.',
    'Our miss is recorded and reported. The reason is on your request page.', [['Original due date', 'original_due_on', 'date'], ['New expected date', 'new_due_on', 'date']],
    'See your request', '/standing/reviews/{account_review_id}/appeal', LOCK_SCREEN_TEXT),

  // ===== Quality, record, work =====
  'quality.challenge_decided': c(
    'Your challenge on {brief_ref} has been decided', 'Challenge decided: {outcome_label}', 'Your challenge on {brief_ref} was decided: {outcome_label}.',
    'The decision and its reasoning are on the review page.', [['Brief', 'brief_ref'], ['Outcome', 'outcome_label']], 'See the decision', '/record/reviews/{review_id}/challenge',
    'Your challenge on {brief_ref} has been decided.'),
  'quality.challenge_update': c(
    'Challenge {challenge_ref}: {status_label}', 'Challenge {challenge_ref}: {status_label}', 'Your challenge is {status_label}. Decision due by {decision_due_on}.',
    'The timeline is on the challenge page.', [['Status', 'status_label'], ['Decision due by', 'decision_due_on', 'date']], 'See the challenge', '/record/reviews/{review_id}/challenge'),
  'quality.rework_requested': c(
    'Rework requested on {brief_ref}', 'Rework requested: {brief_ref}', 'A Referee asked for rework on {brief_ref}.',
    'Reasons: {reason_text}\n\nRework time is paid.', [['Brief', 'brief_ref'], ['Due by', 'due_at', 'datetime']], 'See the review', '/record/reviews/{review_id}'),
  'quality.submission_not_accepted': c(
    'Your submission on {brief_ref} was not accepted', 'Submission not accepted: {brief_ref}', 'A Referee did not accept your submission on {brief_ref}.',
    'Reasons: {reason_text}\n\nYou can challenge the review from its page.', [['Brief', 'brief_ref'], ['Reviewed by', 'reviewer_label']], 'See the review', '/record/reviews/{review_id}'),
  'quality.review_completed': c(
    'A Referee reviewed your brief {brief_ref}', 'Referee review: {brief_ref}', 'A Referee reviewed {brief_ref}: {band_label}.', 'The review is on your record.',
    [['Brief', 'brief_ref'], ['Result', 'band_label']], 'See the review', '/record/reviews/{review_id}'),
  'quality.calibration_result': c(
    'Calibration result: {result_label}', 'Calibration result: {result_label}', 'Your calibration round result: {result_label}.', 'Your calibration time is paid. Details are on the page.',
    [['Round', 'round_label'], ['Result', 'result_label']], 'See your result', '/engagements/{engagement_id}/onboarding'),
  'quality.referee_status': c(
    'Referee status: {status_label}', 'Referee status: {status_label}', 'Your Referee status for {field_name} is {status_label}.', 'Details are on your Referee page.',
    [['Field', 'field_name'], ['Status', 'status_label']], 'Open Referee page', '/referee'),
  'quality.lab_issue_raised': c(
    'Issue raised: {issue_ref}', 'Issue raised: {issue_ref}', 'An issue was raised and assigned to you: {issue_ref}.', 'The issue and its context are on the review page.',
    [['Issue', 'issue_ref'], ['Due by', 'due_at', 'datetime']], 'Open the issue', '/record/reviews/{review_id}'),
  'record.letter_update': c(
    'Reference letter: {status_label}', 'Reference letter: {status_label}', 'Your reference letter request is {status_label}.', 'Details are on your references page.',
    [['Status', 'status_label'], ['Signer', 'signer_role']], 'See references', '/record/references'),
  'record.letter_signer_task': c(
    'A reference letter is waiting for your signature', 'Reference letter to sign', 'A reference letter request is assigned to you.', 'Open it to read, sign or decline.',
    [['Requested', 'requested_on', 'date']], 'Open the request', '/record/references'),
  'record.level_changed': c(
    'Your level is now {level_label}', 'Level: {level_label}', 'Your level changed to {level_label} on {effective_on}.', 'Your level page shows what it means for briefs and rates.',
    [['Level', 'level_label'], ['Effective', 'effective_on', 'date']], 'See your level', '/record/level'),
  'record.entry_finalised': c(
    'Practice Record entry added: {entry_label}', 'Record entry added: {entry_label}', 'A Practice Record entry was added: {entry_label}.', 'It is yours to share.',
    [['Entry', 'entry_label']], 'See your record', '/record'),
  'record.entry_updated': c(
    'Practice Record entry updated: {entry_label}', 'Record entry updated', 'A Practice Record entry was updated: {entry_label}.', 'The previous version is kept.',
    [['Entry', 'entry_label']], 'See your record', '/record'),
  'record.promotion_update': c(
    'Level application: {status_label}', 'Level application: {status_label}', 'Your level application is {status_label}.', 'Details are on your level page.',
    [['Status', 'status_label']], 'See your level', '/record/level'),
  'record.promotion_decided': c(
    'Decision on your level application', 'Level application decided: {outcome_label}', 'Your level application was decided: {outcome_label}.',
    'The reasons and how to ask for a review are on your level page.', [['Outcome', 'outcome_label'], ['Decided by', 'decider_role']], 'See the decision', '/record/level'),
  'work.brief_returned': c(
    '{brief_ref} went back to the queue', '{brief_ref} went back to the queue', '{brief_ref} went back to the queue. Your recorded time is paid.', 'Your Work log shows the time.',
    [['Brief', 'brief_ref'], ['Paid time', 'paid_minutes']], 'See your Work log', '/pay/work-log'),
  'work.time_correction_decided': c(
    'Your Work log correction: {outcome_label}', 'Work log correction: {outcome_label}', 'Your time correction request was {outcome_label}.',
    'The reason and the decision record are on your Work log.', [['Outcome', 'outcome_label'], ['Time', 'delta_label'], ['Reason', 'reason_text']], 'See your Work log', '/pay/work-log'),
  'work.problem_report_update': c(
    'Problem report {report_ref}: {status_label}', 'Problem report: {status_label}', 'Your problem report {report_ref} is {status_label}.', 'Details are in the workspace.',
    [['Report', 'report_ref'], ['Status', 'status_label']], 'Open the report', '/home', LOCK_SCREEN_TEXT),

  // ===== Profile =====
  'profile.cv_parse_failed': c(
    "We couldn't read your CV", "We couldn't read your CV", 'Your CV could not be read automatically. You can fill in your profile by hand.', 'Nothing is lost; your profile page keeps what you entered.',
    [['Uploaded', 'uploaded_at', 'datetime'], ['File', 'file_label']], 'Complete your profile', '/onboarding/profile'),
  'profile.verification_update': c(
    'Verification update: {item_label}', 'Verification: {item_label} {status_label}', '{item_label} is {status_label}.', 'Your verification page shows the method and the date.',
    [['Item', 'item_label'], ['Status', 'status_label']], 'See verification', '/verify/credentials'),
  'profile.credential_needs_attention': c(
    '{item_label} needs your attention', '{item_label} needs attention', '{item_label} needs your attention.', 'Your verification page says what is needed.',
    [['Item', 'item_label'], ['Needed', 'attention_text']], 'See verification', '/verify/credentials'),
  'profile.background_check_update': c(
    'Background check: {status_label}', 'Background check: {status_label}', 'Your background check is {status_label}.', 'Details are on the background check page.',
    [['Status', 'status_label']], 'Open background check', '/verify/background'),

  // ===== IAM and security =====
  'iam.lab_invitation': c(
    "You're invited to {lab_org_name} on Pantheons AI", 'Invitation to {lab_org_name}', '{inviter_name} invited you to {lab_org_name} as {role_label}.',
    'The invitation expires on {expires_on}. Sign in with this email address to accept it.', [['Organisation', 'lab_org_name'], ['Role', 'role_label'], ['Expires', 'expires_on', 'date']],
    'Accept the invitation', '/auth'),
  'security.new_sign_in': c(
    'New sign-in to your account', 'New sign-in: {device_label}', 'New sign-in on {device_label}, {location_label}.', 'If this was not you, secure your account now.',
    [['Device', 'device_label'], ['Where', 'location_label'], ['When', 'signed_in_at', 'datetime']], 'Check security', '/settings/security',
    'New sign-in on {device_label}. Not you? Secure your account.'),
  'security.mfa_changed': c(
    'Two-step sign-in changed on your account', 'Two-step sign-in changed', 'Two-step sign-in on your account changed: {change_label}.', 'If you did not do this, secure your account now.',
    [['Change', 'change_label'], ['When', 'changed_at', 'datetime']], 'Check security', '/settings/security'),
  'security.unrecognised_sign_in': c(
    'You reported a sign-in you did not recognise', 'Unrecognised sign-in reported', 'You reported a sign-in you did not recognise. Other sessions are signed out.',
    'Check your security settings to finish securing your account.', [['Reported', 'reported_at', 'datetime']], 'Check security', '/settings/security'),
  'iam.data_export_ready': c(
    'Your data export is ready', 'Your data export is ready', 'Your data export is ready to download until {link_expires_on}.',
    'Download it from your privacy settings. We never send the file by email.', [['Ready until', 'link_expires_on', 'date']], 'Go to privacy and data', '/settings/privacy'),
  'iam.account_deletion_update': c(
    'Account deletion: {status_label}', 'Account deletion: {status_label}', 'Your account deletion is {status_label}.', 'Your delete account page shows the date and what we keep.',
    [['Status', 'status_label'], ['Date', 'deletion_on', 'date']], 'See account deletion', '/settings/delete'),
  'security.auth_magic_link': c(
    'Your Pantheons AI sign-in link and code', 'Sign in to Pantheons AI', 'Your sign-in code is inside.',
    'Your code: **{code}**\n\nThe link and code work for {valid_minutes} minutes and only once. If you did not ask to sign in, you can ignore this email.',
    [], 'Sign in', '/api/auth/confirm'),
  'security.auth_otp': c(
    'Your Pantheons AI sign-in code', 'Your sign-in code', 'Your sign-in code is inside.',
    'Your code: **{code}**\n\nThe code works for {valid_minutes} minutes and only once. If you did not ask to sign in, you can ignore this email.',
    [], 'Sign in', '/api/auth/confirm'),
  'security.auth_email_change': c(
    'Confirm your new email address', 'Confirm your new email address', 'Confirm this address for your Pantheons AI account.',
    'Your code: **{code}**\n\nIf you did not ask to change your email, secure your account from your security settings.', [], 'Confirm address', '/api/auth/confirm'),
  'security.auth_reauthentication': c(
    'Your Pantheons AI confirmation code', 'Confirm it is you', 'Your confirmation code is inside.',
    'Your code: **{code}**\n\nIt works for {valid_minutes} minutes and only once.', [], 'Continue', '/api/auth/confirm'),

  // ===== Lab notifications (S-30) =====
  'lab.delivery_ready': c(
    'Delivery ready: {batch_ref}, {item_count} items', 'Delivery ready: {batch_ref}', 'Batch {batch_ref} is ready: {item_count} items, schema {schema_version}.',
    'The datasheet and checksums are on the delivery page.', [['Batch', 'batch_ref'], ['Items', 'item_count', 'count'], ['Standards version', 'standard_version'], ['Checksum', 'manifest_sha256']],
    'Open delivery', '/projects/{project_id}/deliveries/{batch_id}'),
  'lab.quality_alert': c(
    'Quality alert: {metric_label} on {project_name}', 'Quality alert: {metric_label}', '{metric_label} is {metric_value} against a threshold of {threshold_value} (n = {sample_n}).',
    'What we are doing: {response_text}', [['Metric', 'metric_label'], ['Value vs threshold', 'value_vs_threshold'], ['Window', 'window_label'], ['n', 'sample_n'], ['Method', 'method_label']],
    'See the evidence', '/projects/{project_id}/quality'),
  'lab.authenticity_summary': c(
    'Authenticity findings: {project_name}', 'Authenticity findings for {project_name}', '{flagged_count} items flagged, confirmed by human findings.',
    'Flagged items are listed for inspection; no practitioner identifiers are included.', [['Items flagged', 'flagged_count', 'count'], ['Excluded from delivery', 'excluded_label']],
    'Review flagged items', '/projects/{project_id}/quality'),
  'lab.pilot_results': c(
    'Pilot results ready: {project_name}', 'Pilot results ready', 'Pilot agreement with your gold set: {agreement_label}.', 'The recommendation and its evidence are on the pilot page.',
    [['Agreement', 'agreement_label'], ['Recommendation', 'recommendation_label']], 'Review pilot', '/projects/{project_id}/pilot'),
  'lab.invoice_ready': c(
    'Invoice ready: {invoice_number}, {amount}', 'Invoice ready: {invoice_number}', 'Invoice {invoice_number} for {period_label}: {amount}.', 'The invoice shows the practitioner pay share.',
    [['Amount', 'amount'], ['Period', 'period_label'], ['Due', 'due_on', 'date']], 'View invoice', '/billing'),
  'lab.invoice_paid': c(
    'Payment received for {invoice_number}', 'Invoice paid: {invoice_number}', 'We received payment for invoice {invoice_number}.', 'Your billing page shows the receipt.',
    [['Invoice', 'invoice_number'], ['Amount', 'amount'], ['Received', 'paid_on', 'date']], 'View billing', '/billing'),
  'labs.invoice_overdue': c(
    'Invoice {invoice_number} is overdue', 'Invoice overdue: {invoice_number}', 'Invoice {invoice_number} for {amount} was due on {due_on}.', 'Your billing page shows the payment details.',
    [['Invoice', 'invoice_number'], ['Amount', 'amount'], ['Was due', 'due_on', 'date']], 'View invoice', '/billing'),
  'lab.webhook_endpoint_disabled': c(
    'Webhook endpoint disabled: {endpoint_host}', 'Webhook endpoint disabled', 'Deliveries to {endpoint_host} are paused: {disabled_reason_label}.',
    'Fix the receiver and enable the endpoint again; it is verified before deliveries resume.', [['Endpoint', 'endpoint_host'], ['Reason', 'disabled_reason_label']],
    'Open webhooks', '/settings/api/webhooks'),
  'lab.security_event': c(
    'Security event: {action_label}', 'Security event: {action_label}', '{action_label} on your organisation at {occurred_at}.', 'The audit log has the actor, time and region.',
    [['Action', 'action_label'], ['Actor', 'actor_label'], ['When', 'occurred_at', 'datetime']], 'View in audit log', '/audit'),
  'lab.break_glass_access': c(
    'Emergency staff access to your data', 'Emergency staff access used', 'A staff member used emergency access to your organisation at {occurred_at}.',
    'The access, its reason and its review are recorded and visible on your security page.', [['Staff role', 'staff_role'], ['When', 'occurred_at', 'datetime'], ['Reason', 'reason_text']],
    'See security', '/security'),
  'lab.scope_returned': c(
    'Your project scope needs changes', 'Project scope returned', 'Your project scope was returned with comments.', 'The comments are on the scope page.',
    [['Project', 'project_name'], ['Returned', 'returned_on', 'date']], 'Open the scope', '/projects/new'),
  'lab.standard_approval_needed': c(
    'Standards version {standard_version} needs your approval', 'Approve standards version {standard_version}', 'Version {standard_version} is waiting for your approval.',
    'Review the changes on the standards page.', [['Version', 'standard_version'], ['Submitted', 'submitted_on', 'date']], 'Review the version', '/projects/{project_id}/standards'),
  'lab.standard_version_approved': c(
    'Standards version {standard_version} approved', 'Standards version approved', 'Version {standard_version} is approved on both sides.', 'Practitioners get notice before it applies.',
    [['Version', 'standard_version']], 'See standards', '/projects/{project_id}/standards'),
  'lab.project_paused': c(
    'Project {project_name}: {status_label}', 'Project {status_label}', '{project_name} is {status_label}.', 'The project page shows the dates and what continues.',
    [['Project', 'project_name'], ['Status', 'status_label'], ['Since', 'changed_on', 'date']], 'Open the project', '/projects/{project_id}'),
  'lab.pause_deadline_reached': c(
    'Pause deadline reached: {project_name}', 'Decide on the paused project', 'The pause on {project_name} reached its deadline.', 'Resume or change the phase from the project page.',
    [['Project', 'project_name'], ['Deadline', 'deadline_on', 'date']], 'Open the project', '/projects/{project_id}'),
  'lab.item_import_result': c(
    'Item import: {status_label}', 'Item import {status_label}', 'Your item import is {status_label}: {item_count} items.', 'Details are on the project page.',
    [['Status', 'status_label'], ['Items', 'item_count', 'count']], 'Open the project', '/projects/{project_id}'),
  'lab.lab_issue_resolved': c(
    'Issue {issue_ref} resolved', 'Issue resolved: {issue_ref}', 'Issue {issue_ref} was resolved: {resolution_label}.', 'The resolution is on the issues page.',
    [['Issue', 'issue_ref'], ['Resolution', 'resolution_label']], 'See issues', '/projects/{project_id}/issues'),
  'lab.delivery_destination_failed': c(
    'Delivery destination failed: {destination_label}', 'Delivery destination failed', 'We could not deliver to {destination_label}: {failure_label}.', 'Check the destination settings.',
    [['Destination', 'destination_label'], ['Failure', 'failure_label']], 'Open deliveries', '/projects/{project_id}/deliveries'),
  'lab.delivery_schedule_changed': c(
    'Delivery schedule changed: {project_name}', 'Delivery schedule changed', 'The delivery schedule for {project_name} moved: {change_summary}.', 'The project page shows the new dates.',
    [['Project', 'project_name'], ['Change', 'change_summary']], 'See schedule', '/projects/{project_id}'),
  'lab.datasheet_corrected': c(
    'Datasheet corrected for {batch_ref}', 'Datasheet corrected', 'The datasheet for {batch_ref} is now version {datasheet_version}.', 'The delivery page lists what changed.',
    [['Batch', 'batch_ref'], ['Version', 'datasheet_version']], 'Open delivery', '/projects/{project_id}/deliveries/{batch_id}'),
  'lab.batch_content_deleted': c(
    'Batch content deleted: {batch_ref}', 'Batch content deleted', 'Content of {batch_ref} was deleted. Certificate {certificate_ref}.', 'The deletion certificate is on your security page.',
    [['Batch', 'batch_ref'], ['Certificate', 'certificate_ref']], 'See certificates', '/security'),
  'lab.batch_auto_accepted': c(
    'Batch {batch_ref} accepted automatically', 'Batch accepted automatically', '{batch_ref} was accepted when the acceptance window closed, as your SOW states.', 'The delivery page shows the batch.',
    [['Batch', 'batch_ref'], ['Accepted', 'accepted_on', 'date']], 'Open delivery', '/projects/{project_id}/deliveries/{batch_id}'),
  'lab.account_team_changed': c(
    'Your account team changed', 'Account team changed', 'Your {slot_label} contact changed.', 'Your support page shows the team.', [['Contact', 'slot_label']], 'See your team', '/support'),
  'lab.ownership_change': c(
    'Ownership update published', 'Ownership update', 'We published an ownership document.', 'It is in your diligence pack.', [['Document', 'document_title']], 'Open diligence pack', '/diligence'),
  'record.description_approval_needed': c(
    'A Practice Record description needs your approval', 'Record description to approve', 'A practitioner description of work on {project_name} needs approval.',
    'Approve, edit or decline it on the project page.', [['Project', 'project_name'], ['Due by', 'due_on', 'date']], 'Review description', '/projects/{project_id}'),
  'platform.tenant_incident_notice': c(
    'Incident affecting your data: {incident_ref}', 'Incident notice: {incident_ref}', 'An incident may affect your organisation data: {impact_label}.',
    'Status, impact and next update are on your security page.', [['Incident', 'incident_ref'], ['Status', 'status_label'], ['Started', 'started_at', 'datetime']], 'See security', '/security'),

  // ===== Visitor and topic emails =====
  'labs.lead_received': c(
    'We received your request: reply by {reply_by_on}', 'We received your request', 'A person replies by {reply_by_on}.', 'Your reference is {lead_ref}. A person reads it and replies.',
    [['Reference', 'lead_ref'], ['Reply by', 'reply_by_on', 'date']], 'Read about scoping', '/labs/scope'),
  'content.press_request_received': c(
    'We received your press request', 'Press request received', 'Your press request {request_ref} is in.', 'A person replies. Practitioners decide themselves whether to talk to you.',
    [['Reference', 'request_ref'], ['Reply by', 'reply_by_on', 'date']], 'Press page', '/press'),
  'content.document_request_received': c(
    'We received your document request', 'Document request received', 'Your document request {request_ref} is in.', 'A person reviews it.',
    [['Reference', 'request_ref'], ['Reply by', 'reply_by_on', 'date']], 'Open diligence pack', '/diligence'),
  'content.document_request_fulfilled': c(
    'Your requested document is available', 'Document available', 'The document you requested ({request_ref}) is available.', 'Open it from the diligence pack.',
    [['Reference', 'request_ref']], 'Open diligence pack', '/diligence'),
  'content.legal_change_notice': c(
    'Change to our {document_title} on {effective_on}', '{document_title} changes on {effective_on}', 'Our {document_title} changes on {effective_on}.',
    'The changes are shown side by side on the document page, before they apply.', [['Document', 'document_title'], ['Effective', 'effective_on', 'date']], 'See what changes', '/legal/terms'),
  'content.ownership_update': c(
    'Ownership update from Pantheons AI', 'Ownership update', 'We published an ownership document: {document_title}.', 'You asked to hear about ownership changes.',
    [['Document', 'document_title']], 'Read it', '/labs/independence'),
  'content.subprocessors_update': c(
    'Our subprocessor list changed', 'Subprocessor list changed', 'Our subprocessor list changes on {effective_on}.', 'You asked to hear about subprocessor changes.',
    [['Effective', 'effective_on', 'date']], 'See the list', '/legal/subprocessors'),
  'content.research_update': c(
    'New research: {document_title}', 'New research: {document_title}', 'We published {document_title}.', 'You asked to hear about new research.', [['Title', 'document_title']], 'Read it', '/research'),
  'content.open_door_request': c(
    'A journalist would like to talk to practitioners', 'Open Door request', 'A request from {outlet_label} was forwarded to you.',
    'Reply only if you want to. We never track replies, and saying nothing has no effect.', [['From', 'outlet_label'], ['Topic', 'topic_label']], 'See the request', '/settings/profile'),
  /**
   * The double opt-in confirmation for 23's topic subscriptions. Copy follows `staffing.waitlist_confirm` (the
   * identical pattern on M-19) and the wording already live on the landing page it links to
   * (`component.listConfirm.*`, `component.updateSubscription.doubleOptIn`); nothing here is new wording.
   *
   * The route takes two parameters because `/updates/confirm` reads `?s=<subscription id>&t=<token>`.
   *
   * `topic` is the stored topic key ('research', 'subprocessors', 'ownership', 'legal_changes'), because that is
   * what `content.GetSubscriptionContact` returns today. A `topic_label` fact would let this name the list in
   * words, as `content.open_door_request` already does with `topic_label` — asked of 23.
   */
  'content.subscription_confirm': c(
    'Confirm your email address', 'Confirm your email',
    'Confirm this address and you get the updates you asked for. Nothing is sent until you do.',
    'Nothing is sent to this address until you confirm it. If you do nothing, the address is deleted and you hear nothing from us. Every update we send carries a link that takes you off the list in one click.',
    [['Updates', 'topic']],
    'Confirm my email', '/updates/confirm?s={subscription_id}&t={confirm_token}'),
  'ledger.first_edition': c(
    'The first Open Ledger edition is published', 'The Open Ledger is published', 'The {quarter_label} edition of the Open Ledger is out.', 'You asked for one email when the first edition is published.',
    [['Edition', 'quarter_label']], 'Read the Ledger', '/ledger'),

  // ===== Support (24) =====
  'support.ticket_acknowledged': c(
    'We received your message: {ticket_ref}', 'Message received: {ticket_ref}', 'A person replies by {reply_by_at}.',
    'A person reads your message. Reply to this email to add to it.', [['Reference', 'ticket_ref'], ['Topic', 'topic_label'], ['Reply by', 'reply_by_at', 'datetime']],
    'See your message', '/help/tickets/{ticket_ref}'),
  'support.ticket_reply': c(
    'Reply to {ticket_ref}: {topic_label}', 'Reply from {staff_label}', '{staff_label} replied to {ticket_ref}.',
    '{reply_excerpt}', [['Reference', 'ticket_ref'], ['From', 'staff_label']], 'Open the conversation', '/help/tickets/{ticket_ref}'),
  'support.ticket_resolved': c(
    '{ticket_ref} is resolved', 'Resolved: {ticket_ref}', 'Your request {ticket_ref} is resolved. You can reopen it until {reopen_until_on}.',
    'If it is not resolved for you, reopen it or reply to this email. You can also rate the help you got.', [['Reference', 'ticket_ref'], ['Reopen until', 'reopen_until_on', 'date']],
    'Rate or reopen', '/help/tickets/{ticket_ref}'),
  'support.ticket_overdue': c(
    '{ticket_ref} is overdue, escalated to {escalated_role_label}', 'Overdue: {ticket_ref}', 'We missed the reply time for {ticket_ref}. It is escalated to {escalated_role_label}.',
    'Our miss is recorded. A person replies as soon as possible.', [['Reference', 'ticket_ref'], ['Was due', 'reply_by_at', 'datetime'], ['Escalated to', 'escalated_role_label']],
    'See your message', '/help/tickets/{ticket_ref}'),
  'support.privacy_request_received': c(
    'Privacy request received: {request_ref}', 'Privacy request received', 'Your {request_type_label} request {request_ref} is in. Response due by {due_on}.',
    'We answer within the legal time limit. You can follow it in your privacy settings.', [['Reference', 'request_ref'], ['Type', 'request_type_label'], ['Response due by', 'due_on', 'date']],
    'See your request', '/settings/privacy'),
  'support.privacy_request_decided': c(
    'Outcome of your privacy request {request_ref}', 'Privacy request {request_ref}: {outcome_label}', 'Your privacy request {request_ref} has an outcome: {outcome_label}.',
    'The response and how to complain to the supervisory authority are on your privacy page.', [['Reference', 'request_ref'], ['Outcome', 'outcome_label'], ['Decision record', 'dr_ref']],
    'Read the response', '/settings/privacy'),
  'support.advocate_assigned': c(
    'Your Practitioner Advocate is {advocate_first_name}', 'Your Practitioner Advocate', '{advocate_first_name} is your Practitioner Advocate.',
    'Your Advocate can help you with an account review. They never decide it.', [['Advocate', 'advocate_first_name']], 'See Standing', '/standing'),

  // ===== Ops (25) =====
  'ops.welfare_acknowledged': c(
    'Your welfare request is acknowledged', 'Welfare request acknowledged', 'A person has your welfare request.', 'Next steps are on your Protected Assignments page.',
    [['Acknowledged', 'acknowledged_at', 'datetime']], 'Open Protected Assignments', '/settings/protected', LOCK_SCREEN_TEXT),
  'ops.protective_lock_applied': c(
    'We locked your account to protect it', 'Your account is locked to protect it', 'We locked your account on {locked_at} to protect it.',
    'Your security page explains why and how to unlock it. Your pay is not affected by this lock.', [['Locked', 'locked_at', 'datetime'], ['Reason', 'reason_category']],
    'Check security', '/settings/security', LOCK_SCREEN_TEXT),
  'ops.protective_lock_update': c(
    'Update on the protective lock on your account', 'Protective lock: {status_label}', 'The protective lock on your account is {status_label}.', 'Your security page shows the details.',
    [['Status', 'status_label'], ['When', 'changed_at', 'datetime']], 'Check security', '/settings/security', LOCK_SCREEN_TEXT),
  'ops.protected_status': c(
    'Protected Assignments: {status_label}', 'Protected Assignments: {status_label}', 'Your Protected Assignments status: {status_label}.', 'Details are on your settings page.',
    [['Status', 'status_label']], 'Open Protected Assignments', '/settings/protected', LOCK_SCREEN_TEXT),

  // ===== Platform =====
  'platform.maintenance_scheduled': c(
    'Planned maintenance on {window_label}', 'Planned maintenance: {window_label}', 'Planned maintenance on {window_label} may affect your reservations or due dates.',
    'Time lost to our maintenance is credited to your Work log.', [['Window', 'window_label'], ['Affected', 'affected_label']], 'Go to home', '/home'),
  'comms.digest': c(
    'Your Pantheons AI digest: {item_count} updates', 'Your digest', '{item_count} updates since your last digest.', '{digest_lines}', [['Updates', 'item_count', 'count']],
    'Open notifications', '/notifications'),

  // ===== Staff alerts (ops host) =====
  'staff.reconciliation_exception': c('Reconciliation exception: {exception_label}', 'Reconciliation exception', '{exception_label} on {run_ref}.', 'Open the pay run.', [['Run', 'run_ref'], ['Exception', 'exception_label']], 'Open pay runs', '/pay/runs'),
  'staff.batch_ready': c('Batch ready for delivery: {batch_ref}', 'Batch ready: {batch_ref}', '{batch_ref} is ready for delivery checks.', 'Open the project control room.', [['Batch', 'batch_ref'], ['Items', 'item_count', 'count']], 'Open the project', '/projects/{project_id}'),
  'staff.press_request_submitted': c('New press request {request_ref}', 'Press request {request_ref}', 'A press request needs a reply.', 'Open the ops home queue.', [['Reference', 'request_ref']], 'Open ops home', '/'),
  'staff.document_request_submitted': c('New document request {request_ref}', 'Document request {request_ref}', 'A lab asked for a diligence document.', 'Open the ops home queue.', [['Reference', 'request_ref']], 'Open ops home', '/'),
  'staff.enforcement_test_failed': c('Enforcement test failed: {commitment_id}', 'Enforcement test failed', '{test_id} failed for {commitment_id}.', 'Open the commitment register.', [['Commitment', 'commitment_id'], ['Test', 'test_id']], 'Open commitments', '/commitments'),
  'staff.send_budget_threshold': c('Email budget: {kind_label}', 'Email budget: {kind_label}', '{used_count} of {limit_count} emails used this {period_label}.', 'See send capacity on the template manager.', [['Used', 'used_count', 'count'], ['Limit', 'limit_count', 'count']], 'Open template manager', '/admin/templates'),
  'staff.template_review_requested': c('Template review requested: {type_key}', 'Template review: {type_key}', 'A template version is waiting for review.', 'Open it in the template manager.', [['Type', 'type_key']], 'Open template manager', '/admin/templates'),
  'staff.access_changed': c('Your staff access changed: {change_label}', 'Staff access changed', '{change_label}: {role_label}.', 'See your grants.', [['Change', 'change_label'], ['Role', 'role_label']], 'Open access', '/admin/access'),
  'staff.access_request': c('Access request from {requester_label}', 'Access request', '{requester_label} asked for {role_label}.', 'Approve or decline it.', [['Requester', 'requester_label'], ['Role', 'role_label']], 'Open access', '/admin/access'),
  'staff.access_review_opened': c('Access review opened', 'Access review opened', 'An access review is open until {due_on}.', 'Review your items.', [['Due', 'due_on', 'date']], 'Open access', '/admin/access'),
  'staff.lab_lead_submitted': c('New lab lead {lead_ref}', 'Lab lead {lead_ref}', 'A lab asked to scope a project.', 'Reply by the date shown.', [['Lead', 'lead_ref'], ['Reply by', 'reply_by_on', 'date']], 'Open projects', '/projects'),
  'staff.scope_submitted': c('Project scope submitted: {project_name}', 'Scope submitted', 'A lab submitted a project scope.', 'Review it.', [['Project', 'project_name']], 'Open projects', '/projects'),
  'staff.sow_changes_requested': c('SOW changes requested: {project_name}', 'SOW changes requested', 'A lab asked for SOW changes.', 'Open the project.', [['Project', 'project_name']], 'Open the project', '/projects/{project_id}'),
  'staff.standard_approval_needed': c('Standards version {standard_version} needs approval', 'Standards approval needed', 'Version {standard_version} needs platform approval.', 'Open the standards.', [['Version', 'standard_version']], 'Open standards', '/projects/{project_id}/standards'),
  'staff.pause_deadline_reached': c('Pause deadline reached: {project_name}', 'Pause deadline reached', 'The pause on {project_name} reached its deadline.', 'Open the wind-down planner.', [['Project', 'project_name']], 'Open wind-down', '/projects/{project_id}/wind-down'),
  'staff.time_correction_review': c('Time correction to review', 'Time correction to review', 'A practitioner asked for a Work log correction.', 'Open the project.', [['Requested', 'requested_at', 'datetime']], 'Open the project', '/projects/{project_id}'),
  'staff.review_escalated': c('Review escalated: {review_ref}', 'Review escalated', '{review_ref} was escalated.', 'Open QA.', [['Review', 'review_ref']], 'Open QA', '/qa'),
  'staff.gold_item_disputed': c('Gold item disputed: {item_ref}', 'Gold item disputed', '{item_ref} was disputed.', 'Open gold sets.', [['Item', 'item_ref']], 'Open gold sets', '/qa/gold'),
  'staff.referee_calibration_flagged': c('Referee calibration flagged', 'Referee calibration flagged', 'A Referee calibration result needs a look.', 'Open the roster.', [['Referee', 'referee_label']], 'Open roster', '/qa/referees'),
  'staff.appeal_escalated': c('Appeal escalated: {appeal_ref}', 'Appeal escalated', '{appeal_ref} was escalated.', 'Open appeals.', [['Appeal', 'appeal_ref']], 'Open appeals', '/appeals'),
  'staff.appeal_information_added': c('New information on {appeal_ref}', 'Appeal information added', 'The practitioner added information to {appeal_ref}.', 'Open the appeal.', [['Appeal', 'appeal_ref']], 'Open the appeal', '/appeals/{appeal_id}'),
  'staff.chain_verification_failed': c('Decision chain verification failed', 'Chain verification failed', 'Verification failed for {day_label}.', 'Open the commitment register.', [['Day', 'day_label']], 'Open commitments', '/commitments'),
  'staff.promotion_decision_at_risk': c('Level decision at risk', 'Level decision at risk', 'A level decision is near its due date.', 'Open the queue.', [['Due', 'due_at', 'datetime']], 'Open referees', '/qa/referees'),
  'staff.batch_rework_requested': c('Rework requested on {batch_ref}', 'Batch rework requested', 'The lab asked for rework on {batch_ref}.', 'Open the project.', [['Batch', 'batch_ref']], 'Open the project', '/projects/{project_id}'),
  'staff.lab_p1_page': c('P1 lab request {ticket_ref}', 'P1: {ticket_ref}', 'A lab opened a P1 request: {topic_label}. Reply by {reply_by_at}.', 'Open it on the support desk.', [['Reference', 'ticket_ref'], ['Reply by', 'reply_by_at', 'datetime']], 'Open the desk', '/support/{ticket_ref}'),
  'staff.lab_p1_security_page': c('P1 security request {ticket_ref}', 'P1 security: {ticket_ref}', 'A lab opened a P1 security request. Reply by {reply_by_at}.', 'Open it on the support desk.', [['Reference', 'ticket_ref'], ['Reply by', 'reply_by_at', 'datetime']], 'Open the desk', '/support/{ticket_ref}'),
  'staff.ticket_overdue': c('Overdue: {ticket_ref}', 'Overdue: {ticket_ref}', '{ticket_ref} passed its reply time and is escalated to you.', 'Reply and record the breach explanation.', [['Reference', 'ticket_ref'], ['Was due', 'reply_by_at', 'datetime']], 'Open the ticket', '/support/{ticket_ref}'),
  'staff.ticket_assigned': c('Assigned to you: {ticket_ref}', 'Assigned: {ticket_ref}', '{ticket_ref} is assigned to you.', 'Open it on the support desk.', [['Reference', 'ticket_ref'], ['Reply by', 'reply_by_at', 'datetime']], 'Open the ticket', '/support/{ticket_ref}'),
  'staff.ticket_escalated': c('Escalated to you: {ticket_ref}', 'Escalated: {ticket_ref}', '{ticket_ref} was routed to your team.', 'Open it on the support desk.', [['Reference', 'ticket_ref']], 'Open the ticket', '/support/{ticket_ref}'),
  'staff.ticket_at_risk': c('Reply time at risk: {ticket_ref}', 'At risk: {ticket_ref}', '{ticket_ref} is close to its reply time.', 'Open the support desk.', [['Reference', 'ticket_ref']], 'Open the desk', '/support'),
  'staff.advocate_case_opened': c('An account review opened for a practitioner you advocate for', 'Advocacy case opened', 'An account review opened for a practitioner you advocate for.', 'Open the advocacy tab.', [['Review', 'account_review_ref']], 'Open the desk', '/support'),
  'staff.welfare_request_opened': c('Welfare request opened', 'Welfare request opened', 'A welfare request needs acknowledgement.', 'Open it now.', [['Opened', 'opened_at', 'datetime']], 'Open ops home', '/', LOCK_SCREEN_TEXT),
  'staff.restriction_approval_needed': c('Restriction proposal needs approval', 'Restriction approval needed', 'A case proposes a restriction.', 'Open the case.', [['Case', 'case_ref']], 'Open the case', '/trust-safety/{case_id}'),
  'staff.critical_signal': c('Critical signal recorded', 'Critical signal', 'A critical trust and safety signal was recorded.', 'Open trust and safety.', [['Signal', 'signal_ref']], 'Open trust and safety', '/trust-safety'),
  'staff.claimability_changed': c('Claimability changed: {commitment_id}', 'Claimability changed', '{commitment_id} is now {claimability_label}.', 'Open the commitment register.', [['Commitment', 'commitment_id'], ['Now', 'claimability_label']], 'Open commitments', '/commitments'),

  // ===== Training =====
  'labs.training_required': c(
    'Paid training required: {module_title}', 'Paid training: {module_title}', 'Training {module_title} is required for {engagement_title}. It is paid.',
    'Your Work log records the time.', [['Module', 'module_title'], ['Estimate', 'estimate_label'], ['Complete by', 'due_on', 'date']], 'Start training', '/engagements/{engagement_id}/training/{module_slug}'),
};

/** Variables a content row uses (declared as text unless a format says otherwise). */
export function contentVariables(content: TemplateContent): Record<string, string> {
  const out: Record<string, string> = {};
  const add = (text: string) => {
    for (const m of text.matchAll(/\{([a-z][a-z0-9_]*)\}/g)) out[m[1] as string] = 'text';
  };
  add(content.subject);
  add(content.headline);
  add(content.preheader);
  add(content.body);
  add(content.route);
  if (content.push) add(content.push);
  for (const [, variable, format] of content.facts) out[variable] = format ?? 'text';
  delete out['app_link'];
  return out;
}
