import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { drizzle } from "drizzle-orm/node-sqlite";
import { migrate } from "drizzle-orm/node-sqlite/migrator";
import { sql } from "drizzle-orm";

const scratch = mkdtempSync(join(tmpdir(), "devrescue-gate-"));
const file = join(scratch, "gate.sqlite");
let connection;
try {
  const folder = join(scratch, "migrations", "20261219000000_gate");
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, "migration.sql"),
    [
      "CREATE TABLE parent (id INTEGER PRIMARY KEY);",
      "CREATE TABLE child (id INTEGER PRIMARY KEY, parent_id INTEGER NOT NULL REFERENCES parent(id));",
    ].join("\n--> statement-breakpoint\n"),
  );
  const child = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import {DatabaseSync} from "node:sqlite";
    const db = new DatabaseSync(process.argv[1]);
    db.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; PRAGMA synchronous=FULL; CREATE TABLE durable(id INTEGER PRIMARY KEY)");
    db.exec("BEGIN IMMEDIATE; INSERT INTO durable VALUES(1); COMMIT; BEGIN IMMEDIATE; INSERT INTO durable VALUES(2)");
    process.exit(23);
  `,
      file,
    ],
    { encoding: "utf8", timeout: 8000 },
  );
  assert.equal(child.status, 23, child.stderr);
  assert(existsSync(file + "-wal"), "child must leave a WAL before reopening");
  connection = new DatabaseSync(file, { enableForeignKeyConstraints: true });
  assert.equal(connection.prepare("PRAGMA journal_mode").get().journal_mode, "wal");
  assert.deepEqual(
    connection
      .prepare("SELECT id FROM durable ORDER BY id")
      .all()
      .map((row) => row.id),
    [1],
  );
  const db = drizzle({ client: connection });
  const migrationsFolder = join(scratch, "migrations");
  migrate(db, { migrationsFolder });
  migrate(db, { migrationsFolder });
  assert.equal(connection.prepare("SELECT count(*) AS n FROM __drizzle_migrations").get().n, 1);
  assert.throws(
    () => db.run(sql`INSERT INTO child VALUES(1,99)`),
    (error) => error.cause?.errcode === 787,
  );
  db.transaction((tx) => tx.run(sql`INSERT INTO parent VALUES(1)`));
  assert.throws(
    () =>
      db.transaction((tx) => {
        tx.run(sql`INSERT INTO parent VALUES(2)`);
        throw new Error("rollback test");
      }),
    /rollback test/,
  );
  connection.close();
  connection = new DatabaseSync(file);
  assert.deepEqual(
    connection
      .prepare("SELECT id FROM parent ORDER BY id")
      .all()
      .map((row) => row.id),
    [1],
  );
  console.log(
    "SQLite " +
      process.versions.sqlite +
      ": file-backed foreign keys, WAL abrupt-exit recovery, repeat migration, commit, rollback and reopen passed.",
  );
} finally {
  connection?.close();
  rmSync(scratch, { recursive: true, force: true });
}
