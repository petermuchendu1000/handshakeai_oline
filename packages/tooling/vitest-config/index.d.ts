import type { ViteUserConfig } from 'vitest/config';

export interface UnitConfigOptions {
  /** Globs relative to the package root; defaults to test/**\/*.test.ts and src/**\/*.test.ts. */
  include?: string[];
  /** Extra setup files run after the fast-check setup. */
  setupFiles?: string[];
}

export declare function unitConfig(options?: UnitConfigOptions): ViteUserConfig;
export declare function integrationConfig(): ViteUserConfig;
