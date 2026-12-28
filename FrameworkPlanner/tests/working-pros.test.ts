import { describe, it, expect } from "vitest";
import {
  WP_PROGRAM_SLUG,
  WP_MEMBERSHIP_USD,
  WP_RESIDUAL_USD,
  WP_RESIDUAL_HOLD_DAYS,
  WP_SCORE_BAR,
  WP_TRADES_TBD,
  WP_JOB_STAGES,
  WP_PRO_STAGES,
  WP_DISPOSITIONS,
  validateWpJobIntake,
  wpDedupeKey,
  wpSharedLeadId,
  validateWpJobTransition,
  validateWpProTransition,
  validateWpLink,
  parseWpLinksImport,
  createWpResidual,
  residualStatusAt,
  summarizeWpDashboard,
  discordNotificationPayload,
  type WpJobIntake,
  type WpLink,
  type WpResidual,
} from "../shared/working-pros";

const qualifiedIntake: WpJobIntake = {
  side: "homeowner",
  source: "Facebook",
  permalink: "https://example.com/groups/1/posts/42",
  postId: "42",
  trade: "plumbing",
  jobType: "water heater replacement",
  serviceArea: "Orlando",
  score: 82,
  fivePoint: {
    hiringIntent: true,
    residential: true,
    singleTrade: true,
    currentNeed: true,
    traceablePermalink: true,
  },
};

describe("constants and stage taxonomy", () => {
  it("pins the program economics and score bar", () => {
    expect(WP_PROGRAM_SLUG).toBe("working-pros");
    expect(WP_MEMBERSHIP_USD).toBe(9.99);
    expect(WP_RESIDUAL_USD).toBe(3);
    expect(WP_RESIDUAL_HOLD_DAYS).toBe(30);
    expect(WP_SCORE_BAR).toBe(60);
  });

  it("does not invent a trade list — the canonical 15 are TBD", () => {
    expect(WP_TRADES_TBD).toContain("TBD");
  });

  it("orders job stages New -> ... -> Closed-Paid, dead last", () => {
    expect(WP_JOB_STAGES.map((s) => s.key)).toEqual([
      "new",
      "contacted",
      "quoted",
      "booked",
      "completed",
      "closed_paid",
      "dead",
    ]);
    const kind = Object.fromEntries(WP_JOB_STAGES.map((s) => [s.key, s.kind]));
    expect(kind.new).toBe("open");
    expect(kind.quoted).toBe("open");
    // Booked is pre-closed, never "closed"; only cleared payment closes.
    expect(kind.booked).toBe("pre_closed");
    expect(kind.completed).toBe("pre_closed");
    expect(kind.closed_paid).toBe("closed_paid");
    expect(kind.dead).toBe("terminal");
    for (const stage of WP_JOB_STAGES) expect(stage.label).toBeTruthy();
  });

  it("orders pro onboarding Applied -> ... -> Active/Routable, suspended reversible", () => {
    expect(WP_PRO_STAGES.map((s) => s.key)).toEqual([
      "applied",
      "vetting",
      "agreement_w9",
      "active_routable",
      "suspended",
    ]);
    const kind = Object.fromEntries(WP_PRO_STAGES.map((s) => [s.key, s.kind]));
    expect(kind.active_routable).toBe("active");
    expect(kind.suspended).toBe("suspended");
    for (const stage of WP_PRO_STAGES) expect(stage.label).toBeTruthy();
  });

  it("defines every disposition, with only pro_no_response rerouting", () => {
    expect(WP_DISPOSITIONS.map((d) => d.key)).toEqual([
      "pro_no_response",
      "homeowner_ghosted",
      "price_too_high",
      "hired_elsewhere",
      "job_cancelled",
      "pro_no_show",
      "homeowner_no_show",
      "payment_failed",
      "dispute_comeback",
      "license_expired",
      "insurance_expired",
      "membership_lapsed",
      "vetting_failed",
      "expired_unworked",
    ]);
    expect(WP_DISPOSITIONS.filter((d) => d.reroute).map((d) => d.key)).toEqual([
      "pro_no_response",
    ]);
    for (const d of WP_DISPOSITIONS) expect(d.label).toBeTruthy();
  });
});

