import type { Metadata } from 'next';
import { EmptyState, Button } from '@pantheons/ui';
import { definePage } from '../../content/schema';
import json from '../../content/pages/m-01-home.json';
import { MetricList } from './_components/metrics';
import { Closing, Hero, Section, firstParam, type SearchParams } from './_components/sections';
import { MarketingSite, type Audience } from './_components/site';
import { CopyGate } from './_components/text';

/** M-01 Home (audience fork), `/` on the marketing host. */
export const pageId = 'M-01';

const page = definePage(json);
const s = page.strings;

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

function section(id: string) {
  const found = page.sections.find((x) => x.id === id);
  if (!found) throw new Error(`M-01 catalogue is missing section ${id}`);
  return found;
}

/**
 * The audience fork is two links (`?for=practitioners|labs`) so it works with JavaScript off;
 * the server renders the chosen segment's proof card, panel and header CTA (M-01 block 2).
 */
function Fork({ audience }: { audience: Audience }) {
  return (
    <nav aria-label={s['fork.label']} className="mk-fork">
      <a
        href="/?for=practitioners"
        className="mk-fork__seg"
        aria-current={audience === 'practitioners' ? 'true' : undefined}
      >
        <span className="mk-fork__label">{s['fork.practitioners.label']}</span>
        <span className="mk-fork__sub">{s['fork.practitioners.sub']}</span>
      </a>
      <a href="/?for=labs" className="mk-fork__seg" aria-current={audience === 'labs' ? 'true' : undefined}>
        <span className="mk-fork__label">{s['fork.labs.label']}</span>
        <span className="mk-fork__sub">{s['fork.labs.sub']}</span>
      </a>
    </nav>
  );
}

function ProofCard({ audience }: { audience: Audience }) {
  return (
    <aside className="mk-panel" aria-labelledby="proof-title">
      <h2 className="mk-panel__title" id="proof-title">
        {s['proof.title']}
      </h2>
      <p className="mk-panel__foot">
        <CopyGate
          value={{
            gate: ['C6'],
            key: 'M-01.proof.intro',
            live: s['proof.intro.live'] ?? '',
            prelive: s['proof.intro.prelive'] ?? '',
          }}
        />
      </p>
      {audience === 'labs' ? (
        <>
          <MetricList keys={['LG-IAA', 'LG-CRED-VER', 'LG-GOLD']} />
          <p className="mk-panel__foot">
            <CopyGate
              value={{
                gate: ['C16'],
                key: 'M-01.proof.ownership',
                live: s['proof.labs.ownership.live'] ?? '',
                prelive: s['proof.labs.ownership.prelive'] ?? '',
              }}
            />
          </p>
        </>
      ) : (
        <MetricList keys={['LG-ACTIVE', 'LG-PAY-MED', 'LG-ONTIME', 'LG-OFFERED']} />
      )}
      <p className="mk-panel__foot">{s['proof.foot']}</p>
    </aside>
  );
}

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const audience: Audience = firstParam((await searchParams).for) === 'labs' ? 'labs' : 'practitioners';
  return (
    <MarketingSite audience={audience} currentHref="/">
      <div className="mk-page" data-page-id={pageId}>
        <Hero hero={page.hero} aside={<ProofCard audience={audience} />} />
        <Fork audience={audience} />
        <p className="pa-visually-hidden">
          {audience === 'labs' ? s['fork.status.labs'] : s['fork.status.practitioners']}
        </p>
        {audience === 'labs' ? (
          <Section section={section('lab-gates')} />
        ) : (
          <>
            <Section section={section('practitioner-terms')} />
            <section className="mk-section" aria-labelledby="open-now-title">
              <div className="mk-section__header">
                <h2 className="mk-section__title" id="open-now-title">
                  {s['open.title']}
                </h2>
              </div>
              <EmptyState
                title={s['open.empty.title']}
                next={s['open.empty.next']}
                headingLevel={3}
                action={
                  <Button href="/briefs#notify" variant="secondary">
                    {s['open.empty.action']}
                  </Button>
                }
              >
                <a href="/eligibility" className="pa-link">
                  {s['open.eligibility']}
                </a>
              </EmptyState>
            </section>
          </>
        )}
        <Section section={section('why-now')} />
        <Section section={section('when-work-ends')} />
        <Section section={section('open-ledger')}>
          <MetricList
            keys={[
              'LG-ACTIVE',
              'LG-OFFERED',
              'LG-HRS-MED',
              'LG-PAY-MED',
              'LG-TTFE',
              'LG-ONTIME',
              'LG-NOTICE',
              'LG-REMOVALS',
              'LG-APPEALS',
              'LG-IAA',
            ]}
          />
        </Section>
        {page.closing ? <Closing closing={page.closing} /> : null}
      </div>
    </MarketingSite>
  );
}
