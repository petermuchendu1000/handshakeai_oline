'use client';
/**
 * The interactive layer of the brief workspace (W §0.4, §0.5): it claims the single-writer lease and opens the brief,
 * autosaves each answer, drives the Work log meter with heartbeats, holds the meter on idle (timestamp only, never
 * content or keys, C9), and lets the practitioner pause and add held time. Submit stays a Server Action form so the
 * server recomputes the hash over the saved draft. Nothing here captures screen, keys, position or clipboard (C9).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Banner, Button, WorkLogMeter } from '@pantheons/ui';
import type { Question } from '@pantheons/work/client';
import { t } from '@/i18n/messages';
import { QuestionControl } from './QuestionControl';
import { claimLease, heartbeat, openBrief, saveAnswer, sendEvents, type Meter } from './work-api';

type SaveState = 'idle' | 'saving' | 'saved' | 'offline' | 'conflict' | 'error';
interface AnswerState {
  value: unknown;
  rev: number;
}

export interface WorkspaceClientProps {
  briefId: string;
  questions: readonly Question[];
  initialAnswers: Record<string, { value: unknown; rev: number }>;
  session: { sessionId: string; loggedSeconds: number; meterState: string; countingSince: string | null } | null;
  estimate: { minSeconds: number; maxSeconds: number };
  params: { autosaveDebounceMs: number; heartbeatIntervalSeconds: number; idleHoldMinutes: number };
  policyHref: string;
  /** Artefact keys of the brief (A, B, …): the ranking and per-dimension controls name the responses. */
  optionKeys?: readonly string[];
  optionLabels?: Readonly<Record<string, string>>;
}

const mono = (): number => Math.round(typeof performance !== 'undefined' ? performance.now() : Date.now());
const uuid = (): string => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

