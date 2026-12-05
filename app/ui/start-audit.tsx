import { useEffect } from "react";
import { useFetcher, useNavigate } from "react-router";
import { notify, useHref } from "./components";

type ActionResult = { ok: true; runId: string; created: boolean } | { ok: false; error: { code: string; message: string } };

export function StartAuditForm({ defaultUrl, compact }: { defaultUrl?: string; compact?: boolean }) {
  const fetcher = useFetcher<ActionResult>();
  const navigate = useNavigate();
  const href = useHref();
  const busy = fetcher.state !== "idle";
  const result = fetcher.data;
  useEffect(() => {
    if (result?.ok) {
      notify(result.created ? "Audit queued" : "An audit is already running for this site");
      navigate(href(`/app/audit/runs/${result.runId}`));
    }
  }, [result, navigate, href]);
  const err = result && !result.ok ? result.error : null;
  return (
    <fetcher.Form method="post" action={href("/app/actions")} noValidate>
      <input type="hidden" name="intent" value="start" />
      <div className="form-row">
        <label className="field field--grow">
          <span className="field__label">Storefront URL</span>
          <input className="input" name="url" type="url" inputMode="url" required defaultValue={defaultUrl} placeholder="https://your-store.com" aria-invalid={err ? true : undefined} aria-describedby="url-help" />
          {err ? <span className="field__error" role="alert">{err.message}</span> : <span className="field__help" id="url-help">Public, read-only crawl. robots.txt is respected; checkout, cart and account pages are never fetched.</span>}
        </label>
        <button className="btn btn--primary" type="submit" disabled={busy} style={{ marginBottom: err ? 22 : 18 }}>
          {busy ? "Starting…" : "Start audit"}
        </button>
      </div>
      {!compact ? (
        <details className="disclosure">
          <summary>Crawl limits</summary>
          <div className="form-row">
            <label className="field">
              <span className="field__label">Max URLs</span>
              <input className="input" name="maxUrls" type="number" min={1} max={5000} defaultValue={250} />
              <span className="field__help">1–5,000 per audit</span>
            </label>
            <label className="field">
              <span className="field__label">Max link depth</span>
              <input className="input" name="maxDepth" type="number" min={0} max={10} defaultValue={5} />
            </label>
            <label className="field">
              <span className="field__label">Requests / second</span>
              <input className="input" name="requestsPerSecond" type="number" min={0.2} max={10} step={0.1} defaultValue={2} />
              <span className="field__help">Keep low on live stores</span>
            </label>
            <label className="field">
              <span className="field__label">Rendered pages</span>
              <input className="input" name="renderBudget" type="number" min={0} max={50} defaultValue={12} />
              <span className="field__help">JavaScript-rendering sample</span>
            </label>
            <label className="field">
              <span className="field__label">External links</span>
              <select className="select" name="checkExternalLinks" defaultValue="true">
                <option value="true">Check (up to 100)</option>
                <option value="false">Skip</option>
              </select>
            </label>
          </div>
        </details>
      ) : null}
    </fetcher.Form>
  );
}
