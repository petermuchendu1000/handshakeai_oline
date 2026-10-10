import { commandNames, queryNames } from '@pantheons/contracts/quality';
import { describe, expect, test } from 'vitest';
import { commands, queries } from '../../src/registry';

describe('quality registry', () => {
  test('registers a command for every contract command name', () => {
    const registered = new Set(commands.map((c) => c.name));
    const missing = commandNames.filter((n) => !registered.has(n));
    expect(missing).toEqual([]);
  });

  test('registers a query for every contract query name', () => {
    const registered = new Set(queries.map((q) => q.descriptor.name));
    const missing = queryNames.filter((n) => !registered.has(n));
    expect(missing).toEqual([]);
  });

  test('registers no command or query twice', () => {
    const names = commands.map((c) => c.name);
    expect(names.length).toBe(new Set(names).size);
    const qn = queries.map((q) => q.descriptor.name);
    expect(qn.length).toBe(new Set(qn).size);
  });
});
