import { describe, expect, it } from "vitest";
import {
  classCount,
  enabledCapabilities,
  formatUptime,
  healthTone,
  percentUsed,
} from "@/utils/overview";

describe("formatUptime", () => {
  it("formats seconds only", () => {
    expect(formatUptime(5)).toBe("5s");
    expect(formatUptime(0)).toBe("0s");
  });
  it("uses the two largest units", () => {
    expect(formatUptime(3661)).toBe("1h 1m");
    expect(formatUptime(90061)).toBe("1d 1h");
    expect(formatUptime(125)).toBe("2m 5s");
  });
  it("clamps negative input", () => {
    expect(formatUptime(-10)).toBe("0s");
  });
});

describe("percentUsed", () => {
  it("computes a rounded percentage", () => {
    expect(percentUsed(50, 200)).toBe(25);
    expect(percentUsed(1, 3)).toBe(33.3);
  });
  it("returns null for a non-positive or non-finite total", () => {
    expect(percentUsed(0, 0)).toBeNull();
    expect(percentUsed(10, -5)).toBeNull();
    expect(percentUsed(10, Number.NaN)).toBeNull();
  });
});

describe("classCount", () => {
  it("treats a missing class as a true zero", () => {
    expect(classCount({ "2xx": 7 }, "2xx")).toBe(7);
    expect(classCount({ "2xx": 7 }, "5xx")).toBe(0);
  });
});

describe("enabledCapabilities", () => {
  it("lists only proven-true capabilities, sorted", () => {
    expect(
      enabledCapabilities({
        SeekableFiles: true,
        NativeCopy: false,
        ModeBits: true,
      })
    ).toEqual(["ModeBits", "SeekableFiles"]);
    expect(enabledCapabilities({})).toEqual([]);
  });
});

describe("healthTone", () => {
  it("maps known statuses and falls back to unknown", () => {
    expect(healthTone("ok")).toBe("ok");
    expect(healthTone("degraded")).toBe("degraded");
    expect(healthTone("anything-else")).toBe("unknown");
  });
});
