import "@shopify/shopify-app-react-router/adapters/node";
import {
  ApiVersion,
  AppDistribution,
  shopifyApp,
} from "@shopify/shopify-app-react-router/server";
import { DrizzleSessionStoragePostgres } from "@shopify/shopify-app-session-storage-drizzle";
import { db } from "./db.server";
import { sessionTable } from "./db/schema";
import { EncryptedSessionStorage } from "./lib/encrypted-session-storage.server";
import { loadKey } from "./lib/crypto.server";
import { SHOPIFY_API_VERSION } from "./lib/api-version";

// API version is pinned in one place (app/lib/api-version.ts) and verified
// against shopify.dev on every quarterly upgrade. See SHOPIFY_COMPATIBILITY.md.
const apiVersion = SHOPIFY_API_VERSION as ApiVersion;
if (!Object.values(ApiVersion).includes(apiVersion)) {
  throw new Error(
    `Configured Shopify API version ${apiVersion} is not supported by the installed @shopify/shopify-app-react-router.`,
  );
}

const sessionStorage = new EncryptedSessionStorage(
  new DrizzleSessionStoragePostgres(db, sessionTable),
  loadKey(process.env.ENCRYPTION_KEY),
);

const shopify = shopifyApp({
  apiKey: process.env.SHOPIFY_API_KEY,
  apiSecretKey: process.env.SHOPIFY_API_SECRET || "",
  apiVersion,
  scopes: process.env.SCOPES?.split(","),
  appUrl: process.env.SHOPIFY_APP_URL || "",
  authPathPrefix: "/auth",
  sessionStorage,
  distribution: AppDistribution.AppStore,
  future: {
    expiringOfflineAccessTokens: true,
  },
  ...(process.env.SHOP_CUSTOM_DOMAIN
    ? { customShopDomains: [process.env.SHOP_CUSTOM_DOMAIN] }
    : {}),
});

export default shopify;
export { apiVersion };
export const addDocumentResponseHeaders = shopify.addDocumentResponseHeaders;
export const authenticate = shopify.authenticate;
export const unauthenticated = shopify.unauthenticated;
export const login = shopify.login;
export const registerWebhooks = shopify.registerWebhooks;
export { sessionStorage };
