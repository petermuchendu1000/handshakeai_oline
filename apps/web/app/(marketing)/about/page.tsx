import type { Metadata } from 'next';
import { definePage } from '../../../content/schema';
import json from '../../../content/pages/m-24-about.json';
import { EntityDetails } from '../_components/legal';
import { StandardPage } from '../_components/sections';
import { MarketingSite } from '../_components/site';

/** M-24 About / independence, `/about`. Company number and registered office follow incorporation. */
export const pageId = 'M-24';

const page = definePage(json);

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

export default function Page() {
  return (
    <MarketingSite audience="practitioners" currentHref="/about">
      <StandardPage page={page} slots={{ facts: <EntityDetails /> }} />
    </MarketingSite>
  );
}
