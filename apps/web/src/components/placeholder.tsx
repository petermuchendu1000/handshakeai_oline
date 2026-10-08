import { t } from '../i18n/messages';
import './placeholder.css';

/**
 * Neutral placeholder: the product name and the page title only (CLAUDE.md principle 5).
 * Styled with @pantheons/ui classes. Used by the marketing placeholder until the marketing
 * pages replace it.
 */
export function Placeholder({ title }: { title: string }) {
  return (
    <main id="main" className="pa-placeholder">
      <p className="pa-eyebrow">{t('component.shell.productName')}</p>
      <h1 className="pa-display">{title}</h1>
    </main>
  );
}
