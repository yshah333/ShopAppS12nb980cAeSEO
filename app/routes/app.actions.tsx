/**
 * Command endpoint (B05) for audit and issue actions. POST only; every
 * command is tenant-scoped, validated and idempotent. Starting work returns
 * 202 with the run ID; progress is read from the run, never simulated.
 */
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { data, redirect } from "react-router";
import { actionError } from "../lib/route-helpers.server";
import { requireShop } from "../lib/shop-context.server";
import { cancelRun, recheckUrl, resumeRun, startAudit, StartAuditInput } from "../services/crawl.server";
import { setIssueState } from "../services/issues.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await requireShop(request);
  return redirect("/app");
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const ctx = await requireShop(request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  try {
    switch (intent) {
      case "start": {
        const parsed = StartAuditInput.safeParse({
          url: String(form.get("url") ?? "").trim(),
          config: Object.fromEntries(
            ["maxUrls", "maxDepth", "requestsPerSecond", "renderBudget", "checkExternalLinks"]
              .filter((k) => form.get(k) !== null && form.get(k) !== "")
              .map((k) => [k, k === "checkExternalLinks" ? form.get(k) === "true" : form.get(k)]),
          ),
        });
        if (!parsed.success) return data({ ok: false as const, error: { code: "VALIDATION", message: parsed.error.issues.map((i) => i.message).join("; ") } }, { status: 400 });
        const { run, created } = await startAudit(ctx, parsed.data);
        return data({ ok: true as const, runId: run.id, created }, { status: created ? 202 : 200 });
      }
      case "cancel": {
        const r = await cancelRun(ctx, String(form.get("runId")));
        return { ok: true as const, runId: r.id, created: false };
      }
      case "resume": {
        const r = await resumeRun(ctx, String(form.get("runId")));
        return data({ ok: true as const, runId: r.id, created: false }, { status: 202 });
      }
      case "recheck": {
        const { run, created } = await recheckUrl(ctx, String(form.get("url")));
        return data({ ok: true as const, runId: run.id, created }, { status: 202 });
      }
      case "ignore":
      case "reopen": {
        await setIssueState(ctx, String(form.get("issueId")), intent === "ignore" ? "IGNORED" : "OPEN");
        return { ok: true as const, runId: "", created: false };
      }
      default:
        return data({ ok: false as const, error: { code: "UNKNOWN_INTENT", message: "Unknown action" } }, { status: 400 });
    }
  } catch (err) {
    return actionError(err);
  }
};

