import type { Metadata } from 'next';
import { definePage } from '../../../../content/schema';
import json from '../../../../content/pages/m-33-quality.json';
import { MetricList } from '../../_components/metrics';
import { StandardPage } from '../../_components/sections';
import { MarketingSite } from '../../_components/site';

/** M-33 The Referee Standard (quality method), `/labs/quality`. */
export const pageId = 'M-33';

const page = definePage(json);

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

export default function Page() {
  return (
    <MarketingSite audience="labs" mood="lab" currentHref="/labs/quality">
      <StandardPage page={page} slots={{ 'five-parts': <MetricList keys={['LG-IAA', 'LG-GOLD', 'LG-REF-REV']} /> }} />
    </MarketingSite>
  );
}
