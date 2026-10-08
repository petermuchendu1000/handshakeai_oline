import type { ElementType, ReactNode } from 'react';
import { Icon, type IconName } from '../icons/Icon';
import { cx } from '../internal/cx';
import { msg } from '../messages';
import { Heading, type HeadingLevel } from './Heading';

export type StepStatus = 'not_started' | 'in_progress' | 'done' | 'locked' | 'attention';

export type Step = {
  id: string;
  /** Sentence case, verb first ("Add your credentials"). */
  name: ReactNode;
  status: StepStatus;
  required: boolean;
  /** "About 3 min" or a range ("20–30 min"). Every row, no exceptions. */
  effort: ReactNode;
  /** C1: "Paid · £X/hr" or "Unpaid · under 2 min". */
  pay: { paid: boolean; label: ReactNode };
  /** "Done for a previous application on 12 Sep". */
  reuse?: ReactNode;
  href?: string;
  current?: boolean;
};

const glyph: Record<StepStatus, IconName> = {
  not_started: 'step-not-started',
  in_progress: 'step-in-progress',
  done: 'step-done',
  locked: 'lock',
  attention: 'step-attention',
};

export type StepperProps = {
  steps: readonly Step[];
  /** Context (brief or engagement name). */
  title?: ReactNode;
  headingLevel?: HeadingLevel;
  /** "3 of 6 steps · about 14 min left": the count is always shown with any progress. */
  summary: ReactNode;
  label?: string;
  linkAs?: ElementType;
  className?: string;
};

/**
 * Step rail wizard (E §0.2). Each row: status glyph + text, name, Required/Optional,
 * effort, and paid/unpaid (C1). Progress is a step count, never a bare percentage.
 */
export function Stepper({
  steps,
  title,
  headingLevel = 2,
  summary,
  label = 'Steps',
  linkAs,
  className,
}: StepperProps) {
  const A: ElementType = linkAs ?? 'a';
  const done = steps.filter((s) => s.status === 'done').length;
  return (
    <nav aria-label={label} className={cx('pa-stepper', className)}>
      <div className="pa-stepper__header">
        {title ? (
          <Heading level={headingLevel} className="pa-stepper__title">
            {title}
          </Heading>
        ) : null}
        <p className="pa-stepper__summary">{summary}</p>
        <progress
          className="pa-stepper__progress"
          max={steps.length}
          value={done}
          aria-hidden="true"
        />
      </div>
      <ol className="pa-stepper__list">
        {steps.map((s, i) => {
          const name =
            s.href && s.status !== 'locked' ? (
              <A
                href={s.href}
                className="pa-stepper__name"
                aria-current={s.current ? 'step' : undefined}
              >
                {s.name}
              </A>
            ) : (
              <span className="pa-stepper__name" aria-current={s.current ? 'step' : undefined}>
                {s.name}
              </span>
            );
          return (
            <li
              key={s.id}
              className={cx(
                'pa-stepper__step',
                `pa-stepper__step--${s.status}`,
                s.current && 'pa-stepper__step--current',
              )}
            >
              <Icon name={glyph[s.status]} size={20} className="pa-stepper__glyph" />
              <div className="pa-stepper__body">
                <span className="pa-stepper__index">{i + 1}.</span> {name}
                <span className="pa-stepper__status">
                  {' '}
                  · {msg(`component.stepper.status.${s.status}`)}
                </span>
                <div className="pa-stepper__meta">
                  <span
                    className={cx(
                      'pa-badge',
                      s.required ? 'pa-badge--neutral' : 'pa-badge--outline',
                    )}
                  >
                    {s.required
                      ? msg('component.stepper.required')
                      : msg('component.stepper.optional')}
                  </span>
                  <span>{s.effort}</span>
                  <span
                    className={
                      s.pay.paid ? 'pa-stepper__pay pa-stepper__pay--paid' : 'pa-stepper__pay'
                    }
                  >
                    {s.pay.label}
                  </span>
                </div>
                {s.reuse ? <p className="pa-stepper__reuse">{s.reuse}</p> : null}
              </div>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
