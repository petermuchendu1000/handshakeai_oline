'use client';

import { Button, ErrorState } from '@pantheons/ui';
import states from '../../content/messages/en/marketing-states.json';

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
    <div className="mk-site">
      <header className="mk-focus__header">
        <div className="mk-focus__bar">
          <a href="/" className="pa-wordmark">
            {states['S-07.wordmark']}
          </a>
        </div>
      </header>
      <main id="main" className="mk-focus__main" data-page-id="S-07">
        <div role="alert">
          <ErrorState
            title={states['S-07.title']}
            safety={states['S-07.safety']}
            contact={states['S-07.contact']}
            labels={{ reference: states['S-07.reference'] }}
            {...(error.digest ? { reference: error.digest } : {})}
            primaryAction={<Button onClick={() => reset()}>{states['S-07.retry']}</Button>}
            secondaryAction={
              <a href="/" className="pa-link pa-link--arrow">
                {states['S-07.home']}
              </a>
            }
          />
        </div>
      </main>
    </div>
  );
}
