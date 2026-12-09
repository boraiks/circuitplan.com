// A D1 database on SQLite, which is what D1 runs on: for the dev server and the tests.

import type { DatabaseSync } from 'node:sqlite';
import type { Database, Statement } from './links.ts';

export function d1On(sqlite: DatabaseSync): Database {
  const statement = (sql: string, values: (string | number)[] = []): Statement => ({
    bind: (...more) => statement(sql, [...values, ...more]),
    first: async <T>() => (sqlite.prepare(sql).get(...values) ?? null) as T | null,
    all: async <T>() => ({ results: sqlite.prepare(sql).all(...values) as T[] }),
    run: async () => sqlite.prepare(sql).run(...values),
  });
  return { prepare: (sql) => statement(sql) };
}
