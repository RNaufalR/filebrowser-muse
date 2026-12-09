import { describe, expect, it } from "vitest";
import { shareStatus, summarizeShares } from "@/utils/shareStatus";

const NOW = 1_700_000_000;
const DAY = 24 * 3600;

const link = (over: Partial<Share>): Share => ({
  hash: "h",
  path: "/f.txt",
  expire: 0,
  ...over,
});

describe("shareStatus", () => {
  it("permanent share without cap is active", () => {
    expect(shareStatus(link({}), NOW)).toBe("active");
  });
  it("share past its expiry is expired", () => {
    expect(shareStatus(link({ expire: NOW - 1 }), NOW)).toBe("expired");
  });
  it("share expiring within 7 days is expiring", () => {
    expect(shareStatus(link({ expire: NOW + 3 * DAY }), NOW)).toBe("expiring");
  });
  it("share expiring after 7 days is active", () => {
    expect(shareStatus(link({ expire: NOW + 30 * DAY }), NOW)).toBe("active");
  });
  it("share at its download cap is exhausted", () => {
    expect(shareStatus(link({ maxDownloads: 5, downloads: 5 }), NOW)).toBe(
      "exhausted"
    );
  });
  it("expired wins over exhausted", () => {
    expect(
      shareStatus(link({ expire: NOW - 5, maxDownloads: 1, downloads: 9 }), NOW)
    ).toBe("expired");
  });
  it("unlimited cap (0) never exhausts", () => {
    expect(shareStatus(link({ maxDownloads: 0, downloads: 9999 }), NOW)).toBe(
      "active"
    );
  });
});

describe("summarizeShares", () => {
  it("counts only what the data supports", () => {
    const links = [
      link({}),
      link({ expire: NOW + DAY, hasPassword: true }),
      link({ maxDownloads: 2, downloads: 2 }),
      link({ hasPassword: true }),
    ];
    expect(summarizeShares(links, NOW)).toEqual({
      total: 4,
      active: 3,
      expiringSoon: 1,
      passwordProtected: 2,
      exhausted: 1,
    });
  });
  it("empty list summarizes to zeroes", () => {
    expect(summarizeShares([], NOW)).toEqual({
      total: 0,
      active: 0,
      expiringSoon: 0,
      passwordProtected: 0,
      exhausted: 0,
    });
  });
});
