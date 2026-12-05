# Design system

Tokens and components live in `app/ui/styles.css` and `app/ui/components.tsx` / `data.tsx`. Pages never define their own styles.

- **Palette** (spec): text #111827 / #64748B, background #F7F8FA, surface #FFFFFF, border #E2E8F0, primary #2563EB, positive #15803D, warning #D97706 (fills; #B45309 for text to meet AA), critical #DC2626, info #0284C7.
- **Spacing**: 4 / 8 / 12 / 16 / 24 / 32 px (`--s-1…--s-6`). **Radii**: 4 / 6 / 8 px. One subtle shadow.
- **Type**: Inter (Shopify CDN) with system fallback; 13 px base, 22 px page titles; tabular numbers for metrics.
- **Status is never colour-only**: severity badges have an icon + label; scores show a grade label ("Good", "Needs work", "Poor", "Not measured").
- **Components**: Page, Section, Card, ScoreRing, ScoreBar, ScoreTile, StatTile, Delta, SeverityBadge, RunStatusBadge, IndexabilityBadge, Banner, EmptyState, ProgressBar (real values only), InfoTip, Tabs, KeyValue, DataTable (server-side sort), Pagination, FilterBar (URL state), TrendChart (with screen-reader table), StackBar, UrlCell, ActionButton, StartAuditForm, ToastRegion (falls back from App Bridge toast).
- **Embedded vs standalone**: inside Shopify Admin the app uses App Bridge `s-app-nav` (no duplicate sidebar); standalone dev mode renders its own sidebar.
- **Responsive**: grids collapse at 1200/1024/860/520 px; wide tables scroll inside their card; e2e asserts no page-level horizontal overflow at 1920–390 px.
