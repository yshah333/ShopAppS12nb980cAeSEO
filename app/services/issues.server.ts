import { and, eq } from "drizzle-orm";
import { db } from "../db.server";
import { auditLogs, issues } from "../db/schema";
import type { ShopContext } from "../lib/shop-context.server";
import { CommandError } from "./crawl.server";

/** Ignore / reopen an issue (app-internal state; allowed in audit-only mode). */
export async function setIssueState(ctx: ShopContext, issueId: string, state: "IGNORED" | "OPEN") {
  const [row] = await db
    .update(issues)
    .set({ state, resolvedAt: null })
    .where(and(eq(issues.id, issueId), eq(issues.shopId, ctx.shop.id)))
    .returning();
  if (!row) throw new CommandError("NOT_FOUND", "Issue not found", 404);
  await db.insert(auditLogs).values({ shopId: ctx.shop.id, actor: ctx.actor, action: state === "IGNORED" ? "issue.ignored" : "issue.reopened", target: issueId, details: { ruleId: row.ruleId, url: row.url } });
  return row;
}
