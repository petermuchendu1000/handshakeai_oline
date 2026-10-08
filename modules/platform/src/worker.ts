/**
 * @pantheons/platform/worker: the only module entry the jobs Worker may import (33 §2.3, dependency-cruiser
 * rule jobs-worker-thin). No 'server-only' here: the jobs Worker bundles for workerd, not React server components.
 * It exposes Platform's job and queue names for the cron relay, the dispatcher and the queue consumers.
 */
import { manifest } from './manifest';

export const platformJobs = manifest.jobs;
