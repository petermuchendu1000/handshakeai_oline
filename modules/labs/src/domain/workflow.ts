/**
 * Review workflow (13 §2.2 workflow_versions, §3.12, §4.12; L-06; C10, C1, C20): the `WorkflowGraph` v1 shape, the
 * platform default graph seeded read-only at MVP, and the blocking validation rules. Pure.
 */
import { z } from 'zod';

export const WORKFLOW_GRAPH_SCHEMA_VERSION = 1;

export const NODE_KINDS = ['author', 'referee_review', 'reference_check', 'rework', 'escalate', 'authenticity_check', 'accepted'] as const;
export type NodeKind = (typeof NODE_KINDS)[number];
export const EDGE_LABELS = ['next', 'approved', 'rework_requested', 'escalated', 'challenged', 'flagged', 'cleared'] as const;
export type EdgeLabel = (typeof EDGE_LABELS)[number];

export const workflowNodeSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_]{0,40}$/),
  kind: z.enum(NODE_KINDS),
  /** Referee review / escalate: sample rate of items reviewed (bps). */
  sampleRateBps: z.number().int().min(1000).max(10000).optional(),
  /** Referee nodes: the in-field constraint is locked on (C10); false is a validation error. */
  refereeInField: z.boolean().optional(),
  /** Escalate: routes to a Referee other than the original reviewer (C10). */
  differentReferee: z.boolean().optional(),
  /** Rework: maximum loops before escalation. */
  maxRounds: z.number().int().min(1).max(10).optional(),
  /** Author: number of independent authors (dual authoring). */
  authors: z.number().int().min(1).max(5).optional(),
  /** Any node that names a person is invalid (C20: labs direct the work, not the people). */
  assigneeUserId: z.string().optional(),
});
export const workflowEdgeSchema = z.object({ from: z.string(), to: z.string(), label: z.enum(EDGE_LABELS) });
export const workflowGraphSchema = z.object({
  nodes: z.array(workflowNodeSchema).min(1).max(40),
  edges: z.array(workflowEdgeSchema).max(120),
  blindFirst: z.boolean().default(true),
  dualAuthoringBps: z.number().int().min(0).max(10000).default(0),
});
export type WorkflowGraph = z.infer<typeof workflowGraphSchema>;
export type WorkflowNode = z.infer<typeof workflowNodeSchema>;

/** The platform default (L-06): Author → Referee review → Accepted; rework loop capped then escalate; challenge → escalate. */
export function defaultWorkflowGraph(reworkCapRounds: number, sampleRateBps = 10000): WorkflowGraph {
  return {
    nodes: [
      { id: 'author', kind: 'author', authors: 1 },
      { id: 'referee_review', kind: 'referee_review', sampleRateBps, refereeInField: true },
      { id: 'rework', kind: 'rework', maxRounds: reworkCapRounds },
      { id: 'escalate', kind: 'escalate', refereeInField: true, differentReferee: true },
      { id: 'accepted', kind: 'accepted' },
    ],
    edges: [
      { from: 'author', to: 'referee_review', label: 'next' },
      { from: 'referee_review', to: 'accepted', label: 'approved' },
      { from: 'referee_review', to: 'rework', label: 'rework_requested' },
      { from: 'rework', to: 'referee_review', label: 'next' },
      { from: 'rework', to: 'escalate', label: 'escalated' },
      { from: 'referee_review', to: 'escalate', label: 'challenged' },
      { from: 'escalate', to: 'accepted', label: 'approved' },
      { from: 'escalate', to: 'rework', label: 'rework_requested' },
    ],
    blindFirst: true,
    dualAuthoringBps: 0,
  };
}

export type WorkflowError = { readonly code: string; readonly nodeId: string | null };

/**
 * Blocking validation (13 §4.12; L22): one author start, every path ends in Accepted, a challenge path to an escalate
 * node with a different Referee, Referee nodes field-locked, rework capped within `quality.rework_cap_rounds` and
 * escalating, no node targets an individual.
 */
