/**
 * robots.txt parser and rule simulator (RFC 9309; requirements I01, 04.03, G02).
 *
 * - Groups: consecutive user-agent lines share the rules that follow.
 * - Agent selection: groups whose product token equals the crawler token
 *   (case-insensitive) are merged; otherwise the "*" groups are used.
 * - Path matching: "*" wildcard and "$" end anchor; the longest matching
 *   pattern wins; on equal length, Allow wins.
 */

export interface RobotsRule {
  allow: boolean;
  pattern: string;
  line: number;
}

export interface RobotsGroup {
  agents: string[];
  rules: RobotsRule[];
  crawlDelay?: number;
}

export interface ParsedRobots {
  groups: RobotsGroup[];
  sitemaps: string[];
  invalidLines: { line: number; text: string }[];
}

export function parseRobots(text: string): ParsedRobots {
  const groups: RobotsGroup[] = [];
  const sitemaps: string[] = [];
  const invalidLines: { line: number; text: string }[] = [];
  let current: RobotsGroup | null = null;
  let lastWasAgent = false;

  const lines = text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);
  lines.forEach((raw, idx) => {
    const lineNo = idx + 1;
    const line = raw.replace(/#.*$/, "").trim();
    if (!line) return;
    const colon = line.indexOf(":");
    if (colon === -1) {
      invalidLines.push({ line: lineNo, text: raw.slice(0, 200) });
      return;
    }
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    switch (key) {
      case "user-agent": {
        if (!current || !lastWasAgent) {
          current = { agents: [], rules: [] };
          groups.push(current);
        }
        current.agents.push(value.toLowerCase());
        lastWasAgent = true;
        return;
      }
      case "allow":
      case "disallow": {
        lastWasAgent = false;
        if (!current) {
          invalidLines.push({ line: lineNo, text: raw.slice(0, 200) });
          return;
        }
        if (key === "disallow" && value === "") return; // empty disallow = allow all
        current.rules.push({ allow: key === "allow", pattern: value, line: lineNo });
        return;
      }
      case "crawl-delay": {
        lastWasAgent = false;
        if (current) {
          const n = Number(value);
          if (Number.isFinite(n)) current.crawlDelay = n;
        }
        return;
      }
      case "sitemap": {
        if (value) sitemaps.push(value);
        return;
      }
      default:
        lastWasAgent = false;
        return; // unknown directives are ignored per RFC 9309
    }
  });
  return { groups, sitemaps, invalidLines };
}

function patternToRegex(pattern: string): RegExp {
  let p = pattern;
  const anchored = p.endsWith("$");
  if (anchored) p = p.slice(0, -1);
  const escaped = p
    .split("*")
    .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${escaped}${anchored ? "$" : ""}`);
}

function normalizeForMatch(s: string): string {
  // Decode unreserved percent-encodings so "/a%2Db" and "/a-b" compare equal.
  return s.replace(/%([0-9A-Fa-f]{2})/g, (m, hex: string) => {
    const ch = String.fromCharCode(parseInt(hex, 16));
    return /[A-Za-z0-9\-._~]/.test(ch) ? ch : m.toUpperCase();
  });
}

export function selectGroups(parsed: ParsedRobots, userAgentToken: string): { groups: RobotsGroup[]; matched: string } {
  const token = userAgentToken.toLowerCase();
  const specific = parsed.groups.filter((g) => g.agents.includes(token));
  if (specific.length) return { groups: specific, matched: token };
  const star = parsed.groups.filter((g) => g.agents.includes("*"));
  return { groups: star, matched: star.length ? "*" : "none" };
}

export interface RobotsVerdict {
  allowed: boolean;
  matchedAgent: string;
  rule?: RobotsRule;
}

export function isAllowed(parsed: ParsedRobots, userAgentToken: string, pathAndQuery: string): RobotsVerdict {
  const path = normalizeForMatch(pathAndQuery || "/");
  if (path === "/robots.txt") return { allowed: true, matchedAgent: "n/a" };
  const { groups, matched } = selectGroups(parsed, userAgentToken);
  let best: RobotsRule | undefined;
  for (const g of groups) {
    for (const r of g.rules) {
      if (!r.pattern) continue;
      if (!patternToRegex(normalizeForMatch(r.pattern)).test(path)) continue;
      const len = r.pattern.length;
      if (
        !best ||
        len > best.pattern.length ||
        (len === best.pattern.length && r.allow && !best.allow)
      ) {
        best = r;
      }
    }
  }
  return { allowed: best ? best.allow : true, matchedAgent: matched, rule: best };
}

export function pathAndQueryOf(url: string): string {
  const u = new URL(url);
  return `${u.pathname}${u.search}`;
}
