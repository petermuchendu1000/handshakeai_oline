import type { Metadata } from 'next';
import { definePage } from '../../../content/schema';
import json from '../../../content/pages/m-07-good-standing.json';
import { MetricList } from '../_components/metrics';
import { StandardPage } from '../_components/sections';
import { MarketingSite } from '../_components/site';

/** M-07 Good Standing, `/good-standing`. */
export const pageId = 'M-07';

const page = definePage(json);

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

export default function Page() {
  return (
    <MarketingSite audience="practitioners" currentHref="/good-standing">
      <StandardPage page={page} slots={{ numbers: <MetricList keys={['LG-NOTICE', 'LG-APPEALS', 'LG-REMOVALS', 'LG-ONTIME']} /> }} />
    </MarketingSite>
  );
}
