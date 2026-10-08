import type { Metadata } from 'next';
import { definePage } from '../../../content/schema';
import json from '../../../content/pages/m-10-pay.json';
import { MetricList } from '../_components/metrics';
import { StandardPage } from '../_components/sections';
import { MarketingSite } from '../_components/site';

/** M-10 Pay sheet and method, `/pay`. */
export const pageId = 'M-10';

const page = definePage(json);

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

export default function Page() {
  return (
    <MarketingSite audience="practitioners" currentHref="/pay">
      <StandardPage page={page} slots={{ realised: <MetricList keys={['LG-PAY-MED', 'LG-PAY-RANGE', 'LG-HRS-MED', 'LG-ONTIME', 'LG-QUAL-PAID', 'LG-EST-ACT', 'LG-LATE-COMP']} /> }} />
    </MarketingSite>
  );
}
