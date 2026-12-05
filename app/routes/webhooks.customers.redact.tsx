import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { claimWebhookEvent } from "../lib/webhooks.server";

/** Mandatory privacy webhook. No customer personal data is stored by this app. */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic, webhookId } = await authenticate.webhook(request);
  await claimWebhookEvent(request, webhookId, shop, topic);
  return new Response();
};
