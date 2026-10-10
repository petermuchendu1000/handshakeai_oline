/** Every contract command and query name has a registered implementation, and names are unique. */
import { commandNames, queryNames } from '@pantheons/contracts/ledger';
import { describe, expect, test } from 'vitest';
import { commands, queries } from '../../src/registry';

describe('ledger registry', () => {
  test('a command for every contract command name', () => {
    const registered = new Set(commands.map((c) => c.name));
    expect(commandNames.filter((n) => !registered.has(n))).toEqual([]);
  });
  test('a query for every contract query name', () => {
    const registered = new Set(queries.map((q) => q.descriptor.name));
    expect(queryNames.filter((n) => !registered.has(n))).toEqual([]);
  });
  test('command names are unique', () => {
    const names = commands.map((c) => c.name);
    expect(names.length).toBe(new Set(names).size);
  });
});