export function validateWorkflow(graph: WorkflowGraph, maxReworkRounds: number): WorkflowError[] {
  const errors: WorkflowError[] = [];
  const ids = new Set<string>();
  for (const n of graph.nodes) {
    if (ids.has(n.id)) errors.push({ code: 'duplicate_node', nodeId: n.id });
    ids.add(n.id);
  }
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  for (const e of graph.edges) {
    if (!byId.has(e.from)) errors.push({ code: 'edge_from_unknown', nodeId: e.from });
    if (!byId.has(e.to)) errors.push({ code: 'edge_to_unknown', nodeId: e.to });
  }
  const authors = graph.nodes.filter((n) => n.kind === 'author');
  if (authors.length !== 1) errors.push({ code: 'one_author_start', nodeId: null });
  const accepted = graph.nodes.filter((n) => n.kind === 'accepted');
  if (accepted.length === 0) errors.push({ code: 'no_accepted', nodeId: null });
  for (const n of graph.nodes) {
    if (n.assigneeUserId !== undefined) errors.push({ code: 'routes_to_individual', nodeId: n.id });
    if ((n.kind === 'referee_review' || n.kind === 'escalate') && n.refereeInField !== true) errors.push({ code: 'referee_not_field_locked', nodeId: n.id });
    if (n.kind === 'rework') {
      if (n.maxRounds === undefined || n.maxRounds > maxReworkRounds) errors.push({ code: 'rework_cap_exceeded', nodeId: n.id });
      if (!graph.edges.some((e) => e.from === n.id && byId.get(e.to)?.kind === 'escalate')) errors.push({ code: 'rework_must_escalate', nodeId: n.id });
    }
    if (n.kind === 'accepted' && graph.edges.some((e) => e.from === n.id)) errors.push({ code: 'accepted_is_terminal', nodeId: n.id });
  }
  // Challenge path: some review node has a `challenged` edge to an escalate node that uses a different Referee.
  const challenge = graph.edges.filter((e) => e.label === 'challenged');
  const goodChallenge = challenge.some((e) => {
    const target = byId.get(e.to);
    return target?.kind === 'escalate' && target.differentReferee === true;
  });
  if (!goodChallenge) errors.push({ code: 'challenge_path_missing', nodeId: null });
  // Every node reachable from the author can reach Accepted.
  const out = new Map<string, string[]>();
  for (const e of graph.edges) out.set(e.from, [...(out.get(e.from) ?? []), e.to]);
  const reachAccepted = new Set(accepted.map((a) => a.id));
  let changed = true;
  while (changed) {
    changed = false;
    for (const n of graph.nodes) {
      if (reachAccepted.has(n.id)) continue;
      if ((out.get(n.id) ?? []).some((t) => reachAccepted.has(t))) {
        reachAccepted.add(n.id);
        changed = true;
      }
    }
  }
  const start = authors[0];
  if (start) {
    const seen = new Set<string>([start.id]);
    const stack = [start.id];
    while (stack.length > 0) {
      const id = stack.pop() as string;
      for (const t of out.get(id) ?? []) {
        if (!seen.has(t)) {
          seen.add(t);
          stack.push(t);
        }
      }
    }
    for (const id of seen) if (!reachAccepted.has(id)) errors.push({ code: 'path_without_accepted', nodeId: id });
  }
  return errors;
}

/** Derived columns stored on the version (13 §2.2): review sample rate, rework cap, dual authoring, blind-first. */
export function derivedWorkflowFacts(graph: WorkflowGraph): { sampleRateBps: number; reworkCapRounds: number; dualAuthoringBps: number; blindFirst: boolean } {
  const review = graph.nodes.find((n) => n.kind === 'referee_review');
  const rework = graph.nodes.find((n) => n.kind === 'rework');
  return {
    sampleRateBps: review?.sampleRateBps ?? 10000,
    reworkCapRounds: rework?.maxRounds ?? 1,
    dualAuthoringBps: graph.dualAuthoringBps,
    blindFirst: graph.blindFirst,
  };
}

/** Changes during pilot or production that need a DR and a `review_process` notice (13 §3.12). */
export function reviewTermsChanged(
  before: { sampleRateBps: number; reworkCapRounds: number; blindFirst: boolean } | null,
  after: { sampleRateBps: number; reworkCapRounds: number; blindFirst: boolean },
): boolean {
  return before === null || before.sampleRateBps !== after.sampleRateBps || before.reworkCapRounds !== after.reworkCapRounds || before.blindFirst !== after.blindFirst;
}
