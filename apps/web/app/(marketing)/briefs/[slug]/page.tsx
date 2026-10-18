import type { Metadata } from 'next';
import { plainText, resolveStrings } from '../../_components/text';
import { Checkbox, Field, Input } from '@pantheons/ui';
import { definePage } from '../../../../content/schema';
import json from '../../../../content/pages/m-05-listing.json';
import {
  band,
  field,
  fieldBrief,
  photo,
  pricedUnits,
  rates,
  role,
  roleBrief,
  rolesInField,
} from '../../../../content/rates';
import { PostForm } from '../../_components/forms';
import { Hero, Section, firstParam, type SearchParams } from '../../_components/sections';
import { MarketingSite } from '../../_components/site';

/**
 * M-05 Engagement listing (public, template), `/briefs/:slug`.
 *
 * A slug that names a role in `content/panel-rates.json` renders that role's brief. Everything
 * else falls back to the bare template.
 *
 * Built against Handshake's own listing (`joinhandshake.com/ai/opportunities/:role`), which does
 * four things we do not:
 *
 *   1. The same company video sits at the top of every role's page. Ours carries a photograph of
 *      the work itself, freely licensed and credited on the page.
 *   2. The pay reads "Up to $80/hr, depending on the project": a ceiling, no floor, no rule.
 *      Ours publishes both ends and links to how the band was set.
 *   3. The page never shows the work. Ours leads with the three things a brief asks for, written
 *      for the field, not for every field at once.
 *   4. Qualifications run to four levels of nested bullets. Ours is one line: the bar.
 *
 * The band is Walden's: full-bleed photograph under a navy wash, white serif over it, then paper
 * and pale teal bands alternating down the page.
 */
export const pageId = 'M-05';

const page = definePage(json);
const s = resolveStrings(page.strings);

function str(key: string): string {
  return plainText(s[key] ?? '');
}

/** The template's own metadata, used for a slug that names no role. */
const templateMetadata: Metadata = {
  title: page.meta.title,
  description: page.meta.description,
  robots: { index: false, follow: true },
};

type Params = Promise<{ slug: string }>;

export function generateStaticParams() {
  return rates.roles.map((r) => ({ slug: r.slug }));
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const entry = role((await params).slug);
  if (!entry) return templateMetadata;
  const home = field(entry.field);
  return {
    title: `${entry.name} · Pantheons AI`,
    description: `${home?.name ?? ''} briefs for ${entry.name.toLowerCase()}s: what the work asks for, the bar, and the rate it pays.`,
    robots: { index: false, follow: true },
  };
}

