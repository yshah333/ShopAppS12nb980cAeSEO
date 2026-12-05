/**
 * Browser verification of every Milestone 1 route (UI spec §29):
 * render, screenshot (desktop + mobile), console errors, failed requests,
 * primary actions, persistence after reload.
 */
import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";

const FIXTURE = process.env.E2E_FIXTURE_URL ?? "http://127.0.0.1:4173";
const SHOTS = process.env.E2E_SCREENSHOT_DIR ?? "docs/screenshots";
fs.mkdirSync(SHOTS, { recursive: true });

// Requests blocked by the build sandbox (Shopify CDN font) are environmental, not app defects.
const IGNORED_HOSTS = ["cdn.shopify.com"];

function watch(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !IGNORED_HOSTS.some((h) => m.text().includes(h)) && !/Failed to load resource/.test(m.text())) errors.push(`console: ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("requestfailed", (r) => {
    // ERR_ABORTED = the browser cancelled the request because the user navigated
    // or a newer revalidation superseded it; that is expected, not a failure.
    const reason = r.failure()?.errorText ?? "";
    if (!IGNORED_HOSTS.some((h) => r.url().includes(h)) && !reason.includes("ERR_ABORTED")) errors.push(`requestfailed: ${r.url()} ${reason}`);
  });
  page.on("response", (r) => {
    if (r.status() >= 500) errors.push(`http ${r.status()}: ${r.url()}`);
  });
  return errors;
}

async function shoot(page: Page, name: string) {
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

async function noOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, "page must not scroll horizontally").toBeLessThanOrEqual(1);
}

test.describe.serial("Milestone 1 merchant workflow", () => {
  test("onboarding → audit → results", async ({ page }) => {
    const errors = watch(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/app");
    const hasForm = await page.getByLabel("Storefront URL").first().isVisible().catch(() => false);
    if (hasForm) {
      await shoot(page, "01-welcome");
      await page.getByLabel("Storefront URL").first().fill(FIXTURE);
      await page.getByRole("button", { name: "Start audit" }).first().click();
    } else {
      await page.goto("/app/audit");
      await page.getByLabel("Storefront URL").first().fill(FIXTURE);
      await page.getByRole("button", { name: "Start audit" }).first().click();
    }
    await page.waitForURL(/\/app\/audit\/runs\//);
    await expect(page.getByRole("progressbar")).toBeVisible();
    await shoot(page, "02-run-in-progress");
    await expect(page.getByText(/Completed/).first()).toBeVisible({ timeout: 180_000 });
    await shoot(page, "03-run-completed");
    expect(errors).toEqual([]);
  });

  const routes: [string, string, RegExp][] = [
    ["04-dashboard", "/app", /Overall SEO health/],
    ["05-audit", "/app/audit", /Issue types found/],
    ["06-pages", "/app/pages", /Pages & scores/],
    ["07-geo", "/app/geo", /AI crawler access/],
    ["08-history", "/app/audit/history", /Audit history/],
    ["09-settings-status", "/app/settings", /Dependencies/],
    ["10-settings-store", "/app/settings?view=store", /Audit-only mode is active/],
    ["11-settings-methodology", "/app/settings?view=methodology", /Scoring scoring-v1/],
  ];
  for (const [name, path, marker] of routes) {
    test(`renders ${path} on desktop and mobile`, async ({ page }) => {
      const errors = watch(page);
      for (const [w, h, suffix] of [[1440, 900, "desktop"], [390, 844, "mobile"]] as const) {
        await page.setViewportSize({ width: w, height: h });
        await page.goto(path);
        await expect(page.getByText(marker).first()).toBeVisible();
        await noOverflow(page);
        await shoot(page, `${name}-${suffix}`);
      }
      expect(errors).toEqual([]);
    });
  }

  test("dashboard renders at all breakpoints without horizontal overflow", async ({ page }) => {
    for (const w of [1920, 1280, 1024, 768]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.goto("/app");
      await expect(page.getByText("Overall SEO health")).toBeVisible();
      await noOverflow(page);
    }
    await shoot(page, "04-dashboard-768");
  });

  test("issue drill-down, ignore/reopen persists, recheck creates a real job", async ({ page }) => {
    const errors = watch(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/app/audit");
    await page.getByRole("link", { name: "Redirect loop" }).click();
    await expect(page.getByRole("heading", { name: "Redirect loop" })).toBeVisible();
    await shoot(page, "12-issue-type");
    await page.getByRole("link", { name: /\/pages\/loop-a/ }).click();
    await expect(page.getByRole("heading", { name: "Evidence" })).toBeVisible();
    await expect(page.getByText(/loop-b/).first()).toBeVisible();
    await shoot(page, "13-issue-evidence");
    // Ignore -> persisted after reload
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Ignore" }).click();
    await expect(page.getByText("ignored", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText("ignored", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Reopen" }).click();
    await expect(page.getByText("open", { exact: true })).toBeVisible();
    // Recheck -> creates a single-URL run handled by the worker
    await page.getByRole("button", { name: "Recheck URL" }).click();
    await page.goto("/app/audit/history");
    await expect(page.getByText("URL recheck").first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("page report tabs and filters", async ({ page }) => {
    const errors = watch(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/app/pages?type=product");
    await expect(page.getByRole("link", { name: "/products/rose-bouquet", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "/products/no-schema", exact: true }).click();
    await expect(page.getByText("GEO readiness breakdown")).toBeVisible();
    await shoot(page, "14-page-report");
    await page.getByRole("link", { name: "Structured data" }).click();
    await expect(page.getByText(/JSON-LD found on this page/)).toBeVisible();
    await page.getByRole("link", { name: "Metadata & headings" }).click();
    await expect(page.getByText("Heading outline")).toBeVisible();
    // Search filter (server-side)
    await page.goto("/app/pages");
    await page.getByLabel("Search").fill("lily");
    await expect(page.getByRole("link", { name: "/products/lily-vase-large", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "/products/rose-bouquet", exact: true })).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
