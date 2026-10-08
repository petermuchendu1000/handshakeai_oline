/**
 * Verifies every colour pairing the components use against WCAG 2.2 AA
 * (4.5:1 for all text including meta, 3:1 for control boundaries and focus rings).
 * Exits 1 on any failure. Run: pnpm --filter @pantheons/ui contrast
 */
import { checkContrast } from '../src/tokens/contrast';

const results = checkContrast();
const rows = results.map(
  (r) =>
    `${r.pass ? 'PASS' : 'FAIL'}  ${r.theme.padEnd(5)}  ${r.ratio.toFixed(2).padStart(5)}:1  (min ${r.min})  ${r.fg} ${r.fgHex} on ${r.bg} ${r.bgHex}  · ${r.use}`,
);
process.stdout.write(`${rows.join('\n')}\n`);
const failed = results.filter((r) => !r.pass);
const minBy = (theme: string) =>
  Math.min(
    ...results.filter((r) => r.theme === theme && r.min === 4.5).map((r) => r.ratio),
  ).toFixed(2);
process.stdout.write(
  `\n${results.length - failed.length}/${results.length} pairs pass. Lowest text ratio: light ${minBy('light')}:1, dark ${minBy('dark')}:1\n`,
);
if (failed.length > 0) process.exit(1);
