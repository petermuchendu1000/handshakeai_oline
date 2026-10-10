/**
 * View parts shared by module 12's pages: the checklist as a Stepper (E-01, E-05), status chips for application and
 * step states, the decision card (C8: outcome, reasons, what would change, the role that decided, and the review
 * route), and the outcome banner read from `?notice=`/`?error=`. No figures or names are invented; empty states
 * say what is true.
 */
import { StatusChip, Stepper, formatDate, formatEstimate, formatMoney, type Step, type StatusTone } from '@pantheons/ui';
import type { ChecklistStepView } from '@pantheons/contracts/vetting';
import type { CurrencyCode } from '@pantheons/ui';
import { t, tDynamic, errorText } from './messages';

type VettingOutcome = 'admit' | 'waitlist' | 'decline' | 'need_info';

const STEP_STATUS_TO_UI: Record<ChecklistStepView['status'], Step['status']> = {
  locked: 'locked',
  not_started: 'not_started',
  in_progress: 'in_progress',
  waiting_on_us: 'in_progress',
  needs_attention: 'attention',
  done: 'done',
  not_required: 'done',
};

/**
 * Application status → tone. `StatusChip` takes its glyph from the tone (standing = check, notice = clock,
 * review = info, restricted = alert, neutral = not started), so `decided` must not be `standing`: the outcome
 * behind it can be a decline or a waitlist, and a success tick beside "Decided" would read as admitted. The
 * outcome chip (`OutcomeChip`) carries the tone that belongs to the outcome. The ops twin of this map is
 * `applicationTone` in `app/(ops)/ops-shell/vetting/_lib/tones.ts`.
 */
const APP_STATUS_TONE: Record<string, StatusTone | 'neutral'> = {
  in_progress: 'neutral',
  under_review: 'review',
  information_requested: 'notice',
  decided: 'review',
  withdrawn: 'neutral',
};

const OUTCOME_TONE: Record<VettingOutcome, StatusTone> = {
  admit: 'standing',
  waitlist: 'review',
  decline: 'restricted',
  need_info: 'notice',
};

function stepName(s: ChecklistStepView): string {
  if ((s.kind === 'qualification' || s.kind === 'screening_conversation') && s.subjectName) {
    return tDynamic(`component.vettingStep.${s.kind}`, 'component.vettingStep.decision', { name: s.subjectName });
  }
  return tDynamic(`component.vettingStep.${s.kind}`, 'component.vettingStep.decision');
}

function payLabel(s: ChecklistStepView): string {
  if (s.isPaid && s.payRate) return `${t('E-01.paid.paid')} · ${formatMoney(s.payRate.minor, s.payRate.currency as CurrencyCode)}/hr`;
  return t('E-01.paid.unpaid');
}

export function ChecklistStepper({ steps, timeZone, hrefFor }: { steps: readonly ChecklistStepView[]; timeZone: string; hrefFor?: (s: ChecklistStepView) => string | undefined }) {
  const uiSteps: Step[] = steps.map((s) => {
    const href = hrefFor?.(s);
    return {
      id: s.stepId ?? `${s.kind}-${s.subjectId ?? 'x'}`,
      name: stepName(s),
      status: STEP_STATUS_TO_UI[s.status],
      required: s.requirement !== 'optional',
      effort: formatEstimate(s.estimateMinSeconds, s.estimateMaxSeconds),
      pay: { paid: s.isPaid, label: payLabel(s) },
      ...(s.reusedDoneAt ? { reuse: t('component.vettingReuse.done', { date: formatDate(s.reusedDoneAt, { timeZone }) }) } : {}),
      ...(href ? { href } : {}),
    };
  });
  const done = steps.filter((x) => x.status === 'done' || x.status === 'not_required').length;
  return <Stepper steps={uiSteps} label={t('E-05.detail.stepsTitle')} summary={t('E-05.detail.progress', { done, total: steps.length })} />;
}

export function AppStatusChip({ status }: { status: string }) {
  const tone = APP_STATUS_TONE[status] ?? 'neutral';
  return <StatusChip tone={tone}>{tDynamic(`component.vettingAppStatus.${status}`, 'component.vettingAppStatus.in_progress')}</StatusChip>;
}

export function OutcomeChip({ outcome }: { outcome: VettingOutcome }) {
  return <StatusChip tone={OUTCOME_TONE[outcome]}>{tDynamic(`component.vettingOutcome.${outcome}`, 'component.vettingOutcome.need_info')}</StatusChip>;
}

/** The outcome banner for a page read from `?notice=` / `?error=CODE&ref=`. */
export function Outcome({ params }: { params: Record<string, string | string[] | undefined> }) {
  const err = typeof params['error'] === 'string' ? params['error'] : null;
  const ref = typeof params['ref'] === 'string' ? params['ref'] : null;
  if (err) {
    return (
      <p className="pa-form-error" role="alert">
        {errorText(err, ref)}
      </p>
    );
  }
  return null;
}
