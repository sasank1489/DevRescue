import { mkdirSync, readdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { backup, DatabaseSync } from "node:sqlite";
import { DEMO_ID, RuntimeSnapshot } from "@devrescue/contracts";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-sqlite";
import { migrate } from "drizzle-orm/node-sqlite/migrator";
import { demoService } from "./schema.js";

const migrationsFolder = fileURLToPath(new URL("../../drizzle", import.meta.url));
export async function openDatabase(path: string) {
  mkdirSync(dirname(path), { recursive: true });
  const wasPresent = existsSync(path);
  const connection = new DatabaseSync(path, { enableForeignKeyConstraints: true, timeout: 250 });
  try {
    const mode = connection.prepare("PRAGMA journal_mode=WAL").get()?.journal_mode;
    if (mode !== "wal") throw new Error("SQLite WAL unavailable");
    connection.exec("PRAGMA synchronous=FULL");
    if (connection.prepare("PRAGMA quick_check(1)").get()?.quick_check !== "ok")
      throw new Error("SQLite quick check failed");
    const db = drizzle({ client: connection });
    const migrations = readdirSync(migrationsFolder).filter((name) =>
      existsSync(join(migrationsFolder, name, "migration.sql")),
    );
    if (!migrations.length) throw new Error("SQLite migration files missing");
    const migrationTable = connection
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='__drizzle_migrations'")
      .get();
    const applied = migrationTable
      ? Number(connection.prepare("SELECT count(*) AS n FROM __drizzle_migrations").get()?.n)
      : 0;
    if (wasPresent && applied < migrations.length)
      await backup(connection, path + ".backup.sqlite");
    const result = migrate(db, { migrationsFolder });
    if (result) throw new Error("SQLite migration history mismatch");
    db.insert(demoService)
      .values({
        id: DEMO_ID,
        targetKey: "demo",
        fixtureEpoch: 0,
        configRevision: 0,
        scenario: "healthy",
        requestTimeoutMs: 750,
        readinessMode: "accepting",
        updatedAt: Date.now(),
      })
      .onConflictDoNothing()
      .run();
    return {
      db,
      connection,
      snapshot() {
        const row = db.select().from(demoService).where(eq(demoService.id, DEMO_ID)).get();
        if (!row) throw new Error("Demo registration missing");
        return RuntimeSnapshot.parse({
          epoch: row.fixtureEpoch,
          configRevision: row.configRevision,
          scenario: row.scenario,
          config: { requestTimeoutMs: row.requestTimeoutMs, readinessMode: row.readinessMode },
        });
      },
      transaction<T>(action: Parameters<typeof db.transaction<T>>[0]) {
        return db.transaction(action, { behavior: "immediate" });
      },
      close() {
        connection.close();
      },
    };
  } catch (error) {
    connection.close();
    throw error;
  }
}
export type Database = Awaited<ReturnType<typeof openDatabase>>;
