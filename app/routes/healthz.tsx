/**
 * Unauthenticated liveness/readiness probe for the hosting platform.
 * Returns only up/down states — no tenant data.
 */
import { sql } from "drizzle-orm";
import { db } from "../db.server";

export const loader = async () => {
  const started = Date.now();
  try {
    await Promise.race([
      db.execute(sql`select 1`),
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 3000)),
    ]);
    return Response.json({ ok: true, db: "up", ms: Date.now() - started }, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ ok: false, db: "down" }, { status: 503, headers: { "cache-control": "no-store" } });
  }
};
