'use client';
import { Checkbox, ChoiceGroup, Field, Input, Radio, Select, Textarea } from '@pantheons/ui';
import type { Question } from '@pantheons/work/client';
import { t } from '@/i18n/messages';

/**
 * Renders one question's answer control and reports its value up as the plugin's answer shape (W §0.9, §2.3.3).
 * The shapes match `answerSchemaFor` in `@pantheons/work/client`, so the server validates exactly what is drawn.
 *
 * Every kind the registered brief types use now has a real control. Before, only five did and the rest fell to a
 * raw JSON textarea, which meant a rubric grading brief — whose entire purpose is scoring criterion by criterion —
 * asked a practising clinician to hand-write `{"scores":{"c1":{"value":3,…}}}`. The controls here are deliberately
 * plain (radios, selects, native inputs): they are keyboard-operable, screen-reader legible and need no drag and
 * drop. The richer affordances the blueprint describes for v1/v2 — synced-scroll compare panes, highlight-to-cite,
 * drag ranking, in-browser test runners — layer on top of these shapes without changing them.
 *
 * `optionKeys` are the artefact keys of the brief (A, B, …): the kinds that rank or rate the responses need to
 * name them, and the question schema does not carry them. `optionLabels` are those artefacts' own labels, so a
 * practitioner chooses between "Response A" and "Response B" rather than between bare keys, and the two synthetic
 * choices a preference question can add name themselves in words rather than as `tie` and `both_unacceptable`.
 */
