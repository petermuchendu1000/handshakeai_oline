import type { Metadata } from 'next';
import { definePage } from '../../../content/schema';
import json from '../../../content/pages/m-06-how-it-works.json';
import { StandardPage } from '../_components/sections';
import { MarketingSite } from '../_components/site';

/** M-06 How it works (process), `/how-it-works`. */
export const pageId = 'M-06';

const page = definePage(json);

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

export default function Page() {
  return (
    <MarketingSite audience="practitioners" currentHref="/how-it-works">
      <StandardPage page={page} />
    </MarketingSite>
  );
}
