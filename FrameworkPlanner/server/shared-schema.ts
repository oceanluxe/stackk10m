
import { sql } from "drizzle-orm";
import { pgTable, serial, text, varchar, integer, decimal, timestamp, boolean, date, jsonb, numeric, doublePrecision, bigint } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// LEADS TABLE
export const leads = pgTable("leads", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  address: varchar("address", { length: 255 }).notNull(),
  city: varchar("city", { length: 100 }).notNull(),
  state: varchar("state", { length: 2 }).notNull(),
  zipCode: varchar("zip_code", { length: 10 }).notNull(),
  ownerName: varchar("owner_name", { length: 255 }).notNull(),
  ownerPhone: varchar("owner_phone", { length: 20 }),
  ownerEmail: varchar("owner_email", { length: 255 }),
  estimatedValue: decimal("estimated_value", { precision: 12, scale: 2 }),
  ownerMailingAddress: varchar("owner_mailing_address", { length: 255 }),
  ownerMailingCity: varchar("owner_mailing_city", { length: 100 }),
  ownerMailingState: varchar("owner_mailing_state", { length: 2 }),
  ownerMailingZip: varchar("owner_mailing_zip", { length: 10 }),
  lastSaleDate: date("last_sale_date"),
  lastSalePrice: decimal("last_sale_price", { precision: 12, scale: 2 }),
  ownerType: varchar("owner_type", { length: 50 }),
  enrichmentProvenance: jsonb("enrichment_provenance"),
  // Intake workspace: manual deal math recorded before a property exists.
  arvEstimate: decimal("arv_estimate", { precision: 12, scale: 2 }),
  repairEstimate: decimal("repair_estimate", { precision: 12, scale: 2 }),
  relasScore: integer("relas_score"),
  relasConfidence: decimal("relas_confidence", { precision: 4, scale: 2 }),
  relasReasons: jsonb("relas_reasons"),
  relasScoredAt: timestamp("relas_scored_at"),
  programSlug: varchar("program_slug", { length: 60 }).notNull().default("wholesaling"),
  customFields: jsonb("custom_fields").notNull().default(sql`'{}'::jsonb`),
  motivation: varchar("motivation", { length: 50 }),
  status: varchar("status", { length: 50 }).default("new"),
  notes: text("notes"),
  source: varchar("source", { length: 100 }),
  assignedTo: integer("assigned_to"),
  archivedAt: timestamp("archived_at"),
  statusChangedAt: timestamp("status_changed_at"),
  leadType: varchar("lead_type", { length: 50 }),
  county: varchar("county", { length: 100 }),
  ownerOccupied: boolean("owner_occupied"),
  doNotCall: boolean("do_not_call").notNull().default(false),
  doNotText: boolean("do_not_text").notNull().default(false),
  doNotEmail: boolean("do_not_email").notNull().default(false),
  // Campaign consent (positive opt-in). The campaign scheduler requires
  // smsConsent/emailConsent = true before any send; NULL = not opted in.
  smsConsent: boolean("sms_consent"),
  emailConsent: boolean("email_consent"),
  lastTouchAt: timestamp("last_touch_at"),
  nextTouchAt: timestamp("next_touch_at"),
  nextFollowUpAt: timestamp("next_follow_up_at"),
  tags: text("tags").array(),
  dedupeKey: varchar("dedupe_key", { length: 400 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
  // Speed-to-lead (0098): first outreach tracking
  firstOutreachAt: timestamp("first_outreach_at", { withTimezone: true }),
  firstOutreachBy: integer("first_outreach_by"),
});

export const insertLeadSchema = createInsertSchema(leads).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type Lead = typeof leads.$inferSelect;
export type InsertLead = Omit<typeof leads.$inferInsert, "id" | "createdAt" | "updatedAt">;

export const leadNotes = pgTable("lead_notes", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  leadId: integer("lead_id").notNull(),
  createdBy: integer("created_by"),
  body: text("body").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertLeadNoteSchema = createInsertSchema(leadNotes).omit({ id: true, createdAt: true } as any);
export type LeadNote = typeof leadNotes.$inferSelect;
export type InsertLeadNote = Omit<typeof leadNotes.$inferInsert, "id" | "createdAt">;

export const savedViews = pgTable("saved_views", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  entityType: varchar("entity_type", { length: 32 }).notNull(),
  name: varchar("name", { length: 120 }).notNull(),
  ownerUserId: integer("owner_user_id").notNull(),
  teamId: integer("team_id"),
  visibility: varchar("visibility", { length: 20 }).notNull().default("private"),
  shareToken: varchar("share_token", { length: 64 }),
  configJson: jsonb("config_json").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertSavedViewSchema = createInsertSchema(savedViews).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type SavedView = typeof savedViews.$inferSelect;
export type InsertSavedView = Omit<typeof savedViews.$inferInsert, "id" | "createdAt" | "updatedAt">;

export const leadBulkActionJobs = pgTable("lead_bulk_action_jobs", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  createdBy: integer("created_by").notNull(),
  status: varchar("status", { length: 32 }).notNull().default("queued"),
  action: varchar("action", { length: 50 }).notNull(),
  selectionScope: varchar("selection_scope", { length: 32 }).notNull(),
  leadIds: jsonb("lead_ids"),
  filterJson: jsonb("filter_json"),
  totalTargets: integer("total_targets").default(0),
  processed: integer("processed").default(0),
  succeeded: integer("succeeded").default(0),
  failed: integer("failed").default(0),
  resultJson: jsonb("result_json"),
  startedAt: timestamp("started_at"),
  finishedAt: timestamp("finished_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertLeadBulkActionJobSchema = createInsertSchema(leadBulkActionJobs).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type LeadBulkActionJob = typeof leadBulkActionJobs.$inferSelect;
export type InsertLeadBulkActionJob = Omit<typeof leadBulkActionJobs.$inferInsert, "id" | "createdAt" | "updatedAt">;

export const aiActionLogs = pgTable("ai_action_logs", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  createdBy: integer("created_by").notNull(),
  entityType: varchar("entity_type", { length: 32 }).notNull(),
  transcript: text("transcript").notNull(),
  parsedJson: jsonb("parsed_json").notNull(),
  selectionJson: jsonb("selection_json").notNull(),
  appliedJson: jsonb("applied_json"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertAiActionLogSchema = createInsertSchema(aiActionLogs).omit({ id: true, createdAt: true } as any);
export type AiActionLog = typeof aiActionLogs.$inferSelect;
export type InsertAiActionLog = Omit<typeof aiActionLogs.$inferInsert, "id" | "createdAt">;

export const aiActionUndo = pgTable("ai_action_undo", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  aiActionLogId: integer("ai_action_log_id").notNull(),
  undoJson: jsonb("undo_json").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  undoneAt: timestamp("undone_at"),
});

export const insertAiActionUndoSchema = createInsertSchema(aiActionUndo).omit({ id: true } as any);
export type AiActionUndo = typeof aiActionUndo.$inferSelect;
export type InsertAiActionUndo = Omit<typeof aiActionUndo.$inferInsert, "id">;

export const appAuditRuns = pgTable("app_audit_runs", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  createdBy: integer("created_by").notNull(),
  scopeJson: jsonb("scope_json").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertAppAuditRunSchema = createInsertSchema(appAuditRuns).omit({ id: true, createdAt: true } as any);
export type AppAuditRun = typeof appAuditRuns.$inferSelect;
export type InsertAppAuditRun = Omit<typeof appAuditRuns.$inferInsert, "id" | "createdAt">;

export const appAuditFindings = pgTable("app_audit_findings", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  runId: integer("run_id").notNull(),
  severity: varchar("severity", { length: 20 }).notNull(),
  area: varchar("area", { length: 80 }).notNull(),
  title: varchar("title", { length: 160 }).notNull(),
  description: text("description").notNull(),
  recommendation: text("recommendation"),
  technicalNotes: text("technical_notes"),
  affectedPages: jsonb("affected_pages").notNull().default(sql`'[]'::jsonb`),
  fixPlan: text("fix_plan"),
  ownerUserId: integer("owner_user_id"),
  prdSection: text("prd_section"),
  status: varchar("status", { length: 20 }).notNull().default("open"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertAppAuditFindingSchema = createInsertSchema(appAuditFindings).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type AppAuditFinding = typeof appAuditFindings.$inferSelect;
export type InsertAppAuditFinding = Omit<typeof appAuditFindings.$inferInsert, "id" | "createdAt" | "updatedAt">;

// PROPERTIES TABLE
export const properties = pgTable("properties", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  address: varchar("address", { length: 255 }).notNull(),
  city: varchar("city", { length: 100 }).notNull(),
  state: varchar("state", { length: 2 }).notNull(),
  zipCode: varchar("zip_code", { length: 10 }).notNull(),
  beds: integer("beds"),
  baths: decimal("baths", { precision: 4, scale: 1 }),
  sqft: integer("sqft"),
  price: decimal("price", { precision: 12, scale: 2 }),
  status: varchar("status", { length: 50 }).default("active"),
  apn: varchar("apn", { length: 100 }),
  yearBuilt: integer("year_built"),
  propertyType: varchar("property_type", { length: 50 }),
  condition: varchar("condition", { length: 50 }),
  latitude: decimal("latitude", { precision: 9, scale: 6 }),
  longitude: decimal("longitude", { precision: 9, scale: 6 }),
  soldPrice: decimal("sold_price", { precision: 12, scale: 2 }),
  soldDate: date("sold_date"),
  rentPerMonth: decimal("rent_per_month", { precision: 12, scale: 2 }),
  rentedDate: date("rented_date"),
  lotSize: varchar("lot_size", { length: 50 }),
  occupancy: varchar("occupancy", { length: 50 }),
  images: text("images").array(),
  arv: decimal("arv", { precision: 12, scale: 2 }),
  repairCost: decimal("repair_cost", { precision: 12, scale: 2 }),
  // Multi-unit / commercial deal support
  unitCount: integer("unit_count"),
  noi: decimal("noi", { precision: 12, scale: 2 }),
  capRate: decimal("cap_rate", { precision: 6, scale: 2 }),
  zoning: varchar("zoning", { length: 50 }),
  parkingSpaces: integer("parking_spaces"),
  tenancy: varchar("tenancy", { length: 50 }),
  assignedTo: integer("assigned_to"),
  sourceLeadId: integer("source_lead_id"),
  leadSource: varchar("lead_source", { length: 100 }),
  leadSourceDetail: varchar("lead_source_detail", { length: 255 }),
  notes: text("notes"),
  dedupeKey: varchar("dedupe_key", { length: 400 }),
  opportunityType: varchar("opportunity_type", { length: 50 }).default("acquisition"),
  stage: varchar("stage", { length: 50 }).default("lead"),
  opportunityStatus: varchar("opportunity_status", { length: 50 }).default("active"),
  internalSummary: text("internal_summary"),
  askingPrice: decimal("asking_price", { precision: 12, scale: 2 }),
  targetDispositionPrice: decimal("target_disposition_price", { precision: 12, scale: 2 }),
  earnestMoney: decimal("earnest_money", { precision: 12, scale: 2 }),
  closingDate: timestamp("closing_date"),
  inspectionDeadline: timestamp("inspection_deadline"),
  nextActionAt: timestamp("next_action_at"),
  lastActivityAt: timestamp("last_activity_at"),
  stageChangedAt: timestamp("stage_changed_at"),
  ownerName: varchar("owner_name", { length: 255 }),
  ownerMailingAddress: varchar("owner_mailing_address", { length: 255 }),
  ownerMailingCity: varchar("owner_mailing_city", { length: 100 }),
  ownerMailingState: varchar("owner_mailing_state", { length: 2 }),
  ownerMailingZip: varchar("owner_mailing_zip", { length: 10 }),
  lastSaleDate: date("last_sale_date"),
  lastSalePrice: decimal("last_sale_price", { precision: 12, scale: 2 }),
  ownerType: varchar("owner_type", { length: 50 }),
  enrichmentProvenance: jsonb("enrichment_provenance"),
  assignmentFee: decimal("assignment_fee", { precision: 12, scale: 2 }),
  mao: decimal("mao", { precision: 12, scale: 2 }),
  offerPrice: decimal("offer_price", { precision: 12, scale: 2 }),
  relasScore: integer("relas_score"),
  relasConfidence: decimal("relas_confidence", { precision: 4, scale: 2 }),
  relasReasons: jsonb("relas_reasons"),
  relasScoredAt: timestamp("relas_scored_at"),
  programSlug: varchar("program_slug", { length: 60 }).notNull().default("wholesaling"),
  customFields: jsonb("custom_fields").notNull().default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const crmImportJobs = pgTable("crm_import_jobs", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  entityType: varchar("entity_type", { length: 32 }).notNull(),
  createdBy: integer("created_by").notNull(),
  status: varchar("status", { length: 32 }).default("queued"),
  originalFilename: varchar("original_filename", { length: 255 }),
  fileMimeType: varchar("file_mime_type", { length: 100 }),
  fileBase64: text("file_base64").notNull(),
  mapping: text("mapping").notNull(),
  options: text("options").notNull(),
  totalRows: integer("total_rows"),
  processedRows: integer("processed_rows").default(0),
  createdCount: integer("created_count").default(0),
  updatedCount: integer("updated_count").default(0),
  skippedCount: integer("skipped_count").default(0),
  errorCount: integer("error_count").default(0),
  startedAt: timestamp("started_at"),
  finishedAt: timestamp("finished_at"),
  source: varchar("source", { length: 64 }).default("manual_upload"),
  approvalStatus: varchar("approval_status", { length: 32 }).default("pending"),
  approvedBy: integer("approved_by"),
  approvedAt: timestamp("approved_at"),
  rejectionReason: text("rejection_reason"),
  importSignature: varchar("import_signature", { length: 64 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertCrmImportJobSchema = createInsertSchema(crmImportJobs).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type CrmImportJob = typeof crmImportJobs.$inferSelect;
export type InsertCrmImportJob = Omit<typeof crmImportJobs.$inferInsert, "id" | "createdAt" | "updatedAt">;

export const crmImportJobErrors = pgTable("crm_import_job_errors", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  jobId: integer("job_id").notNull(),
  rowNumber: integer("row_number").notNull(),
  errors: text("errors").notNull(),
  rawRow: text("raw_row"),
  createdAt: timestamp("created_at").defaultNow(),
});

// Ticket 02 — reversible quarantine of production test data (nothing is deleted).
export const quarantinedRecords = pgTable("quarantined_records", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  entityType: varchar("entity_type", { length: 32 }).notNull(),
  entityId: integer("entity_id").notNull(),
  matchReason: text("match_reason").notNull(),
  matchedPattern: varchar("matched_pattern", { length: 64 }),
  matchedField: varchar("matched_field", { length: 32 }),
  status: varchar("status", { length: 16 }).notNull().default("quarantined"),
  flaggedBy: integer("flagged_by"),
  flaggedAt: timestamp("flagged_at").defaultNow(),
  restoredBy: integer("restored_by"),
  restoredAt: timestamp("restored_at"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export type QuarantinedRecord = typeof quarantinedRecords.$inferSelect;

export const insertCrmImportJobErrorSchema = createInsertSchema(crmImportJobErrors).omit({ id: true, createdAt: true } as any);
export type CrmImportJobError = typeof crmImportJobErrors.$inferSelect;
export type InsertCrmImportJobError = Omit<typeof crmImportJobErrors.$inferInsert, "id" | "createdAt">;

export const crmExportFiles = pgTable("crm_export_files", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  entityType: varchar("entity_type", { length: 32 }).notNull(),
  createdBy: integer("created_by").notNull(),
  status: varchar("status", { length: 32 }).default("queued"),
  format: varchar("format", { length: 16 }).notNull(),
  filename: varchar("filename", { length: 255 }),
  mimeType: varchar("mime_type", { length: 100 }),
  contentBase64: text("content_base64"),
  tokenHash: varchar("token_hash", { length: 64 }),
  expiresAt: timestamp("expires_at"),
  filters: text("filters").notNull(),
  columns: text("columns").notNull(),
  startedAt: timestamp("started_at"),
  finishedAt: timestamp("finished_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertCrmExportFileSchema = createInsertSchema(crmExportFiles).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type CrmExportFile = typeof crmExportFiles.$inferSelect;
export type InsertCrmExportFile = Omit<typeof crmExportFiles.$inferInsert, "id" | "createdAt" | "updatedAt">;

// drizzle-zod maps pg `numeric` columns to z.string() (the driver returns
// numerics as strings), but our API clients send numbers for these fields
// (e.g. parseFloat("1.5") for a half bath). Accept either and normalize to a
// decimal string so drizzle's numeric mapper gets the shape it expects.
const decimalFromStringOrNumber = z
  .union([z.number(), z.string()])
  .transform((v) => {
    if (typeof v === "number") return String(v);
    const s = v.trim();
    return s === "" ? null : s;
  })
  .refine((v) => v === null || Number.isFinite(Number(v)), { message: "Must be a number" });

export const insertPropertySchema = createInsertSchema(properties, {
  baths: () => decimalFromStringOrNumber,
})
  .omit({ id: true, createdAt: true, updatedAt: true } as any);
export type Property = typeof properties.$inferSelect;
export type InsertProperty = z.infer<typeof insertPropertySchema>;

// PROPERTY UNITS TABLE — per-unit roster for multi-unit / commercial deals
// (apartments, duplexes, mobile home parks, mixed-use suites). Roll-ups (total
// doors, gross rent) are computed from these rows on the opportunity detail page.
export const propertyUnits = pgTable("property_units", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  opportunityId: integer("opportunity_id").notNull(),
  unitLabel: varchar("unit_label", { length: 50 }).notNull(),
  beds: integer("beds"),
  baths: decimal("baths", { precision: 4, scale: 1 }),
  sqft: integer("sqft"),
  rent: decimal("rent", { precision: 10, scale: 2 }),
  unitStatus: varchar("unit_status", { length: 50 }).default("vacant").notNull(),
  leaseStart: date("lease_start"),
  leaseEnd: date("lease_end"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertPropertyUnitSchema = createInsertSchema(propertyUnits, {
  baths: () => decimalFromStringOrNumber,
  rent: () => decimalFromStringOrNumber,
}).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type PropertyUnit = typeof propertyUnits.$inferSelect;
export type InsertPropertyUnit = z.infer<typeof insertPropertyUnitSchema>;

export const skipTraceResults = pgTable("skip_trace_results", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  jobId: integer("job_id"),
  leadId: integer("lead_id"),
  propertyId: integer("property_id"),
  providerName: varchar("provider_name", { length: 100 }).notNull(),
  status: varchar("status", { length: 20 }).notNull().default("pending"),
  phonesJson: text("phones_json").notNull().default("[]"),
  emailsJson: text("emails_json").notNull().default("[]"),
  costCents: integer("cost_cents"),
  requestedAt: timestamp("requested_at").notNull().defaultNow(),
  completedAt: timestamp("completed_at"),
  cacheKey: varchar("cache_key", { length: 400 }).notNull(),
  rawResponseJson: text("raw_response_json"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertSkipTraceResultSchema = createInsertSchema(skipTraceResults).omit({ id: true, createdAt: true } as any);
export type SkipTraceResult = typeof skipTraceResults.$inferSelect;
export type InsertSkipTraceResult = z.infer<typeof insertSkipTraceResultSchema>;

export const skipTraceJobs = pgTable("skip_trace_jobs", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  entityType: varchar("entity_type", { length: 20 }).notNull(),
  entityId: integer("entity_id").notNull(),
  requestedByUserId: integer("requested_by_user_id"),
  mode: varchar("mode", { length: 20 }).notNull(),
  status: varchar("status", { length: 20 }).notNull().default("queued"),
  providerName: varchar("provider_name", { length: 100 }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  startedAt: timestamp("started_at"),
  completedAt: timestamp("completed_at"),
  errorMessage: text("error_message"),
  idempotencyKey: varchar("idempotency_key", { length: 400 }),
});

export const insertSkipTraceJobSchema = createInsertSchema(skipTraceJobs).omit(
  { id: true, createdAt: true, startedAt: true, completedAt: true } as any,
);
export type SkipTraceJob = typeof skipTraceJobs.$inferSelect;
export type InsertSkipTraceJob = z.infer<typeof insertSkipTraceJobSchema>;

// ── Skip-trace completion (0108): spend ledger, admin alerts, runtime settings ──

export const skipTraceSpendLedger = pgTable("skip_trace_spend_ledger", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  jobId: integer("job_id"),
  provider: varchar("provider", { length: 100 }).notNull(),
  costCents: integer("cost_cents").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertSkipTraceSpendLedgerSchema = createInsertSchema(skipTraceSpendLedger).omit({ id: true, createdAt: true } as any);
export type SkipTraceSpendLedger = typeof skipTraceSpendLedger.$inferSelect;
export type InsertSkipTraceSpendLedger = z.infer<typeof insertSkipTraceSpendLedgerSchema>;

export const skipTraceAlerts = pgTable("skip_trace_alerts", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  type: varchar("type", { length: 100 }).notNull(),
  message: text("message").notNull(),
  metadataJson: jsonb("metadata_json"),
  resolvedAt: timestamp("resolved_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertSkipTraceAlertSchema = createInsertSchema(skipTraceAlerts).omit({ id: true, createdAt: true } as any);
export type SkipTraceAlert = typeof skipTraceAlerts.$inferSelect;
export type InsertSkipTraceAlert = z.infer<typeof insertSkipTraceAlertSchema>;

export const skipTraceSettings = pgTable("skip_trace_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull().default(""),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertSkipTraceSettingSchema = createInsertSchema(skipTraceSettings).omit({ updatedAt: true } as any);
export type SkipTraceSetting = typeof skipTraceSettings.$inferSelect;
export type InsertSkipTraceSetting = z.infer<typeof insertSkipTraceSettingSchema>;

export const skipTraceJobEvents = pgTable("skip_trace_job_events", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  jobId: integer("job_id").notNull(),
  status: varchar("status", { length: 20 }).notNull(),
  message: text("message"),
  metadataJson: jsonb("metadata_json").notNull().default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertSkipTraceJobEventSchema = createInsertSchema(skipTraceJobEvents).omit({ id: true, createdAt: true } as any);
export type SkipTraceJobEvent = typeof skipTraceJobEvents.$inferSelect;
export type InsertSkipTraceJobEvent = z.infer<typeof insertSkipTraceJobEventSchema>;

export const skipTraceEvidence = pgTable("skip_trace_evidence", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  jobId: integer("job_id").notNull(),
  entityType: varchar("entity_type", { length: 20 }).notNull(),
  entityId: integer("entity_id").notNull(),
  sourceType: varchar("source_type", { length: 50 }).notNull(),
  sourceUrl: text("source_url"),
  collectedAt: timestamp("collected_at").notNull().defaultNow(),
  extractedJson: jsonb("extracted_json").notNull().default(sql`'{}'::jsonb`),
  confidenceJson: jsonb("confidence_json").notNull().default(sql`'{}'::jsonb`),
  notes: text("notes"),
  screenshotRef: text("screenshot_ref"),
});

export const insertSkipTraceEvidenceSchema = createInsertSchema(skipTraceEvidence).omit({ id: true, collectedAt: true } as any);
export type SkipTraceEvidence = typeof skipTraceEvidence.$inferSelect;
export type InsertSkipTraceEvidence = z.infer<typeof insertSkipTraceEvidenceSchema>;

export const leadScoreSnapshots = pgTable("lead_score_snapshots", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  entityType: varchar("entity_type", { length: 20 }).notNull(),
  entityId: integer("entity_id").notNull(),
  jobId: integer("job_id"),
  scoreTotal: integer("score_total").notNull(),
  confidence: varchar("confidence", { length: 20 }),
  urgencyTier: varchar("urgency_tier", { length: 20 }),
  reasonSummary: text("reason_summary"),
  factorsJson: jsonb("factors_json").notNull().default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertLeadScoreSnapshotSchema = createInsertSchema(leadScoreSnapshots).omit({ id: true, createdAt: true } as any);
export type LeadScoreSnapshot = typeof leadScoreSnapshots.$inferSelect;
export type InsertLeadScoreSnapshot = z.infer<typeof insertLeadScoreSnapshotSchema>;

export const leadSourceOptions = pgTable("lead_source_options", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id"),
  value: varchar("value", { length: 100 }).notNull(),
  label: varchar("label", { length: 120 }).notNull(),
  isActive: boolean("is_active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertLeadSourceOptionSchema = createInsertSchema(leadSourceOptions).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type LeadSourceOption = typeof leadSourceOptions.$inferSelect;
export type InsertLeadSourceOption = z.infer<typeof insertLeadSourceOptionSchema>;

export const campaigns = pgTable("campaigns", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull(),
  name: varchar("name", { length: 120 }).notNull(),
  description: text("description"),
  channel: varchar("channel", { length: 10 }).notNull().default("sms"),
  status: varchar("status", { length: 20 }).notNull().default("active"),
  programSlug: varchar("program_slug", { length: 60 }).notNull().default("wholesaling"),
  scheduledAt: timestamp("scheduled_at"),
  createdBy: integer("created_by"),
  audience: varchar("audience", { length: 10 }).notNull().default("leads"),
  audienceFilters: jsonb("audience_filters").notNull().default([]),
  pilotMode: boolean("pilot_mode").notNull().default(false),
  pilotLimit: integer("pilot_limit").notNull().default(10),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertCampaignSchema = createInsertSchema(campaigns).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type Campaign = typeof campaigns.$inferSelect;
export type InsertCampaign = z.infer<typeof insertCampaignSchema>;

// Ticket 15: broadcast recipient tracking (exact list resolved at preview time).
export const campaignRecipients = pgTable("campaign_recipients", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  campaignId: integer("campaign_id").notNull(),
  leadId: integer("lead_id"),
  buyerId: integer("buyer_id"),
  recipientType: varchar("recipient_type", { length: 10 }).notNull().default("lead"),
  phone: varchar("phone", { length: 32 }),
  email: varchar("email", { length: 255 }),
  status: varchar("status", { length: 20 }).notNull().default("pending"),
  sentAt: timestamp("sent_at"),
  error: text("error"),
  costCents: integer("cost_cents").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow(),
});
export type CampaignRecipient = typeof campaignRecipients.$inferSelect;

// Ticket 15: broadcast message content (one row per campaign).
export const campaignMessages = pgTable("campaign_messages", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  campaignId: integer("campaign_id").notNull(),
  subject: varchar("subject", { length: 255 }),
  body: text("body").notNull().default(""),
  templateId: integer("template_id"),
  createdAt: timestamp("created_at").defaultNow(),
});
export type CampaignMessage = typeof campaignMessages.$inferSelect;

// Ticket 15: send-run audit trail.
export const campaignRuns = pgTable("campaign_runs", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  campaignId: integer("campaign_id").notNull(),
  startedAt: timestamp("started_at").defaultNow(),
  finishedAt: timestamp("finished_at"),
  status: varchar("status", { length: 20 }).notNull().default("running"),
  totalRecipients: integer("total_recipients").notNull().default(0),
  sentCount: integer("sent_count").notNull().default(0),
  failedCount: integer("failed_count").notNull().default(0),
  skippedCount: integer("skipped_count").notNull().default(0),
  totalCostCents: integer("total_cost_cents").notNull().default(0),
  startedBy: integer("started_by"),
  stopReason: text("stop_reason"),
});
export type CampaignRun = typeof campaignRuns.$inferSelect;

export const campaignSteps = pgTable("campaign_steps", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  campaignId: integer("campaign_id").notNull(),
  stepOrder: integer("step_order").notNull(),
  channel: varchar("channel", { length: 10 }).notNull(),
  offsetDays: integer("offset_days").notNull().default(0),
  sendWindowStart: varchar("send_window_start", { length: 5 }),
  sendWindowEnd: varchar("send_window_end", { length: 5 }),
  templateText: text("template_text").notNull().default(""),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertCampaignStepSchema = createInsertSchema(campaignSteps).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type CampaignStep = typeof campaignSteps.$inferSelect;
export type InsertCampaignStep = z.infer<typeof insertCampaignStepSchema>;

export const campaignEnrollments = pgTable("campaign_enrollments", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  campaignId: integer("campaign_id").notNull(),
  // Gap 4: mailer enrollments are keyed to opportunity; source lead optional.
  leadId: integer("lead_id"),
  opportunityId: integer("opportunity_id"),
  status: varchar("status", { length: 20 }).notNull().default("active"),
  startedAt: timestamp("started_at").notNull().defaultNow(),
  nextStepOrder: integer("next_step_order").notNull().default(0),
  nextRunAt: timestamp("next_run_at"),
  ownerName: varchar("owner_name", { length: 255 }),
  mailingAddress: text("mailing_address"),
  propertyAddress: text("property_address"),
  offerPrice: decimal("offer_price", { precision: 12, scale: 2 }),
  pdfDocumentId: integer("pdf_document_id"),
  pdfStorageKey: text("pdf_storage_key"),
  pdfSha256: varchar("pdf_sha256", { length: 64 }),
  pdfBase64: text("pdf_base64"),
  markedAt: timestamp("marked_at"),
  markNote: text("mark_note"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertCampaignEnrollmentSchema = createInsertSchema(campaignEnrollments).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type CampaignEnrollment = typeof campaignEnrollments.$inferSelect;
export type InsertCampaignEnrollment = z.infer<typeof insertCampaignEnrollmentSchema>;

export const campaignDeliveries = pgTable("campaign_deliveries", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  enrollmentId: integer("enrollment_id").notNull(),
  campaignId: integer("campaign_id").notNull(),
  leadId: integer("lead_id"),
  opportunityId: integer("opportunity_id"),
  stepId: integer("step_id"),
  channel: varchar("channel", { length: 10 }).notNull(),
  status: varchar("status", { length: 20 }).notNull(),
  providerId: varchar("provider_id", { length: 120 }),
  error: text("error"),
  scheduledFor: timestamp("scheduled_for"),
  returnedReason: text("returned_reason"),
  repliedAt: timestamp("replied_at"),
  sentAt: timestamp("sent_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertCampaignDeliverySchema = createInsertSchema(campaignDeliveries).omit({ id: true, createdAt: true } as any);
export type CampaignDelivery = typeof campaignDeliveries.$inferSelect;
export type InsertCampaignDelivery = z.infer<typeof insertCampaignDeliverySchema>;

export const rvmAudioAssets = pgTable("rvm_audio_assets", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull(),
  name: varchar("name", { length: 120 }).notNull(),
  mimeType: varchar("mime_type", { length: 120 }).notNull(),
  contentBase64: text("content_base64").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertRvmAudioAssetSchema = createInsertSchema(rvmAudioAssets).omit({ id: true, createdAt: true } as any);
export type RvmAudioAsset = typeof rvmAudioAssets.$inferSelect;
export type InsertRvmAudioAsset = z.infer<typeof insertRvmAudioAssetSchema>;

export const rvmCampaigns = pgTable("rvm_campaigns", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull(),
  name: varchar("name", { length: 120 }).notNull(),
  status: varchar("status", { length: 20 }).notNull().default("draft"),
  sendWindowStart: varchar("send_window_start", { length: 5 }),
  sendWindowEnd: varchar("send_window_end", { length: 5 }),
  dailyCap: integer("daily_cap").notNull().default(500),
  audioAssetId: integer("audio_asset_id"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertRvmCampaignSchema = createInsertSchema(rvmCampaigns).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type RvmCampaign = typeof rvmCampaigns.$inferSelect;
export type InsertRvmCampaign = z.infer<typeof insertRvmCampaignSchema>;

export const rvmDrops = pgTable("rvm_drops", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  campaignId: integer("campaign_id").notNull(),
  leadId: integer("lead_id").notNull(),
  toNumber: varchar("to_number", { length: 32 }).notNull(),
  status: varchar("status", { length: 20 }).notNull().default("queued"),
  providerId: varchar("provider_id", { length: 120 }),
  requestedAt: timestamp("requested_at").notNull().defaultNow(),
  completedAt: timestamp("completed_at"),
  error: text("error"),
});

export const insertRvmDropSchema = createInsertSchema(rvmDrops).omit({ id: true } as any);
export type RvmDrop = typeof rvmDrops.$inferSelect;
export type InsertRvmDrop = z.infer<typeof insertRvmDropSchema>;

// CONTACTS TABLE
export const contacts = pgTable("contacts", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  name: varchar("name", { length: 255 }).notNull(),
  email: varchar("email", { length: 255 }),
  phone: varchar("phone", { length: 20 }),
  type: varchar("type", { length: 50 }),
  company: varchar("company", { length: 255 }),
  notes: text("notes"),
  dedupeKey: varchar("dedupe_key", { length: 400 }),
  // Item 2 (2026-09-16 audit): do-not-contact flags surfaced on the contacts
  // page and enforced on outbound sends.
  doNotCall: boolean("do_not_call").notNull().default(false),
  doNotText: boolean("do_not_text").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertContactSchema = createInsertSchema(contacts).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type Contact = typeof contacts.$inferSelect;
export type InsertContact = z.infer<typeof insertContactSchema>;

// CONTRACTS TABLE
export const contracts = pgTable("contracts", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  propertyId: integer("property_id").notNull(),
  buyerId: integer("buyer_id"),
  sellerId: integer("seller_id"),
  amount: decimal("amount", { precision: 12, scale: 2 }),
  status: varchar("status", { length: 50 }).default("pending"),
  title: varchar("title", { length: 255 }),
  signDate: timestamp("sign_date"),
  closeDate: timestamp("close_date"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
  leadId: integer("lead_id"),
  opportunityId: integer("opportunity_id"),
  sellerContactId: integer("seller_contact_id"),
  buyerContactId: integer("buyer_contact_id"),
  contractType: varchar("contract_type", { length: 50 }),
  templateId: integer("template_id"),
  templateVersion: integer("template_version"),
  generatedDocumentId: integer("generated_document_id"),
  // Item 7 (2026-09-16 audit): genuine archive state — non-null means archived.
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  executedDocumentId: integer("executed_document_id"),
  mergeDataSnapshot: jsonb("merge_data_snapshot").default(sql`'{}'::jsonb`),
  purchasePrice: decimal("purchase_price", { precision: 12, scale: 2 }),
  earnestMoney: decimal("earnest_money", { precision: 12, scale: 2 }),
  inspectionDeadline: timestamp("inspection_deadline"),
  sentAt: timestamp("sent_at"),
  viewedAt: timestamp("viewed_at"),
  signedAt: timestamp("signed_at"),
  executedAt: timestamp("executed_at"),
  expiresAt: timestamp("expires_at"),
  voidedAt: timestamp("voided_at"),
  voidedReason: text("voided_reason"),
  ownerUserId: integer("owner_user_id"),
  programSlug: varchar("program_slug", { length: 60 }).notNull().default("wholesaling"),
  // E-sign slices 2-8 (migration 0084).
  teamId: integer("team_id"),
  signingMode: varchar("signing_mode", { length: 20 }).notNull().default("parallel"),
  documentHash: varchar("document_hash", { length: 64 }),
  sealedPdfHash: varchar("sealed_pdf_hash", { length: 64 }),
  certificateJson: text("certificate_json"),
});

export const insertContractSchema = createInsertSchema(contracts).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type Contract = typeof contracts.$inferSelect;
export type InsertContract = z.infer<typeof insertContractSchema>;

// CONTRACT TEMPLATES TABLE
export const contractTemplates = pgTable("contract_templates", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  category: varchar("category", { length: 100 }),
  content: text("content").notNull(),
  mergeFields: text("merge_fields").array(),
  isActive: boolean("is_active").default(true),
  // Governance fields (must match live DB column set).
  jurisdiction: varchar("jurisdiction", { length: 100 }),
  status: varchar("status", { length: 50 }).default("draft"),
  ownerUserId: integer("owner_user_id"),
  version: integer("version").default(1),
  approvedByUserId: integer("approved_by_user_id"),
  approvedAt: timestamp("approved_at"),
  lastReviewedAt: timestamp("last_reviewed_at"),
  sourceFormat: varchar("source_format", { length: 50 }),
  parentTemplateId: integer("parent_template_id"),
  fieldsJson: text("fields_json"), // placement fields w/ role keys (slice 5)
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertContractTemplateSchema = createInsertSchema(contractTemplates).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type ContractTemplate = typeof contractTemplates.$inferSelect;
export type InsertContractTemplate = z.infer<typeof insertContractTemplateSchema>;

// CONTRACT DOCUMENTS TABLE
export const contractDocuments = pgTable("contract_documents", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  templateId: integer("template_id"),
  propertyId: integer("property_id"),
  title: varchar("title", { length: 255 }).notNull(),
  documentType: varchar("document_type", { length: 50 }).default("contract"),
  status: varchar("status", { length: 50 }).default("draft"),
  content: text("content").notNull(),
  mergeData: text("merge_data"),
  pdfUrl: varchar("pdf_url", { length: 500 }),
  version: integer("version").default(1),
  createdBy: varchar("created_by", { length: 255 }),
  // E-sign slices 2-8 (migration 0084): ownership for authz scoping.
  ownerUserId: integer("owner_user_id"),
  teamId: integer("team_id"),
  documentHash: varchar("document_hash", { length: 64 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertContractDocumentSchema = createInsertSchema(contractDocuments).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type ContractDocument = typeof contractDocuments.$inferSelect;
export type InsertContractDocument = z.infer<typeof insertContractDocumentSchema>;

export const contractEnvelopes = pgTable("contract_envelopes", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  documentId: integer("document_id").notNull(),
  // v2 self-built e-sign extensions (migration 0081_esign_selfbuilt.sql)
  contractId: integer("contract_id"),
  signingMode: varchar("signing_mode", { length: 20 }).notNull().default("sequential"),
  completedAt: timestamp("completed_at"),
  voidedAt: timestamp("voided_at"),
  documentSha256: varchar("document_sha256", { length: 64 }),
  finalPdfSha256: varchar("final_pdf_sha256", { length: 64 }),
  esignVersion: integer("esign_version").notNull().default(1),
  notificationLog: text("notification_log").notNull().default("[]"),
  status: varchar("status", { length: 20 }).notNull().default("draft"),
  signerName: varchar("signer_name", { length: 255 }),
  signerEmail: varchar("signer_email", { length: 255 }),
  tokenHash: varchar("token_hash", { length: 64 }).notNull(),
  expiresAt: timestamp("expires_at"),
  sentAt: timestamp("sent_at"),
  viewedAt: timestamp("viewed_at"),
  signedAt: timestamp("signed_at"),
  declinedAt: timestamp("declined_at"),
  signatureType: varchar("signature_type", { length: 20 }),
  signatureText: varchar("signature_text", { length: 255 }),
  signatureImageBase64: text("signature_image_base64"),
  auditJson: text("audit_json").notNull().default("[]"),
  signedPdfBase64: text("signed_pdf_base64"),
  // E-sign slices 2-8 (migration 0084).
  ownerUserId: integer("owner_user_id"),
  teamId: integer("team_id"),
  accessCodeHash: text("access_code_hash"),
  ccEmails: text("cc_emails"),
  documentHash: varchar("document_hash", { length: 64 }),
  sealedPdfHash: varchar("sealed_pdf_hash", { length: 64 }),
  certificateJson: text("certificate_json"),
  vaultDocumentId: integer("vault_document_id"),
  reminderCount: integer("reminder_count").default(0),
  lastReminderAt: timestamp("last_reminder_at"),
  voidedReason: text("voided_reason"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertContractEnvelopeSchema = createInsertSchema(contractEnvelopes).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type ContractEnvelope = typeof contractEnvelopes.$inferSelect;
export type InsertContractEnvelope = z.infer<typeof insertContractEnvelopeSchema>;

export const contractSigners = pgTable("contract_signers", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  contractId: integer("contract_id").notNull(),
  // v2 self-built e-sign extensions (migration 0081_esign_selfbuilt.sql)
  envelopeId: integer("envelope_id"),
  tokenNonce: varchar("token_nonce", { length: 128 }),
  tokenUsedAt: timestamp("token_used_at"),
  signatureImageBase64: text("signature_image_base64"),
  signatureSvg: text("signature_svg"),
  consentAt: timestamp("consent_at"),
  consentText: text("consent_text"),
  declineReason: text("decline_reason"),
  remindedAt: timestamp("reminded_at"),
  contactId: integer("contact_id"),
  name: varchar("name", { length: 255 }).notNull(),
  email: varchar("email", { length: 255 }),
  phone: varchar("phone", { length: 50 }),
  role: varchar("role", { length: 50 }).default("signer"),
  signingOrder: integer("signing_order").default(0),
  status: varchar("status", { length: 50 }).notNull().default("sent"),
  tokenHash: varchar("token_hash", { length: 128 }),
  expiresAt: timestamp("expires_at"),
  sentAt: timestamp("sent_at"),
  viewedAt: timestamp("viewed_at"),
  signedAt: timestamp("signed_at"),
  declinedAt: timestamp("declined_at"),
  reminderCount: integer("reminder_count").default(0),
  lastReminderAt: timestamp("last_reminder_at"),
  signatureMetadataJson: text("signature_metadata_json"),
  // E-sign slices 2-8 (migration 0084). Signature material is stored so the
  // final artifact composes ALL parties; it is stripped from API responses.
  accessCodeHash: text("access_code_hash"),
  signatureType: varchar("signature_type", { length: 20 }),
  signatureText: varchar("signature_text", { length: 255 }),
  initialsText: varchar("initials_text", { length: 20 }),
  fieldValuesJson: text("field_values_json"),
  approvedAt: timestamp("approved_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertContractSignerSchema = createInsertSchema(contractSigners).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type ContractSigner = typeof contractSigners.$inferSelect;
export type InsertContractSigner = z.infer<typeof insertContractSignerSchema>;

export const contractEvents = pgTable("contract_events", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  contractId: integer("contract_id").notNull(),
  // v2 self-built e-sign: SHA-256 hash-chain audit trail (migration 0081_esign_selfbuilt.sql).
  // eventHash = sha256(prevHash || canonicalJson(eventType, payload, createdAt)).
  eventHash: varchar("event_hash", { length: 64 }),
  prevHash: varchar("prev_hash", { length: 64 }),
  actorType: varchar("actor_type", { length: 50 }).notNull().default("system"),
  actorUserId: integer("actor_user_id"),
  actorContactId: integer("actor_contact_id"),
  eventType: varchar("event_type", { length: 100 }).notNull(),
  payloadJson: text("payload_json").default("{}"),
  ip: varchar("ip", { length: 50 }),
  userAgent: text("user_agent"),
  // Hash chain (slice 3, migration 0084): append-only + tamper-evident.
  signerId: integer("signer_id"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertContractEventSchema = createInsertSchema(contractEvents).omit({ id: true, createdAt: true } as any);
export type ContractEvent = typeof contractEvents.$inferSelect;
export type InsertContractEvent = z.infer<typeof insertContractEventSchema>;

export const contractFields = pgTable("contract_fields", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  contractId: integer("contract_id").notNull(),
  fieldKey: varchar("field_key", { length: 120 }).notNull(),
  fieldLabel: varchar("field_label", { length: 255 }),
  fieldValue: text("field_value"),
  required: boolean("required").default(false),
  // Placement model (slice 5, migration 0084). Legacy merge rows keep
  // field_type='merge'; placement rows carry type/page/coords/signer.
  signerId: integer("signer_id"),
  fieldType: varchar("field_type", { length: 30 }).notNull().default("merge"),
  page: integer("page"),
  x: doublePrecision("x"),
  y: doublePrecision("y"),
  width: doublePrecision("width"),
  height: doublePrecision("height"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertContractFieldSchema = createInsertSchema(contractFields).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type ContractField = typeof contractFields.$inferSelect;

// E-SIGN WEBHOOKS + API KEYS (slice 8, migration 0084). Signing secrets are
// derived from ESIGN_WEBHOOK_SECRET, never stored; API keys stored hashed.
export const esignWebhookSubscriptions = pgTable("esign_webhook_subscriptions", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  ownerUserId: integer("owner_user_id").notNull(),
  teamId: integer("team_id"),
  url: varchar("url", { length: 1000 }).notNull(),
  events: text("events").notNull().default("[]"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});
export type EsignWebhookSubscription = typeof esignWebhookSubscriptions.$inferSelect;

export const esignWebhookDeliveries = pgTable("esign_webhook_deliveries", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  subscriptionId: integer("subscription_id").notNull(),
  eventType: varchar("event_type", { length: 60 }).notNull(),
  payloadJson: text("payload_json").notNull(),
  status: varchar("status", { length: 20 }).notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),
  nextAttemptAt: timestamp("next_attempt_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});
export type EsignWebhookDelivery = typeof esignWebhookDeliveries.$inferSelect;

export const esignApiKeys = pgTable("esign_api_keys", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  ownerUserId: integer("owner_user_id").notNull(),
  teamId: integer("team_id"),
  name: varchar("name", { length: 120 }).notNull(),
  keyHash: varchar("key_hash", { length: 64 }).notNull(),
  keyPrefix: varchar("key_prefix", { length: 24 }).notNull(),
  scopes: text("scopes").notNull().default("read"),
  lastUsedAt: timestamp("last_used_at"),
  revokedAt: timestamp("revoked_at"),
  createdAt: timestamp("created_at").defaultNow(),
});
export type EsignApiKey = typeof esignApiKeys.$inferSelect;
export type InsertContractField = z.infer<typeof insertContractFieldSchema>;

export const syncIdempotency = pgTable("sync_idempotency", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull(),
  idempotencyKey: varchar("idempotency_key", { length: 120 }).notNull(),
  responseJson: text("response_json").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertSyncIdempotencySchema = createInsertSchema(syncIdempotency).omit({ id: true, createdAt: true } as any);
export type SyncIdempotency = typeof syncIdempotency.$inferSelect;
export type InsertSyncIdempotency = z.infer<typeof insertSyncIdempotencySchema>;

export const fieldMediaAssets = pgTable("field_media_assets", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull(),
  leadId: integer("lead_id"),
  kind: varchar("kind", { length: 20 }).notNull(),
  mimeType: varchar("mime_type", { length: 120 }).notNull(),
  contentBase64: text("content_base64").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertFieldMediaAssetSchema = createInsertSchema(fieldMediaAssets).omit({ id: true, createdAt: true } as any);
export type FieldMediaAsset = typeof fieldMediaAssets.$inferSelect;
export type InsertFieldMediaAsset = z.infer<typeof insertFieldMediaAssetSchema>;

export const compSnapshots = pgTable("comp_snapshots", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  propertyId: integer("property_id").notNull(),
  providerName: varchar("provider_name", { length: 100 }).notNull(),
  requestedAt: timestamp("requested_at").notNull().defaultNow(),
  compsJson: text("comps_json").notNull().default("[]"),
  rawResponseJson: text("raw_response_json"),
  arvSuggestion: decimal("arv_suggestion", { precision: 12, scale: 2 }),
  offerRangeMin: decimal("offer_range_min", { precision: 12, scale: 2 }),
  offerRangeMax: decimal("offer_range_max", { precision: 12, scale: 2 }),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertCompSnapshotSchema = createInsertSchema(compSnapshots).omit({ id: true, createdAt: true } as any);
export type CompSnapshot = typeof compSnapshots.$inferSelect;
export type InsertCompSnapshot = z.infer<typeof insertCompSnapshotSchema>;

export const compSnapshotRows = pgTable("comp_snapshot_rows", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  opportunityId: integer("opportunity_id").notNull(),
  // NULL for manual comps (user-entered, real data with a recorded source).
  compPropertyId: integer("comp_property_id"),
  distanceMiles: decimal("distance_miles", { precision: 8, scale: 3 }),
  soldPrice: decimal("sold_price", { precision: 12, scale: 2 }),
  soldDate: date("sold_date"),
  isRentalComp: boolean("is_rental_comp").notNull().default(false),
  rentPerMonth: decimal("rent_per_month", { precision: 12, scale: 2 }),
  // Manual comps: real user-entered data with a recorded source (never fabricated).
  isManual: boolean("is_manual").notNull().default(false),
  manualAddress: varchar("manual_address", { length: 255 }),
  manualCity: varchar("manual_city", { length: 100 }),
  manualState: varchar("manual_state", { length: 2 }),
  manualZip: varchar("manual_zip", { length: 10 }),
  manualSqft: integer("manual_sqft"),
  manualBeds: integer("manual_beds"),
  manualBaths: numeric("manual_baths"),
  manualSource: varchar("manual_source", { length: 120 }),
  manualNotes: text("manual_notes"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertCompSnapshotRowSchema = createInsertSchema(compSnapshotRows).omit({ id: true, createdAt: true } as any);
export type CompSnapshotRow = typeof compSnapshotRows.$inferSelect;
export type InsertCompSnapshotRow = z.infer<typeof insertCompSnapshotRowSchema>;

export const dealBuyerMatches = pgTable("deal_buyer_matches", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  propertyId: integer("property_id").notNull(),
  buyerId: integer("buyer_id").notNull(),
  score: integer("score").notNull(),
  reasons: jsonb("reasons").notNull().default(sql`'[]'::jsonb`),
  computedAt: timestamp("computed_at").notNull().defaultNow(),
});

export const insertDealBuyerMatchSchema = createInsertSchema(dealBuyerMatches).omit({ id: true } as any);
export type DealBuyerMatch = typeof dealBuyerMatches.$inferSelect;
export type InsertDealBuyerMatch = z.infer<typeof insertDealBuyerMatchSchema>;

export const buyerProfiles = pgTable("buyer_profiles", {
  id: integer("id").primaryKey(),
  userId: integer("user_id").notNull(),
  targetStates: text("target_states").array(),
  targetZips: text("target_zips").array(),
  strategies: text("strategies").array(),
  minSpread: decimal("min_spread", { precision: 12, scale: 2 }),
  minYield: decimal("min_yield", { precision: 8, scale: 4 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertBuyerProfileSchema = createInsertSchema(buyerProfiles).omit({ createdAt: true, updatedAt: true } as any);
export type BuyerProfile = typeof buyerProfiles.$inferSelect;
export type InsertBuyerProfile = z.infer<typeof insertBuyerProfileSchema>;

// DOCUMENT VERSIONS TABLE
export const documentVersions = pgTable("document_versions", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  documentId: integer("document_id").notNull(),
  versionNumber: integer("version_number").notNull(),
  content: text("content").notNull(),
  changes: text("changes"),
  createdBy: varchar("created_by", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertDocumentVersionSchema = createInsertSchema(documentVersions).omit({ id: true, createdAt: true } as any);
export type DocumentVersion = typeof documentVersions.$inferSelect;
export type InsertDocumentVersion = z.infer<typeof insertDocumentVersionSchema>;

// LETTERS OF INTENT (LOI) TABLE
export const lois = pgTable("lois", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  propertyId: integer("property_id").notNull(),
  buyerName: varchar("buyer_name", { length: 255 }).notNull(),
  sellerName: varchar("seller_name", { length: 255 }).notNull(),
  offerAmount: decimal("offer_amount", { precision: 12, scale: 2 }).notNull(),
  earnestMoney: decimal("earnest_money", { precision: 12, scale: 2 }),
  closingDate: timestamp("closing_date"),
  contingencies: text("contingencies").array(),
  specialTerms: text("special_terms"),
  status: varchar("status", { length: 50 }).default("draft"),
  sentDate: timestamp("sent_date"),
  responseDate: timestamp("response_date"),
  content: text("content"),
  pdfUrl: varchar("pdf_url", { length: 500 }),
  opportunityId: integer("opportunity_id"),
  envelopeId: integer("envelope_id"),
  pdfStorageKey: varchar("pdf_storage_key", { length: 500 }),
  expiresAt: timestamp("expires_at"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertLoiSchema = createInsertSchema(lois).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type Loi = typeof lois.$inferSelect;
export type InsertLoi = z.infer<typeof insertLoiSchema>;

// USERS TABLE
export const users = pgTable("users", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  passwordHash: varchar("password_hash", { length: 255 }),
  firstName: varchar("first_name", { length: 100 }),
  lastName: varchar("last_name", { length: 100 }),
  phone: varchar("phone", { length: 20 }),
  companyName: varchar("company_name", { length: 255 }),
  licenseNumber: varchar("license_number", { length: 100 }),
  role: varchar("role", { length: 50 }).default("user"),
  isSuperAdmin: boolean("is_super_admin").default(false),
  avatarUrl: varchar("avatar_url", { length: 500 }),
  profilePicture: text("profile_picture"),
  showBannerQuotes: boolean("show_banner_quotes").default(true),
  customBannerImages: text("custom_banner_images").array(),
  bannerConfig: jsonb("banner_config"),
  skipTraceDefaultMode: varchar("skip_trace_default_mode", { length: 30 }).notNull().default("both"),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
  // First-sign-in tutorial (0098): server-side tour state
  tourCompletedAt: timestamp("tour_completed_at", { withTimezone: true }),
  tourSkippedAt: timestamp("tour_skipped_at", { withTimezone: true }),
});

export const insertUserSchema = createInsertSchema(users).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type User = typeof users.$inferSelect;
export type InsertUser = z.infer<typeof insertUserSchema>;

export const userFeatureFlags = pgTable("user_feature_flags", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull(),
  flag: varchar("flag", { length: 80 }).notNull(),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertUserFeatureFlagSchema = createInsertSchema(userFeatureFlags).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type UserFeatureFlag = typeof userFeatureFlags.$inferSelect;
export type InsertUserFeatureFlag = z.infer<typeof insertUserFeatureFlagSchema>;

// TWO FACTOR AUTH TABLE
export const twoFactorAuth = pgTable("two_factor_auth", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull().unique(),
  secret: varchar("secret", { length: 255 }).notNull(),
  isEnabled: boolean("is_enabled").default(false),
  method: varchar("method", { length: 50 }).default("totp"),
  phoneNumber: varchar("phone_number", { length: 20 }),
  emailBackup: varchar("email_backup", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertTwoFactorAuthSchema = createInsertSchema(twoFactorAuth).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type TwoFactorAuth = typeof twoFactorAuth.$inferSelect;
export type InsertTwoFactorAuth = z.infer<typeof insertTwoFactorAuthSchema>;

export const passwordResetTokens = pgTable("password_reset_tokens", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull(),
  tokenHash: varchar("token_hash", { length: 64 }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  requestIp: varchar("request_ip", { length: 64 }),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const authMagicLinks = pgTable("auth_magic_links", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull(),
  tokenHash: varchar("token_hash", { length: 64 }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  requestIp: varchar("request_ip", { length: 64 }),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// BACKUP CODES TABLE
export const backupCodes = pgTable("backup_codes", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull(),
  code: varchar("code", { length: 20 }).notNull(),
  isUsed: boolean("is_used").default(false),
  usedAt: timestamp("used_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertBackupCodeSchema = createInsertSchema(backupCodes).omit({ id: true, createdAt: true } as any);
export type BackupCode = typeof backupCodes.$inferSelect;
export type InsertBackupCode = z.infer<typeof insertBackupCodeSchema>;

// TEAMS TABLE
export const teams = pgTable("teams", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  ownerId: integer("owner_id").notNull(),
  inviteCode: varchar("invite_code", { length: 32 }).notNull(),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertTeamSchema = createInsertSchema(teams).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type Team = typeof teams.$inferSelect;
export type InsertTeam = z.infer<typeof insertTeamSchema>;

// TEAM MEMBERS TABLE
export const teamMembers = pgTable("team_members", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  teamId: integer("team_id").notNull(),
  userId: integer("user_id").notNull(),
  role: varchar("role", { length: 50 }).default("member"),
  permissions: text("permissions").array(),
  invitedBy: integer("invited_by"),
  invitedAt: timestamp("invited_at").defaultNow(),
  joinedAt: timestamp("joined_at"),
  status: varchar("status", { length: 50 }).default("active"),
});

export const insertTeamMemberSchema = createInsertSchema(teamMembers).omit({ id: true, invitedAt: true } as any);
export type TeamMember = typeof teamMembers.$inferSelect;
export type InsertTeamMember = z.infer<typeof insertTeamMemberSchema>;

// TEAM ACTIVITY LOGS TABLE
export const teamActivityLogs = pgTable("team_activity_logs", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  teamId: integer("team_id").notNull(),
  userId: integer("user_id"),
  action: varchar("action", { length: 255 }).notNull(),
  description: text("description"),
  metadata: text("metadata"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertTeamActivityLogSchema = createInsertSchema(teamActivityLogs).omit({ id: true, createdAt: true } as any);
export type TeamActivityLog = typeof teamActivityLogs.$inferSelect;
export type InsertTeamActivityLog = z.infer<typeof insertTeamActivityLogSchema>;

export const xpExperiences = pgTable("xp_experiences", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  slug: varchar("slug", { length: 80 }).notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description"),
  mode: varchar("mode", { length: 20 }).notNull().default("time_slot"),
  paymentMode: varchar("payment_mode", { length: 20 }).notNull().default("deposit"),
  currency: varchar("currency", { length: 10 }).notNull().default("USD"),
  priceTotal: decimal("price_total", { precision: 12, scale: 2 }),
  depositAmount: decimal("deposit_amount", { precision: 12, scale: 2 }).notNull(),
  capacity: integer("capacity").notNull().default(1),
  active: boolean("active").notNull().default(true),
  images: text("images").array(),
  itinerary: jsonb("itinerary"),
  location: text("location"),
  durationMinutes: integer("duration_minutes"),
  highlights: text("highlights").array(),
  inclusions: text("inclusions").array(),
  cancellationPolicy: text("cancellation_policy"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertXpExperienceSchema = createInsertSchema(xpExperiences).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type XpExperience = typeof xpExperiences.$inferSelect;
export type InsertXpExperience = z.infer<typeof insertXpExperienceSchema>;

export const xpTimeSlots = pgTable("xp_time_slots", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  experienceId: integer("experience_id").notNull(),
  startAt: timestamp("start_at").notNull(),
  endAt: timestamp("end_at").notNull(),
  capacity: integer("capacity").notNull().default(1),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertXpTimeSlotSchema = createInsertSchema(xpTimeSlots).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type XpTimeSlot = typeof xpTimeSlots.$inferSelect;
export type InsertXpTimeSlot = z.infer<typeof insertXpTimeSlotSchema>;

export const xpBlackouts = pgTable("xp_blackouts", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  experienceId: integer("experience_id").notNull(),
  startAt: timestamp("start_at").notNull(),
  endAt: timestamp("end_at").notNull(),
  reason: text("reason"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertXpBlackoutSchema = createInsertSchema(xpBlackouts).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type XpBlackout = typeof xpBlackouts.$inferSelect;
export type InsertXpBlackout = z.infer<typeof insertXpBlackoutSchema>;

export const xpBookings = pgTable("xp_bookings", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  // Customer-facing booking reference (PNR-style, e.g. OL-4F7K2Q). Generated
  // at booking time so it can appear on confirmations and the admin grid.
  referenceCode: varchar("reference_code", { length: 20 }),
  experienceId: integer("experience_id").notNull(),
  kind: varchar("kind", { length: 20 }).notNull(),
  customerName: varchar("customer_name", { length: 255 }).notNull(),
  customerEmail: varchar("customer_email", { length: 255 }).notNull(),
  customerPhone: varchar("customer_phone", { length: 40 }),
  startAt: timestamp("start_at").notNull(),
  endAt: timestamp("end_at").notNull(),
  status: varchar("status", { length: 40 }).notNull().default("pending_payment"),
  currency: varchar("currency", { length: 10 }).notNull().default("USD"),
  depositAmount: decimal("deposit_amount", { precision: 12, scale: 2 }).notNull(),
  stripeCheckoutSessionId: varchar("stripe_checkout_session_id", { length: 255 }),
  stripePaymentIntentId: varchar("stripe_payment_intent_id", { length: 255 }),
  stripeCustomerId: varchar("stripe_customer_id", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertXpBookingSchema = createInsertSchema(xpBookings).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type XpBooking = typeof xpBookings.$inferSelect;
export type InsertXpBooking = z.infer<typeof insertXpBookingSchema>;

export const xpStripeEvents = pgTable("xp_stripe_events", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  eventId: varchar("event_id", { length: 255 }).notNull(),
  type: varchar("type", { length: 120 }).notNull(),
  payload: jsonb("payload"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertXpStripeEventSchema = createInsertSchema(xpStripeEvents).omit({ id: true, createdAt: true } as any);
export type XpStripeEvent = typeof xpStripeEvents.$inferSelect;
export type InsertXpStripeEvent = z.infer<typeof insertXpStripeEventSchema>;

export const xpLocations = pgTable("xp_locations", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  name: varchar("name", { length: 255 }).notNull(),
  type: varchar("type", { length: 40 }).notNull().default("resort"),
  address1: varchar("address1", { length: 255 }),
  address2: varchar("address2", { length: 255 }),
  city: varchar("city", { length: 120 }),
  state: varchar("state", { length: 40 }),
  zip: varchar("zip", { length: 20 }),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertXpLocationSchema = createInsertSchema(xpLocations).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type XpLocation = typeof xpLocations.$inferSelect;
export type InsertXpLocation = z.infer<typeof insertXpLocationSchema>;

export const xpVehicles = pgTable("xp_vehicles", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  name: varchar("name", { length: 255 }).notNull(),
  type: varchar("type", { length: 40 }).notNull().default("tesla"),
  licensePlate: varchar("license_plate", { length: 40 }),
  locationId: integer("location_id"),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertXpVehicleSchema = createInsertSchema(xpVehicles).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type XpVehicle = typeof xpVehicles.$inferSelect;
export type InsertXpVehicle = z.infer<typeof insertXpVehicleSchema>;

export const xpBookingAssignments = pgTable("xp_booking_assignments", {
  bookingId: integer("booking_id").primaryKey(),
  locationId: integer("location_id"),
  vehicleId: integer("vehicle_id"),
  conciergeUserId: integer("concierge_user_id"),
  assignedAt: timestamp("assigned_at"),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertXpBookingAssignmentSchema = createInsertSchema(xpBookingAssignments);
export type XpBookingAssignment = typeof xpBookingAssignments.$inferSelect;
export type InsertXpBookingAssignment = z.infer<typeof insertXpBookingAssignmentSchema>;

export const xpBookingNotes = pgTable("xp_booking_notes", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  bookingId: integer("booking_id").notNull(),
  authorUserId: integer("author_user_id"),
  body: text("body").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertXpBookingNoteSchema = createInsertSchema(xpBookingNotes).omit({ id: true, createdAt: true } as any);
export type XpBookingNote = typeof xpBookingNotes.$inferSelect;
export type InsertXpBookingNote = z.infer<typeof insertXpBookingNoteSchema>;

// NOTIFICATION PREFERENCES TABLE
export const notificationPreferences = pgTable("notification_preferences", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull().unique(),
  emailEnabled: boolean("email_enabled").default(true),
  pushEnabled: boolean("push_enabled").default(true),
  inAppEnabled: boolean("in_app_enabled").default(true),
  newLeads: boolean("new_leads").default(true),
  dealUpdates: boolean("deal_updates").default(true),
  contractAlerts: boolean("contract_alerts").default(true),
  weeklySummary: boolean("weekly_summary").default(true),
  frequency: varchar("frequency", { length: 50 }).default("instant"),
  dndEnabled: boolean("dnd_enabled").default(false),
  dndStartTime: varchar("dnd_start_time", { length: 10 }),
  dndEndTime: varchar("dnd_end_time", { length: 10 }),
  categories: jsonb("categories").notNull().default({} as any).$type<Record<string, boolean>>(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertNotificationPreferenceSchema = createInsertSchema(notificationPreferences).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type NotificationPreference = typeof notificationPreferences.$inferSelect;

export const NOTIFICATION_CATEGORY_KEYS = [
  "task_assigned",
  "task_due",
  "task_overdue",
  "opportunity_stage_changed",
  "opportunity_assigned",
  "offer_received",
  "offer_accepted",
  "inquiry_received",
  "listing_expired",
  "contract_sent",
  "contract_viewed",
  "contract_signed",
  "contract_declined",
  "contract_expired",
  "missed_call",
  "inbound_sms",
  "internal_message",
  "voicemail",
  "meeting_invite",
  "xp_booking_confirmed",
  "system",
] as const;

export type NotificationCategory = (typeof NOTIFICATION_CATEGORY_KEYS)[number];

export function defaultNotificationCategories(): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const key of NOTIFICATION_CATEGORY_KEYS) out[key] = true;
  return out;
}
export type InsertNotificationPreference = z.infer<typeof insertNotificationPreferenceSchema>;

export const pipelineConfigs = pgTable("pipeline_configs", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull(),
  entityType: varchar("entity_type", { length: 20 }).notNull(),
  columns: text("columns").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertPipelineConfigSchema = createInsertSchema(pipelineConfigs).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type PipelineConfig = typeof pipelineConfigs.$inferSelect;
export type InsertPipelineConfig = z.infer<typeof insertPipelineConfigSchema>;

// USER GOALS TABLE
export const userGoals = pgTable("user_goals", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description"),
  targetValue: integer("target_value").notNull(),
  currentValue: integer("current_value").default(0),
  unit: varchar("unit", { length: 50 }).default("deals"),
  period: varchar("period", { length: 50 }).default("monthly"),
  startDate: timestamp("start_date").defaultNow(),
  endDate: timestamp("end_date"),
  status: varchar("status", { length: 50 }).default("active"),
  milestones: text("milestones").array(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertUserGoalSchema = createInsertSchema(userGoals).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type UserGoal = typeof userGoals.$inferSelect;
export type InsertUserGoal = z.infer<typeof insertUserGoalSchema>;

// USER NOTIFICATIONS TABLE (actual notification messages)
export const userNotifications = pgTable("user_notifications", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull(),
  type: varchar("type", { length: 50 }).default("system"),
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description"),
  read: boolean("read").default(false),
  relatedId: integer("related_id"),
  relatedType: varchar("related_type", { length: 50 }),
  eventKey: varchar("event_key", { length: 200 }),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertUserNotificationSchema = createInsertSchema(userNotifications).omit({ id: true, createdAt: true } as any);
export type UserNotification = typeof userNotifications.$inferSelect;
export type InsertUserNotification = z.infer<typeof insertUserNotificationSchema>;

// TASKS TABLE
export const tasks = pgTable("tasks", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  title: varchar("title", { length: 255 }).notNull(),
  programSlug: varchar("program_slug", { length: 60 }).notNull().default("wholesaling"),
  description: text("description"),
  type: varchar("type", { length: 80 }).default("general"),
  legacyTaskId: integer("legacy_task_id"),
  sourceDb: varchar("source_db", { length: 50 }),
  migrationBatchId: varchar("migration_batch_id", { length: 100 }),
  relatedEntityType: varchar("related_entity_type", { length: 50 }),
  relatedEntityId: integer("related_entity_id"),
  dueAt: timestamp("due_at"),
  completedAt: timestamp("completed_at"),
  priority: varchar("priority", { length: 20 }).default("medium"),
  status: varchar("status", { length: 20 }).default("open"),
  assignedToUserId: integer("assigned_to_user_id"),
  isRecurring: boolean("is_recurring").notNull().default(false),
  recurrenceRule: text("recurrence_rule"),
  createdBy: integer("created_by").notNull(),
  isPrivate: boolean("is_private").notNull().default(false),
  reminderSentAt: timestamp("reminder_sent_at"),
  overdueAlertSentAt: timestamp("overdue_alert_sent_at"),
  // Ticket 13 — triage + SLA columns
  slaDueAt: timestamp("sla_due_at"),
  escalatedAt: timestamp("escalated_at"),
  escalatedToUserId: integer("escalated_to_user_id"),
  triageStatus: varchar("triage_status", { length: 24 }).notNull().default("pending"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Ticket 13 — SLA rules: per task-type response targets with escalation routing.
export const taskSlaRules = pgTable("task_sla_rules", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  name: varchar("name", { length: 120 }).notNull(),
  taskType: varchar("task_type", { length: 80 }).notNull(),
  slaHours: integer("sla_hours").notNull(),
  escalationUserId: integer("escalation_user_id"),
  isActive: boolean("is_active").notNull().default(true),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});
export const insertTaskSlaRuleSchema = createInsertSchema(taskSlaRules).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type TaskSlaRule = typeof taskSlaRules.$inferSelect;
export type InsertTaskSlaRule = z.infer<typeof insertTaskSlaRuleSchema>;

// Ticket 13 — task audit: one immutable event per triage/escalation action.
export const taskAudit = pgTable("task_audit", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  taskId: integer("task_id").notNull(),
  action: varchar("action", { length: 40 }).notNull(),
  oldValue: text("old_value"),
  newValue: text("new_value"),
  reason: text("reason"),
  performedBy: integer("performed_by"),
  performedAt: timestamp("performed_at").defaultNow(),
});
export const insertTaskAuditSchema = createInsertSchema(taskAudit).omit({ id: true, performedAt: true } as any);
export type TaskAudit = typeof taskAudit.$inferSelect;
export type InsertTaskAudit = z.infer<typeof insertTaskAuditSchema>;

export const insertTaskSchema = createInsertSchema(tasks).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  reminderSentAt: true,
  overdueAlertSentAt: true,
} as any).extend({
  dueAt: z.coerce.date().nullable().optional(),
});
export type Task = typeof tasks.$inferSelect;
export type InsertTask = z.infer<typeof insertTaskSchema>;

// INTERNAL TEAM MESSAGES (never routed through Telnyx SMS)
export const internalMessages = pgTable("internal_messages", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  senderUserId: integer("sender_user_id").notNull(),
  recipientUserId: integer("recipient_user_id").notNull(),
  body: text("body").notNull(),
  relatedType: varchar("related_type", { length: 50 }),
  relatedId: integer("related_id"),
  readAt: timestamp("read_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertInternalMessageSchema = createInsertSchema(internalMessages).omit({ id: true, createdAt: true } as any);
export type InternalMessage = typeof internalMessages.$inferSelect;
export type InsertInternalMessage = z.infer<typeof insertInternalMessageSchema>;

// CALENDAR EVENTS (internal meetings)
export const calendarEvents = pgTable("calendar_events", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description"),
  startsAt: timestamp("starts_at").notNull(),
  endsAt: timestamp("ends_at"),
  meetingLink: text("meeting_link"),
  location: varchar("location", { length: 255 }),
  createdBy: integer("created_by").notNull(),
  relatedType: varchar("related_type", { length: 50 }),
  relatedId: integer("related_id"),
  inviteeUserIds: integer("invitee_user_ids").array().notNull().default([]),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertCalendarEventSchema = createInsertSchema(calendarEvents).omit({ id: true, createdAt: true, updatedAt: true } as any).extend({
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date().nullable().optional(),
});
export type CalendarEvent = typeof calendarEvents.$inferSelect;
export type InsertCalendarEvent = z.infer<typeof insertCalendarEventSchema>;

// OFFERS TABLE
export const offers = pgTable("offers", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  propertyId: integer("property_id").notNull(),
  userId: integer("user_id").notNull(),
  buyerName: varchar("buyer_name", { length: 255 }),
  sellerName: varchar("seller_name", { length: 255 }),
  offerAmount: decimal("offer_amount", { precision: 12, scale: 2 }).notNull(),
  status: varchar("status", { length: 50 }).default("pending"),
  sentDate: timestamp("sent_date"),
  responseDate: timestamp("response_date"),
  expirationDate: timestamp("expiration_date"),
  notes: text("notes"),
  documents: text("documents").array(),
  responseNotes: text("response_notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertOfferSchema = createInsertSchema(offers).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type Offer = typeof offers.$inferSelect;
export type InsertOffer = z.infer<typeof insertOfferSchema>;

export const workCategories = pgTable("work_categories", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  code: varchar("code", { length: 64 }).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  isActive: boolean("is_active").notNull().default(true),
  defaultHourlyRate: decimal("default_hourly_rate", { precision: 10, scale: 2 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertWorkCategorySchema = createInsertSchema(workCategories).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type WorkCategory = typeof workCategories.$inferSelect;
export type InsertWorkCategory = z.infer<typeof insertWorkCategorySchema>;

// TIMESHEET ENTRIES TABLE
export const timesheetEntries = pgTable("timesheet_entries", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull(),
  date: varchar("date", { length: 10 }).notNull(),
  employee: varchar("employee", { length: 255 }).notNull(),
  task: varchar("task", { length: 255 }).notNull(),
  categoryId: integer("category_id"),
  linkedEntityType: varchar("linked_entity_type", { length: 32 }),
  linkedEntityId: integer("linked_entity_id"),
  startTime: varchar("start_time", { length: 10 }).notNull(),
  endTime: varchar("end_time", { length: 10 }).notNull(),
  hours: decimal("hours", { precision: 5, scale: 2 }).notNull(),
  payableHours: decimal("payable_hours", { precision: 5, scale: 2 }),
  hourlyRate: decimal("hourly_rate", { precision: 10, scale: 2 }).default("50"),
  status: varchar("status", { length: 20 }).notNull().default("draft"),
  approvedByUserId: integer("approved_by_user_id"),
  approvedAt: timestamp("approved_at"),
  paidAt: timestamp("paid_at"),
  anomalyFlags: text("anomaly_flags").array(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertTimesheetEntrySchema = createInsertSchema(timesheetEntries).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type TimesheetEntry = typeof timesheetEntries.$inferSelect;
export type InsertTimesheetEntry = z.infer<typeof insertTimesheetEntrySchema>;

export const timeClockSessions = pgTable("time_clock_sessions", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull(),
  employee: varchar("employee", { length: 255 }).notNull(),
  task: varchar("task", { length: 255 }).default("General").notNull(),
  clockInAt: timestamp("clock_in_at").notNull(),
  clockOutAt: timestamp("clock_out_at"),
  tzOffsetMinutes: integer("tz_offset_minutes").notNull(),
  autoStarted: boolean("auto_started").default(true),
  autoClosed: boolean("auto_closed").notNull().default(false),
  autoClosedReason: text("auto_closed_reason"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertTimeClockSessionSchema = createInsertSchema(timeClockSessions).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type TimeClockSession = typeof timeClockSessions.$inferSelect;
export type InsertTimeClockSession = z.infer<typeof insertTimeClockSessionSchema>;

export const workerProfiles = pgTable("worker_profiles", {
  userId: integer("user_id").primaryKey(),
  workerType: varchar("worker_type", { length: 20 }).notNull().default("employee"),
  payType: varchar("pay_type", { length: 20 }).notNull().default("hourly"),
  defaultHourlyRate: decimal("default_hourly_rate", { precision: 10, scale: 2 }),
  salaryAmount: decimal("salary_amount", { precision: 12, scale: 2 }),
  isActive: boolean("is_active").notNull().default(true),
  effectiveFrom: date("effective_from"),
  effectiveTo: date("effective_to"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertWorkerProfileSchema = createInsertSchema(workerProfiles).omit({ createdAt: true, updatedAt: true } as any);
export type WorkerProfile = typeof workerProfiles.$inferSelect;
export type InsertWorkerProfile = z.infer<typeof insertWorkerProfileSchema>;

export const categoryRateOverrides = pgTable("category_rate_overrides", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull(),
  categoryId: integer("category_id").notNull(),
  hourlyRate: decimal("hourly_rate", { precision: 10, scale: 2 }),
  costRate: decimal("cost_rate", { precision: 10, scale: 2 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertCategoryRateOverrideSchema = createInsertSchema(categoryRateOverrides).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type CategoryRateOverride = typeof categoryRateOverrides.$inferSelect;
export type InsertCategoryRateOverride = z.infer<typeof insertCategoryRateOverrideSchema>;

export const payPeriods = pgTable("pay_periods", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  status: varchar("status", { length: 20 }).notNull().default("open"),
  createdByUserId: integer("created_by_user_id"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertPayPeriodSchema = createInsertSchema(payPeriods).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type PayPeriod = typeof payPeriods.$inferSelect;
export type InsertPayPeriod = z.infer<typeof insertPayPeriodSchema>;

export const approvalEvents = pgTable("approval_events", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  entityType: varchar("entity_type", { length: 32 }).notNull(),
  entityId: integer("entity_id").notNull(),
  action: varchar("action", { length: 32 }).notNull(),
  byUserId: integer("by_user_id"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertApprovalEventSchema = createInsertSchema(approvalEvents).omit({ id: true, createdAt: true } as any);
export type ApprovalEvent = typeof approvalEvents.$inferSelect;
export type InsertApprovalEvent = z.infer<typeof insertApprovalEventSchema>;

export const commissionEvents = pgTable("commission_events", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  sourceType: varchar("source_type", { length: 20 }).notNull(),
  sourceId: integer("source_id").notNull(),
  milestone: varchar("milestone", { length: 40 }).notNull(),
  eventDate: date("event_date").notNull(),
  grossAmount: decimal("gross_amount", { precision: 12, scale: 2 }),
  currency: varchar("currency", { length: 8 }).notNull().default("USD"),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertCommissionEventSchema = createInsertSchema(commissionEvents).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type CommissionEvent = typeof commissionEvents.$inferSelect;
export type InsertCommissionEvent = z.infer<typeof insertCommissionEventSchema>;

export const dealParticipants = pgTable("deal_participants", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  sourceType: varchar("source_type", { length: 20 }).notNull(),
  sourceId: integer("source_id").notNull(),
  userId: integer("user_id").notNull(),
  role: varchar("role", { length: 32 }).notNull(),
  splitPct: decimal("split_pct", { precision: 5, scale: 2 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertDealParticipantSchema = createInsertSchema(dealParticipants).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type DealParticipant = typeof dealParticipants.$inferSelect;
export type InsertDealParticipant = z.infer<typeof insertDealParticipantSchema>;

export const commissionLedgerEntries = pgTable("commission_ledger_entries", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  eventId: integer("event_id").notNull(),
  userId: integer("user_id").notNull(),
  amount: decimal("amount", { precision: 12, scale: 2 }).notNull().default("0"),
  status: varchar("status", { length: 20 }).notNull().default("draft"),
  ruleSnapshot: jsonb("rule_snapshot"),
  approvedByUserId: integer("approved_by_user_id"),
  approvedAt: timestamp("approved_at"),
  paidAt: timestamp("paid_at"),
  disputedReason: text("disputed_reason"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertCommissionLedgerEntrySchema = createInsertSchema(commissionLedgerEntries).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type CommissionLedgerEntry = typeof commissionLedgerEntries.$inferSelect;
export type InsertCommissionLedgerEntry = z.infer<typeof insertCommissionLedgerEntrySchema>;

// COMMISSION SNAPSHOTS — per-agent underwriting of their own payout on an
// opportunity (side %, referral, split, annual cap rollover, fees, tax
// reserve). Server recomputes the money columns from inputs via
// computeCommissionMath so stored projections are authoritative.
export const commissionSnapshots = pgTable("commission_snapshots", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  opportunityId: integer("opportunity_id").notNull(),
  userId: integer("user_id").notNull(),
  label: varchar("label", { length: 120 }),
  dealType: varchar("deal_type", { length: 40 }).notNull().default("standard_sale"),
  side: varchar("side", { length: 20 }).notNull().default("listing"),
  salePrice: decimal("sale_price", { precision: 12, scale: 2 }),
  assignmentFee: decimal("assignment_fee", { precision: 12, scale: 2 }),
  listingCommissionPct: decimal("listing_commission_pct", { precision: 6, scale: 2 }),
  buyerAgentPct: decimal("buyer_agent_pct", { precision: 6, scale: 2 }),
  referralOutPct: decimal("referral_out_pct", { precision: 6, scale: 2 }),
  agentSplitPct: decimal("agent_split_pct", { precision: 6, scale: 2 }),
  annualCap: decimal("annual_cap", { precision: 12, scale: 2 }),
  companyDollarYtd: decimal("company_dollar_ytd", { precision: 12, scale: 2 }),
  transactionFeeFlat: decimal("transaction_fee_flat", { precision: 12, scale: 2 }),
  taxReservePct: decimal("tax_reserve_pct", { precision: 6, scale: 2 }),
  grossCommission: decimal("gross_commission", { precision: 12, scale: 2 }),
  referralFee: decimal("referral_fee", { precision: 12, scale: 2 }),
  companyDollar: decimal("company_dollar", { precision: 12, scale: 2 }),
  capPortionToAgent: decimal("cap_portion_to_agent", { precision: 12, scale: 2 }),
  agentNet: decimal("agent_net", { precision: 12, scale: 2 }),
  afterTax: decimal("after_tax", { precision: 12, scale: 2 }),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertCommissionSnapshotSchema = createInsertSchema(commissionSnapshots).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type CommissionSnapshot = typeof commissionSnapshots.$inferSelect;
export type InsertCommissionSnapshot = z.infer<typeof insertCommissionSnapshotSchema>;

// GLOBAL ACTIVITY LOG TABLE (company-wide activity visible to all team members)
export const globalActivityLogs = pgTable("global_activity_logs", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull(),
  action: varchar("action", { length: 255 }).notNull(),
  description: text("description"),
  metadata: text("metadata"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertGlobalActivityLogSchema = createInsertSchema(globalActivityLogs).omit({ id: true, createdAt: true } as any);
export type GlobalActivityLog = typeof globalActivityLogs.$inferSelect;
export type InsertGlobalActivityLog = z.infer<typeof insertGlobalActivityLogSchema>;

export const authAuditLogs = pgTable("auth_audit_logs", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  action: varchar("action", { length: 100 }).notNull(),
  outcome: varchar("outcome", { length: 50 }).notNull(),
  userId: integer("user_id"),
  email: varchar("email", { length: 255 }),
  ip: varchar("ip", { length: 100 }),
  userAgent: text("user_agent"),
  metadata: text("metadata"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertAuthAuditLogSchema = createInsertSchema(authAuditLogs).omit({ id: true, createdAt: true } as any);
export type AuthAuditLog = typeof authAuditLogs.$inferSelect;
export type InsertAuthAuditLog = z.infer<typeof insertAuthAuditLogSchema>;

// BUYERS TABLE (Cash Buyers CRM)
//
// BUYER_PIPELINE: relationship stages distinct from the legacy `status`
// string. Pipeline drives deal-matching eligibility and calling automations;
// do_not_contact is enforced server-side on the dialer, quick-log, and
// messaging paths.
export const BUYER_PIPELINE = [
  "new", "attempting_contact", "contacted", "qualified", "active_buyer",
  "offer_submitted", "under_contract", "closed", "nurture", "do_not_contact",
] as const;
export type BuyerPipelineStage = (typeof BUYER_PIPELINE)[number];

export const INTEREST_LEVELS = ["hot", "warm", "cold", "not_a_fit"] as const;
export type InterestLevel = (typeof INTEREST_LEVELS)[number];

export const buyers = pgTable("buyers", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  name: varchar("name", { length: 255 }).notNull(),
  company: varchar("company", { length: 255 }),
  email: varchar("email", { length: 255 }),
  phone: varchar("phone", { length: 20 }),
  preferredPropertyTypes: text("preferred_property_types").array(),
  preferredAreas: text("preferred_areas").array(),
  minBudget: decimal("min_budget", { precision: 12, scale: 2 }),
  maxBudget: decimal("max_budget", { precision: 12, scale: 2 }),
  zipCodes: text("zip_codes").array(),
  minPrice: decimal("min_price", { precision: 12, scale: 2 }),
  maxPrice: decimal("max_price", { precision: 12, scale: 2 }),
  minBeds: integer("min_beds"),
  maxBeds: integer("max_beds"),
  propertyTypes: text("property_types").array(),
  dealsPerMonth: integer("deals_per_month"),
  proofOfFunds: boolean("proof_of_funds").default(false),
  proofOfFundsVerifiedAt: timestamp("proof_of_funds_verified_at"),
  proofOfFundsNotes: text("proof_of_funds_notes"),
  isVip: boolean("is_vip").default(false),
  status: varchar("status", { length: 50 }).default("active"),
  // Buyer pipeline (migration 0074)
  buyerStatus: varchar("buyer_status", { length: 32 }).notNull().default("new"),
  ownerUserId: integer("owner_user_id"),
  nextAction: text("next_action"),
  nextActionAt: timestamp("next_action_at", { withTimezone: true }),
  lastCallDisposition: varchar("last_call_disposition", { length: 50 }),
  interestLevel: varchar("interest_level", { length: 20 }),
  callConsent: boolean("call_consent"),
  smsConsent: boolean("sms_consent"),
  emailConsent: boolean("email_consent"),
  consentSource: varchar("consent_source", { length: 120 }),
  consentAt: timestamp("consent_at", { withTimezone: true }),
  totalDeals: integer("total_deals").default(0),
  totalRevenue: decimal("total_revenue", { precision: 12, scale: 2 }).default("0"),
  notes: text("notes"),
  tags: text("tags").array(),
  lastContactDate: timestamp("last_contact_date"),
  dedupeKey: varchar("dedupe_key", { length: 400 }),
  doNotCall: boolean("do_not_call").notNull().default(false),
  dncUpdatedAt: timestamp("dnc_updated_at", { withTimezone: true }),
  programSlug: varchar("program_slug", { length: 60 }).notNull().default("wholesaling"),
  // Ticket 17: review-queue flags for suspected test/duplicate entries.
  isSuspectedTest: boolean("is_suspected_test").notNull().default(false),
  duplicateOf: integer("duplicate_of"),
  reviewDecision: varchar("review_decision", { length: 16 }),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  reviewedBy: integer("reviewed_by"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertBuyerSchema = createInsertSchema(buyers).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type Buyer = typeof buyers.$inferSelect;
export type InsertBuyer = z.infer<typeof insertBuyerSchema>;

// BUYER COMMUNICATIONS TABLE
export const buyerCommunications = pgTable("buyer_communications", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  buyerId: integer("buyer_id").notNull(),
  userId: integer("user_id").notNull(),
  type: varchar("type", { length: 50 }).notNull(),
  subject: varchar("subject", { length: 255 }),
  content: text("content"),
  direction: varchar("direction", { length: 20 }).default("outbound"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertBuyerCommunicationSchema = createInsertSchema(buyerCommunications).omit({ id: true, createdAt: true } as any);
export type BuyerCommunication = typeof buyerCommunications.$inferSelect;
export type InsertBuyerCommunication = z.infer<typeof insertBuyerCommunicationSchema>;

// TICKET 17 — BUYER QUALIFICATION WORKFLOW TABLES
// Per-buyer qualification state. relationship_stage is the qualification funnel,
// distinct from buyers.buyer_status (the 0074 buyer pipeline).
export const buyerQualification = pgTable("buyer_qualification", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  buyerId: integer("buyer_id").notNull().unique(),
  ownerUserId: integer("owner_user_id"),
  relationshipStage: varchar("relationship_stage", { length: 32 }).notNull().default("new"),
  lastContactAt: timestamp("last_contact_at", { withTimezone: true }),
  nextAction: text("next_action"),
  nextActionAt: timestamp("next_action_at", { withTimezone: true }),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertBuyerQualificationSchema = createInsertSchema(buyerQualification).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type BuyerQualification = typeof buyerQualification.$inferSelect;
export type InsertBuyerQualification = z.infer<typeof insertBuyerQualificationSchema>;

// Log of every outreach attempt and its result.
export const buyerOutreachLog = pgTable("buyer_outreach_log", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  buyerId: integer("buyer_id").notNull(),
  userId: integer("user_id"),
  channel: varchar("channel", { length: 16 }).notNull(),
  outcome: varchar("outcome", { length: 64 }),
  notes: text("notes"),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).defaultNow(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertBuyerOutreachLogSchema = createInsertSchema(buyerOutreachLog).omit({ id: true, createdAt: true } as any);
export type BuyerOutreachLog = typeof buyerOutreachLog.$inferSelect;
export type InsertBuyerOutreachLog = z.infer<typeof insertBuyerOutreachLogSchema>;

// Confirmed buy-box criteria. Deal alerts may ONLY target buyers with a
// confirmed buy-box — never the full list.
export const buyerBuybox = pgTable("buyer_buybox", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  buyerId: integer("buyer_id").notNull().unique(),
  markets: text("markets").array().notNull().default([]),
  assetTypes: text("asset_types").array().notNull().default([]),
  minPrice: decimal("min_price", { precision: 12, scale: 2 }),
  maxPrice: decimal("max_price", { precision: 12, scale: 2 }),
  strategy: varchar("strategy", { length: 64 }),
  buyboxConfirmed: boolean("buybox_confirmed").notNull().default(false),
  proofOfFundsVerified: boolean("proof_of_funds_verified").notNull().default(false),
  proofOfFundsAt: timestamp("proof_of_funds_at", { withTimezone: true }),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertBuyerBuyboxSchema = createInsertSchema(buyerBuybox).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type BuyerBuybox = typeof buyerBuybox.$inferSelect;
export type InsertBuyerBuybox = z.infer<typeof insertBuyerBuyboxSchema>;

// DEAL ASSIGNMENTS TABLE (Linking buyers to properties for closing)
export const dealAssignments = pgTable("deal_assignments", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  propertyId: integer("property_id").notNull(),
  buyerId: integer("buyer_id").notNull(),
  contractId: integer("contract_id"),
  assignmentFee: decimal("assignment_fee", { precision: 12, scale: 2 }),
  purchasePrice: decimal("purchase_price", { precision: 12, scale: 2 }),
  assignedPrice: decimal("assigned_price", { precision: 12, scale: 2 }),
  status: varchar("status", { length: 50 }).default("pending"),
  closingDate: timestamp("closing_date"),
  titleCompany: varchar("title_company", { length: 255 }),
  earnestMoneyReceived: boolean("earnest_money_received").default(false),
  titleCleared: boolean("title_cleared").default(false),
  closingScheduled: boolean("closing_scheduled").default(false),
  documentsComplete: boolean("documents_complete").default(false),
  payoutReceived: boolean("payout_received").default(false),
  payoutAmount: decimal("payout_amount", { precision: 12, scale: 2 }),
  programSlug: varchar("program_slug", { length: 60 }).notNull().default("wholesaling"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertDealAssignmentSchema = createInsertSchema(dealAssignments).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type DealAssignment = typeof dealAssignments.$inferSelect;
export type InsertDealAssignment = z.infer<typeof insertDealAssignmentSchema>;

// PAYMENTS TABLE (P0 slice 3, migration 0082): internal record of money
// actually received. Closed = paid is enforced against a linked row here
// (amount > 0). Internal recording only — no external billing/checkout.
// Rows are immutable through the API (no PATCH/DELETE route).
export const payments = pgTable("payments", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  programSlug: varchar("program_slug", { length: 60 }).notNull().default("wholesaling"),
  opportunityId: integer("opportunity_id"),
  universalOpportunityId: integer("universal_opportunity_id"),
  leadId: integer("lead_id"),
  contractId: integer("contract_id"),
  contractDocumentId: integer("contract_document_id"),
  dealAssignmentId: integer("deal_assignment_id"),
  amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
  paidAt: timestamp("paid_at", { withTimezone: true }).notNull().defaultNow(),
  recordedBy: integer("recorded_by"),
  method: varchar("method", { length: 50 }),
  reference: varchar("reference", { length: 255 }),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});

export const insertPaymentSchema = createInsertSchema(payments).omit({ id: true, createdAt: true } as any);
export type Payment = typeof payments.$inferSelect;
export type InsertPayment = z.infer<typeof insertPaymentSchema>;

// CALL LOGS TABLE (Dialer)
export const callLogs = pgTable("call_logs", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull(),
  direction: varchar("direction", { length: 20 }).notNull(),
  number: varchar("number", { length: 20 }).notNull(),
  contactId: integer("contact_id"),
  leadId: integer("lead_id"),
  status: varchar("status", { length: 50 }).notNull(),
  disposition: varchar("disposition", { length: 50 }),
  note: text("note"),
  startedAt: timestamp("started_at").defaultNow(),
  endedAt: timestamp("ended_at"),
  durationMs: integer("duration_ms"),
  errorCode: varchar("error_code", { length: 50 }),
  errorMessage: text("error_message"),
  metadata: text("metadata"),
  callControlId: varchar("call_control_id", { length: 255 }),
  aiAssistantId: varchar("ai_assistant_id", { length: 100 }),
  transcript: text("transcript"),
  aiQualified: boolean("ai_qualified").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertCallLogSchema = createInsertSchema(callLogs).omit({ id: true, createdAt: true } as any);
export type CallLog = typeof callLogs.$inferSelect;
export type InsertCallLog = z.infer<typeof insertCallLogSchema>;

export const callMedia = pgTable("call_media", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull(),
  callLogId: integer("call_log_id"),
  kind: varchar("kind", { length: 20 }).notNull(),
  e164: varchar("e164", { length: 20 }),
  storageKey: text("storage_key"),
  providerUrl: text("provider_url"),
  providerSid: varchar("provider_sid", { length: 64 }),
  mimeType: varchar("mime_type", { length: 100 }),
  durationSeconds: integer("duration_seconds"),
  transcript: text("transcript"),
  isRead: boolean("is_read").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertCallMediaSchema = createInsertSchema(callMedia).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type CallMedia = typeof callMedia.$inferSelect;
export type InsertCallMedia = z.infer<typeof insertCallMediaSchema>;

export const numberReputation = pgTable("number_reputation", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull(),
  e164: varchar("e164", { length: 20 }).notNull(),
  label: varchar("label", { length: 20 }).notNull(),
  reason: text("reason"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertNumberReputationSchema = createInsertSchema(numberReputation).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type NumberReputation = typeof numberReputation.$inferSelect;
export type InsertNumberReputation = z.infer<typeof insertNumberReputationSchema>;

export const callNotes = pgTable("call_notes", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull(),
  callLogId: integer("call_log_id").notNull(),
  disposition: varchar("disposition", { length: 50 }),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertCallNotesSchema = createInsertSchema(callNotes).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type CallNotes = typeof callNotes.$inferSelect;
export type InsertCallNotes = z.infer<typeof insertCallNotesSchema>;

export const underwritingTemplates = pgTable("underwriting_templates", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull(),
  name: varchar("name", { length: 120 }).notNull(),
  configJson: text("config_json").notNull().default("{}"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertUnderwritingTemplateSchema = createInsertSchema(underwritingTemplates).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type UnderwritingTemplate = typeof underwritingTemplates.$inferSelect;
export type InsertUnderwritingTemplate = z.infer<typeof insertUnderwritingTemplateSchema>;

export const playgroundPropertySessions = pgTable("playground_property_sessions", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  address: varchar("address", { length: 500 }).notNull(),
  addressKey: text("address_key").notNull(),
  propertyType: varchar("property_type", { length: 50 }),
  currentUrl: text("current_url"),
  tagsJson: text("tags_json").notNull().default("[]"),
  bookmarksJson: text("bookmarks_json").notNull().default("[]"),
  checklistJson: text("checklist_json").notNull().default("{}"),
  notesJson: text("notes_json").notNull().default("[]"),
  underwritingJson: text("underwriting_json").notNull().default("{}"),
  leadId: integer("lead_id"),
  propertyId: integer("property_id"),
  assignedTo: integer("assigned_to"),
  assignmentDueAt: timestamp("assignment_due_at"),
  assignmentStatus: varchar("assignment_status", { length: 50 }),
  createdBy: integer("created_by").notNull(),
  updatedBy: integer("updated_by"),
  lastOpenedBy: integer("last_opened_by"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
  lastOpenedAt: timestamp("last_opened_at").defaultNow(),
});

export const insertPlaygroundPropertySessionSchema = createInsertSchema(playgroundPropertySessions).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
} as any);
export type PlaygroundPropertySession = typeof playgroundPropertySessions.$inferSelect;
export type InsertPlaygroundPropertySession = z.infer<typeof insertPlaygroundPropertySessionSchema>;

export const companies = pgTable("companies", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  teamId: integer("team_id").notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  companyType: varchar("company_type", { length: 50 }),
  website: varchar("website", { length: 500 }),
  phone: varchar("phone", { length: 32 }),
  email: varchar("email", { length: 255 }),
  address: text("address"),
  notes: text("notes"),
  tags: text("tags").array(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertCompanySchema = createInsertSchema(companies).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type Company = typeof companies.$inferSelect;
export type InsertCompany = z.infer<typeof insertCompanySchema>;

export const companyPeople = pgTable("company_people", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  teamId: integer("team_id").notNull(),
  companyId: integer("company_id").notNull(),
  contactId: integer("contact_id").notNull(),
  title: varchar("title", { length: 120 }),
  isPrimary: boolean("is_primary").default(false),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertCompanyPersonSchema = createInsertSchema(companyPeople).omit({ id: true, createdAt: true } as any);
export type CompanyPerson = typeof companyPeople.$inferSelect;
export type InsertCompanyPerson = z.infer<typeof insertCompanyPersonSchema>;

export const companyLinks = pgTable("company_links", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  teamId: integer("team_id").notNull(),
  companyId: integer("company_id").notNull(),
  entityType: varchar("entity_type", { length: 50 }).notNull(),
  entityId: integer("entity_id").notNull(),
  role: varchar("role", { length: 50 }),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertCompanyLinkSchema = createInsertSchema(companyLinks).omit({ id: true, createdAt: true } as any);
export type CompanyLink = typeof companyLinks.$inferSelect;
export type InsertCompanyLink = z.infer<typeof insertCompanyLinkSchema>;

export const documents = pgTable("documents", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  teamId: integer("team_id").notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  kind: varchar("kind", { length: 50 }),
  mimeType: varchar("mime_type", { length: 120 }).notNull(),
  sizeBytes: integer("size_bytes"),
  storageKey: text("storage_key").notNull(),
  sha256: varchar("sha256", { length: 64 }),
  tags: text("tags").array(),
  isPrivate: boolean("is_private").default(false),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertDocumentSchema = createInsertSchema(documents).omit({ id: true, createdAt: true, updatedAt: true } as any);

export type Document = typeof documents.$inferSelect;
export type InsertDocument = z.infer<typeof insertDocumentSchema>;

export const documentLinks = pgTable("document_links", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  teamId: integer("team_id").notNull(),
  documentId: integer("document_id").notNull(),
  entityType: varchar("entity_type", { length: 50 }).notNull(),
  entityId: integer("entity_id").notNull(),
  relation: varchar("relation", { length: 50 }),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertDocumentLinkSchema = createInsertSchema(documentLinks).omit({ id: true, createdAt: true } as any);
export type DocumentLink = typeof documentLinks.$inferSelect;
export type InsertDocumentLink = z.infer<typeof insertDocumentLinkSchema>;

export const vaultDocumentVersions = pgTable("vault_document_versions", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  teamId: integer("team_id").notNull(),
  documentId: integer("document_id").notNull(),
  version: integer("version").notNull(),
  storageKey: text("storage_key").notNull(),
  mimeType: varchar("mime_type", { length: 120 }).notNull(),
  sizeBytes: integer("size_bytes"),
  sha256: varchar("sha256", { length: 64 }),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertVaultDocumentVersionSchema = createInsertSchema(vaultDocumentVersions).omit({ id: true, createdAt: true } as any);
export type VaultDocumentVersion = typeof vaultDocumentVersions.$inferSelect;
export type InsertVaultDocumentVersion = z.infer<typeof insertVaultDocumentVersionSchema>;

export const automations = pgTable("automations", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  teamId: integer("team_id").notNull(),
  name: varchar("name", { length: 120 }).notNull(),
  description: text("description"),
  enabled: boolean("enabled").default(false), // draft by default; explicit enable only
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertAutomationSchema = createInsertSchema(automations).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type Automation = typeof automations.$inferSelect;
export type InsertAutomation = z.infer<typeof insertAutomationSchema>;

export const automationTriggers = pgTable("automation_triggers", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  teamId: integer("team_id").notNull(),
  automationId: integer("automation_id").notNull(),
  eventType: varchar("event_type", { length: 80 }).notNull(),
  configJson: text("config_json").notNull().default("{}"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertAutomationTriggerSchema = createInsertSchema(automationTriggers).omit({ id: true, createdAt: true } as any);
export type AutomationTrigger = typeof automationTriggers.$inferSelect;
export type InsertAutomationTrigger = z.infer<typeof insertAutomationTriggerSchema>;

export const automationConditions = pgTable("automation_conditions", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  teamId: integer("team_id").notNull(),
  automationId: integer("automation_id").notNull(),
  configJson: text("config_json").notNull().default("{}"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertAutomationConditionSchema = createInsertSchema(automationConditions).omit({ id: true, createdAt: true } as any);
export type AutomationCondition = typeof automationConditions.$inferSelect;
export type InsertAutomationCondition = z.infer<typeof insertAutomationConditionSchema>;

export const automationActions = pgTable("automation_actions", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  teamId: integer("team_id").notNull(),
  automationId: integer("automation_id").notNull(),
  actionType: varchar("action_type", { length: 80 }).notNull(),
  configJson: text("config_json").notNull().default("{}"),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertAutomationActionSchema = createInsertSchema(automationActions).omit({ id: true, createdAt: true } as any);
export type AutomationAction = typeof automationActions.$inferSelect;
export type InsertAutomationAction = z.infer<typeof insertAutomationActionSchema>;

export const automationRuns = pgTable("automation_runs", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  teamId: integer("team_id").notNull(),
  automationId: integer("automation_id").notNull(),
  eventType: varchar("event_type", { length: 80 }).notNull(),
  eventJson: text("event_json").notNull(),
  status: varchar("status", { length: 20 }).notNull(),
  error: text("error"),
  deliveryId: varchar("delivery_id", { length: 36 }),
  createdAt: timestamp("created_at").defaultNow(),
  finishedAt: timestamp("finished_at"),
});

export const insertAutomationRunSchema = createInsertSchema(automationRuns).omit({ id: true, createdAt: true } as any);
export type AutomationRun = typeof automationRuns.$inferSelect;
export type InsertAutomationRun = z.infer<typeof insertAutomationRunSchema>;

export const auditEvents = pgTable("audit_events", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  teamId: integer("team_id").notNull(),
  actorUserId: integer("actor_user_id"),
  entityType: varchar("entity_type", { length: 50 }).notNull(),
  entityId: integer("entity_id"),
  action: varchar("action", { length: 80 }).notNull(),
  beforeJson: text("before_json"),
  afterJson: text("after_json"),
  diffJson: text("diff_json"),
  ip: varchar("ip", { length: 64 }),
  userAgent: text("user_agent"),
  requestId: varchar("request_id", { length: 64 }),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertAuditEventSchema = createInsertSchema(auditEvents).omit({ id: true, createdAt: true } as any);
export type AuditEvent = typeof auditEvents.$inferSelect;
export type InsertAuditEvent = z.infer<typeof insertAuditEventSchema>;

// OPPORTUNITY PARTIES TABLE
export const opportunityParties = pgTable("opportunity_parties", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  opportunityId: integer("opportunity_id").notNull(),
  contactId: integer("contact_id"),
  role: varchar("role", { length: 32 }).notNull(),
  name: varchar("name", { length: 255 }),
  email: varchar("email", { length: 255 }),
  phone: varchar("phone", { length: 20 }),
  company: varchar("company", { length: 255 }),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertOpportunityPartySchema = createInsertSchema(opportunityParties).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type OpportunityParty = typeof opportunityParties.$inferSelect;
export type InsertOpportunityParty = z.infer<typeof insertOpportunityPartySchema>;

// PUBLIC LISTINGS TABLE
export const publicListings = pgTable("public_listings", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  opportunityId: integer("opportunity_id").notNull(),
  slug: varchar("slug", { length: 255 }).notNull().unique(),
  token: varchar("token", { length: 255 }).notNull().unique(),
  status: varchar("status", { length: 50 }).default("draft").notNull(),
  visibility: varchar("visibility", { length: 20 }).default("link_only").notNull(),
  passwordHash: varchar("password_hash", { length: 255 }),
  title: varchar("title", { length: 255 }),
  description: text("description"),
  exposeAddress: boolean("expose_address").default(false).notNull(),
  exposeComps: boolean("expose_comps").default(false).notNull(),
  exposeFinancials: boolean("expose_financials").default(false).notNull(),
  exposeDocs: boolean("expose_docs").default(false).notNull(),
  contactName: varchar("contact_name", { length: 255 }),
  contactEmail: varchar("contact_email", { length: 255 }),
  contactPhone: varchar("contact_phone", { length: 20 }),
  viewCount: integer("view_count").default(0).notNull(),
  passwordAttempts: integer("password_attempts").default(0).notNull(),
  passwordLockedUntil: timestamp("password_locked_until"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
  publishedAt: timestamp("published_at"),
  expiresAt: timestamp("expires_at"),
});

export const insertPublicListingSchema = createInsertSchema(publicListings).omit({ id: true, createdAt: true, updatedAt: true, viewCount: true, passwordAttempts: true } as any);
export type PublicListing = typeof publicListings.$inferSelect;
export type InsertPublicListing = z.infer<typeof insertPublicListingSchema>;

// BUYER INQUIRIES TABLE
export const buyerInquiries = pgTable("buyer_inquiries", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  listingId: integer("listing_id").notNull(),
  opportunityId: integer("opportunity_id").notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  email: varchar("email", { length: 255 }),
  phone: varchar("phone", { length: 20 }),
  company: varchar("company", { length: 255 }),
  buyerType: varchar("buyer_type", { length: 50 }),
  message: text("message"),
  offerAmount: decimal("offer_amount", { precision: 12, scale: 2 }),
  proofOfFundsUrl: varchar("pof_url", { length: 500 }),
  status: varchar("status", { length: 50 }).default("new").notNull(),
  assignedToUserId: integer("assigned_to_user_id"),
  notes: text("notes"),
  ip: varchar("ip", { length: 50 }),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertBuyerInquirySchema = createInsertSchema(buyerInquiries).omit({ id: true, createdAt: true, updatedAt: true, status: true, assignedToUserId: true, notes: true } as any);
export type BuyerInquiry = typeof buyerInquiries.$inferSelect;
export type InsertBuyerInquiry = z.infer<typeof insertBuyerInquirySchema>;

// OPPORTUNITY EVENTS TABLE (audit trail)
export const opportunityEvents = pgTable("opportunity_events", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  opportunityId: integer("opportunity_id").notNull(),
  eventType: varchar("event_type", { length: 100 }).notNull(),
  actorType: varchar("actor_type", { length: 50 }).default("user"),
  actorUserId: integer("actor_user_id"),
  actorContactId: integer("actor_contact_id"),
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description"),
  metadataJson: text("metadata_json"),
  ip: varchar("ip", { length: 50 }),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertOpportunityEventSchema = createInsertSchema(opportunityEvents).omit({ id: true, createdAt: true } as any);
export type OpportunityEvent = typeof opportunityEvents.$inferSelect;
export type InsertOpportunityEvent = z.infer<typeof insertOpportunityEventSchema>;

// BUYER OFFERS TABLE (deal-execution offer management)
export const buyerOffers = pgTable("buyer_offers", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  opportunityId: integer("opportunity_id").notNull(),
  buyerInquiryId: integer("buyer_inquiry_id"),
  buyerContactId: integer("buyer_contact_id"),
  amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
  earnestMoney: decimal("earnest_money", { precision: 12, scale: 2 }),
  financingType: varchar("financing_type", { length: 50 }),
  closeBy: timestamp("close_by"),
  terms: text("terms"),
  assignmentTerms: text("assignment_terms"),
  notes: text("notes"),
  status: varchar("status", { length: 50 }).default("received").notNull(),
  version: integer("version").default(1).notNull(),
  parentOfferId: integer("parent_offer_id"),
  superseded: boolean("superseded").default(false).notNull(),
  createdBy: integer("created_by").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertBuyerOfferSchema = createInsertSchema(buyerOffers).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type BuyerOffer = typeof buyerOffers.$inferSelect;
export type InsertBuyerOffer = z.infer<typeof insertBuyerOfferSchema>;


// VIDEO MEETINGS (Phase 9)
export const videoMeetings = pgTable("video_meetings", {
  id: serial("id").primaryKey(),
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description"),
  status: varchar("status", { length: 20 }).notNull().default("scheduled"), // scheduled, live, ended, canceled
  hostUserId: integer("host_user_id").notNull(),
  externalRoomId: varchar("external_room_id", { length: 100 }),
  joinUrlHost: text("join_url_host"),
  joinUrlGuest: text("join_url_guest"),
  relatedEntityType: varchar("related_entity_type", { length: 50 }),
  relatedEntityId: integer("related_entity_id"),
  startsAt: timestamp("starts_at"),
  endsAt: timestamp("ends_at"),
  notes: text("notes"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const videoMeetingParticipants = pgTable("video_meeting_participants", {
  id: serial("id").primaryKey(),
  meetingId: integer("meeting_id").notNull(),
  contactId: integer("contact_id"),
  name: varchar("name", { length: 255 }),
  email: varchar("email", { length: 255 }),
  role: varchar("role", { length: 50 }).notNull().default("guest"), // host, guest, buyer, seller, investor, title, attorney
  inviteStatus: varchar("invite_status", { length: 20 }).notNull().default("pending"), // pending, accepted, declined, joined
  joinedAt: timestamp("joined_at"),
  leftAt: timestamp("left_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const videoMeetingEvents = pgTable("video_meeting_events", {
  id: serial("id").primaryKey(),
  meetingId: integer("meeting_id").notNull(),
  eventType: varchar("event_type", { length: 50 }).notNull(), // created, invite_sent, joined, left, ended, recording_ready
  participantId: integer("participant_id"),
  metadata: text("metadata"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertVideoMeetingSchema = createInsertSchema(videoMeetings).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type VideoMeeting = typeof videoMeetings.$inferSelect;
export type InsertVideoMeeting = z.infer<typeof insertVideoMeetingSchema>;

export const insertVideoMeetingParticipantSchema = createInsertSchema(videoMeetingParticipants).omit({ id: true, createdAt: true } as any);
export type VideoMeetingParticipant = typeof videoMeetingParticipants.$inferSelect;

// APP SETTINGS — DB override layer for env-driven config (e.g. AI assistant ID).
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value"),
  updatedBy: integer("updated_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export type AppSetting = typeof appSettings.$inferSelect;

// SMS MESSAGES — persisted outbound/inbound rows for conversation threads.
export const smsMessages = pgTable("crm_sms_messages", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id"),
  leadId: integer("lead_id"),
  buyerId: integer("buyer_id"),
  direction: varchar("direction", { length: 10 }).notNull().default("outbound"),
  fromNumber: varchar("from_number", { length: 20 }),
  toNumber: varchar("to_number", { length: 20 }),
  body: text("body"),
  status: varchar("status", { length: 30 }).notNull().default("queued"),
  providerMessageId: varchar("provider_message_id", { length: 128 }),
  metadata: text("metadata"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export type SmsMessage = typeof smsMessages.$inferSelect;
export type InsertSmsMessage = typeof smsMessages.$inferInsert;

// CALL SESSIONS — two-legged click-to-dial + AI screening/handoff.
// Buyer rows (buyerId + sessionSource='crm_dialer') go through the same
// two-leg Telnyx state machine as lead rows; sessionSource='manual' rows are
// provider-tagged completed logs created by the Quick Log Call flow (e.g.
// calls made from the company Google Voice number).
export const callSessions = pgTable("crm_call_sessions", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  leadId: integer("lead_id"),
  buyerId: integer("buyer_id"),
  sessionSource: varchar("session_source", { length: 24 }).notNull().default("crm_dialer"),
  sessionProvider: varchar("session_provider", { length: 24 }),
  occurredAt: timestamp("occurred_at", { withTimezone: true }),
  contactId: integer("contact_id"),
  campaignId: integer("campaign_id"),
  initiatingUserId: integer("initiating_user_id"),
  assignedAgentUserId: integer("assigned_agent_user_id"),
  mode: varchar("mode", { length: 24 }).notNull(),
  status: varchar("status", { length: 32 }).notNull().default("queued"),
  agentPhoneE164: varchar("agent_phone_e164", { length: 20 }),
  leadPhoneE164: varchar("lead_phone_e164", { length: 20 }),
  agentLegCallControlId: varchar("agent_leg_call_control_id", { length: 255 }),
  leadLegCallControlId: varchar("lead_leg_call_control_id", { length: 255 }),
  aiLegCallControlId: varchar("ai_leg_call_control_id", { length: 255 }),
  bridgeRequestId: varchar("bridge_request_id", { length: 128 }),
  providerCallSessionId: varchar("provider_call_session_id", { length: 64 }),
  providerConnectionId: varchar("provider_connection_id", { length: 100 }),
  providerName: varchar("provider_name", { length: 20 }).notNull().default("telnyx"),
  startedAt: timestamp("started_at", { withTimezone: true }),
  agentAnsweredAt: timestamp("agent_answered_at", { withTimezone: true }),
  leadAnsweredAt: timestamp("lead_answered_at", { withTimezone: true }),
  bridgedAt: timestamp("bridged_at", { withTimezone: true }),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  durationSeconds: integer("duration_seconds"),
  finalDisposition: varchar("final_disposition", { length: 50 }),
  providerHangupCause: varchar("provider_hangup_cause", { length: 100 }),
  aiSummary: text("ai_summary"),
  aiQualificationScore: integer("ai_qualification_score"),
  aiConfidence: numeric("ai_confidence"),
  idempotencyKey: varchar("idempotency_key", { length: 128 }),
  recordRequested: boolean("record_requested").notNull().default(false),
  providerRecordingId: varchar("provider_recording_id", { length: 64 }),
  providerRecordingUrl: text("provider_recording_url"),
  providerLastEventAt: timestamp("provider_last_event_at", { withTimezone: true }),
  // Agent's call note — single source of truth (0096). Previously notes lived
  // only on crm_call_dispositions.note and were invisible to session readers.
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export type CallSession = typeof callSessions.$inferSelect;
export type InsertCallSession = typeof callSessions.$inferInsert;

export const callSessionEvents = pgTable("crm_call_session_events", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  sessionId: integer("session_id").notNull(),
  eventType: varchar("event_type", { length: 64 }).notNull(),
  fromStatus: varchar("from_status", { length: 32 }),
  toStatus: varchar("to_status", { length: 32 }),
  metadata: text("metadata"),
  providerEventId: varchar("provider_event_id", { length: 128 }),
  actorUserId: integer("actor_user_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export type CallSessionEvent = typeof callSessionEvents.$inferSelect;
export type InsertCallSessionEvent = typeof callSessionEvents.$inferInsert;

export const agentPhoneSettings = pgTable("crm_agent_phone_settings", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull().unique(),
  phoneE164: varchar("phone_e164", { length: 20 }).notNull(),
  defaultCallMode: varchar("default_call_mode", { length: 24 }).notNull().default("human_first"),
  // Ticket 8: per-user outbound caller ID (shown to leads/buyers) and whether
  // this user's dialer calls are recorded. Null caller ID falls back to the
  // platform default (TELNYX_DEFAULT_FROM_NUMBER).
  callerIdE164: varchar("caller_id_e164", { length: 20 }),
  recordingEnabled: boolean("recording_enabled").notNull().default(true),
  verified: boolean("verified").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export type AgentPhoneSetting = typeof agentPhoneSettings.$inferSelect;
export type InsertAgentPhoneSetting = typeof agentPhoneSettings.$inferInsert;

// 0082: per-user dialer widget layouts. Each row stores one user's drag/resize
// arrangement for a workspace page (e.g. "dialer-workspace") as a JSONB array
// of react-grid-layout items [{i,x,y,w,h}].
export const userWidgetLayouts = pgTable("user_widget_layouts", {
  userId: integer("user_id").notNull(),
  page: varchar("page", { length: 64 }).notNull(),
  layout: jsonb("layout").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export type UserWidgetLayout = typeof userWidgetLayouts.$inferSelect;

export const callDispositions = pgTable("crm_call_dispositions", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  sessionId: integer("session_id").notNull().unique(),
  disposition: varchar("disposition", { length: 50 }).notNull(),
  confidence: varchar("confidence", { length: 20 }),
  source: varchar("source", { length: 20 }).notNull().default("agent"),
  note: text("note"),
  reviewTaskId: integer("review_task_id"),
  actorUserId: integer("actor_user_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export type CallDisposition = typeof callDispositions.$inferSelect;
export type InsertCallDisposition = typeof callDispositions.$inferInsert;

export const aiCallQualifications = pgTable("crm_ai_call_qualifications", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  sessionId: integer("session_id").notNull(),
  intent: varchar("intent", { length: 100 }),
  location: text("location"),
  propertyType: varchar("property_type", { length: 100 }),
  budget: varchar("budget", { length: 100 }),
  timeline: varchar("timeline", { length: 100 }),
  financingStatus: varchar("financing_status", { length: 100 }),
  motivation: varchar("motivation", { length: 100 }),
  preferredContact: varchar("preferred_contact", { length: 50 }),
  requestHuman: boolean("request_human").notNull().default(false),
  doNotCall: boolean("do_not_call").notNull().default(false),
  confidence: numeric("confidence"),
  raw: text("raw"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export type AiCallQualification = typeof aiCallQualifications.$inferSelect;
export type InsertAiCallQualification = typeof aiCallQualifications.$inferInsert;

// DOCUMENTATION (in-app playbook / knowledge base)
export const docsCategories = pgTable("docs_categories", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  teamId: integer("team_id").notNull(),
  name: varchar("name", { length: 200 }).notNull(),
  slug: varchar("slug", { length: 200 }).notNull(),
  description: text("description"),
  sortOrder: integer("sort_order").default(0),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const docsPages = pgTable("docs_pages", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  teamId: integer("team_id").notNull(),
  categoryId: integer("category_id"),
  title: varchar("title", { length: 300 }).notNull(),
  slug: varchar("slug", { length: 300 }).notNull(),
  summary: varchar("summary", { length: 500 }),
  body: text("body").notNull(),
  tags: text("tags").array(),
  sortOrder: integer("sort_order").default(0),
  isPublished: boolean("is_published").default(true),
  createdBy: integer("created_by"),
  updatedBy: integer("updated_by"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertDocsCategorySchema = createInsertSchema(docsCategories).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type DocsCategory = typeof docsCategories.$inferSelect;
export type InsertDocsCategory = z.infer<typeof insertDocsCategorySchema>;
export const insertDocsPageSchema = createInsertSchema(docsPages).omit({ id: true, createdAt: true } as any);
export type DocsPage = typeof docsPages.$inferSelect;
export type InsertDocsPage = z.infer<typeof insertDocsPageSchema>;

// ENRICHMENT PROPOSALS TABLE (Gap 3, migration 0074)
// Evidence-backed AI/human proposals for missing RELAS inputs; human
// verifies before anything is applied. status: pending|verified|rejected.
export const enrichmentProposals = pgTable("enrichment_proposals", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  entityType: varchar("entity_type", { length: 20 }).notNull(),
  entityId: integer("entity_id").notNull(),
  field: varchar("field", { length: 50 }).notNull(),
  proposedValue: text("proposed_value").notNull(),
  currentValue: text("current_value"),
  source: varchar("source", { length: 255 }).notNull(),
  sourceUrl: text("source_url"),
  confidence: decimal("confidence", { precision: 4, scale: 3 }).notNull(),
  status: varchar("status", { length: 20 }).notNull().default("pending"),
  proposedBy: varchar("proposed_by", { length: 30 }).notNull().default("ai_assistant"),
  aiSourced: boolean("ai_sourced").notNull().default(true),
  retrievedAt: timestamp("retrieved_at").notNull().defaultNow(),
  reviewedBy: integer("reviewed_by"),
  reviewedAt: timestamp("reviewed_at"),
  reviewNote: text("review_note"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});
export const insertEnrichmentProposalSchema = createInsertSchema(enrichmentProposals).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type EnrichmentProposalRow = typeof enrichmentProposals.$inferSelect;
export type InsertEnrichmentProposal = typeof enrichmentProposals.$inferInsert;

// TENANT CONFIGS TABLE (Gap 5, migration 0076)
// Per-team tier/branding/activation. Internal = full, external = $50 subset.
export const tenantConfigs = pgTable("tenant_configs", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  teamId: integer("team_id").notNull().unique(),
  tier: varchar("tier", { length: 20 }).notNull().default("internal"),
  branding: jsonb("branding").notNull().default({}),
  activation: jsonb("activation").notNull().default({}),
  updatedBy: integer("updated_by"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});
export const insertTenantConfigSchema = createInsertSchema(tenantConfigs).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type TenantConfigRow = typeof tenantConfigs.$inferSelect;
export type InsertTenantConfig = z.infer<typeof insertTenantConfigSchema>;

// MULTI-PROGRAM SALES TOOL (BMAD Dec 12, 2026)
export const programs = pgTable("programs", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  slug: varchar("slug", { length: 60 }).notNull().unique(),
  teamId: integer("team_id"), name: varchar("name", { length: 120 }).notNull(),
  config: jsonb("config").notNull().default({}), isTemplate: boolean("is_template").notNull().default(false),
  clonedFromSlug: varchar("cloned_from_slug", { length: 60 }), createdBy: integer("created_by"),
  createdAt: timestamp("created_at").defaultNow(), updatedAt: timestamp("updated_at").defaultNow(),
});
export const programMembers = pgTable("program_members", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  programSlug: varchar("program_slug", { length: 60 }).notNull(), userId: integer("user_id").notNull(),
  teamId: integer("team_id"), role: varchar("role", { length: 20 }).notNull().default("member"),
  createdAt: timestamp("created_at").defaultNow(),
});
// PHASE B UNIVERSAL ENTITIES (Dec 14, 2026): Opportunity (deal) split from
// Asset (house/device/listing/roof/project). Legacy properties stays intact.
export const opportunities = pgTable("opportunities", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  legacyPropertyId: integer("legacy_property_id").unique(),
  programSlug: varchar("program_slug", { length: 60 }).notNull().default("wholesaling"),
  title: varchar("title", { length: 400 }).notNull(),
  stage: varchar("stage", { length: 50 }).notNull().default("lead"),
  status: varchar("status", { length: 30 }).notNull().default("active"),
  leadId: integer("lead_id"), contactId: integer("contact_id"), partnerId: integer("partner_id"),
  assignedTo: integer("assigned_to"),
  valueUsd: decimal("value_usd", { precision: 12, scale: 2 }),
  feeUsd: decimal("fee_usd", { precision: 12, scale: 2 }),
  score: integer("score"), scoreConfidence: decimal("score_confidence", { precision: 4, scale: 2 }),
  scoreReasons: jsonb("score_reasons"),
  customFields: jsonb("custom_fields").notNull().default(sql`'{}'::jsonb`),
  financials: jsonb("financials").notNull().default(sql`'{}'::jsonb`),
  notes: text("notes"), nextActionAt: timestamp("next_action_at"), stageChangedAt: timestamp("stage_changed_at"),
  createdAt: timestamp("created_at").defaultNow(), updatedAt: timestamp("updated_at").defaultNow(),
});
export const assets = pgTable("assets", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  legacyPropertyId: integer("legacy_property_id").unique(),
  programSlug: varchar("program_slug", { length: 60 }).notNull().default("wholesaling"),
  type: varchar("type", { length: 30 }).notNull().default("generic"),
  label: varchar("label", { length: 400 }).notNull(),
  attributes: jsonb("attributes").notNull().default(sql`'{}'::jsonb`),
  customFields: jsonb("custom_fields").notNull().default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow(), updatedAt: timestamp("updated_at").defaultNow(),
});
export const opportunityAssets = pgTable("opportunity_assets", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  opportunityId: integer("opportunity_id").notNull(), assetId: integer("asset_id").notNull(),
  role: varchar("role", { length: 30 }).notNull().default("primary"),
  createdAt: timestamp("created_at").defaultNow(),
});
export type OpportunityRow = typeof opportunities.$inferSelect;
export type AssetRow = typeof assets.$inferSelect;
// PHASE C UNIVERSAL PARTNER (Dec 17, 2026): demand/fulfilment side of every
// program. Parallel to legacy buyers (not altered); legacy_buyer_id is the
// idempotent backfill key. Buy box preserved in attributes.buyBox.
export const partners = pgTable("partners", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  legacyBuyerId: integer("legacy_buyer_id").unique(),
  programSlug: varchar("program_slug", { length: 60 }).notNull().default("wholesaling"),
  type: varchar("type", { length: 30 }).notNull().default("generic"),
  name: varchar("name", { length: 255 }).notNull(),
  company: varchar("company", { length: 255 }),
  email: varchar("email", { length: 255 }),
  phone: varchar("phone", { length: 50 }),
  status: varchar("status", { length: 50 }).notNull().default("active"),
  tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
  notes: text("notes"),
  attributes: jsonb("attributes").notNull().default(sql`'{}'::jsonb`),
  customFields: jsonb("custom_fields").notNull().default(sql`'{}'::jsonb`),
  lastContactAt: timestamp("last_contact_at"),
  createdAt: timestamp("created_at").defaultNow(), updatedAt: timestamp("updated_at").defaultNow(),
});
export type PartnerRow = typeof partners.$inferSelect;

// ---------------------------------------------------------------------------
// LEAD ASSIGNMENT & ROUTING (Ticket 12 — P1 engine)
// Deterministic assignment via ordered, versioned rules. Every decision is
// logged in assignment_log so reassignment preserves full history.
// ---------------------------------------------------------------------------
export const assignmentRules = pgTable("assignment_rules", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  name: varchar("name", { length: 255 }).notNull(),
  ruleType: varchar("rule_type", { length: 50 }).notNull(),
  config: jsonb("config").notNull().default({}),
  priorityOrder: integer("priority_order").notNull().default(0),
  version: integer("version").notNull().default(1),
  isActive: boolean("is_active").notNull().default(true),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertAssignmentRuleSchema = createInsertSchema(assignmentRules).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type AssignmentRuleRow = typeof assignmentRules.$inferSelect;
export type InsertAssignmentRule = z.infer<typeof insertAssignmentRuleSchema>;

export const assignmentLog = pgTable("assignment_log", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  leadId: integer("lead_id").notNull(),
  assignedToUserId: integer("assigned_to_user_id"),
  ruleId: integer("rule_id"),
  ruleName: varchar("rule_name", { length: 255 }),
  assignedAt: timestamp("assigned_at").defaultNow(),
  reason: text("reason"),
  assignedBy: integer("assigned_by"),
});

export const insertAssignmentLogSchema = createInsertSchema(assignmentLog).omit({ id: true, assignedAt: true } as any);
export type AssignmentLogRow = typeof assignmentLog.$inferSelect;
export type InsertAssignmentLog = z.infer<typeof insertAssignmentLogSchema>;

export const userCapacity = pgTable("user_capacity", {
  userId: integer("user_id").primaryKey(),
  maxLeads: integer("max_leads").notNull().default(50),
  isAvailable: boolean("is_available").notNull().default(true),
  markets: text("markets").array().notNull().default([]),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertUserCapacitySchema = createInsertSchema(userCapacity).omit({ updatedAt: true } as any);
export type UserCapacityRow = typeof userCapacity.$inferSelect;
export type InsertUserCapacity = z.infer<typeof insertUserCapacitySchema>;
// ── Ticket 18: durable object storage registry ────────────────────────────
// Private-by-default file storage (S3-compatible). Migration: 0090_object_storage.sql

export const storedFiles = pgTable("stored_files", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  originalName: varchar("original_name", { length: 255 }).notNull(),
  storageKey: text("storage_key").notNull(),
  bucket: varchar("bucket", { length: 255 }).notNull(),
  sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
  mimeType: varchar("mime_type", { length: 120 }).notNull(),
  checksumSha256: varchar("checksum_sha256", { length: 64 }).notNull(),
  entityType: varchar("entity_type", { length: 50 }).notNull(),
  entityId: varchar("entity_id", { length: 64 }).notNull().default("0"),
  isImmutable: boolean("is_immutable").notNull().default(false),
  sourceKind: varchar("source_kind", { length: 30 }),
  sourceRef: text("source_ref"),
  uploadedBy: integer("uploaded_by"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertStoredFileSchema = createInsertSchema(storedFiles).omit({ id: true, createdAt: true } as any);
export type StoredFile = typeof storedFiles.$inferSelect;
export type InsertStoredFile = z.infer<typeof insertStoredFileSchema>;

export const storageConfig = pgTable("storage_config", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  environment: varchar("environment", { length: 20 }).notNull(),
  backend: varchar("backend", { length: 20 }).notNull(),
  bucket: varchar("bucket", { length: 255 }),
  region: varchar("region", { length: 64 }),
  endpoint: text("endpoint"),
  isActive: boolean("is_active").notNull().default(true),
  notes: text("notes"),
  updatedBy: integer("updated_by"),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertStorageConfigSchema = createInsertSchema(storageConfig).omit({ id: true, updatedAt: true } as any);
export type StorageConfigRow = typeof storageConfig.$inferSelect;
export type InsertStorageConfigRow = z.infer<typeof insertStorageConfigSchema>;

export const storageMigrations = pgTable("storage_migrations", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  dryRun: boolean("dry_run").notNull().default(true),
  scanned: integer("scanned").notNull().default(0),
  uploaded: integer("uploaded").notNull().default(0),
  verified: integer("verified").notNull().default(0),
  failed: integer("failed").notNull().default(0),
  skipped: integer("skipped").notNull().default(0),
  runBy: integer("run_by"),
  createdAt: timestamp("created_at").defaultNow(),
});

export type StorageMigration = typeof storageMigrations.$inferSelect;

// ---------------------------------------------------------------------------
// BUSINESS EMAIL PROVISIONING + ONBOARDING CHECKLIST
// Auto-provision @oceanluxe.org mailboxes through IONOS on agent approval.
// Live-lead access is gated on every checklist item being true.
// ---------------------------------------------------------------------------
export const provisionedEmails = pgTable("provisioned_emails", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull().unique(),
  emailAddress: varchar("email_address", { length: 255 }).notNull().unique(),
  ionosMailboxId: varchar("ionos_mailbox_id", { length: 255 }),
  forwardingTo: varchar("forwarding_to", { length: 255 }),
  status: varchar("status", { length: 30 }).notNull().default("pending"),
  error: text("error"),
  createdAt: timestamp("created_at").defaultNow(),
  provisionedAt: timestamp("provisioned_at"),
});

export type ProvisionedEmail = typeof provisionedEmails.$inferSelect;

// EMAIL FORWARD WORKFLOW (migration 0093)
// IONOS has no email API — forwards are created manually in the IONOS
// Control Panel and tracked here. Requested → pending_creation → active.
export const emailForwards = pgTable("email_forwards", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull().unique(),
  forwardAddress: varchar("forward_address", { length: 255 }).notNull().unique(),
  targetEmail: varchar("target_email", { length: 255 }).notNull(),
  status: varchar("status", { length: 30 }).notNull().default("requested"),
  source: varchar("source", { length: 30 }),
  requestedBy: integer("requested_by"),
  createdInIonosBy: integer("created_in_ionos_by"),
  createdInIonosAt: timestamp("created_in_ionos_at"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export type EmailForward = typeof emailForwards.$inferSelect;

export const onboardingChecklist = pgTable("onboarding_checklist", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull().unique(),
  offerLetterSigned: boolean("offer_letter_signed").notNull().default(false),
  icaSigned: boolean("ica_signed").notNull().default(false),
  w9Submitted: boolean("w9_submitted").notNull().default(false),
  idVerified: boolean("id_verified").notNull().default(false),
  payoutSetup: boolean("payout_setup").notNull().default(false),
  trainingCompleted: boolean("training_completed").notNull().default(false),
  emailProvisioned: boolean("email_provisioned").notNull().default(false),
  liveLeadAccessGranted: boolean("live_lead_access_granted").notNull().default(false),
  liveLeadAccessGrantedAt: timestamp("live_lead_access_granted_at"),
  liveLeadAccessGrantedBy: integer("live_lead_access_granted_by"),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export type OnboardingChecklistRow = typeof onboardingChecklist.$inferSelect;

export const leadBuyerMatches = pgTable("lead_buyer_matches", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  leadId: integer("lead_id").notNull(),
  buyerId: integer("buyer_id").notNull(),
  score: integer("score").notNull().default(0),
  reasons: jsonb("reasons").notNull().default(sql`'[]'::jsonb`),
  notifiedAt: timestamp("notified_at", { withTimezone: true }),
  computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
});
export type LeadBuyerMatch = typeof leadBuyerMatches.$inferSelect;
export type InsertLeadBuyerMatch = typeof leadBuyerMatches.$inferInsert;

export const notifications = pgTable("notifications", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull(),
  type: varchar("type", { length: 50 }).notNull().default("info"),
  title: varchar("title", { length: 255 }).notNull(),
  body: text("body"),
  entityType: varchar("entity_type", { length: 50 }),
  entityId: integer("entity_id"),
  isRead: boolean("is_read").notNull().default(false),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export type Notification = typeof notifications.$inferSelect;
export type InsertNotification = typeof notifications.$inferInsert;

export const apiKeys = pgTable("api_keys", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  userId: integer("user_id").notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  keyHash: varchar("key_hash", { length: 255 }).notNull().unique(),
  keyPrefix: varchar("key_prefix", { length: 20 }).notNull(),
  scopes: text("scopes").array().notNull().default([]),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export type ApiKey = typeof apiKeys.$inferSelect;
export type InsertApiKey = typeof apiKeys.$inferInsert;

// ── Municipal distress signals (Phase 1: free-tool build plan) ──
export const SIGNAL_TYPES = [
  "code_violation",
  "tax_delinquent",
  "vacancy",
  "court_filing",
  "permit",
  "water_shutoff",
  "fire_damage",
  "eviction",
  "probate",
  "lien",
] as const;
export type SignalType = (typeof SIGNAL_TYPES)[number];

export const SIGNAL_SEVERITIES = ["info", "watch", "alert", "critical"] as const;
export type SignalSeverity = (typeof SIGNAL_SEVERITIES)[number];

export const parcelWatchlist = pgTable("parcel_watchlist", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  parcelKey: varchar("parcel_key", { length: 400 }).notNull().unique(),
  address: varchar("address", { length: 255 }).notNull(),
  city: varchar("city", { length: 100 }).notNull(),
  state: varchar("state", { length: 2 }).notNull(),
  zipCode: varchar("zip_code", { length: 10 }).notNull(),
  apn: varchar("apn", { length: 100 }),
  ownerName: varchar("owner_name", { length: 255 }),
  notes: text("notes"),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});
export type ParcelWatchlist = typeof parcelWatchlist.$inferSelect;
export type InsertParcelWatchlist = typeof parcelWatchlist.$inferInsert;

export const distressSignals = pgTable("distress_signals", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  parcelKey: varchar("parcel_key", { length: 400 }).notNull(),
  watchlistId: integer("watchlist_id"),
  leadId: integer("lead_id"),
  signalType: varchar("signal_type", { length: 50 }).notNull(),
  severity: varchar("severity", { length: 20 }).notNull().default("info"),
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description"),
  source: varchar("source", { length: 100 }).notNull(),
  sourceUrl: text("source_url"),
  // Idempotency key for imports: explicit per-row ID from the importer when
  // available, otherwise a deterministic content hash (see signalDedupeKey in
  // server/routes/automation.ts). Partial unique index on
  // (source, source_record_id) makes re-imports skip instead of duplicating.
  sourceRecordId: varchar("source_record_id", { length: 200 }),
  occurredAt: date("occurred_at"),
  discoveredAt: timestamp("discovered_at").defaultNow(),
  rawData: jsonb("raw_data"),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at").defaultNow(),
});
export type DistressSignal = typeof distressSignals.$inferSelect;
export type InsertDistressSignal = typeof distressSignals.$inferInsert;

export function parcelKeyFor(address: string, city: string, state: string, zip: string): string {
  const norm = (s: string) =>
    s.toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();
  return `${norm(address)}|${norm(city)}|${norm(state)}|${norm(zip.replace(/[^0-9]/g, "").slice(0, 5))}`;
}

// ── Phase 2: n8n automation bridge ──
export const AUTOMATION_EVENTS = [
  "signal.created",
  "parcel.high_score",
  "lead.created",
  "lead.status_changed",
] as const;
export type AutomationEvent = (typeof AUTOMATION_EVENTS)[number];

export const automationWebhooks = pgTable("automation_webhooks", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  name: varchar("name", { length: 255 }).notNull(),
  url: text("url").notNull(),
  events: text("events").array().notNull().default([]),
  secret: varchar("secret", { length: 255 }),
  active: boolean("active").notNull().default(true),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});
export type AutomationWebhook = typeof automationWebhooks.$inferSelect;

export const webhookDeliveries = pgTable("webhook_deliveries", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  webhookId: integer("webhook_id"),
  event: varchar("event", { length: 100 }).notNull(),
  payload: jsonb("payload").notNull(),
  status: varchar("status", { length: 20 }).notNull().default("pending"),
  httpStatus: integer("http_status"),
  responseBody: text("response_body"),
  attempts: integer("attempts").notNull().default(0),
  nextRetryAt: timestamp("next_retry_at"),
  createdAt: timestamp("created_at").defaultNow(),
});
export type WebhookDelivery = typeof webhookDeliveries.$inferSelect;
