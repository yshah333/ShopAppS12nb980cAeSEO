/**
 * Component library (see COMPONENT_LIBRARY.md). Every page composes these;
 * no page styles itself. Status is never conveyed by colour alone: badges
 * carry an icon + text, scores carry a grade label.
 */
import { useEffect, useId, useState, type ReactNode } from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import { grade } from "../crawler/scoring";

// ---------------------------------------------------------------- icons
const paths: Record<string, string> = {
  critical: "M8 1.5 15 14H1L8 1.5Zm0 4v4m0 2.2v.3",
  warning: "M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Zm0 3.5v4m0 2.2v.3",
  notice: "M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Zm0 5v4.5M8 4.6v.3",
  success: "M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Zm-3 6.7 2 2 4-4.2",
  neutral: "M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM5 8h6",
  info: "M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Zm0 5v4.5M8 4.6v.3",
  dashboard: "M2 2h5v6H2zM9 2h5v3H9zM9 7h5v7H9zM2 10h5v4H2z",
  audit: "M7 2a5 5 0 1 0 0 10A5 5 0 0 0 7 2Zm3.6 8.6L14 14",
  pages: "M3 1.5h7l3 3v10H3zM10 1.5v3h3M5.5 8h5M5.5 10.5h5",
  geo: "M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM1.5 8h13M8 1.5c2 2 2.8 4.2 2.8 6.5S10 12.5 8 14.5C6 12.5 5.2 10.3 5.2 8S6 3.5 8 1.5Z",
  settings: "M8 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Zm5.4 3.6.9.7-1.2 2.1-1.1-.4a5 5 0 0 1-1.3.8l-.2 1.2H7.6l-.2-1.2a5 5 0 0 1-1.3-.8l-1.1.4-1.2-2.1.9-.7a5 5 0 0 1 0-1.5l-.9-.7L5 4.8l1.1.4c.4-.3.8-.6 1.3-.8l.2-1.2h2.4l.2 1.2c.5.2.9.5 1.3.8l1.1-.4 1.2 2.1-.9.7a5 5 0 0 1 0 1.5Z",
  history: "M2.5 8a5.5 5.5 0 1 0 1.6-3.9M2.5 2.5v2.6h2.6M8 5v3.2l2 1.3",
  back: "M10 3 5 8l5 5",
  external: "M9 2.5h4.5V7M13.5 2.5 7 9M11.5 9.5v4h-9v-9h4",
  help: "M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM6.2 6.2a1.9 1.9 0 1 1 2.6 1.7c-.5.2-.8.6-.8 1.1v.5M8 11.4v.3",
};

export function Icon({ name, className, title }: { name: keyof typeof paths | string; className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden={title ? undefined : true} role={title ? "img" : undefined}>
      {title ? <title>{title}</title> : null}
      <path d={paths[name] ?? paths.neutral} />
    </svg>
  );
}

// ---------------------------------------------------------------- layout
export function Page({ title, subtitle, actions, back, children }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: { to: string; label: string }; children: ReactNode }) {
  return (
    <div>
      {back ? (
        <Link className="backlink" to={back.to}>
          <Icon name="back" className="nav-link__icon" /> {back.label}
        </Link>
      ) : null}
      <header className="page-header">
        <div>
          <h1 className="page-header__title">{title}</h1>
          {subtitle ? <p className="page-header__sub">{subtitle}</p> : null}
        </div>
        {actions ? <div className="page-header__actions">{actions}</div> : null}
      </header>
      {children}
    </div>
  );
}

