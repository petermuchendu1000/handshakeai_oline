'use client';
import { ChoiceGroup, Field, Radio, Textarea } from '@pantheons/ui';
import type { Question } from '@pantheons/work/client';

/**
 * Renders one question's answer control and reports its value up as the plugin's answer shape (W §0.9, §2.3.3).
 * The shapes match `answerSchemaFor` in `@pantheons/work/client`, so the server validates exactly what is drawn.
 * Shortcuts and the richer media controls (compare panes, waveforms) are the v1/v2 layer; MVP covers the seeded
 * pairwise, grading and reference brief types.
 */
export function QuestionControl({ question, value, onChange }: { question: Question; value: unknown; onChange: (next: unknown) => void }) {
  switch (question.kind) {
    case 'preference_choice': {
      const current = (value as { choice?: string } | null)?.choice ?? '';
      const options = [...question.options, ...(question.allow_tie ? ['tie'] : []), ...(question.allow_both_unacceptable ? ['both_unacceptable'] : [])];
      return (
        <ChoiceGroup legend={question.label} required={question.required}>
          {options.map((opt) => (
            <Radio key={opt} name={question.key} label={opt} checked={current === opt} onChange={() => onChange({ choice: opt })} />
          ))}
        </ChoiceGroup>
      );
    }
    case 'preference_strength': {
      const current = (value as { value?: number } | null)?.value ?? 0;
      return (
        <ChoiceGroup legend={`${question.label} — ${question.left_label} … ${question.right_label}`} required={question.required}>
          {Array.from({ length: question.points }, (_, i) => i + 1).map((n) => (
            <Radio key={n} name={question.key} label={String(n)} checked={current === n} onChange={() => onChange({ value: n })} />
          ))}
        </ChoiceGroup>
      );
    }
    case 'confidence': {
      const current = (value as { value?: string } | null)?.value ?? '';
      return (
        <ChoiceGroup legend={question.label} required={question.required}>
          {question.levels.map((lvl) => (
            <Radio key={lvl} name={question.key} label={lvl} checked={current === lvl} onChange={() => onChange({ value: lvl })} />
          ))}
        </ChoiceGroup>
      );
    }
    case 'free_text': {
      const current = (value as { text?: string } | null)?.text ?? '';
      return (
        <Field label={question.label} required={question.required}>
          <Textarea value={current} rows={5} onChange={(e) => onChange({ text: e.target.value, clause_chips: [], quotes: [] })} />
        </Field>
      );
    }
    case 'markdown_response': {
      const current = (value as { response_md?: string } | null)?.response_md ?? '';
      return (
        <Field label={question.label} required={question.required}>
          <Textarea value={current} rows={10} onChange={(e) => onChange({ response_md: e.target.value, references: [] })} />
        </Field>
      );
    }
    default: {
      // Remaining kinds (rank_order, criteria_scores, step_ratings, code_response, …) keep a structured JSON editor
      // until their dedicated control lands (v1/v2); the value still round-trips through the per-question schema.
      const current = value === undefined ? '' : JSON.stringify(value, null, 2);
      return (
        <Field label={question.label} required={question.required} hint="Structured answer (JSON)">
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
