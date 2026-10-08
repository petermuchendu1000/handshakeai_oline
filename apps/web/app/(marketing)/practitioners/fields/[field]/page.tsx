import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Breadcrumbs, Button, EmptyState } from '@pantheons/ui';
import { FieldsCatalogueSchema, type Text } from '../../../../../content/schema';
import json from '../../../../../content/pages/m-03-fields.json';
import { MetricList } from '../../../_components/metrics';
import { FaqList, Section } from '../../../_components/sections';
import { MarketingSite } from '../../../_components/site';
import { T } from '../../../_components/text';

/** M-03 Field landing (template), `/practitioners/fields/:field` (MVP: medicine, law, software). */
export const pageId = 'M-03';

const catalogue = FieldsCatalogueSchema.parse(json);
const tpl = catalogue.template;

function text(key: string): Text {
  const value = tpl[key];
  if (value === undefined) throw new Error(`M-03 catalogue is missing ${key}`);
  return value;
}
function str(key: string): string {
  const value = text(key);
  return typeof value === 'string' ? value : value.prelive;
}

type Params = Promise<{ field: string }>;

export function generateStaticParams() {
  return Object.keys(catalogue.fields).map((field) => ({ field }));
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const entry = catalogue.fields[(await params).field];
  return entry ? { title: entry.title, description: entry.description } : {};
}

export default async function Page({ params }: { params: Params }) {
  const { field } = await params;
  const entry = catalogue.fields[field];
  if (!entry) notFound();
  const notifyHref = `/panels/${field}/notify`;
  return (
    <MarketingSite audience="practitioners" currentHref="/practitioners">
      <div className="mk-page" data-page-id={pageId}>
        <Breadcrumbs
          items={[
            { href: '/practitioners', label: str('breadcrumbPractitioners') },
            { href: '/practitioners#the-work', label: str('breadcrumbFields') },
            { label: entry.name },
          ]}
        />
        <header className="mk-hero mk-hero--split">
          <div className="mk-hero__text">
            <p className="pa-eyebrow">{entry.eyebrow}</p>
            <h1 className="mk-hero__title">{entry.h1}</h1>
            <p className="mk-hero__lede">{entry.lede}</p>
            <div className="mk-callout">
              <p className="mk-callout__title">{str('panelBarTitle')}</p>
              <p className="mk-p">
                <T value={text('panelBar')} />
              </p>
            </div>
            <div className="mk-actions">
              <Button href={notifyHref}>{str('notify')}</Button>
            </div>
          </div>
          <aside className="mk-panel mk-hero__aside" aria-labelledby="status-title">
            <h2 className="mk-panel__title" id="status-title">
              {str('statusTitle')}
            </h2>
            <p className="mk-card__status">
              <span className="pa-chip pa-chip--notice pa-chip--sm">{str('statusClosed')}</span>
            </p>
            <EmptyState
              title={str('statusEmptyTitle')}
              next={str('statusEmptyNext')}
              headingLevel={3}
              action={
                <Button href={notifyHref} variant="secondary">
                  {str('notify')}
                </Button>
              }
            />
            <MetricList keys={['LG-PAY-MED', 'LG-HRS-MED', 'LG-WAIT']} />
          </aside>
        </header>
        <Section
          section={{
            id: 'open-briefs',
            title: str('briefsTitle'),
            tone: 'default',
            layout: 'text',
            blocks: [{ p: str('briefsEmpty') }],
            cards: [],
            steps: [],
            faq: [],
            links: [{ href: '/briefs', label: str('briefsTitle') }],
          }}
        />
        <Section
          section={{
            id: 'judgment',
            title: str('usedTitle'),
            lede: str('usedLede'),
            tone: 'lab',
            layout: 'cards',
            blocks: [],
            cards: entry.used.map((u) => ({ title: u.title, body: [u.body] })),
            steps: [],
            faq: [],
            links: [],
          }}
        />
        <Section
          section={{
            id: 'referee',
            title: str('refereeTitle'),
            tone: 'default',
            layout: 'text',
            blocks: [{ p: text('refereeBody') }],
            cards: [],
            steps: [],
            faq: [],
            links: [],
          }}
        />
        <Section
          section={{
            id: 'credentials',
            title: str('credentialsTitle'),
            tone: 'default',
            layout: 'text',
            blocks: [{ p: text('credentialsBody') }],
            cards: [],
            steps: [],
            faq: [],
            links: [],
          }}
        />
        <section className="mk-section" aria-labelledby="field-faq-title">
          <div className="mk-section__header">
            <h2 className="mk-section__title" id="field-faq-title">
              {str('faqTitle')}
            </h2>
          </div>
          <FaqList faq={entry.faq.map((f) => ({ id: f.id, q: f.q, a: [f.a] }))} />
        </section>
        <section className="mk-closing" aria-labelledby="closing-title">
          <h2 className="mk-closing__title" id="closing-title">
            {str('closingTitle')}
          </h2>
          <div className="mk-actions">
            <Button href={notifyHref}>{str('notify')}</Button>
            <a href="/agreement" className="pa-link pa-link--arrow">
              {str('closingSecondary')} <span aria-hidden="true">→</span>
            </a>
          </div>
        </section>
      </div>
    </MarketingSite>
  );
}
