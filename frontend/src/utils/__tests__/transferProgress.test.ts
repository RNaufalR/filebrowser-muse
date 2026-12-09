import { describe, expect, it } from "vitest";
import {
  computeEta,
  computePercent,
  computeSpeed,
  trimSamples,
} from "@/utils/transferProgress";

describe("transferProgress", () => {
  it("reports no speed from a single sample or a too-short span", () => {
    expect(computeSpeed([{ bytes: 0, time: 1000 }])).toBe(0);
    expect(
      computeSpeed([
        { bytes: 0, time: 1000 },
        { bytes: 500, time: 1200 },
      ])
    ).toBe(0);
  });

  it("computes speed from real samples", () => {
    expect(
      computeSpeed([
        { bytes: 0, time: 1000 },
        { bytes: 2000, time: 3000 },
      ])
    ).toBe(1000);
  });

  it("reports no speed when no bytes moved", () => {
    expect(
      computeSpeed([
        { bytes: 500, time: 1000 },
        { bytes: 500, time: 3000 },
      ])
    ).toBe(0);
  });

  it("eta is null without a valid speed and zero when done", () => {
    expect(computeEta(1000, 500, 0)).toBeNull();
    expect(computeEta(1000, 500, 100)).toBe(5);
    expect(computeEta(1000, 1000, 100)).toBe(0);
    expect(computeEta(0, 0, 100)).toBeNull();
  });

  it("percent is null for unknown totals (folders)", () => {
    expect(computePercent(0, 0)).toBeNull();
    expect(computePercent(200, 50)).toBe(25);
    expect(computePercent(200, 250)).toBe(100);
  });

  it("trims samples outside the window", () => {
    const samples = [
      { bytes: 0, time: 0 },
      { bytes: 10, time: 5000 },
      { bytes: 20, time: 10000 },
    ];
    expect(trimSamples(samples, 6000)).toEqual(samples.slice(1));
  });
});
