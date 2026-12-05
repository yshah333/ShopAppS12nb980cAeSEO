import type { ActionFunctionArgs } from "react-router";
import { eq } from "drizzle-orm";
import { authenticate } from "../shopify.server";
import { db } from "../db.server";
import { sessionTable, shops } from "../db/schema";
import { claimWebhookEvent } from "../lib/webhooks.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { payload, session, topic, shop, webhookId } = await authenticate.webhook(request);
  if (!(await claimWebhookEvent(request, webhookId, shop, topic))) return new Response();
  const current = (payload.current as string[]).join(",");
  if (session) await db.update(sessionTable).set({ scope: current }).where(eq(sessionTable.id, session.id));
  // Force a capability re-probe on next load so features match granted scopes.
  await db.update(shops).set({ grantedScopes: current, capabilitiesAt: null }).where(eq(shops.domain, shop));
  return new Response();
};
