import type { Metadata } from 'next';
import { definePage } from '../../../../content/schema';
import json from '../../../../content/pages/m-34-evaluations.json';
import { StandardPage } from '../../_components/sections';
import { MarketingSite } from '../../_components/site';

/** M-34 Services: Evaluations and rubrics, `/labs/evaluations`. */
export const pageId = 'M-34';

const page = definePage(json);

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

export default function Page() {
  return (
    <MarketingSite audience="labs" mood="lab" currentHref="/labs/evaluations">
      <StandardPage page={page} />
    </MarketingSite>
  );
}
