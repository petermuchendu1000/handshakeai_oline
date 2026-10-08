import type { Metadata } from 'next';
import { definePage } from '../../../../content/schema';
import json from '../../../../content/pages/m-37-network.json';
import { MetricList } from '../../_components/metrics';
import { StandardPage } from '../../_components/sections';
import { MarketingSite } from '../../_components/site';

/** M-37 Practitioner network (credential mix), `/labs/network`. */
export const pageId = 'M-37';

const page = definePage(json);

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

export default function Page() {
  return (
    <MarketingSite audience="labs" mood="lab" currentHref="/labs/network">
      <StandardPage page={page} slots={{ figures: <MetricList keys={['LG-ACTIVE', 'LG-CRED-VER']} /> }} />
    </MarketingSite>
  );
}
