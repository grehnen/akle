import { Database, type SQLQueryBindings } from "bun:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { D1Database, D1PreparedStatement, D1Result, D1Value } from "../server/d1";

const MIGRATIONS_DIR = join(import.meta.dir, "../../migrations");

/**
 * An in-memory SQLite database with every migration in `migrations/` applied, in file-name order
 * as `cf d1 migrations apply` does, standing in for the Worker's D1 binding. `sqlite` is the raw
 * database, for setting up rows the API can't create yet and for counting row writes.
 */
export function migratedD1(): { d1: D1Database; sqlite: Database } {
  const sqlite = new Database(":memory:", { strict: true });
  // D1 enforces foreign keys; SQLite needs asking.
  sqlite.exec("PRAGMA foreign_keys = ON");
  for (const file of readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    sqlite.exec(readFileSync(join(MIGRATIONS_DIR, file), "utf8"));
  }
  return { d1: sqliteD1(sqlite), sqlite };
}

/** Total rows written since the database opened, as D1 bills them. */
export function rowsWritten(sqlite: Database): number {
  return sqlite.query<{ total: number }, []>("SELECT total_changes() AS total").get()!.total;
}

function sqliteD1(sqlite: Database): D1Database {
  return {
    prepare: (query) => statement(sqlite, query, []),
    async batch<Row>(statements: D1PreparedStatement[]) {
      const runAll = sqlite.transaction(() =>
        statements.map((each) => (each as SqliteStatement).execute<Row>()),
      );
      return runAll();
    },
  };
}

interface SqliteStatement extends D1PreparedStatement {
  execute<Row>(): D1Result<Row>;
}

function statement(sqlite: Database, query: string, values: D1Value[]): SqliteStatement {
  const execute = <Row>(): D1Result<Row> => {
    const before = rowsWritten(sqlite);
    const results = sqlite.query<Row, SQLQueryBindings[]>(query).all(...toBindings(values));
    return { results, meta: { changes: rowsWritten(sqlite) - before } };
  };
  return {
    execute,
    bind: (...bound) => statement(sqlite, query, bound),
    first: async <Row>() => execute<Row>().results[0] ?? null,
    all: async <Row>() => execute<Row>(),
    run: async <Row>() => execute<Row>(),
  };
}

const toBindings = (values: D1Value[]): SQLQueryBindings[] =>
  values.map((value) => (value instanceof ArrayBuffer ? new Uint8Array(value) : value));
