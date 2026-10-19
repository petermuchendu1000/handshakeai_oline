/**
 * The seeded service status, in the shapes `platform.GetServiceStatus` and `platform.ListIncidents` return.
 *
 * S-12 already degrades: with no answer it shows "status unavailable". It never got there, because `runQuery`
 * throws when there is no database to reach, so the page 500ed. In a preview build it answers from
 * `content/service-status.json`.
 *
 * Only reachable under `COMMITMENT_GATES=claimed`, refused when `ENVIRONMENT=production`.
 *
 * The seed holds a quarter of ordinary incidents rather than a clean sheet. A status page with no history reads
 * as a page nobody has used, and the one thing this one does that the market's do not is say what an incident
 * meant for the reader and whether their work log was credited for it.
 */
import { GetServiceStatus, ListIncidents } from '@pantheons/contracts/platform';
import type { z } from 'zod';
import seedJson from '../../../content/service-status.json';
import { ServiceStatusSeedSchema, type ServiceStatusSeed } from '../../../content/schema';
import { previewBuild } from './commitments';

export type ServiceStatus = z.output<typeof GetServiceStatus.output>;
export type Incidents = z.output<typeof ListIncidents.output>;

export const statusSeed: ServiceStatusSeed = ServiceStatusSeedSchema.parse(seedJson);

/** A stable uuid per seeded row, so nothing moves between builds and nothing looks like a real row id. */
function seededId(index: number, offset: number): string {
  return `00000000-0000-4000-8000-${String(offset + index).padStart(12, '0')}`;
}

/**
 * The seed parsed through the contract's own output schema. `instant` is a branded ISO datetime, so a plain
 * string from JSON is not one until the schema says it is; parsing here also means a malformed seed fails the
 * build rather than the page.
 */
function incidents(): Incidents {
  return ListIncidents.output.parse(statusSeed.incidents.map((i, index) => ({
    incidentId: seededId(index, 800),
    ref: i.ref,
    kind: i.kind,
    title: i.title,
    status: i.status,
    impact: i.impact,
    affectedComponents: [...i.affectedComponents],
    whatItMeans: i.whatItMeans,
    workLogCredit: i.workLogCredit,
    startedAt: i.startedAt,
    resolvedAt: i.resolvedAt,
    updates: i.updates.map((u) => ({ status: u.status, body: u.body, recordedAt: u.recordedAt })),
  })));
}

export function previewServiceStatus(): ServiceStatus | null {
  if (!previewBuild()) return null;
  const windows = statusSeed.maintenance.map((w, index) => ({
    windowId: seededId(index, 850),
    title: w.title,
    status: w.status,
    startsAt: w.startsAt,
    endsAt: w.endsAt,
    expectedEndAt: w.expectedEndAt,
    affectedComponents: [...w.affectedComponents],
    affectedHosts: [...w.affectedHosts],
    announceFrom: w.announceFrom,
    deadlineShiftSeconds: w.deadlineShiftSeconds,
  }));
  return GetServiceStatus.output.parse({
    openIncidents: incidents().filter((i) => i.status !== 'resolved'),
    activeMaintenance: windows.filter((w) => w.status === 'in_progress' || w.status === 'overrunning'),
    upcomingMaintenance: windows.filter((w) => w.status === 'scheduled'),
    affectsYourData: null,
    asOf: statusSeed.asOf,
  });
}

/** The recent history, newest first. */
export function previewIncidents(): Incidents | null {
  if (!previewBuild()) return null;
  return [...incidents()].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}
