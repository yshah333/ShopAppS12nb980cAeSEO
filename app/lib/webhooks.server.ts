import { db } from "../db.server";
import { webhookEvents } from "../db/schema";

/**
 * Idempotency for webhooks (A04, 10.05): returns false when this event ID was
 * already processed (Shopify retries and may deliver duplicates).
 */
export async function claimWebhookEvent(request: Request, fallbackId: string, shop: string, topic: string): Promise<boolean> {
  const id = request.headers.get("x-shopify-event-id") ?? fallbackId;
  const rows = await db.insert(webhookEvents).values({ id, shop, topic }).onConflictDoNothing().returning({ id: webhookEvents.id });
  return rows.length > 0;
}