describe("validateWpJobIntake", () => {
  it("accepts a qualified job at/above the bar passing all five points", () => {
    expect(validateWpJobIntake(qualifiedIntake)).toEqual({ ok: true, errors: [], missing: [] });
    expect(validateWpJobIntake({ ...qualifiedIntake, score: 60 }).ok).toBe(true);
    expect(validateWpJobIntake({ ...qualifiedIntake, score: 100 }).ok).toBe(true);
  });

  it("rejects a score below 60 even when everything else passes", () => {
    const result = validateWpJobIntake({ ...qualifiedIntake, score: 59 });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("below the 60 bar");
  });

  it("rejects out-of-range and non-numeric scores", () => {
    expect(validateWpJobIntake({ ...qualifiedIntake, score: 101 }).ok).toBe(false);
    expect(validateWpJobIntake({ ...qualifiedIntake, score: -1 }).ok).toBe(false);
    expect(
      validateWpJobIntake({ ...qualifiedIntake, score: "80" as unknown as number }).ok,
    ).toBe(false);
  });

  it("reports each missing required field by name", () => {
    const result = validateWpJobIntake({});
    expect(result.ok).toBe(false);
    expect(result.missing).toEqual(
      expect.arrayContaining([
        "source",
        "permalink",
        "postId",
        "trade",
        "jobType",
        "serviceArea",
        "score",
        "fivePoint",
      ]),
    );
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it("treats blank strings as missing", () => {
    const result = validateWpJobIntake({ ...qualifiedIntake, trade: "   ", permalink: "" });
    expect(result.ok).toBe(false);
    expect(result.missing).toEqual(expect.arrayContaining(["trade", "permalink"]));
  });

  it("fails when any single five-point check is not confirmed", () => {
    for (const key of [
      "hiringIntent",
      "residential",
      "singleTrade",
      "currentNeed",
      "traceablePermalink",
    ] as const) {
      const result = validateWpJobIntake({
        ...qualifiedIntake,
        fivePoint: { ...qualifiedIntake.fivePoint, [key]: false },
      });
      expect(result.ok).toBe(false);
      expect(result.missing).toContain(`fivePoint.${key}`);
    }
  });

  it("accepts any non-empty trade string (canonical list is TBD)", () => {
    expect(validateWpJobIntake({ ...qualifiedIntake, trade: "custom trade name" }).ok).toBe(true);
  });

  it("rejects an unknown side but allows omitting it", () => {
    const { side: _side, ...withoutSide } = qualifiedIntake;
    expect(validateWpJobIntake(withoutSide).ok).toBe(true);
    expect(
      validateWpJobIntake({ ...qualifiedIntake, side: "vendor" as never }).ok,
    ).toBe(false);
  });
});

describe("dedupe key and shared lead id", () => {
  it("builds a normalized dedupe key", () => {
    expect(wpDedupeKey(" Facebook ", " 42 ")).toBe("wp:working-pros:facebook:42");
    expect(wpDedupeKey("NEXTDOOR", "abc")).toBe("wp:working-pros:nextdoor:abc");
  });

  it("formats the shared lead id", () => {
    expect(wpSharedLeadId(123)).toBe("WP-123");
  });
});

describe("validateWpJobTransition", () => {
  it("allows plain forward steps", () => {
    expect(validateWpJobTransition("new", "contacted")).toEqual({ ok: true, blockers: [] });
    expect(validateWpJobTransition("contacted", "quoted", { quotePriceUsd: 450 }).ok).toBe(true);
  });

  it("blocks backward and same-stage moves", () => {
    expect(validateWpJobTransition("quoted", "contacted").ok).toBe(false);
    expect(validateWpJobTransition("new", "new").ok).toBe(false);
  });

  it("quoted requires a positive quote price", () => {
    expect(validateWpJobTransition("contacted", "quoted").ok).toBe(false);
    expect(validateWpJobTransition("contacted", "quoted", { quotePriceUsd: 0 }).ok).toBe(false);
    expect(validateWpJobTransition("contacted", "quoted", { quotePriceUsd: -5 }).ok).toBe(false);
  });

  it("booked (pre-closed) requires accepted quote + date + payment method", () => {
    const full = { quoteAccepted: true, bookedDate: "2027-01-05", paymentMethod: "card" };
    expect(validateWpJobTransition("quoted", "booked", full).ok).toBe(true);
    for (const partial of [
      { bookedDate: full.bookedDate, paymentMethod: full.paymentMethod },
      { quoteAccepted: true, paymentMethod: full.paymentMethod },
      { quoteAccepted: true, bookedDate: full.bookedDate },
      { quoteAccepted: false, bookedDate: full.bookedDate, paymentMethod: full.paymentMethod },
      { quoteAccepted: true, bookedDate: " ", paymentMethod: full.paymentMethod },
    ]) {
      expect(validateWpJobTransition("quoted", "booked", partial).ok).toBe(false);
    }
    const blockers = validateWpJobTransition("quoted", "booked", {}).blockers;
    expect(blockers).toHaveLength(3);
  });

  it("completed requires homeowner confirmation", () => {
    expect(validateWpJobTransition("booked", "completed").ok).toBe(false);
    expect(
      validateWpJobTransition("booked", "completed", { homeownerConfirmedComplete: true }).ok,
    ).toBe(true);
  });

  it("closed-paid only from completed, only with cleared positive payment", () => {
    const paid = { paymentCleared: true, paymentAmountUsd: 450 };
    expect(validateWpJobTransition("completed", "closed_paid", paid).ok).toBe(true);
    // Booked is NOT closed — no skipping straight to closed-paid.
    const fromBooked = validateWpJobTransition("booked", "closed_paid", paid);
    expect(fromBooked.ok).toBe(false);
    expect(fromBooked.blockers.join(" ")).toContain("pre-closed");
    expect(validateWpJobTransition("new", "closed_paid", paid).ok).toBe(false);
    expect(
      validateWpJobTransition("completed", "closed_paid", { paymentAmountUsd: 450 }).ok,
    ).toBe(false);
    expect(
      validateWpJobTransition("completed", "closed_paid", {
        paymentCleared: false,
        paymentAmountUsd: 450,
      }).ok,
    ).toBe(false);
    expect(
      validateWpJobTransition("completed", "closed_paid", {
        paymentCleared: true,
        paymentAmountUsd: 0,
      }).ok,
    ).toBe(false);
  });

  it("dead is reachable from any non-terminal stage with a reason", () => {
    for (const from of ["new", "contacted", "quoted", "booked", "completed"] as const) {
      expect(
        validateWpJobTransition(from, "dead", { disposition: "homeowner_ghosted" }).ok,
      ).toBe(true);
      expect(validateWpJobTransition(from, "dead", { deadReason: "no longer needed" }).ok).toBe(
        true,
      );
      expect(validateWpJobTransition(from, "dead").ok).toBe(false);
    }
  });

  it("rejects unknown dispositions and moves out of terminal stages", () => {
    expect(validateWpJobTransition("new", "dead", { disposition: "whatever" }).ok).toBe(false);
    expect(validateWpJobTransition("dead", "new").ok).toBe(false);
    expect(validateWpJobTransition("closed_paid", "dead", { deadReason: "x" }).ok).toBe(false);
    expect(validateWpJobTransition("closed_paid", "completed").ok).toBe(false);
  });
});

describe("validateWpProTransition", () => {
  it("allows plain forward onboarding steps", () => {
    expect(validateWpProTransition("applied", "vetting")).toEqual({ ok: true, blockers: [] });
  });

  it("agreement + W-9 requires approved vetting", () => {
    expect(validateWpProTransition("vetting", "agreement_w9").ok).toBe(false);
    expect(
      validateWpProTransition("vetting", "agreement_w9", { vettingApproved: false }).ok,
    ).toBe(false);
    expect(
      validateWpProTransition("vetting", "agreement_w9", { vettingApproved: true }).ok,
    ).toBe(true);
  });

  it("active/routable requires signed agreement and collected W-9", () => {
    const full = { agreementSigned: true, w9Collected: true };
    expect(validateWpProTransition("agreement_w9", "active_routable", full).ok).toBe(true);
    expect(
      validateWpProTransition("agreement_w9", "active_routable", { agreementSigned: true }).ok,
    ).toBe(false);
    expect(
      validateWpProTransition("agreement_w9", "active_routable", { w9Collected: true }).ok,
    ).toBe(false);
    expect(validateWpProTransition("agreement_w9", "active_routable", {}).blockers).toHaveLength(2);
  });

  it("blocks routable when license/COI or membership is known lapsed", () => {
    const full = { agreementSigned: true, w9Collected: true };
    expect(
      validateWpProTransition("agreement_w9", "active_routable", {
        ...full,
        licenseCoiCurrent: false,
      }).ok,
    ).toBe(false);
    expect(
      validateWpProTransition("agreement_w9", "active_routable", {
        ...full,
        membershipActive: false,
      }).ok,
    ).toBe(false);
  });

  it("blocks backward and same-stage moves", () => {
    expect(validateWpProTransition("vetting", "applied").ok).toBe(false);
    expect(validateWpProTransition("applied", "applied").ok).toBe(false);
    expect(validateWpProTransition("active_routable", "vetting").ok).toBe(false);
  });

  it("only an active pro can be suspended", () => {
    expect(validateWpProTransition("active_routable", "suspended").ok).toBe(true);
    expect(validateWpProTransition("applied", "suspended").ok).toBe(false);
    expect(validateWpProTransition("vetting", "suspended").ok).toBe(false);
  });

  it("suspended returns to active only with refreshed evidence", () => {
    expect(validateWpProTransition("suspended", "active_routable").ok).toBe(false);
    expect(
      validateWpProTransition("suspended", "active_routable", { refreshEvidence: true }).ok,
    ).toBe(true);
    expect(
      validateWpProTransition("suspended", "active_routable", {
        refreshEvidence: true,
        licenseCoiCurrent: false,
      }).ok,
    ).toBe(false);
    expect(
      validateWpProTransition("suspended", "vetting", { refreshEvidence: true }).ok,
    ).toBe(false);
  });
});

describe("validateWpLink", () => {
  const link: WpLink = {
    linkId: "lnk-001",
    trade: "plumbing",
    serviceArea: "Orlando",
    url: "https://example.com/pros/plumbing-orlando",
    status: "live",
  };

  it("accepts a complete link", () => {
    expect(validateWpLink(link)).toEqual({ ok: true, errors: [] });
    expect(validateWpLink({ ...link, url: "http://example.com/x" }).ok).toBe(true);
  });

  it("requires linkId, trade, serviceArea, and url", () => {
    const result = validateWpLink({});
    expect(result.ok).toBe(false);
    expect(result.errors).toHaveLength(4);
    expect(validateWpLink({ ...link, linkId: " " }).ok).toBe(false);
  });

  it("rejects non-http(s) and unparseable URLs", () => {
    expect(validateWpLink({ ...link, url: "example.com/no-scheme" }).ok).toBe(false);
    expect(validateWpLink({ ...link, url: "ftp://example.com/x" }).ok).toBe(false);
    expect(validateWpLink({ ...link, url: "not a url" }).ok).toBe(false);
  });

  it("rejects an unknown status", () => {
    expect(validateWpLink({ ...link, status: "archived" as never }).ok).toBe(false);
  });
});

describe("parseWpLinksImport", () => {
  it("parses CSV lines with and without affiliate code, skipping the header", () => {
    const { links, errors } = parseWpLinksImport(
      [
        "linkId,trade,serviceArea,url,affiliateCode",
        "lnk-001,plumbing,Orlando,https://example.com/a,AFF1",
        "lnk-002,hvac,Tampa,https://example.com/b",
        "",
      ].join("\n"),
    );
    expect(errors).toEqual([]);
    expect(links).toEqual([
      {
        linkId: "lnk-001",
        trade: "plumbing",
        serviceArea: "Orlando",
        url: "https://example.com/a",
        status: "live",
        affiliateCode: "AFF1",
      },
      {
        linkId: "lnk-002",
        trade: "hvac",
        serviceArea: "Tampa",
        url: "https://example.com/b",
        status: "live",
      },
    ]);
  });

  it("handles quoted CSV cells containing commas", () => {
    const { links, errors } = parseWpLinksImport(
      'lnk-003,plumbing,"Orlando, FL",https://example.com/c',
    );
    expect(errors).toEqual([]);
    expect(links[0].serviceArea).toBe("Orlando, FL");
  });

  it("parses a JSON array, defaulting status to live", () => {
    const { links, errors } = parseWpLinksImport(
      JSON.stringify([
        {
          linkId: "lnk-010",
          trade: "roofing",
          serviceArea: "Miami",
          url: "https://example.com/r",
          label: "Roofing Miami",
        },
        {
          linkId: "lnk-011",
          trade: "roofing",
          serviceArea: "Tampa",
          url: "https://example.com/r2",
          status: "paused",
        },
      ]),
    );
    expect(errors).toEqual([]);
    expect(links.map((l) => [l.linkId, l.status])).toEqual([
      ["lnk-010", "live"],
      ["lnk-011", "paused"],
    ]);
    expect(links[0].label).toBe("Roofing Miami");
  });

  it("reports bad lines instead of dropping them silently", () => {
    const { links, errors } = parseWpLinksImport(
      [
        "lnk-001,plumbing,Orlando,https://example.com/a",
        "lnk-002,hvac,Tampa", // too few fields
        "lnk-003,hvac,Tampa,not-a-url",
        "lnk-001,plumbing,Orlando,https://example.com/dup", // duplicate id
      ].join("\n"),
    );
    expect(links.map((l) => l.linkId)).toEqual(["lnk-001"]);
    expect(errors).toHaveLength(3);
    expect(errors[0]).toContain("Line 2");
    expect(errors[1]).toContain("Line 3");
    expect(errors[2]).toContain("duplicate");
  });

  it("reports malformed JSON and empty imports", () => {
    expect(parseWpLinksImport("[{oops").errors).toHaveLength(1);
    expect(parseWpLinksImport("   ").errors).toHaveLength(1);
    expect(parseWpLinksImport(JSON.stringify([{ linkId: "x" }])).errors).toHaveLength(1);
    expect(parseWpLinksImport(JSON.stringify([42])).errors).toHaveLength(1);
  });
});

describe("affiliate residual", () => {
  it("creates a pending $3 residual maturing in 30 days, deterministically", () => {
    const residual = createWpResidual("AFF1", 7, "2027-01-01T00:00:00.000Z");
    expect(residual.amountUsd).toBe(3);
    expect(residual.status).toBe("pending");
    expect(residual.earnedAt).toBe("2027-01-01T00:00:00.000Z");
    expect(residual.maturesAt).toBe("2027-01-31T00:00:00.000Z");
    expect(createWpResidual("AFF1", 7, "2027-01-01T00:00:00.000Z").id).toBe(residual.id);
    expect(createWpResidual("AFF1", 8, "2027-01-01T00:00:00.000Z").id).not.toBe(residual.id);
  });

  it("throws on an invalid earned date", () => {
    expect(() => createWpResidual("AFF1", 7, "not-a-date")).toThrow();
  });

  it("stays pending during the hold and matures at/after 30 days", () => {
    const residual = createWpResidual("AFF1", 7, "2027-01-01T00:00:00.000Z");
    expect(residualStatusAt(residual, "2027-01-30T23:59:59.000Z", true)).toBe("pending");
    expect(residualStatusAt(residual, "2027-01-31T00:00:00.000Z", true)).toBe("matured");
    expect(residualStatusAt(residual, "2027-03-01T00:00:00.000Z", true)).toBe("matured");
  });

  it("claws back pending/matured residuals when membership lapses", () => {
    const residual = createWpResidual("AFF1", 7, "2027-01-01T00:00:00.000Z");
    expect(residualStatusAt(residual, "2027-01-15T00:00:00.000Z", false)).toBe("clawed_back");
    expect(residualStatusAt(residual, "2027-03-01T00:00:00.000Z", false)).toBe("clawed_back");
    expect(
      residualStatusAt({ ...residual, status: "matured" }, "2027-03-01T00:00:00.000Z", false),
    ).toBe("clawed_back");
  });

  it("paid and clawed-back are terminal", () => {
    const residual = createWpResidual("AFF1", 7, "2027-01-01T00:00:00.000Z");
    expect(
      residualStatusAt({ ...residual, status: "paid" }, "2027-03-01T00:00:00.000Z", false),
    ).toBe("paid");
    expect(
      residualStatusAt({ ...residual, status: "clawed_back" }, "2027-03-01T00:00:00.000Z", true),
    ).toBe("clawed_back");
  });
});

describe("summarizeWpDashboard", () => {
  const links: WpLink[] = [
    {
      linkId: "lnk-001",
      trade: "plumbing",
      serviceArea: "Orlando",
      url: "https://example.com/a",
      status: "live",
    },
    {
      linkId: "lnk-002",
      trade: "hvac",
      serviceArea: "Tampa",
      url: "https://example.com/b",
      status: "live",
    },
  ];

  it("keeps the three ledgers separate — booked is not revenue", () => {
    const residuals: WpResidual[] = [
      createWpResidual("AFF1", 1, "2027-01-01T00:00:00.000Z"), // matures 2027-01-31
      createWpResidual("AFF1", 2, "2027-01-20T00:00:00.000Z"), // still pending at now
      { ...createWpResidual("AFF1", 3, "2026-12-01T00:00:00.000Z"), status: "paid" },
      { ...createWpResidual("AFF1", 4, "2026-12-01T00:00:00.000Z"), status: "clawed_back" },
    ];
    const summary = summarizeWpDashboard({
      jobs: [
        { stage: "new", trade: "plumbing", serviceArea: "Orlando", linkId: "lnk-001" },
        {
          stage: "booked",
          trade: "plumbing",
          serviceArea: "Orlando",
          linkId: "lnk-001",
          jobValueUsd: 900,
        },
        {
          stage: "completed",
          trade: "hvac",
          serviceArea: "Tampa",
          linkId: "lnk-002",
          jobValueUsd: 500,
        },
        {
          stage: "closed_paid",
          trade: "plumbing",
          serviceArea: "Orlando",
          linkId: "lnk-001",
          jobValueUsd: 1000,
          paymentAmountUsd: 950,
        },
        { stage: "closed_paid", trade: "hvac", serviceArea: "Tampa", jobValueUsd: 300 },
        { stage: "dead", trade: "hvac", serviceArea: "Tampa" },
      ],
      pros: [
        { stage: "active_routable", membershipActive: true },
        { stage: "active_routable", membershipActive: true },
        { stage: "active_routable", membershipActive: false },
        { stage: "active_routable" }, // membership unknown -> not counted as paying
        { stage: "suspended", membershipActive: true },
        { stage: "applied" },
      ],
      links,
      residuals,
      nowIso: "2027-02-01T00:00:00.000Z",
    });

    expect(summary.pipelineCounts).toEqual({
      new: 1,
      contacted: 0,
      quoted: 0,
      booked: 1,
      completed: 1,
      closed_paid: 2,
      dead: 1,
    });
    expect(summary.proCounts).toEqual({
      applied: 1,
      vetting: 0,
      agreement_w9: 0,
      active_routable: 4,
      suspended: 1,
    });
    expect(summary.demandByTrade).toEqual({ plumbing: 3, hvac: 3 });
    expect(summary.demandByArea).toEqual({ Orlando: 3, Tampa: 3 });
    expect(summary.bookedPreClosed).toBe(1);
    expect(summary.closedPaid).toBe(2);

    // Job revenue: 950 cleared + 300 fallback job value. Booked 900 and
    // completed 500 contribute nothing until payment clears.
    expect(summary.ledgers.jobRevenueUsd).toBe(1250);
    // Membership: only the 2 active pros with membershipActive === true.
    expect(summary.ledgers.membershipUsd).toBe(19.98);
    expect(summary.ledgers.residualMaturedUsd).toBe(3);
    expect(summary.ledgers.residualPendingUsd).toBe(3);
    expect(summary.ledgers.residualPaidUsd).toBe(3);
    expect(summary.ledgers.residualClawedBackUsd).toBe(3);

    expect(summary.linkPerformance).toEqual([
      { linkId: "lnk-001", leads: 3, booked: 1, closedPaid: 1, jobRevenueUsd: 950 },
      { linkId: "lnk-002", leads: 1, booked: 0, closedPaid: 0, jobRevenueUsd: 0 },
    ]);
  });

  it("includes zero-lead registry links and unregistered attribution ids", () => {
    const summary = summarizeWpDashboard({
      jobs: [{ stage: "new", linkId: "lnk-gone" }],
      pros: [],
      links,
      residuals: [],
      nowIso: "2027-02-01T00:00:00.000Z",
    });
    expect(summary.linkPerformance).toEqual([
      { linkId: "lnk-001", leads: 0, booked: 0, closedPaid: 0, jobRevenueUsd: 0 },
      { linkId: "lnk-002", leads: 0, booked: 0, closedPaid: 0, jobRevenueUsd: 0 },
      { linkId: "lnk-gone", leads: 1, booked: 0, closedPaid: 0, jobRevenueUsd: 0 },
    ]);
    expect(summary.ledgers).toEqual({
      jobRevenueUsd: 0,
      membershipUsd: 0,
      residualPendingUsd: 0,
      residualMaturedUsd: 0,
      residualPaidUsd: 0,
      residualClawedBackUsd: 0,
    });
  });

  it("handles a completely empty dashboard", () => {
    const summary = summarizeWpDashboard({ jobs: [], pros: [], links: [], residuals: [] });
    expect(summary.bookedPreClosed).toBe(0);
    expect(summary.closedPaid).toBe(0);
    expect(summary.linkPerformance).toEqual([]);
    expect(Object.values(summary.pipelineCounts).every((n) => n === 0)).toBe(true);
  });
});

describe("discordNotificationPayload", () => {
  it("announces to #v2-intake with id/trade/area/score/CRM path and no PII", () => {
    const payload = discordNotificationPayload({
      sharedLeadId: wpSharedLeadId(42),
      trade: "plumbing",
      serviceArea: "Orlando",
      score: 82,
      crmPath: "/working-pros/jobs/42",
    });
    expect(payload.channels).toEqual(["#v2-intake"]);
    expect(payload.content).toContain("WP-42");
    expect(payload.content).toContain("plumbing");
    expect(payload.content).toContain("Orlando");
    expect(payload.content).toContain("82");
    expect(payload.content).toContain("/working-pros/jobs/42");
    expect(payload.content.toLowerCase()).toContain("human sends");
    expect(payload.content.toLowerCase()).toContain("no auto-contact");
    expect(payload.content.toLowerCase()).toContain("hot-lead routing");
    // No permalink-shaped content can leak through this payload.
    expect(payload.content).not.toContain("http");
  });
});