/** A workflow name reads as a sentence fragment mid-line, so its first letter comes down. */
function lower(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/** Openverse records an absent photographer as "Unknown", which is not a credit. */
function named(creator: string): boolean {
  return creator.trim() !== '' && !/^unknown$/i.test(creator.trim());
}

export default async function Page({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const { slug } = await params;
  const safeSlug = /^[a-z0-9-]{1,80}$/.test(slug) ? slug : 'brief';
  const notOpen = firstParam((await searchParams).status) === 'not-open';
  const entry = role(safeSlug);
  const home = entry ? field(entry.field) : undefined;
  const brief = entry ? fieldBrief(entry.field) : undefined;
  const detail = entry ? roleBrief(entry.slug) : undefined;
  const picture = entry ? photo(entry.slug, entry.field) : null;
  const siblings = entry ? rolesInField(entry.field, entry.slug).slice(0, 3) : [];
  return (
    <MarketingSite
      audience="practitioners"
      currentHref="/briefs"
      cta={{ href: '#form', label: str('rail.submit') }}
    >
      <div className="mk-page" data-page-id={pageId}>
        {entry && home && brief && detail ? (
          <header className="mk-brief-hero">
            {picture ? (
              <div className="mk-brief-hero__image">
                {/* A plain <img>: one static photograph, already sized and compressed. */}
                <img src={picture.src} alt="" />
              </div>
            ) : null}
            <div className="mk-brief-hero__text">
              <p className="mk-brief-hero__eyebrow">{home.name}</p>
              <h1 className="mk-brief-hero__title">{entry.name}</h1>
              <p className="mk-brief-hero__rate">
                <span className="mk-brief-hero__rate-figure">{band(entry)}</span>
              </p>
              <p className="mk-brief-hero__qualifier">{str('role.rate.qualifier')}</p>
              <p className="mk-brief-hero__education">{brief.education.join(', ')}</p>
              <ul className="mk-brief-hero__facts">
                {['remote', 'hours', 'basis', 'where'].map((fact) => (
                  <li key={fact}>{str(`role.facts.${fact}`)}</li>
                ))}
              </ul>
              <a href="#form" className="pa-button pa-button--primary mk-brief-hero__action">
                {str('role.apply')}
              </a>
            </div>
          </header>
        ) : null}
        <div className="mk-listing">
          <div className="mk-listing__main">
            {entry && home && brief && detail ? (
              <>
                <section className="mk-brief-overview" aria-labelledby="brief-overview">
                  <h2 className="mk-brief-work__title" id="brief-overview">
                    {str('role.overview.title')}
                  </h2>
                  <p className="mk-brief-overview__p">
                    {str('role.overview.1a')} {detail.who} {str('role.overview.1b')} {brief.harm}
                    {'. '}
                    {detail.lede}
                  </p>
                  <p className="mk-brief-overview__p">
                    {str('role.overview.2')} {brief.alongside}.
                  </p>
                </section>

                <section className="mk-brief-work" aria-labelledby="brief-work">
                  <h2 className="mk-brief-work__title" id="brief-work">
                    {str('role.details.title')}
                  </h2>
                  <ul className="mk-brief-does">
                    <li>
                      {str('role.details.1a')} {lower(detail.workflows[0] ?? '')}{' '}
                      {str('role.details.1b')} {detail.outputs[0]} {str('role.details.1c')}{' '}
                      {detail.outputs[1] ?? detail.outputs[0]}
                      {str('role.details.1d')}
                    </li>
                    <li>{str('role.details.2')}</li>
                    <li>{str('role.details.3')}</li>
                  </ul>
                </section>

                {/* What the brief pays for. The pay module has priced per unit since it was built:
                    a rate card carries a unit, an estimate and a cap, and a brief that runs long
                    tops up at the hourly equivalent (17 §4.1 item 3). The site said "an hour" and
                    nothing else, so this is the model the system runs, shown where a specialist
                    decides. */}
                <section className="mk-brief-pays" aria-labelledby="brief-pays">
                  <h2 className="mk-brief-work__title" id="brief-pays">
                    {str('role.pays.title')}
                  </h2>
                  <ul className="mk-pays">
                    {pricedUnits(entry).map((priced) => (
                      <li key={priced.unit.slug} className="mk-pays__tile">
                        <p className="mk-pays__name">{priced.unit.name}</p>
                        <p className="mk-pays__price">{priced.price}</p>
                        <p className="mk-pays__meta">
                          {str('role.pays.estimate')} {priced.estimate}
                        </p>
                        <p className="mk-pays__meta">
                          {str('role.pays.cap')} {priced.cap}
                        </p>
                      </li>
                    ))}
                  </ul>
                  <p className="mk-pays__foot">{str('role.pays.foot')}</p>
                </section>

                <section className="mk-brief-quals" aria-labelledby="brief-quals">
                  <h2 className="mk-brief-work__title" id="brief-quals">
                    {str('role.quals.title')}
                  </h2>
                  <ul className="mk-brief-does">
                    <li>
                      {str('role.quals.years')} {detail.years}{' '}
                      {detail.years === 1 ? str('role.quals.year') : str('role.quals.yearsIn')}{' '}
                      {detail.domain}
                      {str('role.quals.rolesSuch')}
                      <ul>
                        {detail.titles.map((title) => (
                          <li key={title}>{title}</li>
                        ))}
                        <li>{detail.equivalent}</li>
                      </ul>
                    </li>
                    <li>
                      {str('role.quals.tools')}
                      <ul>
                        {detail.tools.map((tool) => (
                          <li key={tool}>{tool}</li>
                        ))}
                      </ul>
                    </li>
                    <li>
                      {str('role.quals.workflows')}
                      <ul>
                        {detail.workflows.map((flow) => (
                          <li key={flow}>{flow}</li>
                        ))}
                      </ul>
                    </li>
                    <li>{str('role.quals.education')}</li>
                    <li>{str('role.quals.soft')}</li>
                  </ul>
                </section>

                <section className="mk-brief-auth" aria-labelledby="brief-auth">
                  <h2 className="mk-brief-work__title" id="brief-auth">
                    {str('role.auth.title')}
                  </h2>
                  <p className="mk-brief-overview__p">{str('role.auth.body')}</p>
                  <p className="mk-brief-overview__p">
                    <a href="/eligibility" className="pa-link">
                      {str('role.auth.link')}
                    </a>
                  </p>
                </section>

                <section className="mk-brief-steps" aria-labelledby="brief-steps">
                  <h2 className="mk-brief-work__title" id="brief-steps">
                    {str('role.steps.title')}
                  </h2>
                  <ol className="mk-brief-steps__list">
                    {[1, 2, 3, 4].map((n) => (
                      <li key={n}>
                        <p className="mk-brief-work__n">{String(n).padStart(2, '0')}</p>
                        <h3 className="mk-brief-steps__name">{str(`role.steps.${n}`)}</h3>
                        <p className="mk-brief-work__body">{str(`role.steps.${n}b`)}</p>
                      </li>
                    ))}
                  </ol>
                </section>
              </>
            ) : (
              <>
                <Hero hero={page.hero} />
                {page.sections.map((section) => (
                  <Section key={section.id} section={section} />
                ))}
              </>
            )}

            {entry && siblings.length > 0 ? (
              <section className="mk-brief-more" aria-labelledby="brief-more">
                <h2 className="mk-brief-more__title" id="brief-more">
                  {str('role.similar.title')}
                </h2>
                <ul className="mk-briefs__grid">
                  {siblings.map((other) => (
                    <li key={other.slug} className="mk-brief">
                      <h3 className="mk-brief__title">{other.name}</h3>
                      <p className="mk-brief__rate">{band(other)}</p>
                      <div className="mk-brief__foot">
                        <p className="mk-brief__who">{other.bar}</p>
                        <a href={`/briefs/${other.slug}`} className="mk-brief__action">
                          <span className="pa-visually-hidden">{other.name}: </span>
                          {str('role.see')}
                        </a>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {picture ? (
              <p className="mk-brief-credit">
                {/* Some of these photographs were released with no name on them. Where there is a
                    name we use it; where there is not, the source carries the credit. */}
                {named(picture.credit.creator)
                  ? `${str('role.credit')} ${picture.credit.creator}, `
                  : `${str('role.creditAnon')} `}
                <a href={picture.credit.source} rel="nofollow noopener" className="pa-link">
                  {str('role.creditSource')}
                </a>
                {', '}
                <a
                  href={picture.credit.licenseUrl}
                  rel="nofollow noopener license"
                  className="pa-link"
                >
                  {picture.credit.license}
                </a>
              </p>
            ) : null}
          </div>
          <aside className="mk-listing__rail" aria-labelledby="apply-title">
            <h2 className="mk-panel__title" id="apply-title">
              {str('rail.title')}
            </h2>
            <PostForm
              form="apply"
              returnPath={`/briefs/${safeSlug}`}
              submitLabel={str('rail.submit')}
              notOpen={notOpen}
            >
              <Field label={str('rail.name')} required>
                <Input name="name" autoComplete="name" required />
              </Field>
              <Field label={str('rail.email')} required>
                <Input name="email" type="email" autoComplete="email" required />
              </Field>
              <Field label={str('rail.linkedin')} hint={str('rail.linkedinHint')}>
                <Input name="linkedin" type="url" inputMode="url" />
              </Field>
              <Checkbox name="no_linkedin" label={str('rail.noLinkedin')} />
              <p className="mk-form__note">
                {str('rail.consent')}{' '}
                <a href="/agreement" className="pa-link">
                  {str('rail.agreement')}
                </a>
                {' · '}
                <a href="/legal/privacy/practitioners" className="pa-link">
                  {str('rail.privacy')}
                </a>
              </p>
            </PostForm>
          </aside>
        </div>
      </div>
    </MarketingSite>
  );
}
