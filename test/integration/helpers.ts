import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import * as schema from "../../app/db/schema";

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgresql://postgres@127.0.0.1:5432/seogeo_test";

export async function setupTestDb() {
  const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL, max: 5 });
  const db = drizzle(pool, { schema });
  await migrate(db, { migrationsFolder: "./drizzle" });
  await pool.query(
    "TRUNCATE shop, site, crawl_run, crawl_url, page_snapshot, link_edge, issue, run_issue, score_snapshot, job, audit_log, webhook_event, session CASCADE",
  );
  return { pool, db };
}
