/**
 * S-27 email set: pay (08_system_S.md S-27.1–27.7). 22 renders and sends; 17 supplies the typed facts so the strings
 * come from data, never from free templates ("0 unit of work", S-27 patterns). Each piece names catalogue keys
 * (`S-27.<n>.*` in apps/web/messages/en/pay.json) and the values that fill them. Late credit wording is gated on C5 by
 * 22's copy gate; the facts carry `gates` so nothing is stated as live before A-27 marks it claimable.
 */

export type PayEmailKind = 'statement_ready' | 'paid' | 'delayed' | 'setup_needed' | 'payout_failed' | 'dispute_update' | 'tax_document_ready';

export interface PayEmailFact {
  readonly labelKey: string;
  readonly value: string;
}

export interface PayEmailPiece {
  readonly id: '27.1' | '27.2' | '27.3' | '27.4' | '27.5' | '27.6' | '27.7';
  readonly notificationType: string;
  readonly subjectKey: string;
  readonly subjectValues: Readonly<Record<string, string>>;
  readonly facts: readonly PayEmailFact[];
  readonly bodyKeys: readonly string[];
  readonly ctaKey: string;
  readonly ctaPath: string;
  readonly gates: readonly string[];
  /** 27.3 and 27.5 are always sent immediately (S-27 open question: never digested). */
  readonly immediate: boolean;
}

export type PayEmailInput =
  | { kind: 'statement_ready'; period: string; total: string; payOn: string; subtotals: readonly { lineTypeKey: string; amount: string }[]; disputeWindowEndsOn: string | null; cycleRef: string }
  | { kind: 'paid'; amount: string; sentOn: string; methodHint: string; expectedArrival: string | null; statementRef: string }
  | { kind: 'delayed'; period: string; originalOn: string; newOn: string | null; reasonKey: string; credit: string | null; statusUrl: string | null }
  | { kind: 'setup_needed'; amount: string; payOn: string; setupMinutes: string }
  | { kind: 'payout_failed'; amount: string; methodHint: string; reasonKey: string }
  | { kind: 'dispute_update'; ref: string; statusKey: string; held: string | null; decidedByRole: string | null; releaseOn: string | null; disputeId: string }
  | { kind: 'tax_document_ready'; year: string; formKey: string; total: string | null };

