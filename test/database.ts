/// <reference types="node" />
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { Database, Statement } from "../worker/store";

/** Real SQLite in memory, with the small part of Cloudflare's D1 interface that the app uses. */
export function testDatabase(): Database {
  const sqlite = new DatabaseSync(":memory:");
  const statement = (sql: string, values: SQLInputValue[] = []): Statement => ({
    bind: (...next) => statement(sql, next as SQLInputValue[]),
    first: async <T>() => (sqlite.prepare(sql).get(...values) ?? null) as T | null,
    all: async <T>() => ({ results: sqlite.prepare(sql).all(...values) as T[] }),
    run: async () => sqlite.prepare(sql).run(...values),
  });
  return {
    prepare: (sql) => statement(sql),
    async batch(statements) { for (const s of statements) await s.run(); },
  };
}
