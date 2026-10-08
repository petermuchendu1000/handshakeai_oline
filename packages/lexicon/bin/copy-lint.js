#!/usr/bin/env node
// Runs the TypeScript CLI through tsx (just-in-time package: no build step, 33 §2.6).
import { register } from 'tsx/esm/api';

register();
const cli = new URL('../src/cli.ts', import.meta.url).href;
await import(cli);
