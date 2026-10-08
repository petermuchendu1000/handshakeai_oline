import type { ReactNode } from 'react';
import { Icon } from '../icons/Icon';
import { cx } from '../internal/cx';
import { msg } from '../messages';
import type { StatusTone } from './Badge';
import { Heading, type HeadingLevel } from './Heading';

export type ErrorStateProps = {
  /** What happened. */
  title: ReactNode;
  /** Is my work / pay safe? Names what was saved. */
  safety?: ReactNode;
  /** What to do now. */
  nextSteps?: ReactNode;
  /** Who to ask (a human route). */
  contact?: ReactNode;
  /** Short copyable reference, e.g. ERR-7F3K. */
  reference?: string;
  /** Exit pair: one primary button + one secondary link. Two exits minimum. */
  primaryAction: ReactNode;
  secondaryAction: ReactNode;
  tone?: Extract<StatusTone, 'restricted' | 'notice' | 'review'>;
  headingLevel?: HeadingLevel;
  className?: string;
  labels?: { reference?: string };
};

/**
 * System error / state block (S §0.1): what happened → is my work or pay safe → what to do
 * now → who to ask, with two exits and a reference code. Never a bare toast.
 */
export function ErrorState({
  title,
  safety,
  nextSteps,
  contact,
  reference,
  primaryAction,
  secondaryAction,
  tone = 'restricted',
  headingLevel = 1,
  className,
  labels,
}: ErrorStateProps) {
  return (
    <section className={cx('pa-error-state', `pa-error-state--${tone}`, className)}>
      <Icon
        name={tone === 'restricted' ? 'alert' : tone === 'notice' ? 'clock' : 'info'}
        size={24}
        className="pa-error-state__icon"
      />
      <Heading level={headingLevel} className="pa-error-state__title">
        {title}
      </Heading>
      {safety ? <p className="pa-error-state__safety">{safety}</p> : null}
      {nextSteps ? <div className="pa-error-state__next">{nextSteps}</div> : null}
      <div className="pa-error-state__exits">
        {primaryAction}
        {secondaryAction}
      </div>
      {contact ? <p className="pa-error-state__contact">{contact}</p> : null}
      {reference ? (
        <p className="pa-error-state__ref">
          {labels?.reference ?? msg('component.errorState.reference')}:{' '}
          <code className="pa-mono">{reference}</code>
        </p>
      ) : null}
    </section>
  );
}
