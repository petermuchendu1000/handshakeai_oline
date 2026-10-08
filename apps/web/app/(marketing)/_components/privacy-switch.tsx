import { mt } from '../_lib/messages';

/** S-14: the two privacy notices, cross-linked by a segmented control at the top. */
export function PrivacySwitch({ current }: { current: 'visitors' | 'practitioners' }) {
  return (
    <>
      <nav aria-label={mt('component.privacy.switchLabel')} className="mk-segments">
        <a href="/legal/privacy" aria-current={current === 'visitors' ? 'page' : undefined}>
          {mt('component.privacy.visitors')}
        </a>
        <a href="/legal/privacy/practitioners" aria-current={current === 'practitioners' ? 'page' : undefined}>
          {mt('component.privacy.practitioners')}
        </a>
      </nav>
      <p className="mk-p">
        <a href="/legal/privacy/requests" className="pa-link pa-link--arrow">
          {mt('component.privacy.requestCta')} <span aria-hidden="true">→</span>
        </a>
      </p>
    </>
  );
}
