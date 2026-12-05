import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { claimWebhookEvent } from "../lib/webhooks.server";

/**
 * Mandatory privacy webhook. This app does not request customer or order
 * scopes and stores no customer personal data, so there is nothing to export.
 * The request is acknowledged and recorded (without payload) for auditability.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic, webhookId } = await authenticate.webhook(request);
  await claimWebhookEvent(request, webhookId, shop, topic);
  return new Response();
};
