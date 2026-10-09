'use client';

import { Button, ErrorState, MarketingShell } from '@pantheons/ui';
import { t } from '@/i18n/messages';

/**
 * S-07 500 / something broke, for public-site pages. Rendered in place by the route-group error
 * boundary: what happened, is my work safe, what to do now, who to ask, with a reference
 * (Next's error digest, which correlates with the server log) and two exits.
 */
export default function MarketingError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <MarketingShell
      variant="focus"
      className="mk-site mk-site--focus"
      wordmark={t('S-07.wordmark')}
      skipLabel={t('component.focus.skip')}
    >
      <div role="alert" data-page-id="S-07">
        <ErrorState
          title={t('S-07.title')}
          safety={t('S-07.safety')}
          contact={t('S-07.contact')}
          labels={{ reference: t('S-07.reference') }}
          {...(error.digest ? { reference: error.digest } : {})}
          primaryAction={<Button onClick={() => reset()}>{t('S-07.retry')}</Button>}
          secondaryAction={
            <a href="/" className="pa-link pa-link--arrow">
              {t('S-07.home')}
            </a>
          }
        />
      </div>
    </MarketingShell>
  );
}
