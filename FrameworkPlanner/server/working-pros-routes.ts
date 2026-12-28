// Working Pros launch routes (Dec 27, 2026).
//
// Prod-safe storage only: migrations 0110-0118 are parked, so prod has no
// program_slug/custom_fields columns (see parked-columns-hotfix.ts). Until
// they apply, Working Pros records live in existing tables:
//   - jobs       -> leads    (status = stage, dedupe_key, source,
//                             tags = ['working-pros'], address = service-area
//                             label, never a homeowner street address)
//   - pros       -> contacts (type = 'working-pros-pro', company = business)
//   - links      -> contacts (type = 'working-pros-link', name = linkId)
//   - affiliates -> contacts (type = 'working-pros-affiliate',
//                             name = affiliateCode, residuals in envelope)
// The full Working Pros record is a JSON envelope in `notes`:
//   {"wp":1,"kind":"job"|"pro"|"link"|"affiliate", ...fields}
// All reads/writes are raw parameterized SQL over prod-existing columns only.
//
// Guardrails: lead hunting stays stopped until Benji lifts the Dec 28 launch
// stop; nothing here hunts, mints, sends, or auto-contacts anyone. The
// Discord payload is returned to the caller (never posted from here) and
// carries no homeowner PII. Residual pay/clawback only records an admin
// action — no money moves.
import {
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
  type WpLink,
  type WpResidual,
} from "../shared/working-pros.js";

type Deps = {
  app: any;
  reg: (m: string, p: string) => void;
  requireAuth: (req: any, res: any) => Promise<any>;
  db: any;
  sql: any;
};

const PRO_TYPE = "working-pros-pro";
const LINK_TYPE = "working-pros-link";
const AFFILIATE_TYPE = "working-pros-affiliate";

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function rowsOf(result: any): any[] {
  if (Array.isArray(result)) return result;
  if (Array.isArray(result?.rows)) return result.rows;
  return [];
}

function str(v: any): string {
  return typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim();
}

function trunc(v: any, max: number): string {
  return str(v).slice(0, max);
}

function numOrNull(v: any): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function boolOr(v: any, fallback: boolean): boolean {
  if (typeof v === "boolean") return v;
  if (v === "true") return true;
  if (v === "false") return false;
  return fallback;
}

function iso(v: any): string | null {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? str(v) || null : d.toISOString();
}

/** Stage/disposition lists may be strings or {key|id|value,label} objects. */
function listKeys(list: any): string[] {
  if (!Array.isArray(list)) return [];
  return list
    .map((item: any) =>
      typeof item === "string" ? item : str(item?.key || item?.id || item?.value || item?.stage || item?.name),
    )
    .filter(Boolean);
}

function parseEnvelope(notes: any): any | null {
  if (!notes) return null;
  if (typeof notes === "object") return notes?.wp === 1 ? notes : null;
  try {
    const parsed = JSON.parse(String(notes));
    return parsed && parsed.wp === 1 ? parsed : null;
  } catch {
    return null;
  }
}

function envelope(kind: string, fields: Record<string, any>): string {
  // wp/kind first so notes-prefix matching stays stable.
  return JSON.stringify({ wp: 1, kind, ...fields });
}

/**
 * Normalize a shared-validator result. Validators in shared/ return
 * {ok, errors?, missing?, blockers?, value?} — accept those shapes (and a
 * bare error string) without depending on the exact one.
 */
function validationOf(result: any): { ok: boolean; errors: string[]; missing: string[]; blockers: string[]; value: any } {
  if (result == null) return { ok: true, errors: [], missing: [], blockers: [], value: null };
  if (typeof result === "string") return { ok: false, errors: [result], missing: [], blockers: [result], value: null };
  const errors: string[] = Array.isArray(result.errors) ? result.errors.map(String) : result.error ? [String(result.error)] : [];
  const missing: string[] = Array.isArray(result.missing) ? result.missing.map(String) : [];
  const blockers: string[] = Array.isArray(result.blockers) ? result.blockers.map(String) : [];
  const ok = result.ok !== undefined ? !!result.ok : result.valid !== undefined ? !!result.valid : errors.length === 0 && missing.length === 0 && blockers.length === 0;
  return { ok, errors, missing, blockers, value: result.value ?? result.job ?? result.link ?? result.data ?? null };
}

// Shared-logic helpers (signatures from ../shared/working-pros.ts).

/** A job's shared lead id is WP-<lead id> — derived, never stored stale. */
function sharedLeadIdOf(row: any, env?: any): string {
  return str(env?.sharedLeadId) || wpSharedLeadId(Number(row?.id));
}

