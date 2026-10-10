import { commandNames, queryNames } from '@pantheons/contracts/delivery';
import { describe, expect, test } from 'vitest';
import { commands, queries } from '../../src/registry';

describe('delivery registry', () => {
  test('registers a command for every contract command name', () => {
    const registered = new Set(commands.map((c) => c.name));
    expect(commandNames.filter((n) => !registered.has(n))).toEqual([]);
  });
  test('registers a query for every contract query name', () => {
    const registered = new Set(queries.map((q) => q.descriptor.name));
    expect(queryNames.filter((n) => !registered.has(n))).toEqual([]);
  });
});
