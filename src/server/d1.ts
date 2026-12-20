/**
 * The part of Cloudflare's D1 API the server uses. Declared here because the generated Worker
 * types are gitignored and CI type-checks before it builds; the real binding satisfies it, and so
 * does the in-memory SQLite stand-in the tests use.
 */
export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  /** Runs the statements in one transaction; a D1 batch can't branch on earlier results. */
  batch<Row = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<D1Result<Row>[]>;
}

export interface D1PreparedStatement {
  bind(...values: D1Value[]): D1PreparedStatement;
  first<Row = Record<string, unknown>>(): Promise<Row | null>;
  all<Row = Record<string, unknown>>(): Promise<D1Result<Row>>;
  run<Row = Record<string, unknown>>(): Promise<D1Result<Row>>;
}

export type D1Value = string | number | null | ArrayBuffer;

export interface D1Result<Row> {
  results: Row[];
  meta: { changes: number };
}
