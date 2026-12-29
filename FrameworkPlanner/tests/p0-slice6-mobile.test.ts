// P0 Slice 6 regression tests (Dec 27, 2026): mobile program safety —
// stale localStorage slug validation, program-aware bottom nav, drawer
// filtering, switcher visible below 1024px. Pure helpers + source checks
// for the responsive wiring (no browser in unit suite).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  mobileBottomNavItems, resolveActiveProgramSlug, seedProgram, SEED_PROGRAMS,
} from "../shared/programs";

describe("P0 slice 6: stale program slug validation", () => {
  const programs = SEED_PROGRAMS.map((p) => ({ slug: p.slug }));
  it("valid stored slug kept", () => {
    expect(resolveActiveProgramSlug({ stored: "solar", programs, memberships: ["solar"] }))
      .toEqual({ slug: "solar", valid: true, cleared: false });
  });
  it("deleted/unknown slug cleared to caller's membership program", () => {
    const r = resolveActiveProgramSlug({ stored: "gone-program", programs, memberships: ["solar"] });
    expect(r).toEqual({ slug: "solar", valid: false, cleared: true });
  });
  it("slug outside memberships cleared (revoked membership cannot file work)", () => {
    const r = resolveActiveProgramSlug({ stored: "wholesaling", programs, memberships: ["solar"] });
    expect(r.slug).toBe("solar");
    expect(r.cleared).toBe(true);
  });
  it("admin may keep any existing program; garden only when available", () => {
    expect(resolveActiveProgramSlug({ stored: "solar", programs, memberships: ["wholesaling"], isAdmin: true }).valid).toBe(true);
    expect(resolveActiveProgramSlug({ stored: "all", programs, memberships: ["solar"], gardenViewAvailable: true }).valid).toBe(true);
    expect(resolveActiveProgramSlug({ stored: "all", programs, isAdmin: true, gardenViewAvailable: true }).valid).toBe(true);
    // Fail closed (2026-12-29): zero memberships + non-admin = no garden.
    expect(resolveActiveProgramSlug({ stored: "all", programs, memberships: [], gardenViewAvailable: true }).valid).toBe(false);
    const ext = resolveActiveProgramSlug({ stored: "all", programs, memberships: ["solar"], gardenViewAvailable: false });
    expect(ext).toEqual({ slug: "solar", valid: false, cleared: true });
  });
  it("no stored slug defaults to membership, then wholesaling", () => {
    expect(resolveActiveProgramSlug({ stored: null, programs, memberships: ["solar"] }).slug).toBe("solar");
    expect(resolveActiveProgramSlug({ stored: null, programs }).slug).toBe("wholesaling");
  });
});

describe("P0 slice 6: program-aware mobile bottom nav", () => {
  it("wholesaling: seller leads, opportunities, dial, today (no Play)", () => {
    const items = mobileBottomNavItems(seedProgram("wholesaling")!, "internal");
    expect(items.map((i) => i.href)).toEqual(["/leads", "/opportunities", "/dialer-workspace", "/today"]);
    expect(items[0].label).toBe("Seller Leads");
    expect(items.some((i) => i.href === "/playground")).toBe(false);
  });
  it("sofi (dialer module off): no dial door, referral labels", () => {
    const items = mobileBottomNavItems(seedProgram("sofi-referrals")!, "internal");
    expect(items.map((i) => i.href)).not.toContain("/dialer-workspace");
    expect(items[0].label).toBe("Referral Leads");
    expect(items).toHaveLength(4);
  });
  it("merchant-world: merchant labels, no dial door", () => {
    const items = mobileBottomNavItems(seedProgram("merchant-world")!, "internal");
    expect(items[0].label).toBe("Merchant Leads");
    expect(items.map((i) => i.href)).not.toContain("/dialer-workspace");
  });
});

describe("P0 slice 6: responsive wiring (source regression)", () => {
  const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  it("header renders compact switcher below lg; drawer filters by program", () => {
    const header = read("client/src/components/layout/Header.tsx");
    expect(header).toContain("ProgramSwitcher compact");
    expect(header).toContain("lg:hidden");
    const drawer = read("client/src/components/layout/MobileNavDrawer.tsx");
    expect(drawer).toContain("programNavVisible(program, tier, i.href)");
    expect(drawer).toContain("mobile-drawer-active-program");
    expect(drawer).toContain("<ProgramSwitcher />");
  });
  it("bottom nav derives from program config, not hardcoded doors", () => {
    const nav = read("client/src/components/layout/MobileBottomNav.tsx");
    expect(nav).toContain("mobileBottomNavItems(program, tier)");
    expect(nav).not.toContain('label: "Play"');
    expect(nav).toContain("lg:hidden");
  });
  it("active program validation runs against server programs + memberships", () => {
    const cfg = read("client/src/lib/programConfig.ts");
    expect(cfg).toContain("resolveActiveProgramSlug");
    expect(cfg).toContain("memberships");
  });
});
