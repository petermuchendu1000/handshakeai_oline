import type { ReactNode } from 'react';
import { t } from '../_lib/messages';
import './auth.css';

/**
 * Auth card shell (blueprint S §0.1) for S-01–S-05 and S-10. Server Component; no client JavaScript.
 * The context tab (S-05) is part of the card's accessible description through `aria-describedby`.
 */
export function AuthShell({
  title,
  lead,
  context,
  wide = false,
  children,
}: {
  title: string;
  lead?: ReactNode;
  context?: string | null;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="pa-auth">
      <header className="pa-auth__top">
        <a className="pa-auth__wordmark" href="https://pantheonsai.com">
          {t('component.authShell.productName')}
        </a>
      </header>
      <main className="pa-auth__main">
        <div className={wide ? 'pa-auth__column pa-auth__column--wide' : 'pa-auth__column'}>
          {context ? (
            <p className="pa-auth__tab" id="auth-context">
              {context}
            </p>
          ) : null}
          <section className="pa-auth__card" aria-labelledby="auth-title" aria-describedby={context ? 'auth-context' : undefined}>
            <h1 className="pa-auth__title" id="auth-title" tabIndex={-1}>
              {title}
            </h1>
            {lead ? <p className="pa-auth__lead">{lead}</p> : null}
            {children}
          </section>
        </div>
      </main>
      <footer className="pa-auth__footer">
        <a href="https://pantheonsai.com/legal/terms">{t('component.authShell.terms')}</a>
        <a href="https://pantheonsai.com/legal/privacy">{t('component.authShell.privacy')}</a>
        <a href="https://pantheonsai.com/legal/practitioner-agreement">{t('component.authShell.agreement')}</a>
      </footer>
    </div>
  );
}
