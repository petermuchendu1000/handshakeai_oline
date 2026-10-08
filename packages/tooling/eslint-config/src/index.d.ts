import type { Linter } from 'eslint';

export interface PantheonsLintOptions {
  /**
   * `observability` may call console (it is the logger); `tooling` and `cli` print reports;
   * `module` and `shared` get every rule.
   */
  packageKind?: 'module' | 'shared' | 'observability' | 'tooling' | 'cli';
  ignores?: string[];
}

export declare function pantheons(options?: PantheonsLintOptions): Linter.Config[];
declare const defaultConfig: Linter.Config[];
export default defaultConfig;
