import type { ReactNode } from 'react';
import { Icon, type IconName } from '../icons/Icon';
import { cx } from '../internal/cx';
import { msg } from '../messages';
import type { StatusTone } from './Badge';

export type BannerTone = StatusTone | 'info';

const icons: Record<BannerTone, IconName> = {
  info: 'info',
  standing: 'check',
  notice: 'clock',
  review: 'info',
  restricted: 'alert',
};

export type BannerProps = {
  tone?: BannerTone;
  title?: ReactNode;
  children?: ReactNode;
  /** One action (a Link or Button). */
  action?: ReactNode;
  /**
   * Set only when the banner appears in response to something that just happened
   * (status changes, offline). Static page banners are not live regions.
   */
  live?: 'polite' | 'assertive';
  className?: string;
};

/** Inline, full-width message. Colour carries meaning, with an icon and words. */
export function Banner({ tone = 'info', title, children, action, live, className }: BannerProps) {
  const role = live === 'assertive' ? 'alert' : live === 'polite' ? 'status' : undefined;
  return (
    <div className={cx('pa-banner', `pa-banner--${tone}`, className)} role={role}>
      <Icon name={icons[tone]} size={20} className="pa-banner__icon" />
      <div className="pa-banner__content">
        {title ? <p className="pa-banner__title">{title}</p> : null}
        {children ? <div className="pa-banner__body">{children}</div> : null}
      </div>
      {action ? <div className="pa-banner__action">{action}</div> : null}
    </div>
  );
}

export type Environment = 'local' | 'ci' | 'preview' | 'staging' | 'production';

/** Environment banner text per 33 §4.1; production and CI render nothing. */
export function environmentBannerText(environment: Environment, prNumber?: number): string | null {
  switch (environment) {
    case 'local':
      return msg('component.environment.local');
    case 'preview':
      return prNumber !== undefined
        ? msg('component.environment.preview', { pr: prNumber })
        : msg('component.environment.previewNoPr');
    case 'staging':
      return msg('component.environment.staging');
    case 'ci':
    case 'production':
      return null;
  }
}

/** "Local environment · synthetic data" strip shown on every page outside production (33 §3.2, §4.1). */
export function EnvironmentBanner({
  environment,
  prNumber,
  label,
}: {
  environment: Environment;
  prNumber?: number;
  label?: string;
}) {
  const text = label ?? environmentBannerText(environment, prNumber);
  if (environment === 'production' || text === null) return null;
  return (
    <div className="pa-env-banner" data-environment={environment}>
      <p>
        <Icon name="flag" size={16} />
        <span>{text}</span>
      </p>
    </div>
  );
}