export function QuestionControl({
  question,
  value,
  onChange,
  optionKeys = [],
  optionLabels = {},
}: {
  question: Question;
  value: unknown;
  onChange: (next: unknown) => void;
  optionKeys?: readonly string[];
  optionLabels?: Readonly<Record<string, string>>;
}) {
  const labelOf = (opt: string): string =>
    opt === 'tie'
      ? t('component.workspace.choice.tie')
      : opt === 'both_unacceptable'
        ? t('component.workspace.choice.bothUnacceptable')
        : (optionLabels[opt] ?? opt);
  const rec = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {});

  switch (question.kind) {
    case 'preference_choice': {
      const current = (value as { choice?: string } | null)?.choice ?? '';
      const options = [...question.options, ...(question.allow_tie ? ['tie'] : []), ...(question.allow_both_unacceptable ? ['both_unacceptable'] : [])];
      return (
        <ChoiceGroup legend={question.label} required={question.required} hint={question.help}>
          {options.map((opt) => (
            <Radio key={opt} name={question.key} label={labelOf(opt)} checked={current === opt} onChange={() => onChange({ choice: opt })} />
          ))}
        </ChoiceGroup>
      );
    }

    case 'preference_strength': {
      const current = (value as { value?: number } | null)?.value ?? 0;
      return (
        <ChoiceGroup legend={`${question.label} — ${question.left_label} … ${question.right_label}`} required={question.required} hint={question.help}>
          {Array.from({ length: question.points }, (_, i) => i + 1).map((n) => (
            <Radio key={n} name={question.key} label={String(n)} checked={current === n} onChange={() => onChange({ value: n })} />
          ))}
        </ChoiceGroup>
      );
    }

    case 'confidence': {
      const current = (value as { value?: string } | null)?.value ?? '';
      return (
        <ChoiceGroup legend={question.label} required={question.required} hint={question.help}>
          {question.levels.map((lvl) => (
            <Radio key={lvl} name={question.key} label={lvl} checked={current === lvl} onChange={() => onChange({ value: lvl })} />
          ))}
        </ChoiceGroup>
      );
    }

    case 'free_text': {
      const current = (value as { text?: string } | null)?.text ?? '';
      return (
        <Field label={question.label} required={question.required} hint={question.help}>
          <Textarea value={current} rows={5} onChange={(e) => onChange({ text: e.target.value, clause_chips: [], quotes: [] })} />
        </Field>
      );
    }

    case 'markdown_response': {
      const current = rec(value);
      const update = (patch: Record<string, unknown>) =>
        onChange({ prompt_md: current['prompt_md'], response_md: current['response_md'] ?? '', references: current['references'] ?? [], ...patch });
      return (
        <>
          {question.mode === 'prompt_and_response' ? (
            <Field label={t('component.workspace.answer.promptLabel')} required={question.required}>
              <Textarea value={String(current['prompt_md'] ?? '')} rows={4} onChange={(e) => update({ prompt_md: e.target.value })} />
            </Field>
          ) : null}
          <Field label={question.label} required={question.required} hint={question.help}>
            <Textarea value={String(current['response_md'] ?? '')} rows={10} onChange={(e) => update({ response_md: e.target.value })} />
          </Field>
        </>
      );
    }

    // ---- W-03 grade: score each criterion, with "not applicable" where the Standard allows it ------------------
    case 'criteria_scores': {
      const scores = rec(rec(value)['scores']);
      const setScore = (key: string, next: Record<string, unknown>) =>
        onChange({ scores: { ...scores, [key]: { evidence: [], ...rec(scores[key]), ...next } } });
      return (
        <fieldset className="pa-ws-fieldset">
          <legend className="pa-ws-question__label">{question.label}</legend>
          {question.help ? <p className="pa-ws-report-tile__help">{question.help}</p> : null}
          <table className="pa-ws-criteria">
            <thead>
              <tr>
                <th scope="col">{t('component.workspace.answer.criterion')}</th>
                <th scope="col">{t('component.workspace.answer.score')}</th>
              </tr>
            </thead>
            <tbody>
              {question.criteria.map((c) => {
                const s = rec(scores[c.key]);
                const na = s['na'] === true;
                const current = na ? 'na' : s['value'] === undefined || s['value'] === null ? '' : String(s['value']);
                const options = c.binary
                  ? [
                      { v: '1', label: t('component.workspace.answer.meets') },
                      { v: '0', label: t('component.workspace.answer.doesNotMeet') },
                    ]
                  : (c.chips ?? []).map((chip) => ({ v: String(chip.value), label: `${chip.value} · ${chip.label}` }));
                return (
                  <tr key={c.key}>
                    <th scope="row">
                      {c.statement}
                      {c.must_pass ? <span className="pa-ws-report-tile__help"> {t('component.workspace.answer.mustPass')}</span> : null}
                    </th>
                    <td>
                      {/* The criterion is already the row header; repeating it as a visible legend made every
                          row say the same sentence twice. The legend stays for assistive technology, which
                          needs the radio group named, and is hidden from sight. */}
                      <ChoiceGroup legend={c.statement} required={question.required} className="pa-ws-criterion-choices">
                        {options.map((o) => (
                          <Radio
                            key={o.v}
                            name={`${question.key}.${c.key}`}
                            label={o.label}
                            checked={current === o.v}
                            onChange={() => setScore(c.key, { value: Number(o.v), na: false })}
                          />
                        ))}
                        {options.length === 0 ? (
                          <Input
                            type="number"
                            inputMode="numeric"
                            value={current}
                            aria-label={c.statement}
                            onChange={(e) => setScore(c.key, { value: e.target.value === '' ? null : Number(e.target.value), na: false })}
                          />
                        ) : null}
                        {c.na_allowed ? (
                          <Radio
                            name={`${question.key}.${c.key}`}
                            label={t('component.workspace.answer.notApplicable')}
                            checked={na}
                            onChange={() => setScore(c.key, { value: null, na: true })}
                          />
                        ) : null}
                      </ChoiceGroup>
                      {na ? (
                        <Field label={t('component.workspace.answer.naReason')}>
                          <Input value={String(s['na_reason'] ?? '')} onChange={(e) => setScore(c.key, { na_reason: e.target.value })} />
                        </Field>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </fieldset>
      );
    }

    case 'overall_pass': {
      const current = rec(value);
      const set = (patch: Record<string, unknown>) => onChange({ ...current, ...patch });
      return (
        <>
          <ChoiceGroup legend={question.label} required={question.required} hint={question.help}>
            <Radio name={question.key} label={t('component.workspace.answer.pass')} checked={current['value'] === true} onChange={() => set({ value: true })} />
            <Radio name={question.key} label={t('component.workspace.answer.noPass')} checked={current['value'] === false} onChange={() => set({ value: false })} />
          </ChoiceGroup>
          {question.rule === 'derived_from_criteria' ? (
            <Field label={t('component.workspace.answer.overrideReason')} hint={t('component.workspace.answer.overrideHint')}>
              <Textarea value={String(current['override_reason'] ?? '')} rows={2} onChange={(e) => set({ override_reason: e.target.value })} />
            </Field>
          ) : null}
        </>
      );
    }

    // ---- W-03 author: write the criteria a later grading brief scores against -----------------------------------
    case 'criteria_builder': {
      const criteria = Array.isArray(rec(value)['criteria']) ? (rec(value)['criteria'] as Record<string, unknown>[]) : [];
      const rows = criteria.length >= question.min ? criteria : [...criteria, ...Array.from({ length: question.min - criteria.length }, () => ({ statement: '', type: 'scale', weight: question.weight_range[0], must_pass: false }))];
      const setRow = (i: number, patch: Record<string, unknown>) =>
        onChange({ criteria: rows.map((r, idx) => (idx === i ? { ...r, ...patch } : r)) });
      return (
        <fieldset className="pa-ws-fieldset">
          <legend className="pa-ws-question__label">{question.label}</legend>
          <p className="pa-ws-report-tile__help">{t('component.workspace.answer.criteriaRange', { min: question.min, max: question.max })}</p>
          {rows.map((r, i) => (
            <div key={i} className="pa-ws-criterion-row">
              <Field label={t('component.workspace.answer.statement', { n: i + 1 })} required={i < question.min}>
                <Textarea value={String(r['statement'] ?? '')} rows={2} onChange={(e) => setRow(i, { statement: e.target.value })} />
              </Field>
              <Field label={t('component.workspace.answer.type')}>
                <Select
                  value={String(r['type'] ?? 'scale')}
                  options={[
                    { value: 'scale', label: t('component.workspace.answer.typeScale') },
                    { value: 'binary', label: t('component.workspace.answer.typeBinary') },
                  ]}
                  onChange={(e) => setRow(i, { type: e.target.value })}
                />
              </Field>
              <Field label={t('component.workspace.answer.weight')}>
                <Input
                  type="number"
                  inputMode="numeric"
                  min={question.weight_range[0]}
                  max={question.weight_range[1]}
                  value={String(r['weight'] ?? question.weight_range[0])}
                  onChange={(e) => setRow(i, { weight: Number(e.target.value) })}
                />
              </Field>
              <Checkbox
                name={`${question.key}.${i}.must_pass`}
                label={t('component.workspace.answer.mustPassLabel')}
                checked={r['must_pass'] === true}
                onChange={(e) => setRow(i, { must_pass: e.target.checked })}
              />
            </div>
          ))}
          {rows.length < question.max ? (
            <button
              type="button"
              className="pa-link"
              onClick={() => onChange({ criteria: [...rows, { statement: '', type: 'scale', weight: question.weight_range[0], must_pass: false }] })}
            >
              {t('component.workspace.answer.addCriterion')}
            </button>
          ) : null}
        </fieldset>
      );
    }

    // ---- W-02 ranked: one position per response; equal positions are a tie where the Standard allows one --------
    case 'rank_order': {
      const order = Array.isArray(rec(value)['order']) ? (rec(value)['order'] as string[][]) : [];
      const positionOf = (key: string): string => {
        const i = order.findIndex((tier) => tier.includes(key));
        return i < 0 ? '' : String(i + 1);
      };
      const setPosition = (key: string, position: string) => {
        const places = new Map<string, number>();
        for (const k of optionKeys) {
          const p = k === key ? position : positionOf(k);
          if (p !== '') places.set(k, Number(p));
        }
        const tiers: string[][] = [];
        for (const rank of [...new Set([...places.values()])].sort((a, b) => a - b)) {
          tiers.push(optionKeys.filter((k) => places.get(k) === rank));
        }
        onChange({ order: tiers });
      };
      return (
        <fieldset className="pa-ws-fieldset">
          <legend className="pa-ws-question__label">{question.label}</legend>
          <p className="pa-ws-report-tile__help">
            {question.allow_ties ? t('component.workspace.answer.rankTies') : t('component.workspace.answer.rankNoTies')}
          </p>
          {optionKeys.map((key) => (
            <Field key={key} label={t('component.workspace.answer.rankOf', { label: key })}>
              <Select
                value={positionOf(key)}
                placeholder={t('component.workspace.answer.rankUnset')}
                options={optionKeys.map((_, i) => ({ value: String(i + 1), label: String(i + 1) }))}
                onChange={(e) => setPosition(key, e.target.value)}
              />
            </Field>
          ))}
        </fieldset>
      );
    }

    // ---- W-02: per-dimension ratings and structured flags -------------------------------------------------------
    case 'dimension_ratings': {
      const ratings = rec(rec(value)['ratings']);
      const set = (key: string, next: string | number) => onChange({ ratings: { ...ratings, [key]: next } });
      return (
        <fieldset className="pa-ws-fieldset">
          <legend className="pa-ws-question__label">{question.label}</legend>
          {question.dimensions.map((d) => (
            <ChoiceGroup key={d.key} legend={d.label} required={question.required}>
              {(d.mode === 'ab' ? optionKeys : Array.from({ length: d.scale ?? 5 }, (_, i) => String(i + 1))).map((opt) => (
                <Radio
                  key={opt}
                  name={`${question.key}.${d.key}`}
                  label={opt}
                  checked={String(ratings[d.key] ?? '') === opt}
                  onChange={() => set(d.key, d.mode === 'ab' ? opt : Number(opt))}
                />
              ))}
            </ChoiceGroup>
          ))}
        </fieldset>
      );
    }

    case 'flags': {
      const current = rec(value);
      const selected = Array.isArray(current['selected']) ? (current['selected'] as string[]) : [];
      const toggle = (key: string, on: boolean) =>
        onChange({ selected: on ? [...selected, key] : selected.filter((k) => k !== key), anchors: rec(current['anchors']) });
      return (
        <ChoiceGroup legend={question.label} hint={question.help}>
          {question.flags.map((f) => (
            <Checkbox
              key={f.key}
              name={`${question.key}.${f.key}`}
              label={f.label}
              checked={selected.includes(f.key)}
              onChange={(e) => toggle(f.key, e.target.checked)}
            />
          ))}
        </ChoiceGroup>
      );
    }

    // ---- W-04 code: language, source and the tests the brief supplies -------------------------------------------
    case 'code_response': {
      const current = rec(value);
      const set = (patch: Record<string, unknown>) =>
        onChange({ language: current['language'] ?? question.languages[0], source: current['source'] ?? '', custom_tests: current['custom_tests'] ?? [], ...patch });
      return (
        <>
          <Field label={t('component.workspace.answer.language')} required={question.required}>
            <Select
              value={String(current['language'] ?? question.languages[0] ?? '')}
              options={question.languages.map((l) => ({ value: l, label: l }))}
              onChange={(e) => set({ language: e.target.value })}
            />
          </Field>
          <Field label={question.label} required={question.required} hint={question.help}>
            <Textarea className="pa-mono" value={String(current['source'] ?? '')} rows={14} spellCheck={false} onChange={(e) => set({ source: e.target.value })} />
          </Field>
          {question.provided_tests.length > 0 ? (
            <details className="pa-ws-tests">
              <summary className="pa-link">{t('component.workspace.answer.providedTests', { n: question.provided_tests.length })}</summary>
              <ul>
                {question.provided_tests.map((test) => (
                  <li key={test.name}>{test.name}</li>
                ))}
              </ul>
            </details>
          ) : null}
        </>
      );
    }

    // ---- W-04: the authenticity attestation is affirmed, not typed ----------------------------------------------
    case 'attestation': {
      const attested = rec(value)['attested'] === true;
      return (
        <Checkbox
          name={question.key}
          label={question.label || t('component.workspace.checklist.attestation')}
          hint={question.help}
          checked={attested}
          onChange={(e) => onChange(e.target.checked ? { attested: true } : {})}
        />
      );
    }

    case 'step_ratings': {
      const steps = rec(rec(value)['steps']);
      const set = (key: string, rating: string) => onChange({ steps: { ...steps, [key]: { ...rec(steps[key]), rating } } });
      const stepKeys = Object.keys(steps).length > 0 ? Object.keys(steps) : optionKeys;
      return (
        <fieldset className="pa-ws-fieldset">
          <legend className="pa-ws-question__label">{question.label}</legend>
          {stepKeys.length === 0 ? <p className="pa-ws-report-tile__help">{t('component.workspace.answer.noSteps')}</p> : null}
          {stepKeys.map((key) => (
            <ChoiceGroup key={key} legend={key} required={question.required}>
              {question.labels.map((lbl) => (
                <Radio
                  key={lbl}
                  name={`${question.key}.${key}`}
                  label={lbl}
                  checked={String(rec(steps[key])['rating'] ?? '') === lbl}
                  onChange={() => set(key, lbl)}
                />
              ))}
            </ChoiceGroup>
          ))}
        </fieldset>
      );
    }

    default: {
      // `live_chat_turns` is the one kind with no MVP control: it needs a composer that calls the model between
      // turns, which is a v1 surface. Its value still round-trips through the per-question schema.
      const current = value === undefined ? '' : JSON.stringify(value, null, 2);
      return (
        <Field label={question.label} required={question.required} hint={t('component.workspace.answer.structured')}>
          <Textarea
            value={current}
            rows={6}
            onChange={(e) => {
              try {
                onChange(JSON.parse(e.target.value));
              } catch {
                /* keep typing; invalid JSON is not saved */
              }
            }}
          />
        </Field>
      );
    }
  }
}
