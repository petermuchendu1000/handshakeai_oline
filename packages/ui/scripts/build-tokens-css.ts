import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { generateTokensCss } from '../src/tokens/css';

const target = fileURLToPath(new URL('../src/styles/tokens.css', import.meta.url));
writeFileSync(target, generateTokensCss());
process.stdout.write(`wrote ${target} (run prettier on it before committing)\n`);
