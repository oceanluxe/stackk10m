import { type Server } from "node:http";

import express, { type Express, type Request, Response, NextFunction } from "express";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import helmet from "helmet";
import { pool, databaseUrl } from "./db.js";
import { registerRoutes } from "./routes.js";
import { registerEsignRoutes } from "./routes/esign.js";
import { initSentry, Sentry } from "./sentry.js";
import crypto from "node:crypto";
import { httpRequestsTotal, httpErrorsTotal, metricsText } from "./metrics.js";
import { getSchemaReadiness, schemaFixInstructions } from "./schema-readiness.js";
import { getDatabaseUrlMissing, getSessionSecretMissing } from "./auth/config.js";
import { getRequestIdFromRes, sendAuthError } from "./auth/errors.js";
import { assertEnvSafe, formatEnvIssues, logEnvValidation, validateEnv } from "./env.js";

export function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
}

export const app = express();

log(`[Startup] Server initializing... (Commit: 90e785a)`);

// Ticket 03: validate environment at startup. Outside production this only logs;
// in production an unsafe/mixed configuration refuses to start.
const envValidation = validateEnv();
logEnvValidation(envValidation);
if (envValidation.appEnv === "production" && !envValidation.ok) {
  throw new Error(`Refusing to start with unsafe production configuration — ${formatEnvIssues(envValidation)}`);
}
assertEnvSafe(process.env);

initSentry();
// Sentry v8+ auto-instruments Express; request handler is no longer required

app.disable("x-powered-by");

if (!(globalThis as any).__stackk_process_handlers_installed) {
  (globalThis as any).__stackk_process_handlers_installed = true;
  process.on("unhandledRejection", (reason: any) => {
    console.error(JSON.stringify({ ts: new Date().toISOString(), event: "process", kind: "unhandledRejection", message: String(reason?.message || reason) }));
  });
  process.on("uncaughtException", (err: any) => {
    console.error(JSON.stringify({ ts: new Date().toISOString(), event: "process", kind: "uncaughtException", message: String(err?.message || err), code: err?.code ? String(err.code) : null }));
  });
}

app.use(helmet({
  contentSecurityPolicy: false, // Disabled for simplicity with Vite dev server scripts
}));

declare module 'http' {
  interface IncomingMessage {
    rawBody: unknown
  }
}

declare module 'express-session' {
  interface SessionData {
    userId?: number;
    email?: string;
    activeTeamId?: number;
  }
}

// Require SESSION_SECRET in production
if (process.env.NODE_ENV === 'production' && !process.env.SESSION_SECRET) {
  console.error('SESSION_SECRET environment variable is required in production');
}

const sessionSecret = process.env.SESSION_SECRET || 
  (process.env.NODE_ENV === 'development' ? 'luxe-rm-development-secret-DO-NOT-USE-IN-PRODUCTION' : '');

if (!sessionSecret) {
  console.error('SESSION_SECRET must be set');
}

if (process.env.NODE_ENV === 'production' && !process.env.EMPLOYEE_ACCESS_CODE) {
  console.error('EMPLOYEE_ACCESS_CODE environment variable is required in production');
}

// Use PostgreSQL-backed session store for production-ready persistence
const PgSession = connectPgSimple(session);

export function installErrorHandling(target: Express) {
  if (process.env.SENTRY_DSN) {
    Sentry.setupExpressErrorHandler(target);
  }
  target.use((err: any, req: Request, res: Response, _next: NextFunction) => {
    const rawMessage = String(err?.message || "Internal Server Error");
    const quotaExceeded = /exceeded the .*quota/i.test(rawMessage) || String(err?.code || "") === "XX000";
    const status = quotaExceeded ? 503 : err.status || err.statusCode || 500;
    const message = quotaExceeded ? "Database is over quota" : rawMessage;
    const requestId =
      (res.locals as any).requestId ||
      (req.headers["x-request-id"] as string) ||
      null;

    if (process.env.NODE_ENV === "production") {
      console.error(
        JSON.stringify({
          ts: new Date().toISOString(),
          event: "http_error",
          requestId,
          method: req.method,
          path: req.path,
          message: String(message),
          code: err?.code ? String(err.code) : null,
          status,
        }),
      );
    } else {
      console.error(err);
    }

    const clientMessage =
      process.env.NODE_ENV === "production" && status >= 500 && !quotaExceeded
        ? "Internal Server Error"
        : message;
    const payload: any = { message: clientMessage, requestId };
    if (quotaExceeded) payload.code = "DB_QUOTA_EXCEEDED";
    res.status(status).json(payload);
  });
}

