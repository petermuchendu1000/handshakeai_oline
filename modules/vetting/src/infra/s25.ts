/**
 * S-25 "Email set: application" (08 S-25) as this module renders it for the A-03 preview and the Decision Record
 * snapshot when 22's `comms.RenderPractitionerNotice` is not registered yet (the fallback IAM uses for its sign-in
 * email, 37 §3). 22 owns delivery and the published templates; these compiled-in versions carry their own template
 * version id, so a snapshot always says which text the practitioner was shown.
 * Copy follows the playbook lexicon: "paid qualification", "score band", "ask for a review"; no banned words.
 */
import type { CommandContext } from '@pantheons/kernel';
import { callUpstream, RenderPractitionerNotice } from './upstream';
import { sha256Hex } from './hash';

export type S25Message = '25.1' | '25.2' | '25.3' | '25.4' | '25.5' | '25.6' | '25.7' | '25.8' | 'need_info';

export interface S25Facts {
  readonly ref: string;
  readonly targetLabel: string;
  readonly decidedByRoleLabel?: string | null;
  readonly decisionDueOn?: string | null;
  readonly bandLabel?: string | null;
  readonly thresholdLabel?: string | null;
  readonly reasonLabel?: string | null;
  readonly reasoning?: string | null;
  readonly whatWouldChange?: string | null;
  readonly reviewDeadlineOn?: string | null;
  readonly reapplyAvailableOn?: string | null;
  readonly requestedItem?: string | null;
  readonly decisionRecordRef?: string | null;
}

export const S25_FALLBACK_TEMPLATE_VERSION = 'vetting.s25.fallback.v1';

const NOTIFICATION_TYPES: Record<S25Message, string> = {
  '25.1': 'vetting.application_received',
  '25.2': 'vetting.step_needs_action',
  '25.3': 'vetting.qualification_ready',
  '25.4': 'vetting.waiting_update',
  '25.5': 'vetting.decision_admitted',
  '25.6': 'vetting.decision_declined',
  '25.7': 'vetting.decision_waitlisted',
  '25.8': 'vetting.review_outcome',
  need_info: 'vetting.information_requested',
};

function line(label: string, value: string | null | undefined): string | null {
  return value ? `${label}: ${value}` : null;
}

/** The compiled-in S-25 texts (subject, plain-text body). */
export function renderS25Fallback(message: S25Message, f: S25Facts): { subject: string; text: string } {
  const facts = (rows: (string | null)[]) => rows.filter((r): r is string => r !== null).join('\n');
  switch (message) {
    case '25.6':
      return {
        subject: `Our decision on your ${f.targetLabel} application`,
        text: [
          `We have decided not to admit you to ${f.targetLabel} at this time. A person made this decision.`,
          facts([line('Score band', f.bandLabel), line('Threshold', f.thresholdLabel), line('Main reason', f.reasonLabel), line('Decided by', f.decidedByRoleLabel), line('Decision Record', f.decisionRecordRef)]),
          f.reasoning ? `Reasons\n${f.reasoning}` : null,
          f.whatWouldChange ? `What would change this\n${f.whatWouldChange}` : null,
          f.reviewDeadlineOn ? `You can ask for a review until ${f.reviewDeadlineOn}. A reviewer who was not involved in this decision reads it.` : 'You can ask for a review.',
          f.reapplyAvailableOn ? `You can apply again from ${f.reapplyAvailableOn}.` : null,
          `Application ${f.ref}. See the reasons and ask for a review in your application.`,
        ].filter((p): p is string => p !== null).join('\n\n'),
      };
    case '25.7':
      return {
        subject: `You qualified; the ${f.targetLabel} panel is full for now`,
        text: [
          `A person reviewed your application and you are in line for the next opening. We do not admit more practitioners than forecast work supports.`,
          facts([line('Score band', f.bandLabel), line('Decided by', f.decidedByRoleLabel), line('Decision Record', f.decisionRecordRef)]),
          f.reasoning ? `Reasons\n${f.reasoning}` : null,
          f.whatWouldChange ? `What would change this\n${f.whatWouldChange}` : null,
          f.reviewDeadlineOn ? `You can ask for a review until ${f.reviewDeadlineOn}.` : 'You can ask for a review.',
          `Application ${f.ref}. See the expected wait in your application.`,
        ].filter((p): p is string => p !== null).join('\n\n'),
      };
    case '25.5':
      return {
        subject: `You're on the ${f.targetLabel} panel`,
        text: [
          `A person reviewed your application and admitted you to ${f.targetLabel}.`,
          facts([line('Score band', f.bandLabel), line('Decided by', f.decidedByRoleLabel), line('Decision Record', f.decisionRecordRef)]),
          f.reasoning ? `Reasons\n${f.reasoning}` : null,
          `Application ${f.ref}. See your panel for what happens next.`,
        ].filter((p): p is string => p !== null).join('\n\n'),
      };
    case 'need_info':
      return {
        subject: `Your application needs one thing: ${f.requestedItem ?? 'more information'}`,
        text: [
          `A person reviewing your ${f.targetLabel} application needs one more item before deciding.`,
          facts([line('What we need', f.requestedItem), line('Asked by', f.decidedByRoleLabel)]),
          f.reasoning ? `Why\n${f.reasoning}` : null,
          `The decision clock is paused while we wait for you; it resumes when you send it. Application ${f.ref}.`,
        ].filter((p): p is string => p !== null).join('\n\n'),
      };
    case '25.1':
      return { subject: `We've got your application for ${f.targetLabel}`, text: [`Application ${f.ref}.`, facts([line('Expected decision by', f.decisionDueOn), line('Decided by', f.decidedByRoleLabel)]), 'A person reviews every application.'].filter((p) => p !== '').join('\n\n') };
    default:
      return { subject: `Update on your application ${f.ref}`, text: `Application ${f.ref} for ${f.targetLabel}.` };
  }
}

/**
 * Renders through 22 when it is registered (the published template), else the compiled-in fallback. Returns the
 * DR snapshot shape of 18 §5.1 (template version, channel, text, sha256).
 */
export async function renderS25(ctx: Pick<CommandContext, 'query' | 'tx'>, message: S25Message, facts: S25Facts): Promise<{ templateVersionId: string; channel: 'email'; subject: string; text: string; sha256: string }> {
  // 22's input key is `typeKey` (the local descriptor this replaces said `notificationType`, so every render
  // failed input validation inside 22 and every S-25 notice silently used the fallback below), and 22 answers
  // `subject: string | null` — an email needs one, so a template without a subject keeps the fallback's.
  const rendered = await callUpstream(ctx.query, ctx.tx, RenderPractitionerNotice, { typeKey: NOTIFICATION_TYPES[message], locale: 'en', facts: { ...facts } });
  const fallback = renderS25Fallback(message, facts);
  if (rendered.available) {
    const subject = rendered.value.subject ?? fallback.subject;
    return { templateVersionId: rendered.value.templateVersionId, channel: 'email', subject, text: rendered.value.textBody, sha256: await sha256Hex(`${subject}\n\n${rendered.value.textBody}`) };
  }
  return { templateVersionId: S25_FALLBACK_TEMPLATE_VERSION, channel: 'email', subject: fallback.subject, text: fallback.text, sha256: await sha256Hex(`${fallback.subject}\n\n${fallback.text}`) };
}

export function messageForOutcome(outcome: 'admit' | 'waitlist' | 'decline' | 'need_info'): S25Message {
  return outcome === 'admit' ? '25.5' : outcome === 'waitlist' ? '25.7' : outcome === 'decline' ? '25.6' : 'need_info';
}
