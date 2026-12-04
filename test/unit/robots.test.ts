import { describe, expect, it } from "vitest";
import { isAllowed, parseRobots } from "../../app/crawler/robots";

const SHOPIFY_LIKE = `
User-agent: *
Disallow: /admin
Disallow: /cart
Disallow: /collections/*sort_by*
Disallow: /*/collections/*+*
Allow: /collections/*sort_by*keep
Disallow: /*.pdf$

User-agent: GPTBot
User-agent: CCBot
Disallow: /

User-agent: OAI-SearchBot
Allow: /

Sitemap: https://shop.example/sitemap.xml
`;

describe("robots.txt (RFC 9309)", () => {
  const r = parseRobots(SHOPIFY_LIKE);
  it("parses groups and sitemaps", () => {
    expect(r.groups).toHaveLength(3);
    expect(r.groups[1].agents).toEqual(["gptbot", "ccbot"]);
    expect(r.sitemaps).toEqual(["https://shop.example/sitemap.xml"]);
  });
  it("uses the * group when no specific group matches", () => {
    expect(isAllowed(r, "Googlebot", "/cart").allowed).toBe(false);
    expect(isAllowed(r, "Googlebot", "/products/x").allowed).toBe(true);
  });
  it("matches product tokens case-insensitively and merges multi-agent groups", () => {
    expect(isAllowed(r, "gptbot", "/products/x").allowed).toBe(false);
    expect(isAllowed(r, "CCBot", "/").allowed).toBe(false);
  });
  it("a specific group replaces the * group entirely", () => {
    expect(isAllowed(r, "OAI-SearchBot", "/cart").allowed).toBe(true);
  });
  it("supports wildcards and end anchors", () => {
    expect(isAllowed(r, "Googlebot", "/collections/all?sort_by=price").allowed).toBe(false);
    expect(isAllowed(r, "Googlebot", "/fr/collections/a+b").allowed).toBe(false);
    expect(isAllowed(r, "Googlebot", "/files/guide.pdf").allowed).toBe(false);
    expect(isAllowed(r, "Googlebot", "/files/guide.pdf?x=1").allowed).toBe(true);
  });
  it("longest match wins; allow wins ties", () => {
    expect(isAllowed(r, "Googlebot", "/collections/x?sort_by=keep").allowed).toBe(true);
    const tie = parseRobots("User-agent: *\nDisallow: /a\nAllow: /a");
    expect(isAllowed(tie, "x", "/a").allowed).toBe(true);
  });
  it("empty Disallow allows everything and robots.txt is always allowed", () => {
    expect(isAllowed(parseRobots("User-agent: *\nDisallow:"), "x", "/anything").allowed).toBe(true);
    expect(isAllowed(parseRobots("User-agent: *\nDisallow: /"), "x", "/robots.txt").allowed).toBe(true);
  });
  it("no robots.txt means allowed", () => {
    expect(isAllowed(parseRobots(""), "Googlebot", "/x").allowed).toBe(true);
  });
  it("records invalid lines", () => {
    expect(parseRobots("User-agent *\nDisallow /x").invalidLines.length).toBe(2);
  });
});
