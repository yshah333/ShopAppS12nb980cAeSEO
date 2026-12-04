/**
 * Read-only capability probe. Each capability is probed independently so a
 * missing scope disables only the affected feature (graceful degradation).
 */
import { adminQuery, type GraphqlClient } from "./admin-api.server";
import type { OperatingMode } from "./write-guard.server";

export interface CapabilityResult {
  available: boolean;
  reason?: string;
}

export interface ShopProbe {
  shop?: {
    name: string;
    myshopifyDomain: string;
    ianaTimezone: string;
    currencyCode: string;
    plan: { publicDisplayName: string; partnerDevelopment: boolean; shopifyPlus: boolean };
    primaryDomain: { url: string; host: string };
  };
  origins: string[]; // verified storefront origins
  productsPublished?: { count: number; precision: string };
  scopes: string[];
  capabilities: Record<string, CapabilityResult>;
}

const SHOP_QUERY = `#graphql
  query AppShopProbe {
    shop {
      name
      myshopifyDomain
      ianaTimezone
      currencyCode
      plan { publicDisplayName partnerDevelopment shopifyPlus }
      primaryDomain { url host }
    }
    currentAppInstallation { accessScopes { handle } }
  }`;

const WEB_PRESENCE_QUERY = `#graphql
  query AppWebPresenceProbe {
    webPresences(first: 50) {
      nodes { domain { host url } rootUrls { locale url } }
    }
  }`;

const PRODUCTS_COUNT_QUERY = `#graphql
  query AppProductsCountProbe {
    productsCount(query: "published_status:published", limit: null) { count precision }
  }`;

function originOf(url: string): string | null {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}`.toLowerCase();
  } catch {
    return null;
  }
}

export async function probeShop(
  client: GraphqlClient,
  mode: OperatingMode,
): Promise<ShopProbe> {
  const ctx = (operationName: string) => ({ mode, operationName });
  const capabilities: Record<string, CapabilityResult> = {};
  const origins = new Set<string>();

  const base = await adminQuery<{
    shop: ShopProbe["shop"];
    currentAppInstallation: { accessScopes: { handle: string }[] };
  }>(client, ctx("AppShopProbe"), SHOP_QUERY);
  const shop = base.data?.shop;
  const scopes =
    base.data?.currentAppInstallation.accessScopes.map((s) => s.handle) ?? [];
  capabilities.shopInfo = shop
    ? { available: true }
    : { available: false, reason: base.errors?.[0]?.message ?? "unavailable" };
  if (shop) {
    const o = originOf(shop.primaryDomain.url);
    if (o) origins.add(o);
    origins.add(`https://${shop.myshopifyDomain}`);
  }

  const wp = await adminQuery<{
    webPresences: { nodes: { domain: { host: string; url: string } | null; rootUrls: { locale: string; url: string }[] }[] };
  }>(client, ctx("AppWebPresenceProbe"), WEB_PRESENCE_QUERY);
  if (wp.data?.webPresences) {
    capabilities.markets = { available: true };
    for (const n of wp.data.webPresences.nodes) {
      if (n.domain?.url) {
        const o = originOf(n.domain.url);
        if (o) origins.add(o);
      }
      for (const r of n.rootUrls) {
        const o = originOf(r.url);
        if (o) origins.add(o);
      }
    }
  } else {
    capabilities.markets = {
      available: false,
      reason: wp.errors?.[0]?.message ?? "read_markets scope not granted",
    };
  }

  const pc = await adminQuery<{ productsCount: { count: number; precision: string } }>(
    client,
    ctx("AppProductsCountProbe"),
    PRODUCTS_COUNT_QUERY,
  );
  capabilities.catalog = pc.data?.productsCount
    ? { available: true }
    : { available: false, reason: pc.errors?.[0]?.message ?? "read_products scope not granted" };

  return {
    shop,
    origins: [...origins],
    productsPublished: pc.data?.productsCount,
    scopes,
    capabilities,
  };
}
