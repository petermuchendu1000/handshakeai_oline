/**
 * C9 "Output, Not Keystrokes" as a test (26 §4.11 item 2, 34 §7.4). The refusal list is not a policy document
 * here: an unregistered event name or a property shaped like keystrokes, pointer positions or form values is
 * dropped by `decideTrack`, and the registry itself cannot contain one.
 */
import { describe, expect, test } from 'vitest';
import { ANALYTICS_EVENTS, decideTrack, findEventSpec, propertyNameIsForbidden, registryViolations } from '../../src/domain/analytics';
import { lintPublicNote, pathTokens } from '../../src/domain/text-lint';

describe('platform.analytics_rejects_unregistered_properties', () => {
  test('the registry contains no forbidden property', () => {
    expect(registryViolations()).toEqual([]);
  });

  test('an unregistered event name is dropped, never stored', () => {
    expect(decideTrack({ name: 'app.secret.thing', properties: {}, hasConsent: true })).toEqual({ outcome: 'dropped', reason: 'unregistered' });
  });

  test('a forbidden property drops the event even when the name is registered and consent is given', () => {
    const decision = decideTrack({ name: 'app.page.viewed', properties: { page_id: 'E-15', keystroke_count: 42 }, hasConsent: true });
    expect(decision).toEqual({ outcome: 'dropped', reason: 'forbidden_property' });
  });

  test('every shape 34 §7.4 refuses is recognised as forbidden', () => {
    for (const name of ['keystroke_count', 'pointer_x', 'mouse_path', 'scroll_depth_pct', 'clipboard_text', 'form_value', 'answer_text', 'query_text', 'session_recording_id', 'time_to_first_answer_ms', 'idle_seconds', 'dwell_ms']) {
      expect(propertyNameIsForbidden(name), name).toBe(true);
    }
    for (const name of ['page_id', 'surface', 'step_no', 'filter_count', 'state']) {
      expect(propertyNameIsForbidden(name), name).toBe(false);
    }
  });

  test('a person-level event without consent is dropped; a strictly necessary counter is not', () => {
    expect(decideTrack({ name: 'app.page.viewed', properties: { page_id: 'E-15' }, hasConsent: false })).toEqual({ outcome: 'dropped', reason: 'no_consent' });
    const counter = decideTrack({ name: 'system.page.not_found', properties: { surface: 'marketing' }, hasConsent: false });
    expect(counter.outcome).toBe('accepted');
    if (counter.outcome === 'accepted') expect(counter.aggregateOnly).toBe(true);
  });

  test('properties that fail the event schema are dropped, not trimmed', () => {
    expect(decideTrack({ name: 'app.page.viewed', properties: { page_id: 'not-a-page-id' }, hasConsent: true })).toEqual({ outcome: 'dropped', reason: 'properties_invalid' });
  });

  test('the workspace registers coarse lifecycle events only', () => {
    const workspace = ANALYTICS_EVENTS.filter((e) => e.surface === 'workspace').map((e) => e.name);
    expect(workspace).toEqual(['workspace.brief.opened', 'workspace.brief.submitted', 'workspace.autosave.conflict_shown']);
    for (const name of workspace) {
      const spec = findEventSpec(name);
      expect(spec?.aggregateOnly).toBe(false);
    }
  });
});

describe('platform.explain_keeps_outcome_missed: the breach note lint', () => {
  test('a note with a name, an email, a phone number or a long digit run is refused', () => {
    expect(lintPublicNote('Delayed because Jane Smith was away').ok).toBe(false);
    expect(lintPublicNote('Contact ops@example.test for detail').ok).toBe(false);
    expect(lintPublicNote('Called +44 20 7000 1234 twice').ok).toBe(false);
    expect(lintPublicNote('Reference 1234567 was wrong').ok).toBe(false);
    expect(lintPublicNote('Record prc_01HZY8K3QW4R was missing').ok).toBe(false);
  });

  test('a note over 500 characters is refused', () => {
    expect(lintPublicNote('a'.repeat(501)).findings).toContain('too_long');
  });

  test('an impersonal explanation passes, and so do our own proper nouns', () => {
    expect(lintPublicNote('The reviewer queue was over capacity for two days after a public holiday.').ok).toBe(true);
    expect(lintPublicNote('Better Stack did not deliver the alert, so the Open Ledger figure was late.').ok).toBe(true);
  });

  test('a tenant name the caller supplies is refused', () => {
    expect(lintPublicNote('Delays on the acme corp project', { forbiddenNames: ['Acme Corp'] }).findings).toContain('tenant_name');
  });
});

describe('platform.suggest_for_missing_route: path tokens', () => {
  test('tokens come from the path, ignoring noise and numbers', () => {
    expect(pathTokens('/briefs/clinical-rev-2025')).toEqual(['briefs', 'clinical', 'rev']);
    expect(pathTokens('https://pantheonsai.com/help/index.html')).toEqual(['help']);
  });

  test('a path with nothing usable yields no tokens rather than a bad guess', () => {
    expect(pathTokens('/a/b/1')).toEqual([]);
  });
});
