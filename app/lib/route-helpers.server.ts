import { data } from "react-router";
import { requireShop } from "./shop-context.server";
import { currentSite } from "../services/reports.server";
import { CommandError } from "../services/crawl.server";
import { WriteBlockedError } from "./write-guard.server";

export async function siteContext(request: Request) {
  const ctx = await requireShop(request);
  const url = new URL(request.url);
  const site = await currentSite(ctx.shop.id, url.searchParams.get("site"));
  return { ctx, site, url };
}

export function intParam(url: URL, name: string, def: number, max = 10_000) {
  const n = Number(url.searchParams.get(name));
  return Number.isFinite(n) && n >= 1 ? Math.min(Math.floor(n), max) : def;
}

/** Map known command errors to a typed action response; rethrow unknown errors. */
export function actionError(err: unknown) {
  if (err instanceof CommandError) {
    return data({ ok: false as const, error: { code: err.code, message: err.message } }, { status: err.status });
  }
  if (err instanceof WriteBlockedError) {
    return data({ ok: false as const, error: { code: err.code, message: err.message } }, { status: 403 });
  }
  throw err;
}
