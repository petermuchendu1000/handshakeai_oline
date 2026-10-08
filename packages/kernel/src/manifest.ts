/**
 * Module manifest (33 §2.2, §2.5 layer B5): what a module declares, read by `tooling/arch` for the
 * module-graph checks and by the composition root for wiring.
 */
import type { SchemaName } from './schemas';

export interface ManifestCommand {
  readonly name: string;
  /** Runs in the caller's transaction as a `security definer` function (03 §2.6 rule 3). */
  readonly kernel?: boolean;
  /** Job-run or queue entry point rather than a user-facing command. */
  readonly job?: boolean;
  readonly consequential: boolean;
  /** Reason-code family named by the module document (18 `standing.reason_code_families`). */
  readonly reasonFamily: string | null;
  /** Other modules' commands this command's document names in its effects (synchronous calls). */
  readonly calls: readonly string[];
  readonly pages: readonly string[];
}

export interface ManifestQuery {
  readonly name: string;
  readonly pages: readonly string[];
}

export interface ManifestPublishedEvent {
  readonly type: string;
  readonly version: number;
  /** No subscriber: audit and analytics only (00 §16.1). */
  readonly auditOnly: boolean;
}

export interface ManifestConsumedEvent {
  readonly type: string;
  readonly version: number;
  readonly handler: string | null;
}

export interface ManifestJob {
  readonly name: string;
  readonly trigger: string;
  readonly critical: boolean;
}

export interface ManifestFlag {
  readonly key: string;
  readonly kind: 'release' | 'kill_switch' | 'experiment' | 'ops' | null;
}

export interface ModuleManifest {
  readonly schema: SchemaName;
  readonly moduleNumber: number;
  /** `skeleton` until the module is built; the test-ID registry treats `built` modules strictly (33 §7.2). */
  readonly status: 'skeleton' | 'built';
  readonly document: string;
  readonly commands: readonly ManifestCommand[];
  readonly queries: readonly ManifestQuery[];
  readonly publishes: readonly ManifestPublishedEvent[];
  readonly consumes: readonly ManifestConsumedEvent[];
  readonly jobs: readonly ManifestJob[];
  readonly flags: readonly ManifestFlag[];
  /** Parameters this module owns (`<schema>.<name>`; C-prefixed ones only in `ops`) and other keys it reads. */
  readonly parameters: { readonly owns: readonly string[]; readonly reads: readonly string[] };
  readonly permissions: readonly string[];
  readonly pages: { readonly primary: readonly string[]; readonly contributes: readonly string[] };
}

export function defineManifest<const M extends ModuleManifest>(manifest: M): M {
  return manifest;
}