export function WorkspaceClient({ briefId, questions, initialAnswers, session, estimate, params, policyHref, optionKeys = [], optionLabels = {} }: WorkspaceClientProps) {
  const tabId = useMemo(uuid, []);
  const [answers, setAnswers] = useState<Record<string, AnswerState>>(() => Object.fromEntries(Object.entries(initialAnswers).map(([k, a]) => [k, { value: a.value, rev: a.rev }])));
  const [save, setSave] = useState<SaveState>('idle');
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(session?.sessionId ?? null);
  const [meterState, setMeterState] = useState<string>(session?.meterState ?? 'running');
  const [elapsed, setElapsed] = useState<number>(session?.loggedSeconds ?? 0);
  const [heldGap, setHeldGap] = useState<{ since: number } | null>(null);
  const sessionRef = useRef<string | null>(sessionId);
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const lastInput = useRef<number>(Date.now());

  const applyMeter = useCallback((m: Meter) => {
    sessionRef.current = m.sessionId;
    setSessionId(m.sessionId);
    setMeterState(m.meterState);
    setElapsed(m.totalSeconds);
  }, []);

  // Claim the lease and open the brief once, on entry (W §0.4).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const lease = await claimLease(briefId, tabId, false);
      if (cancelled || !lease.ok) return;
      const opened = await openBrief(briefId, tabId, mono(), uuid());
      if (cancelled || !opened.ok) return;
      // OpenBrief answers with the session it opened, not with a meter, so only the session id is taken from it.
      // The meter stays on the server-rendered figures until the first heartbeat, which does carry one; reading a
      // meter that was never in the body is what set `elapsed` to `undefined` and crashed the page.
      sessionRef.current = opened.value.sessionId;
      setSessionId(opened.value.sessionId);
    })();
    return () => {
      cancelled = true;
    };
  }, [briefId, tabId]);

  // One-second display tick while the meter is running; the server remains the source of truth via heartbeats.
  useEffect(() => {
    if (meterState !== 'running') return undefined;
    const id = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [meterState]);

  // Heartbeat and idle hold (listen only for "an event happened"; no key, position or content leaves the tab, C9).
  useEffect(() => {
    const note = () => {
      lastInput.current = Date.now();
    };
    for (const e of ['keydown', 'pointerdown', 'wheel', 'focusin']) window.addEventListener(e, note, { passive: true });
    const idleMs = Math.max(1, params.idleHoldMinutes) * 60_000;
    const id = setInterval(() => {
      const sid = sessionRef.current;
      if (!sid) return;
      const idle = Date.now() - lastInput.current > idleMs;
      if (idle && meterState === 'running') {
        setHeldGap({ since: Math.floor(elapsed) });
        void sendEvents(sid, tabId, [{ clientEventId: uuid(), type: 'held_idle', cause: 'idle', clientMonoMs: mono() }]).then((r) => r.ok && applyMeter(r.value));
      } else if (!idle && meterState === 'running') {
        void heartbeat(sid, tabId, mono()).then((r) => r.ok && applyMeter(r.value));
      }
    }, Math.max(5, params.heartbeatIntervalSeconds) * 1000);
    return () => {
      clearInterval(id);
      for (const e of ['keydown', 'pointerdown', 'wheel', 'focusin']) window.removeEventListener(e, note);
    };
  }, [tabId, params.heartbeatIntervalSeconds, params.idleHoldMinutes, meterState, elapsed, applyMeter]);

  // Resume counting on return from a hold (then offer "Add time" for the gap).
  const resumeFromHold = useCallback(() => {
    const sid = sessionRef.current;
    if (!sid) return;
    void sendEvents(sid, tabId, [{ clientEventId: uuid(), type: 'focus_gained', cause: 'manual', clientMonoMs: mono() }]).then((r) => r.ok && applyMeter(r.value));
  }, [tabId, applyMeter]);

  const addHeldTime = useCallback(() => {
    const sid = sessionRef.current;
    const gap = heldGap;
    if (!sid || !gap) return;
    const seconds = Math.max(1, Math.floor(elapsed) - gap.since || 60);
    void sendEvents(sid, tabId, [{ clientEventId: uuid(), type: 'time_added', cause: 'hold_gap', seconds, clientMonoMs: mono() }]).then((r) => {
      if (r.ok) applyMeter(r.value);
      setHeldGap(null);
    });
    resumeFromHold();
  }, [tabId, heldGap, elapsed, applyMeter, resumeFromHold]);

  const togglePause = useCallback(() => {
    const sid = sessionRef.current;
    if (!sid) return;
    const type = meterState === 'paused' ? 'resumed' : 'paused';
    void sendEvents(sid, tabId, [{ clientEventId: uuid(), type, cause: 'manual', clientMonoMs: mono() }]).then((r) => r.ok && applyMeter(r.value));
  }, [tabId, meterState, applyMeter]);

  // Per-answer autosave: at most one in flight per answer; newer edits coalesce into the next request (W §0.5).
  const scheduleSave = useCallback(
    (key: string, value: unknown, baseRev: number) => {
      clearTimeout(timers.current[key]);
      timers.current[key] = setTimeout(() => {
        setSave('saving');
        void saveAnswer(briefId, { tab_id: tabId, op_id: uuid(), question_key: key, base_rev: baseRev, value, client_saved_at: new Date().toISOString() }).then((r) => {
          if (r.ok) {
            setAnswers((prev) => ({ ...prev, [key]: { value, rev: r.value.rev } }));
            setSave('saved');
            setSavedAt(new Date(r.value.savedAt).toLocaleTimeString());
          } else if (r.status === 0) setSave('offline');
          else if (r.error.code === 'WORK.DRAFT_CONFLICT') setSave('conflict');
          else setSave('error');
        });
      }, Math.max(100, params.autosaveDebounceMs));
    },
    [briefId, tabId, params.autosaveDebounceMs],
  );

  const onChange = useCallback(
    (key: string, next: unknown) => {
      lastInput.current = Date.now();
      setAnswers((prev) => {
        const rev = prev[key]?.rev ?? 0;
        scheduleSave(key, next, rev);
        return { ...prev, [key]: { value: next, rev } };
      });
    },
    [scheduleSave],
  );

  const saveLabel =
    save === 'saving'
      ? t('component.workspace.autosave.saving')
      : save === 'offline'
        ? t('component.workspace.autosave.offline')
        : save === 'conflict'
          ? t('component.workspace.autosave.conflict')
          : save === 'error'
            ? t('component.workspace.autosave.error', { question: '' })
            : savedAt
              ? t('component.workspace.autosave.saved', { time: savedAt })
              : '';

  return (
    <div data-work-session={sessionId ?? ''}>
      <div className="pa-ws-worklog">
        <WorkLogMeter elapsedSeconds={elapsed} estimate={estimate} paused={meterState === 'paused'} policyHref={policyHref} />
        <Button type="button" variant="tertiary" size="sm" onClick={togglePause}>
          {meterState === 'paused' ? t('component.workspace.worklog.resume') : t('component.workspace.worklog.pause')}
        </Button>
        <span aria-live="polite" className="pa-ws-report-tile__help">
          {saveLabel}
        </span>
      </div>

      {heldGap ? (
        <Banner tone="notice" title={t('component.workspace.worklog.heldTitle', { minutes: Math.floor(elapsed / 60) })} action={<Button type="button" size="sm" variant="secondary" onClick={addHeldTime}>{t('component.workspace.worklog.addTime')}</Button>}>
          {t('component.workspace.worklog.heldBody')}
        </Banner>
      ) : null}

      {meterState === 'held' ? (
        <Banner tone="notice" live="polite" action={<Button type="button" size="sm" variant="secondary" onClick={resumeFromHold}>{t('component.workspace.worklog.resume')}</Button>}>
          {t('component.workspace.worklog.heldBody')}
        </Banner>
      ) : null}

      <div>
        {questions.map((q) => (
          <div key={q.key} className="pa-ws-question">
            <QuestionControl question={q} value={answers[q.key]?.value} onChange={(next) => onChange(q.key, next)} optionKeys={optionKeys} optionLabels={optionLabels} />
          </div>
        ))}
      </div>
    </div>
  );
}
