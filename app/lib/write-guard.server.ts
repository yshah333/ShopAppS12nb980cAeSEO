/**
 * Backend enforcement of the merchant operating mode.
 *
 * AUDIT_ONLY (default): no Shopify mutations of any kind.
 * PREVIEW_APPROVAL: mutations only for an approved change set (Milestone 3+).
 * LIVE_OPTIMIZATION: mutations for approved change sets and explicitly
 *   authorised low-risk automation rules (Milestone 3+).
 *
 * Every Shopify write must pass through assertWriteAllowed(). The Admin
 * GraphQL adapter (admin-api.server.ts) calls it for any `mutation` document,
 * so a frontend toggle can never bypass it.
 */
export type OperatingMode = "AUDIT_ONLY" | "PREVIEW_APPROVAL" | "LIVE_OPTIMIZATION";

export class WriteBlockedError extends Error {
  readonly code = "WRITE_BLOCKED";
  constructor(
    readonly mode: OperatingMode,
    readonly operation: string,
    reason: string,
  ) {
    super(`Write "${operation}" blocked in ${mode} mode: ${reason}`);
  }
}

export interface WriteAuthorization {
  changeSetId?: string; // approved change set that authorises this write
  approvedBy?: string;
}

export function assertWriteAllowed(
  mode: OperatingMode,
  operation: string,
  auth?: WriteAuthorization,
): void {
  if (mode === "AUDIT_ONLY") {
    throw new WriteBlockedError(mode, operation, "store is in audit-only mode");
  }
  if (!auth?.changeSetId || !auth.approvedBy) {
    throw new WriteBlockedError(
      mode,
      operation,
      "writes require an approved change set (changeSetId + approvedBy)",
    );
  }
}

/** True when a GraphQL document contains a mutation operation. */
export function isMutationDocument(doc: string): boolean {
  const stripped = doc
    .replace(/#[^\n]*/g, "") // comments (incl. `#graphql` tag)
    .replace(/"""[\s\S]*?"""/g, "")
    .replace(/"(?:\\.|[^"\\])*"/g, '""');
  return /(^|[^A-Za-z0-9_])mutation\b/.test(stripped);
}
