import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from '../internal/cx';
import { Heading, type HeadingLevel } from './Heading';

export type CardProps = Omit<HTMLAttributes<HTMLElement>, 'title'> & {
  as?: 'section' | 'article' | 'div' | 'li';
  eyebrow?: ReactNode;
  title?: ReactNode;
  headingLevel?: HeadingLevel;
  /** Right-aligned slot in the header (one action). */
  actions?: ReactNode;
  footer?: ReactNode;
  /** `sunk` uses the well colour (table headers, workspace canvas). */
  variant?: 'default' | 'sunk';
  padding?: 'md' | 'lg' | 'none';
};

/** Bordered surface (8px radius, hairline, no shadow: borders by default). */
export function Card({
  as: Tag = 'section',
  eyebrow,
  title,
  headingLevel = 2,
  actions,
  footer,
  variant = 'default',
  padding = 'md',
  className,
  children,
  ...rest
}: CardProps) {
  const hasHeader = eyebrow !== undefined || title !== undefined || actions !== undefined;
  return (
    <Tag
      className={cx('pa-card', `pa-card--${variant}`, `pa-card--pad-${padding}`, className)}
      {...rest}
    >
      {hasHeader ? (
        <div className="pa-card__header">
          <div className="pa-card__titles">
            {eyebrow ? <p className="pa-eyebrow">{eyebrow}</p> : null}
            {title ? (
              <Heading level={headingLevel} className="pa-card__title">
                {title}
              </Heading>
            ) : null}
          </div>
          {actions ? <div className="pa-card__actions">{actions}</div> : null}
        </div>
      ) : null}
      {children !== undefined ? <div className="pa-card__body">{children}</div> : null}
      {footer ? <div className="pa-card__footer">{footer}</div> : null}
    </Tag>
  );
}
