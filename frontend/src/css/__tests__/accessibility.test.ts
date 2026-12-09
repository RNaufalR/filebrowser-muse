import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (rel: string) =>
  readFileSync(resolve(__dirname, rel), "utf8").replace(/\s+/g, " ");

const variablesCss = read("../../css/_variables.css");
const baseCss = read("../../css/base.css");
const mobileCss = read("../../css/mobile.css");
const listingItem = read("../../components/files/ListingItem.vue");
const baseModal = read("../../components/prompts/BaseModal.vue");
const login = read("../../views/Login.vue");

describe("design tokens (doc Phase 2, §5.1)", () => {
  it("defines semantic colors, focus and surface-raised for both themes", () => {
    for (const token of [
      "--color-success",
      "--color-warning",
      "--color-error",
      "--color-info",
      "--surface-raised",
      "--focus",
    ]) {
      // once in :root, once in :root.dark
      expect(variablesCss.split(token).length - 1).toBeGreaterThanOrEqual(2);
    }
  });

  it("defines typography, spacing, radius, elevation, motion and z scales", () => {
    for (const token of [
      "--font-family-base",
      "--text-base",
      "--space-4",
      "--radius-md",
      "--shadow-2",
      "--motion-base",
      "--z-modal",
    ]) {
      expect(variablesCss).toContain(token);
    }
  });
});

describe("visible keyboard focus (§5.3)", () => {
  it("does not remove outline on :focus globally", () => {
    expect(baseCss).not.toMatch(/\*:focus \{[^}]*outline: 0/);
  });

  it("provides a visible :focus-visible indicator using the focus token", () => {
    expect(baseCss).toContain(
      ":focus-visible { outline: 2px solid var(--focus);"
    );
  });

  it("respects prefers-reduced-motion globally", () => {
    expect(baseCss).toContain("@media (prefers-reduced-motion: reduce)");
  });
});

describe("keyboard-operable components (§5.3)", () => {
  it("ListingItem handles Enter and Space on its role=button root", () => {
    expect(listingItem).toContain('@keydown="itemKeydown"');
    expect(listingItem).toContain('event.key === "Enter"');
    expect(listingItem).toContain('event.key === " "');
  });

  it("BaseModal is a modal dialog with focus trap and restoration", () => {
    expect(baseModal).toContain('role="dialog"');
    expect(baseModal).toContain('aria-modal="true"');
    expect(baseModal).toContain('event.key !== "Tab"');
    expect(baseModal).toContain("previouslyFocused.focus()");
  });

  it("mobile layout guarantees 44px touch targets (§5.4)", () => {
    expect(mobileCss).toContain("min-height: 2.75rem;");
    expect(mobileCss).toContain("min-width: 2.75rem;");
  });

  it("Login form has labels, autocomplete and announced errors", () => {
    expect(login).toContain('for="login-username"');
    expect(login).toContain('autocomplete="username"');
    expect(login).toContain("current-password");
    expect(login).toContain('role="alert"');
    expect(login).toContain('class="login-toggle"');
  });
});
