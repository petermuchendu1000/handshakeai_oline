import type { ReactNode } from 'react';
import './marketing.css';

/**
 * Public-site route group (M-pages, S-13 to S-21). Each page renders its own chrome through
 * `MarketingSite`, because the audience, the mood and the header CTA depend on the page (and on
 * `?for=` on M-01). This layout only adds the page-level stylesheet.
 */
export default function MarketingLayout({ children }: { children: ReactNode }) {
  return children;
}
