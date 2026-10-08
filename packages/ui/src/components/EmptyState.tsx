import type { ReactNode } from 'react';
import { Icon, type IconName } from '../icons/Icon';
import { cx } from '../internal/cx';
import { Heading, type HeadingLevel } from './Heading';

export type EmptyStateProps = {
  /** What is true now ("No briefs in Clinical Medicine this week"). */
  title: ReactNode;
  /** When it will change: the next expected event and its date. */
  next?: ReactNode;
  /** Supporting text or a Ledger figure that backs the statement. */
  children?: ReactNode;
  /** One useful action. */
  action?: ReactNode;
  icon?: IconName;
  headingLevel?: HeadingLevel;
  className?: string;
};

/** Honest empty state: what is true, when it changes, one action. No illustration. */
export function EmptyState({
  title,
  next,
  children,
  action,
  icon = 'inbox',
  headingLevel = 2,
  className,
}: EmptyStateProps) {
  return (
    <div className={cx('pa-empty', className)}>
      <Icon name={icon} size={24} className="pa-empty__icon" />
      <Heading level={headingLevel} className="pa-empty__title">
        {title}
      </Heading>
      {next ? <p className="pa-empty__next">{next}</p> : null}
      {children ? <div className="pa-empty__body">{children}</div> : null}
      {action ? <div className="pa-empty__action">{action}</div> : null}
    </div>
  );
}