app.set("trust proxy", 1);

const hasDatabaseUrl = Boolean(databaseUrl() && String(databaseUrl()).trim());

app.use(express.json({
  limit: "10mb",
  verify: (req, _res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: false }));

app.use((req, res, next) => {
  const requestId = (req.headers["x-request-id"] as string) || crypto.randomUUID();
  (res.locals as any).requestId = requestId;
  res.setHeader("x-request-id", requestId);
  next();
});

if (!sessionSecret) {
  app.use("/api", (_req, res) => {
    const missing = getSessionSecretMissing();
    return sendAuthError(res, 503, { code: "session_secret_missing", message: "Server authentication is not configured", missing: missing.length ? missing : undefined });
  });
  app.use((_req, _res, next) => {
    next(new Error("SESSION_SECRET is required"));
  });
} else if (process.env.NODE_ENV === "production" && !hasDatabaseUrl) {
  app.use("/api", (_req, res) => {
    const missing = getDatabaseUrlMissing();
    res.status(503).json({
      message: "Server database is not configured",
      kind: "db_unavailable",
      missing,
      code: "db_not_configured",
      requestId: getRequestIdFromRes(res),
      howToFix: schemaFixInstructions(),
    });
  });
  app.use((_req, _res, next) => {
    next(new Error("DATABASE_URL is required in production"));
  });
} else {
  app.use("/api", (req, res, next) => {
    if (req.path === "/auth" || req.path.startsWith("/auth/") || req.path.startsWith("/api/auth/")) return next();
    getSchemaReadiness()
      .then((r) => {
        if (r.ok) return next();
        const requestId = getRequestIdFromRes(res);
        const code = r.kind === "db_unavailable" ? "db_unavailable" : "schema_not_ready";
        res.status(503).json({
          message: r.message,
          kind: r.kind,
          missing: r.missing,
          code,
          requestId,
          howToFix: schemaFixInstructions(),
        });
      })
      .catch(next);
  });

  const store = hasDatabaseUrl
    ? new PgSession({
        pool: pool as any,
        tableName: "session",
        createTableIfMissing: false,
        disableTouch: true,
      })
    : undefined;

  app.use(
    "/api",
    session({
      store,
      secret: sessionSecret,
      resave: false,
      saveUninitialized: false,
      cookie: {
        domain:
          process.env.NODE_ENV === "production" && String(process.env.COOKIE_DOMAIN || "").trim()
            ? String(process.env.COOKIE_DOMAIN).trim()
            : undefined,
        secure: process.env.NODE_ENV === "production",
        httpOnly: true,
        maxAge: 1000 * 60 * 60 * 24 * 7,
        sameSite: "lax",
      },
    }),
  );

  if (process.env.DEBUG_ENDPOINTS === "1") {
    app.get("/api/debug/config", (_req: Request, res: Response) => {
      const cookieDomain =
        process.env.NODE_ENV === "production" && String(process.env.COOKIE_DOMAIN || "").trim()
          ? String(process.env.COOKIE_DOMAIN).trim()
          : null;
      res.json({
        hasSessionSecret: Boolean(sessionSecret && String(sessionSecret).trim()),
        hasDatabaseUrl,
        hasEmployeeAccessCode: Boolean(
          process.env.EMPLOYEE_ACCESS_CODE && String(process.env.EMPLOYEE_ACCESS_CODE).trim(),
        ),
        cookieDomain,
        env: process.env.NODE_ENV || "development",
      });
    });
    app.get("/api/debug/session", (req: Request, res: Response) => {
      const cookieHeader = String(req.headers.cookie || "");
      res.json({
        host: req.hostname,
        path: req.path,
        cookieHeaderPresent: Boolean(cookieHeader),
        sessionID: (req as any).sessionID || null,
        hasSession: Boolean((req as any).session),
        sessionKeys: (req as any).session ? Object.keys((req as any).session) : [],
      });
    });
  }
}

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  const requestId =
    (res.locals as any).requestId ||
    (req.headers["x-request-id"] as string) ||
    crypto.randomUUID();
  (res.locals as any).requestId = requestId;
  if (!res.getHeader("x-request-id")) res.setHeader("x-request-id", requestId);
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms id=${requestId}`;
      if (capturedJsonResponse) {
        logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`;
      }

      if (logLine.length > 80) {
        logLine = logLine.slice(0, 79) + "…";
      }

      log(logLine);
      httpRequestsTotal.labels(req.method, path, String(res.statusCode)).inc();
      if (res.statusCode >= 500) {
        httpErrorsTotal.labels(path, String(res.statusCode)).inc();
      }
    }
  });

  next();
});

