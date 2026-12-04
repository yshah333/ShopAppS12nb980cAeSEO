import { describe, expect, it } from "vitest";
import { checkUrlPolicy, guardedLookup, isBlockedAddress, safeFetch } from "../../app/crawler/safe-fetch";
import { assertWriteAllowed, isMutationDocument, WriteBlockedError } from "../../app/lib/write-guard.server";
import { decryptString, encryptString, isEncrypted, loadKey } from "../../app/lib/crypto.server";
import { toCsv } from "../../app/lib/csv";

describe("SSRF address policy (N02)", () => {
  it.each(["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fc00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1"])("blocks %s", (ip) => {
    expect(isBlockedAddress(ip)).toBe(true);
  });
  it.each(["8.8.8.8", "23.227.38.65", "2606:4700::1111"])("allows public %s", (ip) => {
    expect(isBlockedAddress(ip)).toBe(false);
  });
  it("rejects bad schemes, ports and internal hostnames", () => {
    expect(checkUrlPolicy(new URL("ftp://x.example/"), false)?.code).toBe("blocked_scheme");
    expect(checkUrlPolicy(new URL("https://x.example:8443/"), false)?.code).toBe("blocked_port");
    expect(checkUrlPolicy(new URL("http://169.254.169.254/latest/meta-data"), false)?.code).toBe("blocked_address");
    expect(checkUrlPolicy(new URL("http://localhost/"), false)?.code).toBe("blocked_address");
    expect(checkUrlPolicy(new URL("https://shop.example/"), false)).toBeNull();
  });
  it("the connect-time DNS hook refuses names that resolve to private addresses (anti-rebinding)", async () => {
    // "localhost" resolves to loopback via /etc/hosts; the hook must refuse it.
    const err = await new Promise<Error | null>((resolve) =>
      guardedLookup(false)("localhost", {}, (e) => resolve(e)),
    );
    expect(err?.message).toMatch(/non-public/);
    const ok = await new Promise<Error | null>((resolve) =>
      guardedLookup(true)("localhost", {}, (e) => resolve(e)),
    );
    expect(ok).toBeNull();
  });
  it("refuses literal private IPs before connecting", async () => {
    const r = await safeFetch("http://10.0.0.1/", { userAgent: "t", allowPrivateHosts: false, timeoutMs: 3000 });
    expect(r.error?.code).toBe("blocked_address");
  });
});

describe("operating-mode write guard", () => {
  it("blocks every mutation in AUDIT_ONLY", () => {
    expect(() => assertWriteAllowed("AUDIT_ONLY", "productUpdate", { changeSetId: "c", approvedBy: "u" })).toThrow(WriteBlockedError);
  });
  it("requires an approved change set in other modes", () => {
    expect(() => assertWriteAllowed("PREVIEW_APPROVAL", "productUpdate")).toThrow(WriteBlockedError);
    expect(() => assertWriteAllowed("LIVE_OPTIMIZATION", "productUpdate", { changeSetId: "c", approvedBy: "u" })).not.toThrow();
  });
  it("detects mutation documents but not queries mentioning the word", () => {
    expect(isMutationDocument("#graphql\n mutation X { productUpdate(input:{}) { userErrors { message } } }")).toBe(true);
    expect(isMutationDocument("mutation{a}")).toBe(true);
    expect(isMutationDocument('query { products(query: "title:mutation") { nodes { id } } }')).toBe(false);
    expect(isMutationDocument("# mutation in a comment\nquery { shop { name } }")).toBe(false);
  });
});

describe("credential encryption", () => {
  const key = loadKey(Buffer.alloc(32, 7).toString("base64"))!;
  it("round-trips and is non-deterministic", () => {
    const a = encryptString("shpat_secret", key);
    const b = encryptString("shpat_secret", key);
    expect(isEncrypted(a)).toBe(true);
    expect(a).not.toBe(b);
    expect(decryptString(a, key)).toBe("shpat_secret");
  });
  it("detects tampering", () => {
    const a = encryptString("x", key);
    const tampered = a.slice(0, -4) + (a.endsWith("AAAA") ? "BBBB" : "AAAA");
    expect(() => decryptString(tampered, key)).toThrow();
  });
  it("rejects wrong key sizes", () => {
    expect(() => loadKey(Buffer.alloc(16).toString("base64"))).toThrow();
  });
});

describe("CSV export", () => {
  it("escapes quotes and neutralizes spreadsheet formula injection", () => {
    const csv = toCsv(["a", "b"], [["=HYPERLINK(\"x\")", 'say "hi"'], ["+1", "-2"], ["@cmd", "ok"]]);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain(`"say ""hi"""`);
    expect(csv).toContain(`"'+1"`);
    expect(csv).toContain(`"'@cmd"`);
  });
});
