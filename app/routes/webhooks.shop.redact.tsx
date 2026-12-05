import type { ActionFunctionArgs } from "react-router";
import { eq } from "drizzle-orm";
import { authenticate } from "../shopify.server";
import { db } from "../db.server";
import { sessionTable, shops } from "../db/schema";
import { claimWebhookEvent } from "../lib/webhooks.server";

/**
 * Mandatory privacy webhook (sent 48h after uninstall): delete all data held
 * for the shop. Deleting the shop row cascades to sites, runs, snapshots,
 * links, issues, scores, jobs and audit logs.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic, webhookId } = await authenticate.webhook(request);
  if (!(await claimWebhookEvent(request, webhookId, shop, topic))) return new Response();
  await db.delete(sessionTable).where(eq(sessionTable.shop, shop));
  await db.delete(shops).where(eq(shops.domain, shop));
  console.log(JSON.stringify({ msg: "shop data deleted", shop, topic }));
  return new Response();
};
