/**
 * `pantheons-copy-lint [--audience practitioner|public|lab|staff] [--standing] <files…>`
 * Lints message catalogues (every string value of a JSON file), Markdown, MDX and text files.
 * Exit code 1 when any finding is reported. Used by `pnpm copy:lint` (33 §2.6).
 */
import { readFileSync } from 'node:fs';
import { lintCopy, type Audience, type CopyFinding } from './lint';

const AUDIENCES: readonly Audience[] = ['practitioner', 'public', 'lab', 'staff'];

export interface CliResult {
  readonly exitCode: number;
  readonly output: string[];
}

function jsonStrings(value: unknown, path: string, out: { path: string; text: string }[]): void {
  if (typeof value === 'string') out.push({ path, text: value });
  else if (Array.isArray(value)) value.forEach((v, i) => jsonStrings(v, `${path}[${i}]`, out));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) jsonStrings(v, path ? `${path}.${k}` : k, out);
}

export function runCli(argv: readonly string[], read: (file: string) => string = (f) => readFileSync(f, 'utf8')): CliResult {
  let audience: Audience = 'practitioner';
  let standing = false;
  const files: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? '';
    if (arg === '--audience') {
      const value = argv[i + 1] ?? '';
      if (!AUDIENCES.includes(value as Audience)) return { exitCode: 2, output: [`--audience must be one of ${AUDIENCES.join(', ')}`] };
      audience = value as Audience;
      i += 1;
    } else if (arg === '--standing') standing = true;
    else files.push(arg);
  }
  if (files.length === 0) return { exitCode: 2, output: ['usage: pantheons-copy-lint [--audience practitioner|public|lab|staff] [--standing] <files…>'] };
  const output: string[] = [];
  let count = 0;
  const report = (file: string, where: string, f: CopyFinding): void => {
    count += 1;
    output.push(`${file}:${where}${f.line}:${f.column} ${f.kind} ${f.termId} "${f.match}"${f.useInstead ? ` → ${f.useInstead}` : ''}`);
  };
  for (const file of files) {
    const text = read(file);
    if (file.endsWith('.json')) {
      const strings: { path: string; text: string }[] = [];
      jsonStrings(JSON.parse(text), '', strings);
      for (const s of strings) for (const f of lintCopy(s.text, { audience, standing })) report(file, `${s.path}:`, f);
    } else {
      for (const f of lintCopy(text, { audience, standing })) report(file, '', f);
    }
  }
  output.push(`${count} finding${count === 1 ? '' : 's'} in ${files.length} file${files.length === 1 ? '' : 's'}`);
  return { exitCode: count > 0 ? 1 : 0, output };
}

const isMain = process.argv[1] !== undefined && /cli\.ts$|copy-lint\.js$/.test(process.argv[1]);
if (isMain) {
  const result = runCli(process.argv.slice(2));
  for (const line of result.output) console.log(line);
  process.exitCode = result.exitCode;
}
