/**
 * The six L-02 wizard step forms (13 §2.2 `project_scope_steps`, `domain/scope.ts` `ScopeStepAnswers` v1). Every
 * control is a plain form control inside the page's `<form action={saveScopeStepAction}>`, so the wizard works
 * with JavaScript off. Field names match `scopeAnswers()` in `./actions`.
 */
import { Checkbox, ChoiceGroup, Field, Input, Radio, Select, Textarea } from '@pantheons/ui';
import { DATA_PURPOSES, HARMFUL_CONTENT_CATEGORIES } from '@pantheons/labs';
import { t, tDynamic } from './messages';

export const SCOPE_STEPS = ['objective', 'brief_types', 'fields_credentials', 'volume_timeline', 'quality_targets', 'security_tier'] as const;
export type ScopeStep = (typeof SCOPE_STEPS)[number];

/** The brief templates the scoping wizard offers; the codes are the work module's brief type codes. */
export const BRIEF_TYPE_CODES = ['pairwise', 'ranked', 'rubric_grade', 'rubric_author', 'reference_response', 'code'] as const;

const SECTOR_LABELS = [
  'frontier_lab',
  'ai_product_company',
  'enterprise_legal',
  'enterprise_health',
  'enterprise_finance',
  'enterprise_other',
  'research_institution',
  'public_sector',
] as const;

export type Answers = Readonly<Record<string, unknown>>;

const text = (a: Answers, k: string): string => (typeof a[k] === 'string' ? (a[k] as string) : '');
const number = (a: Answers, k: string): string => (typeof a[k] === 'number' ? String(a[k]) : '');
const flag = (a: Answers, k: string): boolean => a[k] === true;
const many = (a: Answers, k: string): string[] => (Array.isArray(a[k]) ? (a[k] as unknown[]).filter((v): v is string => typeof v === 'string') : []);

export function stepLabel(step: string): string {
  return tDynamic(`L-02.step.${step}.title`, 'L-02.step.unknown');
}

export function stepEstimate(step: string): string {
  return tDynamic(`L-02.step.${step}.estimate`, 'L-02.step.unknown');
}

export interface Field_ {
  readonly id: string;
  readonly label: string;
  readonly depth: number;
}

