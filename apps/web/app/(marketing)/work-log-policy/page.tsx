import type { Metadata } from 'next';
import { definePage } from '../../../content/schema';
import json from '../../../content/pages/m-11-work-log-policy.json';
import { StandardPage } from '../_components/sections';
import { MarketingSite } from '../_components/site';

/** M-11 Monitoring policy ("Output, not keystrokes"), `/work-log-policy`. */
export const pageId = 'M-11';

const page = definePage(json);

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

export default function Page() {
  return (
    <MarketingSite audience="practitioners" currentHref="/work-log-policy">
      <StandardPage page={page} />
    </MarketingSite>
  );
}
