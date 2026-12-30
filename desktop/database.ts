import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { Database, Statement } from "../worker/store";

interface Ready extends Statement { now(): unknown }

/** SQLite in one file, with the small part of Cloudflare's D1 interface that the app uses. */
export function openDatabase(file: string): Database {
  const sqlite = new DatabaseSync(file);
  const statement = (sql: string, values: SQLInputValue[] = []): Ready => ({
    bind: (...next) => statement(sql, next as SQLInputValue[]),
    first: async <T>() => (sqlite.prepare(sql).get(...values) ?? null) as T | null,
    all: async <T>() => ({ results: sqlite.prepare(sql).all(...values) as T[] }),
    run: async () => sqlite.prepare(sql).run(...values),
    now: () => sqlite.prepare(sql).run(...values),
  });
  return {
    prepare: (sql) => statement(sql),
    // All or nothing, as in D1. No awaits in between, so no other request can slip into the transaction.
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        for (const s of statements) (s as Ready).now();
        sqlite.exec("COMMIT");
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
}
