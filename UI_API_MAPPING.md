# UI → API mapping (route map)

All routes require `requireShop()` (Shopify session token, or the local dev shop in standalone mode). All data is filtered by the authenticated shop. Mutations of Shopify data: **none** in Milestone 1.

| Route | Component | Loader / action | Service | Tables | Refresh |
|---|---|---|---|---|---|
| `/app` | Dashboard | loader | `reports`: activeRun, latestRun, scoresForRun, scoreHistory, issueCounts, issueGroups, categoryPassRates, recentActivity, indexabilityDistribution | crawl_run, score_snapshot, issue, page_snapshot, audit_log | polls every 3 s while a run is active |
| `/app/audit` | Technical SEO audit | loader | issueGroups, issueCounts, activeRun | issue, crawl_run | polls while active |
| `/app/audit/rules/:ruleId` | Issue type | loader | listIssues | issue | after actions |
| `/app/audit/issues/:issueId` | Issue evidence | loader | getIssue, latestSnapshotForUrl | issue, page_snapshot | after actions |
| `/app/audit/runs/:runId` | Run detail | loader | getRun, runUrlStates, runIssueSummary, scoresForRun | crawl_run, crawl_url, run_issue | polls every 2 s while active |
| `/app/audit/history` | Audit history | loader | listRuns, storeScoresForRuns | crawl_run, score_snapshot | on load |
| `/app/audit/export` | (resource) CSV | loader | listIssues | issue | on demand (fetch + blob) |
| `/app/pages` | Pages & scores | loader | listPages, pageTypeCounts | page_snapshot, crawl_url | URL-driven filters/sort/pagination |
| `/app/pages/:snapshotId` | Page report | loader | getPage | page_snapshot, crawl_url, crawl_run | on load |
| `/app/geo` | GEO readiness | loader | scoresForRun, geoDimensions, issueGroups | crawl_run, score_snapshot, page_snapshot, issue | on load |
| `/app/settings` | Settings & status | loader | systemStatus, listSites, recentJobs | shop, site, job + live DB/Redis/worker checks | on load |
| `/app/actions` | (command endpoint) | action `intent=start` | `crawl.startAudit` → crawl_run + job, enqueue | 202 + runId |
| | | `intent=cancel` / `resume` | `crawl.cancelRun` / `resumeRun` | crawl_run, job | |
| | | `intent=recheck` | `crawl.recheckUrl` (single-URL run) | crawl_run, job | |
| | | `intent=ignore` / `reopen` | `issues.setIssueState` + audit log | issue, audit_log | |
| `/healthz` | (resource) | loader | DB ping | — | unauthenticated, up/down only |
| `/webhooks/*` | — | action | uninstall, scopes_update, privacy | shop, session, crawl_run, webhook_event | — |

Errors: commands return `{ ok: false, error: { code, message } }` with an HTTP status; the UI shows the message in a toast or inline.