import { startAutomationWorker } from "./cron/lead-automation.js";
import { startJobWorker } from "./jobs/worker.js";
import { startCampaignScheduler } from "./cron/campaign-scheduler.js";
import { startRvmPoller } from "./cron/rvm-poller.js";
import { startTaskReminders } from "./cron/task-reminders.js";
import { startSkipTraceWorker } from "./cron/skip-trace-worker.js";
import { startContractReminderWorker } from "./cron/contract-reminders.js";
import { startContractExpirySweeper } from "./cron/contract-expiry-sweeper.js";

export default async function runApp(
  setup: (app: Express, server: Server) => Promise<void>,
) {
  // Ensure required tables exist (call_logs)
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS call_logs (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL,
        direction VARCHAR(20) NOT NULL,
        number VARCHAR(20) NOT NULL,
        contact_id INTEGER,
        lead_id INTEGER,
        status VARCHAR(50) NOT NULL,
        disposition VARCHAR(50),
        note TEXT,
        started_at TIMESTAMP DEFAULT NOW(),
        ended_at TIMESTAMP,
        duration_ms INTEGER,
        error_code VARCHAR(50),
        error_message TEXT,
        metadata TEXT,
        call_control_id VARCHAR(255),
        ai_assistant_id VARCHAR(100),
        transcript TEXT,
        ai_qualified BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMP DEFAULT NOW()
      );
    `);
    log("[Startup] Verified call_logs table", "db");
  } catch (e) {
    console.error("Failed to ensure call_logs table:", e);
  }

  // Ensure property photo blobs table exists (DB-backed photo storage fallback)
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS property_photo_blobs (
        storage_key TEXT PRIMARY KEY,
        data BYTEA NOT NULL,
        mime_type TEXT,
        size_bytes BIGINT,
        sha256 TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    log("[Startup] Verified property_photo_blobs table", "db");
  } catch (e) {
    console.error("Failed to ensure property_photo_blobs table:", e);
  }

  // Ensure app_settings + crm_sms_messages exist (DB override layer + SMS threads)
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS app_settings (
        key text PRIMARY KEY,
        value text,
        updated_by integer,
        updated_at timestamptz NOT NULL DEFAULT now()
      );
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS crm_sms_messages (
        id serial PRIMARY KEY,
        user_id integer,
        lead_id integer,
        buyer_id integer,
        direction varchar(10) NOT NULL DEFAULT 'outbound',
        from_number varchar(20),
        to_number varchar(20),
        body text,
        status varchar(30) NOT NULL DEFAULT 'queued',
        provider_message_id varchar(128),
        metadata text,
        created_at timestamptz NOT NULL DEFAULT now()
      );
    `);
    // Buyer SMS columns (migration 0069) — idempotent for DBs created before it.
    await pool.query(`ALTER TABLE crm_sms_messages ADD COLUMN IF NOT EXISTS buyer_id integer;`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_crm_sms_messages_buyer ON crm_sms_messages (buyer_id, created_at);`);
    await pool.query(`ALTER TABLE buyers ADD COLUMN IF NOT EXISTS do_not_call boolean NOT NULL DEFAULT false;`);
    await pool.query(`ALTER TABLE buyers ADD COLUMN IF NOT EXISTS dnc_updated_at timestamptz;`);
    // Buyer pipeline + calling (migration 0074) — idempotent fallback.
    await pool.query(`
      ALTER TABLE buyers
        ADD COLUMN IF NOT EXISTS buyer_status varchar(32) NOT NULL DEFAULT 'new',
        ADD COLUMN IF NOT EXISTS owner_user_id integer,
        ADD COLUMN IF NOT EXISTS next_action text,
        ADD COLUMN IF NOT EXISTS next_action_at timestamptz,
        ADD COLUMN IF NOT EXISTS last_call_disposition varchar(50),
        ADD COLUMN IF NOT EXISTS interest_level varchar(20),
        ADD COLUMN IF NOT EXISTS call_consent boolean,
        ADD COLUMN IF NOT EXISTS sms_consent boolean,
        ADD COLUMN IF NOT EXISTS email_consent boolean,
        ADD COLUMN IF NOT EXISTS consent_source varchar(120),
        ADD COLUMN IF NOT EXISTS consent_at timestamptz;
    `);
    await pool.query(`UPDATE buyers SET buyer_status = 'do_not_contact' WHERE do_not_call IS TRUE;`);
    await pool.query(`UPDATE buyers SET buyer_status = 'qualified' WHERE buyer_status = 'new' AND proof_of_funds IS TRUE;`);
    await pool.query(`UPDATE buyers SET buyer_status = 'contacted' WHERE buyer_status = 'new' AND last_contact_date IS NOT NULL;`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_buyers_buyer_status ON buyers (buyer_status);`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_buyers_owner ON buyers (owner_user_id);`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_buyers_next_action ON buyers (next_action_at);`);
    await pool.query(`ALTER TABLE crm_call_sessions ADD COLUMN IF NOT EXISTS buyer_id integer;`);
    await pool.query(`ALTER TABLE crm_call_sessions ADD COLUMN IF NOT EXISTS session_source varchar(24) NOT NULL DEFAULT 'crm_dialer';`);
    await pool.query(`ALTER TABLE crm_call_sessions ADD COLUMN IF NOT EXISTS session_provider varchar(24);`);
    await pool.query(`ALTER TABLE crm_call_sessions ADD COLUMN IF NOT EXISTS occurred_at timestamptz;`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_crm_call_sessions_buyer ON crm_call_sessions (buyer_id, created_at);`);
    // Two-legged call sessions (migration 0056 fallback)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS crm_call_sessions (
        id serial PRIMARY KEY,
        lead_id integer, contact_id integer, campaign_id integer,
        initiating_user_id integer, assigned_agent_user_id integer,
        mode varchar(24) NOT NULL,
        status varchar(32) NOT NULL DEFAULT 'queued',
        agent_phone_e164 varchar(20), lead_phone_e164 varchar(20),
        agent_leg_call_control_id varchar(255), lead_leg_call_control_id varchar(255),
        ai_leg_call_control_id varchar(255), bridge_request_id varchar(128),
        provider_connection_id varchar(100), provider_name varchar(20) NOT NULL DEFAULT 'telnyx',
        started_at timestamptz, agent_answered_at timestamptz, lead_answered_at timestamptz,
        bridged_at timestamptz, ended_at timestamptz, duration_seconds integer,
        final_disposition varchar(50), provider_hangup_cause varchar(100),
        ai_summary text, ai_qualification_score integer, ai_confidence numeric,
        idempotency_key varchar(128),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS crm_call_session_events (
        id serial PRIMARY KEY,
        session_id integer NOT NULL, event_type varchar(64) NOT NULL,
        from_status varchar(32), to_status varchar(32),
        metadata text, provider_event_id varchar(128), actor_user_id integer,
        created_at timestamptz NOT NULL DEFAULT now()
      );
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS crm_agent_phone_settings (
        id serial PRIMARY KEY,
        user_id integer NOT NULL UNIQUE, phone_e164 varchar(20) NOT NULL,
        default_call_mode varchar(24) NOT NULL DEFAULT 'human_first',
        verified boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
    `);
    // Ticket 8: per-user caller ID + recording (idempotent for older DBs).
    await pool.query(`ALTER TABLE crm_agent_phone_settings ADD COLUMN IF NOT EXISTS caller_id_e164 varchar(20);`);
    await pool.query(`ALTER TABLE crm_agent_phone_settings ADD COLUMN IF NOT EXISTS recording_enabled boolean NOT NULL DEFAULT true;`);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS crm_call_dispositions (
        id serial PRIMARY KEY,
        session_id integer NOT NULL UNIQUE, disposition varchar(50) NOT NULL,
        confidence varchar(20), source varchar(20) NOT NULL DEFAULT 'agent',
        note text, review_task_id integer, actor_user_id integer,
        created_at timestamptz NOT NULL DEFAULT now()
      );
    `);
    // 0082: per-user dialer widget layouts (idempotent for older DBs).
    await pool.query(`
      CREATE TABLE IF NOT EXISTS user_widget_layouts (
        user_id integer NOT NULL,
        page varchar(64) NOT NULL,
        layout jsonb NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, page)
      );
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS crm_ai_call_qualifications (
        id serial PRIMARY KEY,
        session_id integer NOT NULL,
        intent varchar(100), location text, property_type varchar(100),
        budget varchar(100), timeline varchar(100), financing_status varchar(100),
        motivation varchar(100), preferred_contact varchar(50),
        request_human boolean NOT NULL DEFAULT false,
        do_not_call boolean NOT NULL DEFAULT false,
        confidence numeric, raw text,
        created_at timestamptz NOT NULL DEFAULT now()
      );
    `);
        await pool.query(`
      CREATE TABLE IF NOT EXISTS media_assets (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        team_id integer NOT NULL,
        uploaded_by_user_id integer NOT NULL,
        storage_mode text NOT NULL DEFAULT 'db',
        storage_key text,
        s3_key text,
        original_filename text NOT NULL,
        normalized_filename text,
        mime_type text NOT NULL,
        file_size_bytes bigint NOT NULL,
        sha256 text,
        width integer,
        height integer,
        duration_seconds integer,
        thumbnail_storage_key text,
        poster_storage_key text,
        processing_status text NOT NULL DEFAULT 'uploaded',
        virus_scan_status text NOT NULL DEFAULT 'not_scanned',
        delivery_mode text,
        created_at timestamptz NOT NULL DEFAULT now(),
        deleted_at timestamptz
      );
      CREATE TABLE IF NOT EXISTS media_blobs (
        media_id bigint PRIMARY KEY REFERENCES media_assets(id) ON DELETE CASCADE,
        data bytea NOT NULL,
        thumbnail_data bytea,
        poster_data bytea,
        mime_type text,
        size_bytes bigint,
        sha256 text,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS media_attachments (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        media_asset_id bigint NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
        entity_type text NOT NULL,
        entity_id bigint NOT NULL,
        attachment_role text DEFAULT 'attachment',
        sort_order integer DEFAULT 0,
        created_by_user_id integer,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      ALTER TABLE vault_document_blobs ADD COLUMN IF NOT EXISTS storage_mode text;
      ALTER TABLE vault_document_blobs ADD COLUMN IF NOT EXISTS replication_status text;
    `);
await pool.query(`
      CREATE TABLE IF NOT EXISTS vault_document_blobs (
        storage_key text PRIMARY KEY,
        data bytea NOT NULL,
        mime_type text,
        size_bytes bigint,
        sha256 text,
        created_at timestamptz NOT NULL DEFAULT now()
      );
    `);
    log("[Startup] Verified call-session tables (0056 fallback)", "db");
    log("[Startup] Verified app_settings + crm_sms_messages tables", "db");
  } catch (e) {
    console.error("Failed to ensure telecom support tables:", e);
  }

  const server = await registerRoutes(app, { mode: "server" });
  if (!server) throw new Error("registerRoutes returned null in server mode");

  // Investor portal (Phase 2): mounted on its own module so server/routes.ts
  // stays untouched. Fully gated by INVESTOR_PORTAL_ENABLED (default off).
  try {
    const { registerInvestorRoutes } = await import("./investor/router.js");
    await registerInvestorRoutes(app);
    log("[Startup] Investor portal routes mounted (flag-gated)", "investor");
  } catch (e) {
    console.error("Failed to mount investor portal routes:", e);
  }
  // Idempotent DDL fallback for migration 0080 (mirrors the pattern above).
  try {
    await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS investor_status varchar(20) NOT NULL DEFAULT 'pending';`);
    await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS investor_rejected_reason text;`);
    await pool.query(`ALTER TABLE buyers ADD COLUMN IF NOT EXISTS user_id integer;`);
    await pool.query(`
      ALTER TABLE buyer_profiles
        ADD COLUMN IF NOT EXISTS property_types text[],
        ADD COLUMN IF NOT EXISTS price_min numeric(12, 2),
        ADD COLUMN IF NOT EXISTS price_max numeric(12, 2),
        ADD COLUMN IF NOT EXISTS min_beds integer,
        ADD COLUMN IF NOT EXISTS max_beds integer,
        ADD COLUMN IF NOT EXISTS notify_prefs jsonb NOT NULL DEFAULT '{"mode":"digest"}'::jsonb;
    `);
    await pool.query(`ALTER TABLE properties ADD COLUMN IF NOT EXISTS investor_visibility varchar(24) NOT NULL DEFAULT 'off_market';`);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS investor_deal_interactions (
        id serial PRIMARY KEY,
        investor_user_id integer NOT NULL,
        property_id integer NOT NULL,
        action varchar(16) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_investor_deal_interaction UNIQUE (investor_user_id, property_id),
        CONSTRAINT chk_investor_deal_action CHECK (action IN ('interested', 'pass'))
      );
      CREATE TABLE IF NOT EXISTS investor_offers (
        id serial PRIMARY KEY,
        investor_user_id integer NOT NULL,
        buyer_id integer,
        property_id integer NOT NULL,
        offer_amount numeric(12, 2) NOT NULL,
        earnest_money numeric(12, 2),
        closing_timeline_days integer,
        contingencies text[],
        special_terms text,
        status varchar(32) NOT NULL DEFAULT 'submitted',
        loi_id integer,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT chk_investor_offer_status CHECK (
          status IN ('submitted', 'under_review', 'accepted', 'countered', 'dead'))
      );
      CREATE TABLE IF NOT EXISTS investor_pof_documents (
        id serial PRIMARY KEY,
        investor_user_id integer NOT NULL,
        original_filename text NOT NULL,
        mime_type text NOT NULL,
        size_bytes bigint NOT NULL,
        sha256 text,
        data bytea NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
    `);
    log("[Startup] Verified investor portal tables (0080 fallback)", "investor");
  } catch (e) {
    console.error("Failed to ensure investor portal tables:", e);
  }
  // Self-built e-sign module (v2): mounted from its own router module so
  // server/routes.ts stays untouched. See server/routes/esign.ts.
  registerEsignRoutes(app);
  // DISPO-PHASE1-START (feat/dispo-phase1): Disposition workspace routes.
  // Mounted outside registerRoutes (server/routes.ts) to avoid conflicts
  // with the unmerged freebuff/batch0-p0 branch (PR #25). After PR #25
  // merges, move this mount inside registerRoutes().
  const { registerDispositionRoutes } = await import("./routes/dispo.js");
  registerDispositionRoutes(app);
  // DISPO-PHASE1-END
  // TICKET-14 (feat/ticket-14-followup-sequences): Follow-up sequence routes.
  // Mounted outside registerRoutes (server/routes.ts) to avoid conflicts
  // with parallel ticket work. See server/routes/sequences.ts.
  const { registerSequenceRoutes } = await import("./routes/sequences.js");
  registerSequenceRoutes(app);
  // TICKET-14-END
  // SIGNALS-PHASE1 (municipal distress-signal ingestion): parcel timeline API.
  // Mounted outside registerRoutes to avoid conflicts with parallel work.
  const { registerSignalRoutes } = await import("./routes/signals.js");
  registerSignalRoutes(app);
  // SIGNALS-PHASE1-END
  // AUTOMATION-PHASE2 (n8n bridge): inbound v1 API + outbound webhooks.
  const { registerAutomationRoutes } = await import("./routes/automation.js");
  registerAutomationRoutes(app);
  // AUTOMATION-PHASE2-END

  const isServerless = Boolean(process.env.VERCEL) || Boolean(process.env.VERCEL_ENV);

  // Start background automation worker
  const enableAutomationWorker =
    typeof process.env.ENABLE_AUTOMATION_WORKER === "string"
      ? process.env.ENABLE_AUTOMATION_WORKER.toLowerCase() === "true"
      : !isServerless && process.env.NODE_ENV !== "test" && hasDatabaseUrl;
  if (enableAutomationWorker) {
    startAutomationWorker(60000); // Run every minute
    startSkipTraceWorker(15000);
    // TICKET-09: durable background job queue worker (follow-ups, sequences, imports).
    if (process.env.JOB_WORKER_ENABLED !== "false" && process.env.JOB_WORKER_ENABLED !== "0") {
      startJobWorker(10000);
    }
  }

  const enableCampaignScheduler = String(process.env.FEATURE_CAMPAIGNS || "").trim().toLowerCase() === "true";
  if (enableCampaignScheduler && hasDatabaseUrl) {
    startCampaignScheduler(60000);
  }

  const enableRvmWorker = String(process.env.FEATURE_RVM || "").trim().toLowerCase() === "true";
  if (enableRvmWorker && hasDatabaseUrl) {
    startRvmPoller(60000);
  }

  const taskRemindersEnv = String(process.env.TASK_REMINDERS_ENABLED || "").trim().toLowerCase();
  const enableTaskReminders =
    !isServerless &&
    process.env.NODE_ENV !== "test" &&
    taskRemindersEnv !== "0" &&
    taskRemindersEnv !== "false" &&
    taskRemindersEnv !== "no" &&
    taskRemindersEnv !== "off";
  if (enableTaskReminders && hasDatabaseUrl) {
    startTaskReminders(60000);
  }

  const enableContractReminders = !isServerless && process.env.NODE_ENV !== "test";
  if (enableContractReminders && hasDatabaseUrl) {
    startContractReminderWorker(3600000);
  }

  // Contract expiry automation: auto-flag lapsed offers + N-day warnings (dashboard Needs Attention).
  const enableContractExpirySweeper = !isServerless && process.env.NODE_ENV !== "test";
  if (enableContractExpirySweeper && hasDatabaseUrl) {
    startContractExpirySweeper(Number(process.env.EXPIRY_SWEEP_INTERVAL_MS || "600000"));
  }

  app.get("/api/metrics", async (req, res) => {
    if (!(req as any).session?.userId) return res.status(401).json({ message: "Unauthorized" });
    const text = await metricsText();
    res.setHeader("Content-Type", "text/plain");
    res.send(text);
  });

  installErrorHandling(app);

  // importantly run the final setup after setting up all the other routes so
  // the catch-all route doesn't interfere with the other routes
  await setup(app, server);

  // ALWAYS serve the app on the port specified in the environment variable PORT
  // Other ports are firewalled. Default to 3000 if not specified.
  // this serves both the API and the client.
  // It is the only port that is not firewalled.
  const port = parseInt(process.env.PORT || '3000', 10);
  server.listen({
    port,
    host: "0.0.0.0",
  }, () => {
    log(`serving on port ${port}`);
  });
}