function dashboardFor(jobs: any[], pros: any[], links: any[], affiliates: any[]) {
  return summarizeWpDashboard({
    jobs,
    pros,
    links,
    residuals: affiliates.flatMap((a: any) => (Array.isArray(a.residuals) ? a.residuals : [])),
    nowIso: new Date().toISOString(),
  });
}

/** Best-effort city/state/zip out of a service-area label like "Orlando, FL 32801". */
function parseServiceArea(serviceArea: string): { city: string; state: string; zip: string } {
  const label = str(serviceArea);
  const zip = (label.match(/\b(\d{5})(?:-\d{4})?\b/) || [])[1] || "00000";
  const stateMatch = label.match(/(?:^|[,\s])([A-Z]{2})(?=[\s,]|$)/);
  const state = stateMatch ? stateMatch[1] : "FL";
  let city = "";
  if (label.includes(",")) city = str(label.split(",")[0]);
  else if (stateMatch) city = str(label.slice(0, stateMatch.index).replace(/[\d\s]+$/, ""));
  if (!city || /^\d+$/.test(city)) city = "Unknown";
  return { city: trunc(city, 100) || "Unknown", state: trunc(state, 2) || "FL", zip: trunc(zip, 10) || "00000" };
}

// ---------------------------------------------------------------------------
// Row -> API shapes
// ---------------------------------------------------------------------------

