import type { Metadata } from 'next';
import { definePage } from '../../../../content/schema';
import json from '../../../../content/pages/m-35-expert-data.json';
import { StandardPage } from '../../_components/sections';
import { MarketingSite } from '../../_components/site';

/** M-35 Services: Expert preference and SFT data, `/labs/expert-data`. */
export const pageId = 'M-35';

const page = definePage(json);

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

export default function Page() {
  return (
    <MarketingSite audience="labs" mood="lab" currentHref="/labs/expert-data">
      <StandardPage page={page} />
    </MarketingSite>
  );
}
