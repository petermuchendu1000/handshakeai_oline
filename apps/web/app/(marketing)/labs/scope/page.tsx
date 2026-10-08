import type { Metadata } from 'next';
import { Checkbox, Field, Input, Select, Textarea } from '@pantheons/ui';
import { definePage } from '../../../../content/schema';
import json from '../../../../content/pages/m-43-scope.json';
import { PostForm } from '../../_components/forms';
import { firstParam, type SearchParams } from '../../_components/sections';
import { CopyGate } from '../../_components/text';
import { mt } from '../../_lib/messages';

/**
 * M-43 Scope a project (lead form), `/labs/scope`, in focus mode: wordmark and Back only, no
 * footer columns, paper mood for form legibility. All four steps render on one page as
 * fieldsets ("Step 1 of 4" …) so the form works without JavaScript; it posts to the
 * not-open endpoint. `?service=` and `?type=pilot` preselect the need.
 */
export const pageId = 'M-43';

const page = definePage(json);
const s = page.strings;
function str(key: string): string {
  return s[key] ?? '';
}

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

const NEEDS = [
  ['evaluations', 'step3.needEval'],
  ['expert-data', 'step3.needData'],
  ['environments', 'step3.needEnv'],
  ['pilot', 'step3.needPilot'],
  ['audit', 'step3.needAudit'],
  ['unsure', 'step3.needUnsure'],
] as const;

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const notOpen = firstParam(params.status) === 'not-open';
  const service = firstParam(params.service);
  const pilot = firstParam(params.type) === 'pilot';
  return (
    <div className="mk-focus" data-theme="light">
      <a className="pa-skip-link" href="#main">
        {mt('component.focus.skip')}
      </a>
      <header className="mk-focus__header">
        <div className="mk-focus__bar">
          <a href="/" className="pa-wordmark">
            {mt('component.focus.wordmark')}
          </a>
          <a href="/labs" className="pa-link pa-link--arrow">
            <span aria-hidden="true">←</span> {str('back')}
          </a>
        </div>
      </header>
      <main id="main" className="mk-focus__main" data-page-id={pageId}>
        <p className="mk-meta">
          <a href="/practitioners" className="pa-link">
            {str('deflection')} <span aria-hidden="true">→</span>
          </a>
        </p>
        <h1 className="mk-hero__title">{typeof page.hero.title === 'string' ? page.hero.title : page.hero.title.prelive}</h1>
        <div className="mk-split">
          <aside className="mk-panel" aria-labelledby="value-title">
            <h2 className="mk-panel__title" id="value-title">
              {str('value.title')}
            </h2>
            <ul className="mk-list">
              <li>
                <CopyGate value={{ gate: ['C16'], key: 'M-43.value.independent', live: str('value.independent.live'), prelive: str('value.independent.prelive') }} />{' '}
                <a href="/labs/independence" className="pa-link">
                  {mt('component.mshell.nav.independence')}
                </a>
              </li>
              <li>
                {str('value.secure')}{' '}
                <a href="/trust" className="pa-link">
                  {mt('component.mshell.nav.trust')}
                </a>
              </li>
              <li>
                <CopyGate value={{ gate: ['C16'], key: 'M-43.value.measured', live: str('value.measured.live'), prelive: str('value.measured.prelive') }} />{' '}
                <a href="/labs/quality" className="pa-link">
                  {mt('component.mshell.nav.quality')}
                </a>
              </li>
            </ul>
            <h3 className="pa-h3 mk-h3">{str('value.next.title')}</h3>
            <p className="mk-p">{str('value.next')}</p>
          </aside>
          <div>
            <p className="mk-hero__lede">{typeof page.hero.lede[0] === 'string' ? page.hero.lede[0] : ''}</p>
            <PostForm form="scope" returnPath="/labs/scope" submitLabel={str('submit')} notOpen={notOpen}>
              <fieldset>
                <legend>
                  <span className="mk-form__step">{str('step1.label')}</span>
                  {str('step1.legend')}
                </legend>
                <Field label={str('step1.email')} hint={str('step1.hint')} required>
                  <Input name="email" type="email" autoComplete="email" required />
                </Field>
              </fieldset>
              <fieldset>
                <legend>
                  <span className="mk-form__step">{str('step2.label')}</span>
                  {str('step2.legend')}
                </legend>
                <Field label={str('step2.name')}>
                  <Input name="name" autoComplete="name" />
                </Field>
                <Field label={str('step2.role')}>
                  <Input name="role" autoComplete="organization-title" />
                </Field>
                <Field label={str('step2.orgType')}>
                  <Select
                    name="org_type"
                    options={[
                      { value: 'frontier', label: str('step2.orgFrontier') },
                      { value: 'product', label: str('step2.orgProduct') },
                      { value: 'enterprise', label: str('step2.orgEnterprise') },
                      { value: 'research', label: str('step2.orgResearch') },
                      { value: 'other', label: str('step2.orgOther') },
                    ]}
                  />
                </Field>
              </fieldset>
              <fieldset>
                <legend>
                  <span className="mk-form__step">{str('step3.label')}</span>
                  {str('step3.legend')}
                </legend>
                <fieldset>
                  <legend className="mk-form__step">{str('step3.needs')}</legend>
                  {NEEDS.map(([value, key]) => (
                    <Checkbox
                      key={value}
                      name="needs"
                      value={value}
                      label={str(key)}
                      defaultChecked={service === value || (pilot && value === 'pilot')}
                    />
                  ))}
                </fieldset>
                <Field label={str('step3.fields')} hint={str('step3.fieldsHint')}>
                  <Input name="fields" />
                </Field>
                <Field label={str('step3.timeline')}>
                  <Select
                    name="timeline"
                    options={[
                      { value: 'unsure', label: str('step3.timelineUnsure') },
                      { value: 'month', label: str('step3.timelineSoon') },
                      { value: 'quarter', label: str('step3.timelineQuarter') },
                      { value: 'later', label: str('step3.timelineLater') },
                    ]}
                  />
                </Field>
                <Field label={str('step3.security')}>
                  <Select
                    name="security"
                    options={[
                      { value: 'standard', label: str('step3.securityStandard') },
                      { value: 'yours', label: str('step3.securityYours') },
                      { value: 'isolated', label: str('step3.securityIsolated') },
                    ]}
                  />
                </Field>
              </fieldset>
              <fieldset>
                <legend>
                  <span className="mk-form__step">{str('step4.label')}</span>
                  {str('step4.legend')}
                </legend>
                <Field label={str('step4.notes')}>
                  <Textarea name="notes" />
                </Field>
                <p className="mk-form__note">{str('step4.consent')}</p>
              </fieldset>
            </PostForm>
          </div>
        </div>
      </main>
      <footer className="mk-focus__legal">
        <ul className="mk-linklist">
          <li>
            <a href="/legal/privacy" className="pa-link pa-link--quiet">
              {mt('component.mfooter.legal.privacy')}
            </a>
          </li>
          <li>
            <a href="/legal/client-terms" className="pa-link pa-link--quiet">
              {mt('component.mfooter.legal.clientTerms')}
            </a>
          </li>
          <li>{mt('component.mfooter.entity', { year: new Date().getUTCFullYear() })}</li>
        </ul>
      </footer>
    </div>
  );
}