function jobFromRow(row: any): any | null {
  const env = parseEnvelope(row?.notes);
  if (!env || env.kind !== "job") return null;
  return {
    id: row.id,
    sharedLeadId: sharedLeadIdOf(row, env),
    stage: env.stage || row.status || null,
    source: env.source || row.source || null,
    trade: env.trade ?? null,
    jobType: env.jobType ?? null,
    serviceArea: env.serviceArea || row.address || null,
    urgency: env.urgency ?? null,
    score: env.score ?? null,
    permalink: env.permalink ?? null,
    postId: env.postId ?? null,
    linkId: env.linkId ?? null,
    homeownerName: env.homeownerName ?? null,
    contactChannel: env.contactChannel ?? null,
    contactHandle: env.contactHandle ?? null,
    matchedProId: env.matchedProId ?? null,
    quotePriceUsd: env.quotePriceUsd ?? null,
    bookedDate: env.bookedDate ?? null,
    paymentMethod: env.paymentMethod ?? null,
    paymentAmountUsd: env.paymentAmountUsd ?? null,
    disposition: env.disposition ?? null,
    captureMethod: env.captureMethod ?? null,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function proFromRow(row: any): any | null {
  const env = parseEnvelope(row?.notes);
  if (!env || env.kind !== "pro") return null;
  return {
    id: row.id,
    stage: env.stage || "applied",
    businessName: env.businessName || row.company || row.name || null,
    principalName: env.principalName || row.name || null,
    trades: Array.isArray(env.trades) ? env.trades : [],
    serviceArea: env.serviceArea ?? null,
    phone: env.phone || row.phone || null,
    email: env.email || row.email || null,
    membershipActive: !!env.membershipActive,
    affiliateCode: env.affiliateCode ?? null,
    licenseExpiry: env.licenseExpiry ?? null,
    coiExpiry: env.coiExpiry ?? null,
    vettingApproved: !!env.vettingApproved,
    agreementSigned: !!env.agreementSigned,
    w9Collected: !!env.w9Collected,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function linkFromRow(row: any): (WpLink & { id: any }) | null {
  const env = parseEnvelope(row?.notes);
  if (!env || env.kind !== "link") return null;
  const { wp, kind, ...fields } = env;
  return { ...fields, linkId: fields.linkId || row.name, status: fields.status || "live", id: row.id } as WpLink & { id: any };
}

function affiliateFromRow(row: any): any | null {
  const env = parseEnvelope(row?.notes);
  if (!env || env.kind !== "affiliate") return null;
  return {
    id: row.id,
    affiliateCode: env.affiliateCode || row.name,
    name: env.name || row.name,
    residuals: (Array.isArray(env.residuals) ? env.residuals : []) as WpResidual[],
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export function registerWorkingProsRoutes(deps: Deps): void {
  const { app, reg, requireAuth, db, sql } = deps;

  function route(method: string, path: string, handler: (req: any, res: any, user: any) => Promise<any>) {
    reg(method, path);
    app[method](path, async (req: any, res: any) => {
      try {
        const user = await requireAuth(req, res);
        if (!user) return;
        await handler(req, res, user);
      } catch (error: any) {
        if (!res.headersSent) res.status(500).json({ message: error?.message || "Working Pros request failed" });
      }
    });
  }

  const exec = async (query: any) => rowsOf(await db.execute(query));

  async function loadJobs(): Promise<any[]> {
    const rows = await exec(sql`
      SELECT id, address, city, state, zip_code, owner_name, owner_phone, owner_email,
             source, status, notes, dedupe_key, tags, created_at, updated_at
      FROM leads
      WHERE 'working-pros' = ANY(tags) OR notes LIKE ${'{"wp":1,"kind":"job"%'}
      ORDER BY created_at DESC NULLS LAST, id DESC
      LIMIT 500
    `);
    return rows.map(jobFromRow).filter(Boolean);
  }

  async function loadContacts(type: string): Promise<any[]> {
    return exec(sql`
      SELECT id, name, email, phone, type, company, notes, created_at, updated_at
      FROM contacts
      WHERE type = ${type}
      ORDER BY created_at DESC NULLS LAST, id DESC
      LIMIT 1000
    `);
  }

  async function loadJobRow(id: number): Promise<any | null> {
    const rows = await exec(sql`
      SELECT id, address, city, state, zip_code, owner_name, owner_phone, owner_email,
             source, status, notes, dedupe_key, tags, created_at, updated_at
      FROM leads WHERE id = ${id} LIMIT 1
    `);
    const row = rows[0];
    return row && jobFromRow(row) ? row : null;
  }

  async function loadContactRow(id: number, type: string): Promise<any | null> {
    const rows = await exec(sql`
      SELECT id, name, email, phone, type, company, notes, created_at, updated_at
      FROM contacts WHERE id = ${id} AND type = ${type} LIMIT 1
    `);
    return rows[0] || null;
  }

  async function findAffiliateRow(affiliateCode: string): Promise<any | null> {
    const rows = await exec(sql`
      SELECT id, name, email, phone, type, company, notes, created_at, updated_at
      FROM contacts WHERE type = ${AFFILIATE_TYPE} AND name = ${affiliateCode} LIMIT 1
    `);
    return rows[0] || null;
  }

  async function ensureAffiliate(affiliateCode: string, name?: string): Promise<any> {
    const existing = await findAffiliateRow(affiliateCode);
    if (existing) return existing;
    const rows = await exec(sql`
      INSERT INTO contacts (name, type, notes)
      VALUES (${trunc(affiliateCode, 255)}, ${AFFILIATE_TYPE},
              ${envelope("affiliate", { affiliateCode, name: str(name) || affiliateCode, residuals: [] })})
      RETURNING id, name, email, phone, type, company, notes, created_at, updated_at
    `);
    return rows[0];
  }

  /**
   * Append a residual for a pro whose membership just became active.
   * Deduped per proId + earned month. Returns the residual, or null if one
   * already exists for this pro this month.
   */
  async function createResidualForPro(pro: any, body: any): Promise<WpResidual | null> {
    const affiliateCode = str(pro.affiliateCode);
    if (!affiliateCode) return null;
    const affiliateRow = await ensureAffiliate(affiliateCode);
    const env = parseEnvelope(affiliateRow.notes) || { affiliateCode, name: affiliateCode, residuals: [] };
    const residuals: any[] = Array.isArray(env.residuals) ? env.residuals : [];
    const now = new Date();
    const earnedMonth = now.toISOString().slice(0, 7);
    const already = residuals.some((r: any) => {
      const month = str(r?.earnedMonth) || str(r?.earnedAt || r?.createdAt).slice(0, 7);
      return Number(r?.proId) === Number(pro.id) && month === earnedMonth;
    });
    if (already) return null;

    const created = createWpResidual(affiliateCode, pro.id, now.toISOString());
    const residual: any = { ...created, earnedMonth };
    residuals.push(residual);
    await exec(sql`
      UPDATE contacts
      SET notes = ${envelope("affiliate", { ...env, affiliateCode, residuals })}, updated_at = NOW()
      WHERE id = ${affiliateRow.id}
    `);
    return residual as WpResidual;
  }

  // -- Overview -------------------------------------------------------------
  route("get", "/api/working-pros/overview", async (_req, res) => {
    const [jobs, proRows, linkRows, affiliateRows] = await Promise.all([
      loadJobs(),
      loadContacts(PRO_TYPE),
      loadContacts(LINK_TYPE),
      loadContacts(AFFILIATE_TYPE),
    ]);
    const pros = proRows.map(proFromRow).filter(Boolean);
    const links = linkRows.map(linkFromRow).filter(Boolean);
    const affiliates = affiliateRows.map(affiliateFromRow).filter(Boolean);
    res.json({
      jobs,
      pros,
      links,
      affiliates,
      dashboard: dashboardFor(jobs, pros, links, affiliates),
      stages: { jobs: WP_JOB_STAGES, pros: WP_PRO_STAGES },
      dispositions: WP_DISPOSITIONS,
      guardrails: {
        leadHunting: "stopped until Benji lifts Dec 28 launch",
        autoContacted: false,
        storage: "prod-safe leads/contacts envelope until parked migrations apply",
      },
    });
  });

  // -- Job create (shared by /jobs and the bot/extension /intake contract) --
  async function createJob(req: any, res: any, intake: boolean) {
    const body = req.body || {};
    const input: any = intake
      ? {
          ...body,
          postId: body.postId ?? body.externalId,
          permalink: body.permalink ?? body.url,
          serviceArea: body.serviceArea ?? body.area,
          score: body.score ?? body.radarScore,
          captureMethod: str(body.captureMethod) || "bot-v3-or-extension",
        }
      : { ...body, captureMethod: str(body.captureMethod) || "crm-manual" };
    const ingestContract = intake
      ? {
          required: [
            "source",
            "postId (or externalId)",
            "trade",
            "jobType",
            "serviceArea (or area)",
            "permalink (or url)",
            "score (or radarScore) >= 60",
            "fivePoint {hiringIntent,residential,singleTrade,currentNeed,traceablePermalink} all true",
          ],
          dedupe: "source+postId",
          autoContacted: false,
        }
      : undefined;

    // Shared intake requires string postId and numeric score.
    if (input.postId != null) input.postId = String(input.postId);
    if (typeof input.score === "string" && input.score.trim() !== "") input.score = Number(input.score);
    const validation = validationOf(validateWpJobIntake(input));
    if (!validation.ok) {
      return res.status(422).json({
        message: "Working Pros job intake is missing required fields",
        errors: validation.errors,
        missing: validation.missing,
        ...(ingestContract ? { ingestContract } : {}),
      });
    }
    const value: any = { ...input };
    const stage = "new";
    const dedupeKey = wpDedupeKey(str(value.source), str(value.postId));

    const dupes = await exec(sql`
      SELECT id, notes FROM leads WHERE dedupe_key = ${trunc(dedupeKey, 400)} LIMIT 1
    `);
    if (dupes[0]) {
      return res.status(409).json({
        message: "Duplicate Working Pros job",
        leadId: dupes[0].id,
        sharedLeadId: wpSharedLeadId(Number(dupes[0].id)),
        ...(ingestContract ? { ingestContract } : {}),
      });
    }

    const serviceArea = str(value.serviceArea);
    const { city, state, zip } = parseServiceArea(serviceArea);
    const homeownerName = str(value.homeownerName) || null;
    const contactChannel = str(value.contactChannel) || null;
    const contactHandle = str(value.contactHandle) || null;
    const ownerPhone =
      str(value.homeownerPhone) || (contactChannel === "phone" ? contactHandle || "" : "");
    const ownerEmail =
      str(value.homeownerEmail) || (contactChannel === "email" ? contactHandle || "" : "");

    const fields = {
      stage,
      side: str(value.side) || "homeowner",
      fivePoint: value.fivePoint ?? null,
      dedupeKey,
      source: str(value.source) || null,
      trade: str(value.trade) || null,
      jobType: str(value.jobType) || null,
      serviceArea: serviceArea || null,
      urgency: str(value.urgency) || null,
      score: numOrNull(value.score),
      permalink: str(value.permalink) || null,
      postId: value.postId == null ? null : String(value.postId),
      linkId: str(value.linkId) || null,
      homeownerName,
      contactChannel,
      contactHandle,
      matchedProId: value.matchedProId ?? null,
      quotePriceUsd: numOrNull(value.quotePriceUsd),
      bookedDate: str(value.bookedDate) || null,
      paymentMethod: str(value.paymentMethod) || null,
      paymentAmountUsd: numOrNull(value.paymentAmountUsd),
      disposition: str(value.disposition) || null,
      captureMethod: input.captureMethod,
    };

    const rows = await exec(sql`
      INSERT INTO leads (address, city, state, zip_code, owner_name, owner_phone, owner_email,
                         source, status, notes, dedupe_key, tags)
      VALUES (${trunc(serviceArea, 255) || "Unknown"}, ${city}, ${state}, ${zip},
              ${trunc(homeownerName || "Homeowner (name TBD)", 255)},
              ${ownerPhone ? trunc(ownerPhone, 20) : null},
              ${ownerEmail ? trunc(ownerEmail, 255) : null},
              ${trunc(fields.source, 100) || null}, ${trunc(stage, 50)},
              ${envelope("job", fields)}, ${trunc(dedupeKey, 400)},
              ARRAY['working-pros']::text[])
      RETURNING id, address, source, status, notes, created_at, updated_at
    `);
    const job = jobFromRow(rows[0]);
    const sharedLeadId = job.sharedLeadId;
    return res.status(201).json({
      job,
      sharedLeadId,
      discord: discordNotificationPayload({
        sharedLeadId,
        trade: job.trade || "",
        serviceArea: job.serviceArea || "",
        score: job.score ?? 0,
        crmPath: "/working-pros",
      }),
      autoContacted: false,
      ...(ingestContract ? { ingestContract } : {}),
    });
  }

  route("post", "/api/working-pros/jobs", (req, res) => createJob(req, res, false));

  // Bot V3 / extension ingest contract. Ingest only — no hunting, no sending,
  // no auto-contact. Lead hunting stays stopped until Benji lifts it.
  route("post", "/api/working-pros/intake", (req, res) => createJob(req, res, true));

  // -- Job stage / field update ---------------------------------------------
  route("patch", "/api/working-pros/jobs/:id", async (req, res) => {
    const id = Number(req.params.id);
    const row = Number.isInteger(id) ? await loadJobRow(id) : null;
    if (!row) return res.status(404).json({ message: "Working Pros job not found" });
    const env = parseEnvelope(row.notes);
    const current = jobFromRow(row);
    const body = req.body || {};

    const dispositionKeys = listKeys(WP_DISPOSITIONS);
    if (body.disposition != null && str(body.disposition) && dispositionKeys.length && !dispositionKeys.includes(str(body.disposition))) {
      return res.status(422).json({
        message: "Unknown Working Pros disposition",
        errors: [`disposition must be one of: ${dispositionKeys.join(", ")}`],
        blockers: [`disposition must be one of: ${dispositionKeys.join(", ")}`],
      });
    }

    const merged: any = { ...env };
    for (const key of ["disposition", "bookedDate", "paymentMethod", "homeownerName", "contactChannel", "contactHandle", "linkId", "urgency"]) {
      if (body[key] !== undefined) merged[key] = body[key];
    }
    if (body.matchedProId !== undefined) {
      const mp = Number(body.matchedProId);
      merged.matchedProId = Number.isFinite(mp) && str(body.matchedProId) !== "" ? mp : body.matchedProId;
    }
    if (body.quotePriceUsd !== undefined) merged.quotePriceUsd = numOrNull(body.quotePriceUsd);
    if (body.paymentAmountUsd !== undefined) merged.paymentAmountUsd = numOrNull(body.paymentAmountUsd);

    const toStage = str(body.toStage) || current.stage;
    if (str(body.toStage) && toStage !== current.stage) {
      const ev: any = body.evidence || {};
      const check = validationOf(
        validateWpJobTransition(current.stage, toStage as any, {
          quotePriceUsd: merged.quotePriceUsd ?? undefined,
          quoteAccepted: ev.quoteAccepted,
          bookedDate: merged.bookedDate ?? undefined,
          paymentMethod: merged.paymentMethod ?? undefined,
          // Client sends homeownerConfirmed; shared name is homeownerConfirmedComplete.
          homeownerConfirmedComplete: ev.homeownerConfirmedComplete ?? ev.homeownerConfirmed,
          paymentCleared: ev.paymentCleared,
          paymentAmountUsd: merged.paymentAmountUsd ?? undefined,
          deadReason: ev.deadReason ?? body.deadReason,
          disposition: merged.disposition ?? undefined,
        }),
      );
      if (!check.ok) {
        return res.status(422).json({
          message: "Working Pros job transition blocked",
          errors: check.errors,
          blockers: check.blockers.length ? check.blockers : check.errors,
        });
      }
    }
    merged.stage = toStage;
    const history = Array.isArray(env.history) ? env.history : [];
    history.push({ at: new Date().toISOString(), fromStage: current.stage, toStage, evidence: body.evidence ?? null, disposition: merged.disposition ?? null });
    merged.history = history.slice(-50);

    const rows = await exec(sql`
      UPDATE leads
      SET status = ${trunc(toStage, 50)},
          owner_name = ${trunc(str(merged.homeownerName) || "Homeowner (name TBD)", 255)},
          notes = ${envelope("job", merged)},
          updated_at = NOW()
      WHERE id = ${id}
      RETURNING id, address, source, status, notes, created_at, updated_at
    `);
    return res.json({ job: jobFromRow(rows[0]) });
  });

  // -- Pros ------------------------------------------------------------------
  route("post", "/api/working-pros/pros", async (req, res) => {
    const body = req.body || {};
    const businessName = str(body.businessName);
    const trades = Array.isArray(body.trades) ? body.trades.map(str).filter(Boolean) : [];
    const serviceArea = str(body.serviceArea);
    const missing: string[] = [];
    if (!businessName) missing.push("businessName");
    if (!trades.length) missing.push("trades");
    if (!serviceArea) missing.push("serviceArea");
    if (missing.length) {
      return res.status(422).json({
        message: "Working Pros pro is missing required fields",
        errors: missing.map((m) => `${m} is required`),
        missing,
      });
    }

    const affiliateCode = str(body.affiliateCode) || null;
    const fields = {
      stage: "applied",
      businessName,
      principalName: str(body.principalName) || null,
      trades,
      serviceArea,
      phone: str(body.phone) || null,
      email: str(body.email) || null,
      membershipActive: boolOr(body.membershipActive, false),
      affiliateCode,
      licenseExpiry: str(body.licenseExpiry) || null,
      coiExpiry: str(body.coiExpiry) || null,
      vettingApproved: boolOr(body.vettingApproved, false),
      agreementSigned: boolOr(body.agreementSigned, false),
      w9Collected: boolOr(body.w9Collected, false),
    };
    const rows = await exec(sql`
      INSERT INTO contacts (name, email, phone, type, company, notes)
      VALUES (${trunc(fields.principalName || businessName, 255)},
              ${fields.email ? trunc(fields.email, 255) : null},
              ${fields.phone ? trunc(fields.phone, 20) : null},
              ${PRO_TYPE}, ${trunc(businessName, 255)}, ${envelope("pro", fields)})
      RETURNING id, name, email, phone, type, company, notes, created_at, updated_at
    `);
    const pro = proFromRow(rows[0]);

    // Referral link only at signup; a residual is earned when membership is
    // actually paying, not when the code is attached.
    let residualCreated: WpResidual | null = null;
    if (affiliateCode) {
      await ensureAffiliate(affiliateCode, str(body.affiliateName) || undefined);
      if (fields.membershipActive) residualCreated = await createResidualForPro(pro, body);
    }
    return res.status(201).json({ pro, ...(residualCreated ? { residualCreated } : {}) });
  });

  route("patch", "/api/working-pros/pros/:id", async (req, res) => {
    const id = Number(req.params.id);
    const row = Number.isInteger(id) ? await loadContactRow(id, PRO_TYPE) : null;
    if (!row || !proFromRow(row)) return res.status(404).json({ message: "Working Pros pro not found" });
    const env = parseEnvelope(row.notes);
    const current = proFromRow(row);
    const body = req.body || {};

    const merged: any = { ...env };
    for (const key of ["licenseExpiry", "coiExpiry", "affiliateCode", "businessName", "principalName", "serviceArea", "phone", "email"]) {
      if (body[key] !== undefined) merged[key] = body[key];
    }
    if (Array.isArray(body.trades)) merged.trades = body.trades.map(str).filter(Boolean);
    for (const key of ["membershipActive", "vettingApproved", "agreementSigned", "w9Collected"]) {
      if (body[key] !== undefined) merged[key] = boolOr(body[key], !!env[key]);
    }

    const toStage = str(body.toStage) || current.stage;
    if (str(body.toStage) && toStage !== current.stage) {
      const ev: any = body.evidence || {};
      const expiryPast = (v: any) => {
        const t = v ? new Date(v).getTime() : NaN;
        return Number.isFinite(t) ? t < Date.now() : null;
      };
      const licensePast = expiryPast(merged.licenseExpiry);
      const coiPast = expiryPast(merged.coiExpiry);
      const licenseCoiCurrent =
        ev.licenseCoiCurrent ??
        (licensePast === null && coiPast === null ? undefined : !(licensePast || coiPast));
      const check = validationOf(
        validateWpProTransition(current.stage, toStage as any, {
          vettingApproved: ev.vettingApproved ?? !!merged.vettingApproved,
          agreementSigned: ev.agreementSigned ?? !!merged.agreementSigned,
          w9Collected: ev.w9Collected ?? !!merged.w9Collected,
          licenseCoiCurrent,
          membershipActive: ev.membershipActive ?? !!merged.membershipActive,
          refreshEvidence: ev.refreshEvidence,
        }),
      );
      if (!check.ok) {
        return res.status(422).json({
          message: "Working Pros pro transition blocked",
          errors: check.errors,
          blockers: check.blockers.length ? check.blockers : check.errors,
        });
      }
    }
    merged.stage = toStage;
    const history = Array.isArray(env.history) ? env.history : [];
    history.push({ at: new Date().toISOString(), fromStage: current.stage, toStage, evidence: body.evidence ?? null });
    merged.history = history.slice(-50);

    const rows = await exec(sql`
      UPDATE contacts
      SET name = ${trunc(str(merged.principalName) || str(merged.businessName) || row.name, 255)},
          company = ${trunc(str(merged.businessName) || row.company || "", 255) || null},
          email = ${str(merged.email) ? trunc(merged.email, 255) : null},
          phone = ${str(merged.phone) ? trunc(merged.phone, 20) : null},
          notes = ${envelope("pro", merged)},
          updated_at = NOW()
      WHERE id = ${id}
      RETURNING id, name, email, phone, type, company, notes, created_at, updated_at
    `);
    const pro = proFromRow(rows[0]);

    let residualCreated: WpResidual | null = null;
    if (!current.membershipActive && pro.membershipActive && str(pro.affiliateCode)) {
      residualCreated = await createResidualForPro(pro, body);
    }
    return res.json({ pro, ...(residualCreated ? { residualCreated } : {}) });
  });

  // -- Links -----------------------------------------------------------------
  function normalizeLink(input: any): WpLink {
    const link: any = {
      linkId: str(input?.linkId),
      trade: str(input?.trade),
      serviceArea: str(input?.serviceArea),
      url: str(input?.url),
      status: ["live", "paused", "retired"].includes(str(input?.status)) ? str(input.status) : "live",
    };
    if (str(input?.label)) link.label = str(input.label);
    if (str(input?.affiliateCode)) link.affiliateCode = str(input.affiliateCode);
    if (str(input?.createdAt)) link.createdAt = str(input.createdAt);
    return link as WpLink;
  }

  async function insertLink(link: WpLink): Promise<any> {
    const rows = await exec(sql`
      INSERT INTO contacts (name, type, notes)
      VALUES (${trunc(link.linkId, 255)}, ${LINK_TYPE},
              ${envelope("link", { ...link })})
      RETURNING id, name, email, phone, type, company, notes, created_at, updated_at
    `);
    return linkFromRow(rows[0]);
  }

  async function existingLinkIds(): Promise<Set<string>> {
    const rows = await loadContacts(LINK_TYPE);
    return new Set(rows.map((r: any) => str(linkFromRow(r)?.linkId || r.name)).filter(Boolean));
  }

  route("post", "/api/working-pros/links", async (req, res) => {
    const body = req.body || {};
    const validation = validationOf(validateWpLink(body));
    if (!validation.ok) {
      return res.status(422).json({
        message: "Working Pros link is invalid",
        errors: validation.errors,
        missing: validation.missing,
        blockers: validation.blockers,
      });
    }
    const link = normalizeLink(body);
    if (!link.linkId) {
      return res.status(422).json({ message: "Working Pros link is invalid", errors: ["linkId is required"], missing: ["linkId"] });
    }
    if ((await existingLinkIds()).has(link.linkId)) {
      return res.status(409).json({ message: "Duplicate Working Pros link", linkId: link.linkId });
    }
    return res.status(201).json({ link: await insertLink(link) });
  });

  route("post", "/api/working-pros/links/import", async (req, res) => {
    const text = typeof req.body?.text === "string" ? req.body.text : "";
    if (!text.trim()) {
      return res.status(422).json({ message: "Link import text is required", errors: ["text is required"], missing: ["text"] });
    }
    const parsed: any = parseWpLinksImport(text);
    const candidates: any[] = Array.isArray(parsed) ? parsed : parsed?.links || parsed?.imported || [];
    const errors: string[] = Array.isArray(parsed?.errors) ? parsed.errors.map(String) : [];
    const seen = await existingLinkIds();
    let imported = 0;
    let skipped = 0;
    for (const candidate of candidates) {
      const validation = validationOf(validateWpLink(candidate));
      const link = normalizeLink(candidate);
      if (!validation.ok || !link.linkId) {
        skipped += 1;
        errors.push(...(validation.errors.length ? validation.errors : [`link missing linkId: ${JSON.stringify(candidate).slice(0, 120)}`]));
        continue;
      }
      if (seen.has(link.linkId)) {
        skipped += 1;
        continue;
      }
      await insertLink(link);
      seen.add(link.linkId);
      imported += 1;
    }
    return res.json({ imported, skipped, errors });
  });

  route("patch", "/api/working-pros/links/:id", async (req, res) => {
    const id = Number(req.params.id);
    const row = Number.isInteger(id) ? await loadContactRow(id, LINK_TYPE) : null;
    if (!row || !linkFromRow(row)) return res.status(404).json({ message: "Working Pros link not found" });
    const status = str(req.body?.status);
    if (!["live", "paused", "retired"].includes(status)) {
      return res.status(422).json({
        message: "Working Pros link status is invalid",
        errors: ["status must be one of: live, paused, retired"],
      });
    }
    const env = parseEnvelope(row.notes);
    const rows = await exec(sql`
      UPDATE contacts
      SET notes = ${envelope("link", { ...env, status })}, updated_at = NOW()
      WHERE id = ${id}
      RETURNING id, name, email, phone, type, company, notes, created_at, updated_at
    `);
    return res.json({ link: linkFromRow(rows[0]) });
  });

  // -- Affiliates + residuals -------------------------------------------------
  route("post", "/api/working-pros/affiliates", async (req, res) => {
    const affiliateCode = str(req.body?.affiliateCode);
    if (!affiliateCode) {
      return res.status(422).json({
        message: "Working Pros affiliate is missing required fields",
        errors: ["affiliateCode is required"],
        missing: ["affiliateCode"],
      });
    }
    if (await findAffiliateRow(affiliateCode)) {
      return res.status(409).json({ message: "Duplicate Working Pros affiliate", affiliateCode });
    }
    const row = await ensureAffiliate(affiliateCode, str(req.body?.name) || affiliateCode);
    return res.status(201).json({ affiliate: affiliateFromRow(row) });
  });

  async function loadAffiliateResidual(req: any, res: any) {
    const id = Number(req.params.id);
    const row = Number.isInteger(id) ? await loadContactRow(id, AFFILIATE_TYPE) : null;
    if (!row || !affiliateFromRow(row)) {
      res.status(404).json({ message: "Working Pros affiliate not found" });
      return null;
    }
    const env = parseEnvelope(row.notes);
    const residuals: any[] = Array.isArray(env.residuals) ? env.residuals : [];
    const residual = residuals.find((r: any) => String(r?.id) === String(req.params.residualId));
    if (!residual) {
      res.status(404).json({ message: "Working Pros residual not found" });
      return null;
    }
    return { row, env, residuals, residual };
  }

  async function saveResiduals(row: any, env: any, residuals: any[]) {
    const rows = await exec(sql`
      UPDATE contacts
      SET notes = ${envelope("affiliate", { ...env, residuals })}, updated_at = NOW()
      WHERE id = ${row.id}
      RETURNING id, name, email, phone, type, company, notes, created_at, updated_at
    `);
    return affiliateFromRow(rows[0]);
  }

  // Admin action recorded only — no money moves from here.
  route("post", "/api/working-pros/affiliates/:id/residuals/:residualId/pay", async (req, res) => {
    const found = await loadAffiliateResidual(req, res);
    if (!found) return;
    const { row, env, residuals, residual } = found;
    if (str(residual.status) === "paid") {
      return res.status(422).json({ message: "Residual is already paid", status: "paid" });
    }
    if (str(residual.status) === "clawed_back") {
      return res.status(422).json({ message: "Residual was clawed back and cannot be paid", status: "clawed_back" });
    }
    const status = residualStatusAt(residual, new Date().toISOString(), true);
    if (status !== "matured") {
      return res.status(422).json({ message: "Residual has not matured yet", status });
    }
    residual.status = "paid";
    residual.paidAt = new Date().toISOString();
    const affiliate = await saveResiduals(row, env, residuals);
    return res.json({ affiliate, residual });
  });

  route("post", "/api/working-pros/affiliates/:id/residuals/:residualId/clawback", async (req, res) => {
    const reason = str(req.body?.reason);
    if (!reason) {
      return res.status(422).json({ message: "Clawback reason is required", errors: ["reason is required"], missing: ["reason"] });
    }
    const found = await loadAffiliateResidual(req, res);
    if (!found) return;
    const { row, env, residuals, residual } = found;
    if (str(residual.status) === "clawed_back") {
      return res.status(422).json({ message: "Residual is already clawed back", status: "clawed_back" });
    }
    residual.status = "clawed_back";
    residual.clawbackReason = reason;
    residual.clawedBackAt = new Date().toISOString();
    const affiliate = await saveResiduals(row, env, residuals);
    return res.json({ affiliate, residual });
  });
}
