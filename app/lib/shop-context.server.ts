/**
 * Resolves the authenticated tenant for every loader/action.
 *
 * Embedded (default): Shopify session-token auth via authenticate.admin().
 * Standalone (DEV_STANDALONE=true, refused in production): a local
 * development shop so the UI and crawler can be exercised outside Shopify
 * Admin. The UI shows a persistent banner in this mode.
 */
import { eq, sql } from "drizzle-orm";
import { db } from "../db.server";
import { shops, sites, type Shop } from "../db/schema";
import { authenticate } from "../shopify.server";
import { getEnv } from "./env.server";
import { probeShop } from "./capabilities.server";
import type { GraphqlClient } from "./admin-api.server";
import { SHOPIFY_API_VERSION } from "./api-version";

export interface ShopContext {
  shop: Shop;
  mode: "embedded" | "standalone";
  admin?: GraphqlClient;
  actor: string;
}

export const DEV_SHOP_DOMAIN = "dev-standalone.local";
const PROBE_TTL_MS = 12 * 60 * 60 * 1000;

async function upsertShop(domain: string, standalone: boolean): Promise<Shop> {
  const [row] = await db
    .insert(shops)
    .values({
      domain,
      installState: standalone ? "DEV_STANDALONE" : "INSTALLED",
      name: standalone ? "Development store (standalone)" : null,
    })
    .onConflictDoUpdate({
      target: shops.domain,
      set: standalone
        ? { updatedAt: new Date() }
        : {
            installState: "INSTALLED",
            uninstalledAt: null,
            updatedAt: new Date(),
          },
    })
    .returning();
  return row;
}

export async function refreshCapabilities(shop: Shop, admin: GraphqlClient) {
  const probe = await probeShop(admin, shop.operatingMode);
  const [updated] = await db
    .update(shops)
    .set({
      name: probe.shop?.name ?? shop.name,
      timezone: probe.shop?.ianaTimezone ?? shop.timezone,
      currencyCode: probe.shop?.currencyCode ?? shop.currencyCode,
      planName: probe.shop?.plan.publicDisplayName ?? shop.planName,
      primaryDomainUrl: probe.shop?.primaryDomain.url ?? shop.primaryDomainUrl,
      apiVersion: SHOPIFY_API_VERSION,
      grantedScopes: probe.scopes.join(","),
      capabilities: {
        ...probe.capabilities,
        productsPublished: probe.productsPublished ?? null,
        plan: probe.shop?.plan ?? null,
      },
      capabilitiesAt: new Date(),
    })
    .where(eq(shops.id, shop.id))
    .returning();
  const primary = probe.shop
    ? new URL(probe.shop.primaryDomain.url).origin.toLowerCase()
    : null;
  for (const origin of probe.origins) {
    await db
      .insert(sites)
      .values({
        shopId: shop.id,
        origin,
        verification: "SHOPIFY_DOMAIN",
        isPrimary: origin === primary,
        label: origin === primary ? "Primary domain" : null,
      })
      .onConflictDoUpdate({
        target: [sites.shopId, sites.origin],
        set: {
          verification: "SHOPIFY_DOMAIN",
          isPrimary: sql`${origin === primary}`,
        },
      });
  }
  return updated;
}

export async function requireShop(request: Request): Promise<ShopContext> {
  const env = getEnv();
  if (env.DEV_STANDALONE) {
    const shop = await upsertShop(DEV_SHOP_DOMAIN, true);
    return { shop, mode: "standalone", actor: "dev-user" };
  }
  const { admin, session } = await authenticate.admin(request);
  let shop = await upsertShop(session.shop, false);
  const stale =
    !shop.capabilitiesAt ||
    Date.now() - shop.capabilitiesAt.getTime() > PROBE_TTL_MS;
  if (stale) {
    try {
      shop = await refreshCapabilities(shop, admin);
    } catch (err) {
      console.error("[capabilities] probe failed", { shop: shop.domain, err: String(err) });
    }
  }
  return {
    shop,
    mode: "embedded",
    admin,
    actor: session.onlineAccessInfo?.associated_user?.id
      ? `user:${session.onlineAccessInfo.associated_user.id}`
      : "merchant",
  };
}
