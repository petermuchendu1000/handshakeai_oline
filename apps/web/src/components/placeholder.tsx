import { t } from '../i18n/messages';

/** Neutral placeholder: the product name and the page title only (CLAUDE.md principle 5). */
export function Placeholder({ title }: { title: string }) {
  return (
    <main className="pa-placeholder">
      <p className="pa-placeholder__product">{t('component.shell.productName')}</p>
      <h1 className="pa-placeholder__title">{title}</h1>
    </main>
  );
}
