/**
 * Quality's runtime ports, configured once by the composition root (`apps/web/src/server/quality-runtime.ts`):
 * the HMAC sampling keyring (`QUALITY_SAMPLING_KEY_V<n>` from the secret store, 16 §4.8.12). Commands read keys
 * from here; no external call is made (the keys are in memory). Unconfigured = empty keyring, so every sampling
 * decision falls back to π = 1 (more review, never less) and every draw-ordered pick fails closed.
 */
import { emptyKeyring, type SamplingKeyring } from './domain/sampling';

export interface QualityPorts {
  readonly samplingKeys: SamplingKeyring;
  /** Signal types enabled beyond the MVP set (detectors need an ADR, 16 §4.10). */
  readonly detectorsEnabled: boolean;
}

let ports: QualityPorts = { samplingKeys: emptyKeyring, detectorsEnabled: false };

export function configureQualityPorts(next: Partial<QualityPorts>): void {
  ports = { ...ports, ...next };
}

export function qualityPorts(): QualityPorts {
  return ports;
}
