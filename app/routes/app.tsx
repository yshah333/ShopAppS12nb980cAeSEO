import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { Link, Outlet, isRouteErrorResponse, useLoaderData, useLocation, useRouteError } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider } from "@shopify/shopify-app-react-router/react";
import { requireShop } from "../lib/shop-context.server";
import { activeRun, currentSite, latestRun, listSites } from "../services/reports.server";
import { Banner, Icon, RunStatusBadge, ToastRegion, useHref } from "../ui/components";
import { DateTime } from "../ui/data";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const ctx = await requireShop(request);
  const url = new URL(request.url);
  const sites = await listSites(ctx.shop.id);
  const site = await currentSite(ctx.shop.id, url.searchParams.get("site"));
  const active = site ? await activeRun(ctx.shop.id, site.id) : null;
  const last = site ? await latestRun(ctx.shop.id, site.id, { done: true, full: true }) : null;
  return {
    apiKey: process.env.SHOPIFY_API_KEY || "",
    mode: ctx.mode,
    shop: { name: ctx.shop.name ?? ctx.shop.domain, domain: ctx.shop.domain, timezone: ctx.shop.timezone, operatingMode: ctx.shop.operatingMode },
    sites: sites.map((s) => ({ id: s.id, origin: s.origin, verification: s.verification })),
    site: site ? { id: site.id, origin: site.origin, verification: site.verification, themeName: site.themeName } : null,
    active: active ? { id: active.id, status: active.status } : null,
    lastAudit: last?.finishedAt?.toISOString() ?? null,
  };
};

const NAV = [
  {
    label: "Overview",
    items: [{ to: "/app", label: "Dashboard", icon: "dashboard", exact: true }],
  },
  {
    label: "Search engine optimization",
    items: [
      { to: "/app/audit", label: "Technical SEO audit", icon: "audit" },
      { to: "/app/pages", label: "Pages & scores", icon: "pages" },
    ],
  },
  {
    label: "AI & generative search",
    items: [{ to: "/app/geo", label: "GEO readiness", icon: "geo" }],
  },
  {
    label: "Management",
    items: [
      { to: "/app/audit/history", label: "Audit history", icon: "history" },
      { to: "/app/settings", label: "Settings & status", icon: "settings" },
    ],
  },
];

function isCurrent(pathname: string, to: string, exact?: boolean) {
  if (exact) return pathname === to || pathname === `${to}/`;
  if (to === "/app/audit") return pathname.startsWith("/app/audit") && !pathname.startsWith("/app/audit/history");
  return pathname.startsWith(to);
}

function ContextBar() {
  const d = useLoaderData<typeof loader>();
  const href = useHref();
  return (
    <div className="topbar">
      <span className="row" style={{ gap: 6 }}>
        <span className="muted small">Store</span>
        <strong>{d.shop.name}</strong>
      </span>
      {d.site ? (
        <span className="row" style={{ gap: 6 }}>
          <span className="muted small">Site</span>
          <span className="mono">{d.site.origin}</span>
          {d.site.verification === "UNVERIFIED_PUBLIC" ? <span className="badge badge--warning">Unverified domain</span> : null}
          {d.site.verification === "DEV_FIXTURE" ? <span className="badge badge--neutral">Test fixture</span> : null}
        </span>
      ) : null}
      <span className="topbar__spacer" />
      <span className="topbar__meta">
        <span title="Operating mode is enforced on the server">
          Mode: <strong>{d.shop.operatingMode === "AUDIT_ONLY" ? "Audit only" : d.shop.operatingMode}</strong>
        </span>
        <span>
          Last audit: <DateTime value={d.lastAudit} tz={d.shop.timezone} />
        </span>
        {d.active ? (
          <Link to={href(`/app/audit/runs/${d.active.id}`)}>
            <RunStatusBadge status={d.active.status} />
          </Link>
        ) : null}
      </span>
    </div>
  );
}

function Shell({ embedded }: { embedded: boolean }) {
  const d = useLoaderData<typeof loader>();
  const { pathname } = useLocation();
  const href = useHref();
  return (
    <div className={`shell ${embedded ? "shell--embedded" : ""}`}>
      {!embedded ? (
        <aside className="sidebar" aria-label="Main navigation">
          <div className="brand">
            <span className="brand__mark" aria-hidden="true">OB</span> Obzarve SEO &amp; AI Visibility
          </div>
          <nav>
            {NAV.map((g) => (
              <div className="nav-group" key={g.label}>
                <div className="nav-group__label">{g.label}</div>
                {g.items.map((i) => (
                  <Link key={i.to} to={href(i.to)} className="nav-link" aria-current={isCurrent(pathname, i.to, "exact" in i ? i.exact : false) ? "page" : undefined}>
                    <Icon name={i.icon} className="nav-link__icon" />
                    {i.label}
                  </Link>
                ))}
              </div>
            ))}
          </nav>
          <p className="nav-note">
            Milestone 1 · read-only audits. Keywords, analytics, AI visibility and optimization modules arrive in later milestones.
          </p>
        </aside>
      ) : null}
      <div className="main">
        {d.mode === "standalone" ? (
          <div className="dev-banner" role="note">
            Development standalone mode — not connected to Shopify. Shopify authentication is bypassed for local testing only; this mode refuses to start in production.
          </div>
        ) : null}
        <ContextBar />
        <main className="content" id="main">
          <Outlet />
        </main>
      </div>
      <ToastRegion />
    </div>
  );
}

export default function App() {
  const d = useLoaderData<typeof loader>();
  const href = useHref();
  if (d.mode === "standalone") return <Shell embedded={false} />;
  return (
    <AppProvider apiKey={d.apiKey}>
      {/* Shopify Admin renders this as the app's sidebar navigation. */}
      <s-app-nav>
        <s-link href={href("/app")}>Dashboard</s-link>
        <s-link href={href("/app/audit")}>Technical SEO audit</s-link>
        <s-link href={href("/app/pages")}>Pages &amp; scores</s-link>
        <s-link href={href("/app/geo")}>GEO readiness</s-link>
        <s-link href={href("/app/audit/history")}>Audit history</s-link>
        <s-link href={href("/app/settings")}>Settings &amp; status</s-link>
      </s-app-nav>
      <Shell embedded />
    </AppProvider>
  );
}

// Shopify needs React Router to catch some thrown responses so their headers are included.
export function ErrorBoundary() {
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status < 500 && error.status !== 404) {
    return boundary.error(error);
  }
  try {
    return boundary.error(error);
  } catch {
    return (
      <main className="content">
        <Banner tone="critical" title="This page could not be loaded">
          {isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : (error as Error)?.message ?? "Unknown error"}. Reload the page, or open Settings &amp; status to check dependencies.
        </Banner>
      </main>
    );
  }
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