/** The step's own controls. `fields` is the published field taxonomy (11 `profile.GetTaxonomy`). */
export function ScopeStepFields({ step, answers, fields }: { step: ScopeStep; answers: Answers; fields: readonly Field_[] }) {
  switch (step) {
    case 'objective':
      return (
        <>
          <Field label={t('L-02.objective.purpose')} hint={t('L-02.objective.purposeHint')} required>
            <Select name="dataPurpose" defaultValue={text(answers, 'dataPurpose')} placeholder={t('component.choose')} options={DATA_PURPOSES.map((v) => ({ value: v, label: tDynamic(`component.dataPurpose.${v}`, 'component.dataPurpose.other') }))} />
          </Field>
          <Field label={t('L-02.objective.behaviour')} hint={t('L-02.objective.behaviourHint')} required>
            <Textarea name="targetBehaviour" defaultValue={text(answers, 'targetBehaviour')} rows={5} maxLength={4000} />
          </Field>
          <Field label={t('L-02.objective.recurrence')} required>
            <Select name="recurrence" defaultValue={text(answers, 'recurrence')} placeholder={t('component.choose')} options={[{ value: 'recurring', label: t('L-02.objective.recurring') }, { value: 'one_off', label: t('L-02.objective.oneOff') }]} />
          </Field>
          <Field label={t('L-02.objective.sector')} hint={t('L-02.objective.sectorHint')} required>
            <Select name="sectorDisclosure" defaultValue={text(answers, 'sectorDisclosure')} placeholder={t('component.choose')} options={SECTOR_LABELS.map((v) => ({ value: v, label: tDynamic(`component.sector.${v}`, 'component.sector.other') }))} />
          </Field>
        </>
      );
    case 'brief_types': {
      const chosen = many(answers, 'briefTypeCodes');
      return (
        <>
          <ChoiceGroup legend={t('L-02.briefTypes.legend')} hint={t('L-02.briefTypes.hint')} required>
            {BRIEF_TYPE_CODES.map((code) => (
              <Checkbox
                key={code}
                name="briefTypeCodes"
                value={code}
                defaultChecked={chosen.includes(code)}
                label={tDynamic(`component.briefType.${code}`, 'component.briefType.other')}
                hint={tDynamic(`L-02.briefTypes.about.${code}`, 'L-02.briefTypes.aboutOther')}
              />
            ))}
          </ChoiceGroup>
          <Field label={t('L-02.briefTypes.custom')} hint={t('L-02.briefTypes.customHint')} showOptional>
            <Textarea name="customDescription" defaultValue={text(answers, 'customDescription')} rows={4} maxLength={4000} />
          </Field>
        </>
      );
    }
    case 'fields_credentials': {
      const chosen = many(answers, 'fieldIds');
      return (
        <>
          {fields.length === 0 ? (
            <p className="pa-labs-meta">{t('L-02.fields.noTaxonomy')}</p>
          ) : (
            <ChoiceGroup legend={t('L-02.fields.legend')} hint={t('L-02.fields.hint')} required>
              {fields.map((f) => (
                <Checkbox key={f.id} name="fieldIds" value={f.id} defaultChecked={chosen.includes(f.id)} label={f.label} />
              ))}
            </ChoiceGroup>
          )}
          <Field label={t('L-02.fields.years')} hint={t('L-02.fields.yearsHint')} showOptional>
            <Input name="minYearsInPractice" type="number" min={0} max={60} inputMode="numeric" defaultValue={number(answers, 'minYearsInPractice')} />
          </Field>
          <Checkbox name="currentPracticeRequired" defaultChecked={flag(answers, 'currentPracticeRequired')} label={t('L-02.fields.currentPractice')} hint={t('L-02.fields.currentPracticeHint')} />
          <Field label={t('L-02.fields.languages')} hint={t('L-02.fields.languagesHint')} showOptional>
            <Input name="languages" defaultValue={many(answers, 'languages').join(', ')} />
          </Field>
        </>
      );
    }
    case 'volume_timeline':
      return (
        <>
          <Field label={t('L-02.volume.itemsTotal')} hint={t('L-02.volume.itemsHint')} showOptional>
            <Input name="itemsTotal" type="number" min={1} inputMode="numeric" defaultValue={number(answers, 'itemsTotal')} />
          </Field>
          <Field label={t('L-02.volume.itemsPerWeek')} showOptional>
            <Input name="itemsPerWeek" type="number" min={1} inputMode="numeric" defaultValue={number(answers, 'itemsPerWeek')} />
          </Field>
          <Field label={t('L-02.volume.startOn')} required>
            <Input name="startOn" type="date" defaultValue={text(answers, 'startOn')} />
          </Field>
          <Field label={t('L-02.volume.deadlineOn')} showOptional>
            <Input name="deadlineOn" type="date" defaultValue={text(answers, 'deadlineOn')} />
          </Field>
          <ChoiceGroup legend={t('L-02.volume.ramp')} hint={t('L-02.volume.rampHint')}>
            {(['steady', 'fast', 'slow'] as const).map((v) => (
              <Radio key={v} name="rampPreference" value={v} defaultChecked={text(answers, 'rampPreference') === v} label={tDynamic(`L-02.volume.ramp.${v}`, 'L-02.volume.ramp.steady')} />
            ))}
          </ChoiceGroup>
          <Checkbox name="recruitNewPanel" defaultChecked={flag(answers, 'recruitNewPanel')} label={t('L-02.volume.recruit')} hint={t('L-02.volume.recruitHint')} />
        </>
      );
    case 'quality_targets': {
      const harmful = many(answers, 'harmfulContentCategories');
      return (
        <>
          <Field label={t('L-02.quality.agreement')} hint={t('L-02.quality.agreementHint')} showOptional>
            <Input name="agreementTargetBps" type="number" min={0} max={10000} inputMode="numeric" defaultValue={number(answers, 'agreementTargetBps')} />
          </Field>
          <Field label={t('L-02.quality.reference')} hint={t('L-02.quality.referenceHint')} required>
            <Select
              name="referenceVerdicts"
              defaultValue={text(answers, 'referenceVerdicts')}
              placeholder={t('component.choose')}
              options={[
                { value: 'lab_provides', label: t('L-02.quality.reference.labProvides') },
                { value: 'build_in_pilot', label: t('L-02.quality.reference.buildInPilot') },
                { value: 'none', label: t('L-02.quality.reference.none') },
              ]}
            />
          </Field>
          <Field label={t('L-02.quality.reviewDepth')} hint={t('L-02.quality.reviewDepthHint')} required>
            <Input name="reviewDepthBps" type="number" min={1000} max={10000} inputMode="numeric" defaultValue={number(answers, 'reviewDepthBps')} />
          </Field>
          <Field label={t('L-02.quality.dualAuthoring')} hint={t('L-02.quality.dualAuthoringHint')} showOptional>
            <Input name="dualAuthoringBps" type="number" min={0} max={10000} inputMode="numeric" defaultValue={number(answers, 'dualAuthoringBps')} />
          </Field>
          <ChoiceGroup legend={t('L-02.quality.authenticity')} hint={t('L-02.quality.authenticityHint')}>
            {(['standard', 'strict'] as const).map((v) => (
              <Radio key={v} name="authenticityLevel" value={v} defaultChecked={text(answers, 'authenticityLevel') === v} label={tDynamic(`L-02.quality.authenticity.${v}`, 'L-02.quality.authenticity.standard')} />
            ))}
          </ChoiceGroup>
          <ChoiceGroup legend={t('L-02.quality.harmful')} hint={t('L-02.quality.harmfulHint')}>
            {HARMFUL_CONTENT_CATEGORIES.map((v) => (
              <Checkbox key={v} name="harmfulContentCategories" value={v} defaultChecked={harmful.includes(v)} label={tDynamic(`component.harmful.${v}`, 'component.harmful.other')} />
            ))}
          </ChoiceGroup>
          <Checkbox name="protectedNoteAcknowledged" defaultChecked={flag(answers, 'protectedNoteAcknowledged')} label={t('L-02.quality.protectedAck')} hint={t('L-02.quality.protectedAckHint')} />
        </>
      );
    }
    case 'security_tier':
      return (
        <>
          <ChoiceGroup legend={t('L-02.security.legend')} hint={t('L-02.security.hint')} required>
            {(['standard', 'restricted'] as const).map((v) => (
              <Radio key={v} name="tier" value={v} defaultChecked={text(answers, 'tier') === v} label={tDynamic(`component.tier.${v}`, 'component.tier.standard')} hint={tDynamic(`L-02.security.about.${v}`, 'L-02.security.aboutOther')} />
            ))}
          </ChoiceGroup>
          <p className="pa-labs-meta">{t('L-02.security.isolated')}</p>
          <Field label={t('L-02.security.retention')} hint={t('L-02.security.retentionHint')} showOptional>
            <Input name="retentionDays" type="number" min={1} max={3650} inputMode="numeric" defaultValue={number(answers, 'retentionDays')} />
          </Field>
          <Field label={t('L-02.security.region')} hint={t('L-02.security.regionHint')} showOptional>
            <Input name="dataRegion" defaultValue={text(answers, 'dataRegion')} />
          </Field>
          <p className="pa-labs-meta">{t('L-02.security.uploads')}</p>
        </>
      );
  }
}
