/**
 * @pantheons/contracts root: the event registry across all 17 schemas (ADR-0022: in code the
 * registry is the union of each module's events). Modules import a schema's sub-path
 * (`@pantheons/contracts/pay`), never this root, except tooling that needs the whole registry.
 */
import type { AnyEventDescriptor } from '@pantheons/kernel';
import { events as comms } from './comms/events';
import { events as content } from './content/events';
import { events as delivery } from './delivery/events';
import { events as iam } from './iam/events';
import { events as labs } from './labs/events';
import { events as ledger } from './ledger/events';
import { events as ops } from './ops/events';
import { events as pay } from './pay/events';
import { events as platform } from './platform/events';
import { events as profile } from './profile/events';
import { events as quality } from './quality/events';
import { events as record } from './record/events';
import { events as staffing } from './staffing/events';
import { events as standing } from './standing/events';
import { events as support } from './support/events';
import { events as vetting } from './vetting/events';
import { events as work } from './work/events';

export const eventsBySchema = { iam, profile, vetting, labs, staffing, work, quality, pay, standing, record, ledger, delivery, comms, content, support, ops, platform } as const;

/** Every event descriptor in registry order (31 §3). */
export const allEvents: readonly AnyEventDescriptor[] = Object.values(eventsBySchema).flat();

/** `type@version` → descriptor. */
export const eventRegistry: ReadonlyMap<string, AnyEventDescriptor> = new Map(allEvents.map((e) => [`${e.type}@${e.version}`, e]));
