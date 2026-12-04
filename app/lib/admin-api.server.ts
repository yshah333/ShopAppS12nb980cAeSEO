/**
 * Admin GraphQL adapter: version-pinned, throttle-aware, mutation-guarded.
 */
import { assertWriteAllowed, isMutationDocument, type OperatingMode, type WriteAuthorization } from "./write-guard.server";

export interface GraphqlClient {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
}

export interface GraphqlResult<T> {
  data?: T;
  errors?: { message: string; extensions?: Record<string, unknown> }[];
  extensions?: { cost?: { throttleStatus?: { currentlyAvailable: number; maximumAvailable: number; restoreRate: number } } };
}

export class AdminApiError extends Error {
  constructor(
    message: string,
    readonly errors: unknown,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function adminQuery<T>(
  client: GraphqlClient,
  ctx: { mode: OperatingMode; auth?: WriteAuthorization; operationName: string },
  query: string,
  variables?: Record<string, unknown>,
  attempt = 0,
): Promise<GraphqlResult<T>> {
  if (isMutationDocument(query)) {
    assertWriteAllowed(ctx.mode, ctx.operationName, ctx.auth);
  }
  const res = await client.graphql(query, variables ? { variables } : undefined);
  const json = (await res.json()) as GraphqlResult<T>;
  const throttled = json.errors?.some(
    (e) => e.extensions?.code === "THROTTLED",
  );
  if (throttled) {
    if (attempt >= 4) {
      throw new AdminApiError("Shopify API throttled", json.errors, true);
    }
    const base = 500 * 2 ** attempt;
    await sleep(base + Math.random() * base); // exponential backoff with jitter
    return adminQuery(client, ctx, query, variables, attempt + 1);
  }
  return json;
}
