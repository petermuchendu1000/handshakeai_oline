import type { Metadata } from 'next';
import { definePage } from '../../../content/schema';
import json from '../../../content/pages/m-02-practitioners.json';
import { StandardPage } from '../_components/sections';
import { MarketingSite } from '../_components/site';

/** M-02 For practitioners (hub), `/practitioners`. */
export const pageId = 'M-02';

const page = definePage(json);

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

export default function Page() {
  return (
    <MarketingSite audience="practitioners" currentHref="/practitioners">
      <StandardPage page={page} />
    </MarketingSite>
  );
}
