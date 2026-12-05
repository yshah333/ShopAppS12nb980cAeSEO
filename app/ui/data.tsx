/**
 * Data display: server-driven tables, pagination, filters, charts, dates.
 * Filtering/sorting/pagination state lives in the URL, so it survives
 * navigation to detail pages and back, and is shareable.
 */
import { useEffect, useRef, type ReactNode } from "react";
import { Form, Link, useNavigation, useSubmit } from "react-router";
import { Icon, useHref } from "./components";

// ---------------------------------------------------------------- dates
export function DateTime({ value, tz, relative }: { value: string | Date | null | undefined; tz?: string | null; relative?: boolean }) {
  if (!value) return <span className="muted">—</span>;
  const d = typeof value === "string" ? new Date(value) : value;
  const fmt = new Intl.DateTimeFormat("en-GB", { timeZone: tz || "UTC", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const label = `${fmt.format(d)}${tz ? "" : " UTC"}`;
  if (!relative) return <time dateTime={d.toISOString()}>{label}</time>;
  return <time dateTime={d.toISOString()} title={label}>{label}</time>;
}

export function duration(start?: string | Date | null, end?: string | Date | null) {
  if (!start) return "—";
  const ms = (end ? new Date(end).getTime() : Date.now()) - new Date(start).getTime();
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${s % 60}s`;
}

// ---------------------------------------------------------------- table
export interface Column<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  sortable?: boolean;
  num?: boolean;
  width?: number | string;
}

export function DataTable<T>({ columns, rows, rowKey, sort, dir, empty, caption }: { columns: Column<T>[]; rows: T[]; rowKey: (r: T) => string; sort?: string; dir?: "asc" | "desc"; empty?: ReactNode; caption?: string }) {
  const href = useHref();
  if (!rows.length) return <>{empty}</>;
  return (
    <div className="table-wrap">
      <table className="table">
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        <thead>
          <tr>
            {columns.map((c) => {
              const active = sort === c.key;
              const nextDir = active && dir === "asc" ? "desc" : "asc";
              return (
                <th key={c.key} className={c.num ? "num" : undefined} style={c.width ? { width: c.width } : undefined} aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : undefined} scope="col">
                  {c.sortable ? (
                    <Link to={href(null, { sort: c.key, dir: nextDir, page: null })} preventScrollReset>
                      {c.header} {active ? (dir === "asc" ? "↑" : "↓") : ""}
                    </Link>
                  ) : (
                    c.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={rowKey(r)}>
              {columns.map((c) => (
                <td key={c.key} className={c.num ? "num" : undefined}>
                  {c.cell(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pagination({ page, pageSize, total }: { page: number; pageSize: number; total: number }) {
  const href = useHref();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <nav className="pagination" aria-label="Pagination">
      <span>
        {from}–{to} of {total.toLocaleString()}
      </span>
      <span className="row">
        {page > 1 ? <Link className="btn btn--sm" to={href(null, { page: page - 1 })} preventScrollReset>Previous</Link> : <span className="btn btn--sm" aria-disabled="true">Previous</span>}
        <span>
          Page {page} of {pages}
        </span>
        {page < pages ? <Link className="btn btn--sm" to={href(null, { page: page + 1 })} preventScrollReset>Next</Link> : <span className="btn btn--sm" aria-disabled="true">Next</span>}
      </span>
    </nav>
  );
}

/** GET filter form: selects submit immediately, search is debounced. */
export function FilterBar({ children, hidden = {} }: { children: ReactNode; hidden?: Record<string, string | null | undefined> }) {
  const submit = useSubmit();
  const ref = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const nav = useNavigation();
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <Form
      method="get"
      ref={ref}
      className="toolbar"
      role="search"
      preventScrollReset
      onChange={(e) => {
        const target = e.target as HTMLInputElement;
        const form = e.currentTarget;
        clearTimeout(timer.current);
        const go = () => submit(form, { replace: true, preventScrollReset: true });
        if (target.type === "search") timer.current = setTimeout(go, 350);
        else go();
      }}
    >
      {Object.entries(hidden).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      {children}
      {nav.state === "loading" ? <span className="muted small" aria-live="polite">Updating…</span> : null}
    </Form>
  );
}

export function SelectFilter({ name, label, value, options }: { name: string; label: string; value?: string; options: { value: string; label: string }[] }) {
  return (
    <label className="field">
      <span className="field__label">{label}</span>
      <select className="select" name={name} defaultValue={value ?? ""}>
        <option value="">All</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function SearchFilter({ name = "q", label = "Search", value, placeholder }: { name?: string; label?: string; value?: string; placeholder?: string }) {
  return (
    <label className="field field--grow">
      <span className="field__label">{label}</span>
      <input className="input" type="search" name={name} defaultValue={value ?? ""} placeholder={placeholder} />
    </label>
  );
}

// ---------------------------------------------------------------- charts
export function StackBar({ parts, label }: { parts: { value: number; color: string; label: string }[]; label: string }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  return (
    <div>
      <div className="stackbar" role="img" aria-label={`${label}: ${parts.map((p) => `${p.label} ${p.value}`).join(", ")}`}>
        {total > 0 ? parts.map((p) => (p.value ? <span key={p.label} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} title={`${p.label}: ${p.value}`} /> : null)) : null}
      </div>
    </div>
  );
}

export interface TrendPoint {
  label: string;
  values: Record<string, number | null>;
}

/** Accessible multi-series line chart with a data table fallback. */
export function TrendChart({ points, series, height = 180, yMax = 100 }: { points: TrendPoint[]; series: { key: string; label: string; color: string }[]; height?: number; yMax?: number }) {
  const width = 640;
  const pad = { l: 32, r: 12, t: 10, b: 24 };
  const iw = width - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const x = (i: number) => pad.l + (points.length === 1 ? iw / 2 : (i / (points.length - 1)) * iw);
  const y = (v: number) => pad.t + ih - (v / yMax) * ih;
  return (
    <figure style={{ margin: 0 }}>
      <svg className="chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Trend of ${series.map((s) => s.label).join(", ")} across ${points.length} audits`}>
        {[0, 25, 50, 75, 100].map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} stroke="#eef2f6" />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end">{t}</text>
          </g>
        ))}
        {points.map((p, i) => (i % Math.ceil(points.length / 8) === 0 || i === points.length - 1 ? <text key={i} x={x(i)} y={height - 6} textAnchor="middle">{p.label}</text> : null))}
        {series.map((s) => {
          const pts = points.map((p, i) => [i, p.values[s.key]] as const).filter(([, v]) => v !== null) as [number, number][];
          return (
            <g key={s.key}>
              <polyline fill="none" stroke={s.color} strokeWidth="2" points={pts.map(([i, v]) => `${x(i)},${y(v)}`).join(" ")} />
              {pts.map(([i, v]) => (
                <circle key={i} cx={x(i)} cy={y(v)} r="3.5" fill="#fff" stroke={s.color} strokeWidth="2">
                  <title>{`${s.label} · ${points[i].label}: ${v}`}</title>
                </circle>
              ))}
            </g>
          );
        })}
      </svg>
      <figcaption className="legend" style={{ marginTop: 8 }}>
        {series.map((s) => (
          <span key={s.key}>
            <span className="legend__dot" style={{ background: s.color }} />
            {s.label}
          </span>
        ))}
      </figcaption>
      <table className="sr-only">
        <caption>Score history</caption>
        <thead>
          <tr>
            <th>Audit</th>
            {series.map((s) => (
              <th key={s.key}>{s.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {points.map((p, i) => (
            <tr key={i}>
              <td>{p.label}</td>
              {series.map((s) => (
                <td key={s.key}>{p.values[s.key] ?? "not measured"}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

export function UrlCell({ url, title, to }: { url: string; title?: string | null; to?: string }) {
  let path = url;
  try {
    const u = new URL(url);
    path = `${u.pathname}${u.search}`;
  } catch {
    /* keep */
  }
  return (
    <div className="url-cell">
      {to ? <Link className="url-cell__path" to={to} title={url}>{path}</Link> : <span className="url-cell__path" title={url}>{path}</span>}
      {title ? <span className="url-cell__title">{title}</span> : null}
    </div>
  );
}

export function DownloadCsvButton({ path, filename, label = "Export CSV" }: { path: string; filename: string; label?: string }) {
  // Uses fetch so the embedded App Bridge session token is attached (a plain
  // link would be an unauthenticated document request inside the iframe).
  return (
    <button
      type="button"
      className="btn"
      onClick={async () => {
        const res = await fetch(path);
        if (!res.ok) {
          const { notify } = await import("./components");
          notify("Export failed", { error: true });
          return;
        }
        const blob = await res.blob();
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = filename;
        a.click();
        URL.revokeObjectURL(a.href);
      }}
    >
      <Icon name="pages" className="nav-link__icon" /> {label}
    </button>
  );
}