export function payEmail(input: PayEmailInput): PayEmailPiece {
  switch (input.kind) {
    case 'statement_ready':
      return {
        id: '27.1', notificationType: 'pay.statement_ready', subjectKey: 'S-27.1.subject', subjectValues: { period: input.period, amount: input.total },
        facts: [
          { labelKey: 'S-27.facts.period', value: input.period },
          { labelKey: 'S-27.facts.total', value: input.total },
          ...input.subtotals.map((s) => ({ labelKey: s.lineTypeKey, value: s.amount })),
          { labelKey: 'S-27.facts.payDate', value: input.payOn },
          ...(input.disputeWindowEndsOn ? [{ labelKey: 'S-27.facts.disputeWindow', value: input.disputeWindowEndsOn }] : []),
        ],
        bodyKeys: ['S-27.1.body.workLog', 'S-27.1.body.dispute'], ctaKey: 'S-27.1.cta', ctaPath: `/pay/statements/${input.cycleRef}`, gates: ['C1'], immediate: false,
      };
    case 'paid':
      return {
        id: '27.2', notificationType: 'pay.paid', subjectKey: 'S-27.2.subject', subjectValues: { amount: input.amount, date: input.sentOn },
        facts: [
          { labelKey: 'S-27.facts.amount', value: input.amount },
          { labelKey: 'S-27.facts.method', value: input.methodHint },
          { labelKey: 'S-27.facts.sentAt', value: input.sentOn },
          ...(input.expectedArrival ? [{ labelKey: 'S-27.facts.expectedArrival', value: input.expectedArrival }] : []),
          { labelKey: 'S-27.facts.statementRef', value: input.statementRef },
        ],
        bodyKeys: ['S-27.2.body.arrival'], ctaKey: 'S-27.2.cta', ctaPath: '/pay', gates: [], immediate: false,
      };
    case 'delayed':
      return {
        id: '27.3', notificationType: 'pay.pay_delayed', subjectKey: input.newOn ? 'S-27.3.subject' : 'S-27.3.subjectNoDate', subjectValues: { period: input.period, date: input.newOn ?? '' },
        facts: [
          { labelKey: 'S-27.facts.originalDate', value: input.originalOn },
          ...(input.newOn ? [{ labelKey: 'S-27.facts.newDate', value: input.newOn }] : []),
          { labelKey: 'S-27.facts.reason', value: input.reasonKey },
          ...(input.credit ? [{ labelKey: 'S-27.facts.compensation', value: input.credit }] : []),
          ...(input.statusUrl ? [{ labelKey: 'S-27.facts.statusPage', value: input.statusUrl }] : []),
        ],
        bodyKeys: ['S-27.3.body.apology', 'S-27.3.body.doing', 'S-27.3.body.noAction'], ctaKey: 'S-27.3.cta', ctaPath: '/pay/late', gates: ['C5'], immediate: true,
      };
    case 'setup_needed':
      return {
        id: '27.4', notificationType: 'pay.payout_setup_needed', subjectKey: 'S-27.4.subject', subjectValues: { date: input.payOn },
        facts: [
          { labelKey: 'S-27.facts.amountWaiting', value: input.amount },
          { labelKey: 'S-27.facts.payDate', value: input.payOn },
          { labelKey: 'S-27.facts.setupTime', value: input.setupMinutes },
        ],
        bodyKeys: ['S-27.4.body.safe'], ctaKey: 'S-27.4.cta', ctaPath: '/pay/setup', gates: ['C5'], immediate: false,
      };
    case 'payout_failed':
      return {
        id: '27.5', notificationType: 'pay.payout_failed', subjectKey: 'S-27.5.subject', subjectValues: { hint: input.methodHint },
        facts: [
          { labelKey: 'S-27.facts.amount', value: input.amount },
          { labelKey: 'S-27.facts.bankReason', value: input.reasonKey },
          { labelKey: 'S-27.facts.whatToFix', value: 'S-27.5.fix' },
        ],
        bodyKeys: ['S-27.5.body.safe'], ctaKey: 'S-27.5.cta', ctaPath: '/pay/setup', gates: ['C5'], immediate: true,
      };
    case 'dispute_update':
      return {
        id: '27.6', notificationType: 'pay.dispute_update', subjectKey: 'S-27.6.subject', subjectValues: { ref: input.ref },
        facts: [
          ...(input.held ? [{ labelKey: 'S-27.facts.heldAside', value: input.held }] : []),
          { labelKey: 'S-27.facts.status', value: input.statusKey },
          ...(input.decidedByRole ? [{ labelKey: 'S-27.facts.decidedBy', value: input.decidedByRole }] : []),
          ...(input.releaseOn ? [{ labelKey: 'S-27.facts.releaseDate', value: input.releaseOn }] : []),
        ],
        bodyKeys: ['S-27.6.body.reasoning'], ctaKey: 'S-27.6.cta', ctaPath: `/pay/disputes/${input.disputeId}`, gates: ['C5'], immediate: false,
      };
    case 'tax_document_ready':
      return {
        id: '27.7', notificationType: 'pay.tax_document_ready', subjectKey: 'S-27.7.subject', subjectValues: { year: input.year },
        facts: [
          { labelKey: 'S-27.facts.documentType', value: input.formKey },
          { labelKey: 'S-27.facts.year', value: input.year },
          ...(input.total ? [{ labelKey: 'S-27.facts.total', value: input.total }] : []),
        ],
        bodyKeys: [], ctaKey: 'S-27.7.cta', ctaPath: '/pay/tax-documents', gates: [], immediate: false,
      };
  }
}
