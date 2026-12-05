import { useEffect, useRef, type ReactNode } from "react";
import { useFetcher } from "react-router";
import { notify, useHref } from "./components";

type Result = { ok: true } | { ok: false; error: { message: string } };

/** A button that runs a server command via /app/actions and reports the outcome. */
export function ActionButton({ intent, fields, children, confirm, success, tone, size }: { intent: string; fields: Record<string, string>; children: ReactNode; confirm?: string; success?: string; tone?: "primary" | "critical"; size?: "sm" }) {
  const fetcher = useFetcher<Result>();
  const href = useHref();
  const seen = useRef<unknown>(null);
  useEffect(() => {
    if (fetcher.state !== "idle" || !fetcher.data || seen.current === fetcher.data) return;
    seen.current = fetcher.data;
    if (fetcher.data.ok) {
      if (success) notify(success);
    } else notify(fetcher.data.error.message, { error: true });
  }, [fetcher.state, fetcher.data, success]);
  return (
    <fetcher.Form
      method="post"
      action={href("/app/actions")}
      style={{ display: "inline" }}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      <input type="hidden" name="intent" value={intent} />
      {Object.entries(fields).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <button type="submit" className={`btn ${tone ? `btn--${tone}` : ""} ${size === "sm" ? "btn--sm" : ""}`} disabled={fetcher.state !== "idle"}>
        {fetcher.state !== "idle" ? "Working…" : children}
      </button>
    </fetcher.Form>
  );
}
