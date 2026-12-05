import type { ActionFunctionArgs } from "react-router";
import { and, eq, inArray } from "drizzle-orm";
import { authenticate } from "../shopify.server";
import { db } from "../db.server";
import { auditLogs, crawlRuns, sessionTable, shops } from "../db/schema";
import { claimWebhookEvent } from "../lib/webhooks.server";

/** Uninstall (N03): stop jobs, revoke sessions, mark shop uninstalled. Data is deleted on shop/redact. */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic, webhookId } = await authenticate.webhook(request);
  if (!(await claimWebhookEvent(request, webhookId, shop, topic))) return new Response();
  await db.delete(sessionTable).where(eq(sessionTable.shop, shop));
  const [row] = await db.update(shops).set({ installState: "UNINSTALLED", uninstalledAt: new Date() }).where(eq(shops.domain, shop)).returning();
  if (row) {
    await db.update(crawlRuns).set({ status: "CANCELLING" }).where(and(eq(crawlRuns.shopId, row.id), inArray(crawlRuns.status, ["QUEUED", "RUNNING"])));
    await db.insert(auditLogs).values({ shopId: row.id, actor: "webhook", action: "app.uninstalled" });
  }
  return new Response();
};
