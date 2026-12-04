/**
 * Single source of truth for the Shopify Admin API version.
 * Verified 2026-12-04 against shopify.dev/docs/api/usage/versioning:
 *   2026-10 = latest stable (accessible until 2027-10-16), 2027-01 = release candidate.
 * Upgrade quarterly: bump here + shopify.app.toml [webhooks].api_version, run
 * `npm test` (includes API-shape tests) and update SHOPIFY_COMPATIBILITY.md.
 */
export const SHOPIFY_API_VERSION = "2026-10";
export const SHOPIFY_API_VERSION_VERIFIED_AT = "2026-12-04";
