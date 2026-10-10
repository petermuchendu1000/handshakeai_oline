import type { Metadata } from 'next';
import { definePage } from '../../../../content/schema';
import json from '../../../../content/pages/m-36-environments.json';
import { StandardPage } from '../../_components/sections';
import { MarketingSite } from '../../_components/site';

/**
 * M-36 Services: Environments and verifiers, `/labs/environments`.
 *
 * The service itself is v1; the blueprint (M §M-36) asks for the pre-launch variant now — the method and a
 * "Register interest" CTA to M-43, with no promised delivery. No quarter is named anywhere, and the decision
 * register has build-vs-partner for the sandbox runtime still open (D-83), so the page says it is not open and
 * does not name a date. Nothing here is written in the present tense about work we have done, because we have
 * not done any.
 */
export const pageId = 'M-36';

const page = definePage(json);

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

export default function Page() {
  return (
    <MarketingSite audience="labs" mood="lab" currentHref="/labs/environments">
      <StandardPage page={page} />
    </MarketingSite>
  );
}