export function Section({ title, hint, actions, children }: { title: ReactNode; hint?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="section">
      <div className="row row--between" style={{ marginBottom: 12 }}>
        <h2 className="section__title" style={{ margin: 0 }}>
          {title} {hint ? <span className="section__hint">{hint}</span> : null}
        </h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function Card({ title, sub, actions, footer, flush, children, id }: { title?: ReactNode; sub?: ReactNode; actions?: ReactNode; footer?: ReactNode; flush?: boolean; children: ReactNode; id?: string }) {
  return (
    <div className="card" id={id}>
      {title || actions ? (
        <div className="card__header">
          <div>
            {title ? <h3 className="card__title">{title}</h3> : null}
            {sub ? <div className="card__sub">{sub}</div> : null}
          </div>
          {actions}
        </div>
      ) : null}
      <div className={flush ? "card__body card__body--flush" : "card__body"}>{children}</div>
      {footer ? <div className="card__footer">{footer}</div> : null}
    </div>
  );
}

// ---------------------------------------------------------------- badges
const SEVERITY_LABEL: Record<string, string> = { critical: "Critical", warning: "Warning", notice: "Notice" };
export function SeverityBadge({ severity }: { severity: string }) {
  return (
    <span className={`badge badge--${severity}`}>
      <Icon name={severity} /> {SEVERITY_LABEL[severity] ?? severity}
    </span>
  );
}

export type Tone = "success" | "warning" | "critical" | "info" | "neutral" | "primary";
export function Badge({ tone = "neutral", icon, children }: { tone?: Tone; icon?: string; children: ReactNode }) {
  return (
    <span className={`badge badge--${tone}`}>
      {icon ? <Icon name={icon} /> : null}
      {children}
    </span>
  );
}

const RUN_STATUS: Record<string, { tone: Tone; label: string; icon: string }> = {
  QUEUED: { tone: "neutral", label: "Queued", icon: "history" },
  RUNNING: { tone: "primary", label: "Running", icon: "audit" },
  CANCELLING: { tone: "warning", label: "Cancelling", icon: "warning" },
  CANCELLED: { tone: "neutral", label: "Cancelled", icon: "neutral" },
  COMPLETED: { tone: "success", label: "Completed", icon: "success" },
  PARTIAL: { tone: "warning", label: "Completed with errors", icon: "warning" },
  FAILED: { tone: "critical", label: "Failed", icon: "critical" },
};
export function RunStatusBadge({ status }: { status: string }) {
  const s = RUN_STATUS[status] ?? { tone: "neutral" as Tone, label: status, icon: "neutral" };
  return <Badge tone={s.tone} icon={s.icon}>{s.label}</Badge>;
}

const IDX: Record<string, { tone: Tone; label: string }> = {
  eligible: { tone: "success", label: "Indexable" },
  alternate_canonical: { tone: "info", label: "Canonicalized" },
  noindex: { tone: "warning", label: "Noindex" },
  robots_blocked: { tone: "warning", label: "Blocked by robots" },
  redirect: { tone: "neutral", label: "Redirect" },
  http_error: { tone: "critical", label: "HTTP error" },
  unknown: { tone: "neutral", label: "Unknown" },
};
export function IndexabilityBadge({ value }: { value: string }) {
  const s = IDX[value] ?? IDX.unknown;
  return <Badge tone={s.tone}>{s.label}</Badge>;
}
export const INDEXABILITY_LABEL = Object.fromEntries(Object.entries(IDX).map(([k, v]) => [k, v.label]));

// ---------------------------------------------------------------- scores
export function scoreTone(score: number | null) {
  return grade(score).tone;
}

export function ScoreRing({ score, size = 64, stroke = 6, label }: { score: number | null; size?: number; stroke?: number; label?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const tone = scoreTone(score);
  const color = { success: "#15803d", warning: "#d97706", critical: "#dc2626", neutral: "#cbd5e1" }[tone];
  const pct = score === null ? 0 : Math.max(0, Math.min(100, score)) / 100;
  return (
    <div className="ring" style={{ width: size, height: size }} role="img" aria-label={`${label ?? "Score"}: ${score === null ? "not measured" : `${Math.round(score)} out of 100, ${grade(score).label}`}`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="#eef2f6" strokeWidth={stroke} fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeDasharray={`${c * pct} ${c}`} strokeLinecap="round" transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      <span className="ring__label" style={{ fontSize: size > 70 ? 20 : 15 }}>{score === null ? "—" : Math.round(score)}</span>
    </div>
  );
}

export function ScoreBar({ score, label }: { score: number | null; label?: string }) {
  const tone = scoreTone(score);
  return (
    <div className="scorebar" aria-label={`${label ?? "Score"}: ${score === null ? "not measured" : Math.round(score)}`}>
      <div className="scorebar__track">
        <div className={`scorebar__fill fill-${tone}`} style={{ width: `${score ?? 0}%` }} />
      </div>
      <span className={`scorebar__value tone-${tone}`}>{score === null ? "—" : Math.round(score)}</span>
    </div>
  );
}

export function Delta({ current, previous, suffix = "" }: { current: number | null; previous: number | null; suffix?: string }) {
  if (current === null || previous === null) return null;
  const d = Math.round((current - previous) * 10) / 10;
  const cls = d > 0 ? "delta--up" : d < 0 ? "delta--down" : "delta--flat";
  const sign = d > 0 ? "▲ +" : d < 0 ? "▼ " : "";
  return <span className={`delta ${cls}`} title="Change vs previous completed audit">{d === 0 ? "No change" : `${sign}${d}${suffix}`}</span>;
}

export function ScoreTile({ label, score, previous, help, source, to }: { label: string; score: number | null; previous?: number | null; help: string; source: string; to?: string }) {
  const g = grade(score);
  const body = (
    <div className="kpi">
      <ScoreRing score={score} label={label} />
      <div className="kpi__body">
        <div className="kpi__label">
          {label} <InfoTip text={help} />
        </div>
        <div className="row" style={{ gap: 8 }}>
          <span className={`small tone-${g.tone}`} style={{ fontWeight: 600 }}>{g.label}</span>
          <Delta current={score} previous={previous ?? null} />
        </div>
        <div className="kpi__meta">{source}</div>
      </div>
    </div>
  );
  return <div className="card">{to ? <Link to={to} style={{ color: "inherit", textDecoration: "none" }}>{body}</Link> : body}</div>;
}

export function StatTile({ label, value, meta, help, tone }: { label: string; value: ReactNode; meta?: ReactNode; help?: string; tone?: Tone }) {
  return (
    <div className="card">
      <div className="kpi" style={{ display: "block" }}>
        <div className="kpi__label">
          {label} {help ? <InfoTip text={help} /> : null}
        </div>
        <div className={`kpi__value ${tone ? `tone-${tone}` : ""}`}>{value}</div>
        {meta ? <div className="kpi__meta">{meta}</div> : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- feedback
export function Banner({ tone = "info", title, children, action }: { tone?: "info" | "warning" | "critical" | "success"; title?: ReactNode; children?: ReactNode; action?: ReactNode }) {
  const icon = tone === "critical" ? "critical" : tone === "warning" ? "warning" : tone === "success" ? "success" : "info";
  return (
    <div className={`banner banner--${tone}`} role={tone === "critical" ? "alert" : "status"}>
      <Icon name={icon} />
      <div style={{ flex: 1, minWidth: 0 }}>
        {title ? <div className="banner__title">{title}</div> : null}
        {children ? <div>{children}</div> : null}
      </div>
      {action}
    </div>
  );
}

export function EmptyState({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty__title">{title}</div>
      {children ? <div>{children}</div> : null}
      {actions ? <div className="empty__actions">{actions}</div> : null}
    </div>
  );
}

export function ProgressBar({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div>
      <div className="progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
        <div className="progress__fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function InfoTip({ text }: { text: string }) {
  const id = useId();
  return (
    <span className="infotip">
      <button type="button" className="infotip__btn" aria-describedby={id} aria-label="More information">
        <Icon name="help" />
      </button>
      <span role="tooltip" id={id} className="infotip__pop">{text}</span>
    </span>
  );
}

export function Tabs({ tabs }: { tabs: { to: string; label: ReactNode; current: boolean }[] }) {
  return (
    <nav className="tabs" aria-label="Sections">
      {tabs.map((t) => (
        <Link key={t.to} to={t.to} className="tab" aria-current={t.current ? "page" : undefined} preventScrollReset>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

export function KeyValue({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="kv">
      {items.map(([k, v], i) => (
        <div key={i} style={{ display: "contents" }}>
          <dt>{k}</dt>
          <dd>{v ?? <span className="muted">—</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children} <Icon name="external" className="nav-link__icon" />
    </a>
  );
}

// ---------------------------------------------------------------- toast
type ToastMsg = { id: number; text: string; error?: boolean };
export function notify(text: string, opts: { error?: boolean } = {}) {
  if (typeof window === "undefined") return;
  const w = window as unknown as { shopify?: { toast?: { show: (m: string, o?: { isError?: boolean }) => void } } };
  if (w.shopify?.toast) {
    w.shopify.toast.show(text, { isError: opts.error });
    return;
  }
  window.dispatchEvent(new CustomEvent("app:toast", { detail: { text, error: opts.error } }));
}
export function ToastRegion() {
  const [items, setItems] = useState<ToastMsg[]>([]);
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ text: string; error?: boolean }>).detail;
      const id = Date.now() + Math.random();
      setItems((x) => [...x, { id, text: d.text, error: d.error }]);
      setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 4500);
    };
    window.addEventListener("app:toast", on);
    return () => window.removeEventListener("app:toast", on);
  }, []);
  return (
    <div className="toast-region" aria-live="polite" role="status">
      {items.map((t) => (
        <div key={t.id} className={`toast ${t.error ? "toast--error" : ""}`}>{t.text}</div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- url helpers
/** Build a link that preserves current query params (e.g. ?site=) while overriding some. */
export function useHref() {
  const [params] = useSearchParams();
  const location = useLocation();
  return (path: string | null, override: Record<string, string | number | null | undefined> = {}, keep: string[] = ["site"]) => {
    const next = new URLSearchParams();
    for (const k of keep) {
      const v = params.get(k);
      if (v) next.set(k, v);
    }
    if (path === null) {
      for (const [k, v] of params) if (!(k in override)) next.set(k, v);
    }
    for (const [k, v] of Object.entries(override)) {
      if (v === null || v === undefined || v === "") next.delete(k);
      else next.set(k, String(v));
    }
    const qs = next.toString();
    return `${path ?? location.pathname}${qs ? `?${qs}` : ""}`;
  };
}

export function pathOf(url: string) {
  try {
    const u = new URL(url);
    return `${u.pathname}${u.search}` || "/";
  } catch {
    return url;
  }
}
