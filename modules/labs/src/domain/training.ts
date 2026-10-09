/**
 * Training modules (13 §2.2 training_modules, §3.11, §4.11; C1, E-21): the `TrainingLessons` v1 and knowledge-check
 * shapes (formative, no pass mark by design) and the publish guard (estimate range and cap). Pure.
 */
import { z } from 'zod';
import { canonicalJson } from './canonical';

export const TRAINING_CONTENT_SCHEMA_VERSION = 1;

export const lessonSchema = z.object({
  key: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,60}$/),
  title: z.string().trim().min(1).max(200),
  estimateSeconds: z.number().int().min(30).max(14_400),
  blocks: z
    .array(
      z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('text'), text: z.string().trim().min(1).max(8000) }),
        z.object({ kind: z.literal('worked_example'), clauseKey: z.string().max(81), text: z.string().trim().min(1).max(8000) }),
        z.object({ kind: z.literal('what_changed'), fromVersionLabel: z.string().max(20), toVersionLabel: z.string().max(20) }),
      ]),
    )
    .min(1)
    .max(40),
});
export const lessonsSchema = z.array(lessonSchema).max(40);
export type Lesson = z.infer<typeof lessonSchema>;

/** Formative questions with clause explanations; there is no pass mark (E-21). */
export const knowledgeCheckSchema = z
  .array(
    z.object({
      prompt: z.string().trim().min(1).max(2000),
      options: z.array(z.string().trim().min(1).max(500)).min(2).max(8),
      explanation: z.string().trim().min(1).max(2000),
      clauseKey: z.string().max(81).nullable().default(null),
    }),
  )
  .max(30);

export type TrainingPublishProblem = 'estimate' | 'cap' | 'lessons' | 'version_closed';

/** PublishTrainingModule guard (C1, L23): estimate range and cap set, lessons non-empty, version still open. */
export function trainingPublishProblems(m: { estimateMinSeconds: number; estimateMaxSeconds: number; capSeconds: number; lessonCount: number; versionStatus: string }): TrainingPublishProblem[] {
  const out: TrainingPublishProblem[] = [];
  if (!(m.estimateMinSeconds > 0 && m.estimateMaxSeconds >= m.estimateMinSeconds)) out.push('estimate');
  if (!(m.capSeconds >= m.estimateMaxSeconds)) out.push('cap');
  if (m.lessonCount === 0) out.push('lessons');
  if (m.versionStatus === 'withdrawn' || m.versionStatus === 'superseded') out.push('version_closed');
  return out;
}

/** Sum of lesson estimates (the default estimate range anchor when the author gives none). */
export function lessonsEstimateSeconds(lessons: readonly Lesson[]): number {
  return lessons.reduce((s, l) => s + l.estimateSeconds, 0);
}

export function trainingHashInput(m: { title: string; lessons: unknown; knowledgeCheck: unknown; estimateMinSeconds: number; estimateMaxSeconds: number; capSeconds: number; isRequired: boolean }): string {
  return canonicalJson({
    cap_seconds: m.capSeconds,
    estimate_max_seconds: m.estimateMaxSeconds,
    estimate_min_seconds: m.estimateMinSeconds,
    is_required: m.isRequired,
    knowledge_check: m.knowledgeCheck,
    lessons: m.lessons,
    title: m.title,
  });
}
