import type { ViteUserConfig } from 'vitest/config';

export interface UnitConfigOptions {
  /** Globs relative to the package root; defaults to test/**\/*.test.ts and src/**\/*.test.ts. */
  include?: string[];
  /** Extra setup files run after the fast-check setup. */
  setupFiles?: string[];
}

/** Where every suite writes its machine-readable results, relative to the package root (33 §7.2). */
export declare const ENFORCEMENT_DIR: string;

export declare function unitConfig(options?: UnitConfigOptions): ViteUserConfig;
export declare function integrationConfig(): ViteUserConfig;
