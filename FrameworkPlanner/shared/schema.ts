import { sql } from "drizzle-orm";
import { pgTable, text, varchar, integer, decimal, timestamp, boolean, date, jsonb } from "drizzle-orm/pg-core";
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
  doNotCall: boolean("do_not_call").notNull().default(false),
  doNotText: boolean("do_not_text").notNull().default(false),
  nextFollowUpAt: timestamp("next_follow_up_at"),
  tags: text("tags").array(),
  dedupeKey: varchar("dedupe_key", { length: 400 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertLeadSchema = createInsertSchema(leads).omit({ id: true, createdAt: true, updatedAt: true } as any)
  // M12/M16: drizzle-zod maps decimal columns to z.string(), but clients send
  // numbers. Accept both and normalize to string.
  .extend({
    estimatedValue: z.union([z.string(), z.number()]).transform((v) => String(v)).nullable().optional(),
  });
export type Lead = typeof leads.$inferSelect;
export type InsertLead = z.infer<typeof insertLeadSchema>;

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
  assignedTo: integer("assigned_to"),
  sourceLeadId: integer("source_lead_id"),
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

export const insertPropertySchema = createInsertSchema(properties).omit({ id: true, createdAt: true, updatedAt: true } as any)
  // M16: drizzle-zod maps decimal columns to z.string(), but the client sends
  // baths as a JS number (1.5). Accept both and normalize to string.
  .extend({
    baths: z.union([z.string(), z.number()]).transform((v) => String(v)).nullable().optional(),
  });
export type Property = typeof properties.$inferSelect;
export type InsertProperty = z.infer<typeof insertPropertySchema>;

// CONTACTS TABLE
export const contacts = pgTable("contacts", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  name: varchar("name", { length: 255 }).notNull(),
  email: varchar("email", { length: 255 }),
  phone: varchar("phone", { length: 20 }),
  type: varchar("type", { length: 50 }),
  company: varchar("company", { length: 255 }),
  notes: text("notes"),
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
  amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
  status: varchar("status", { length: 50 }).default("pending"),
  signDate: timestamp("sign_date"),
  closeDate: timestamp("close_date"),
  notes: text("notes"),
  programSlug: varchar("program_slug", { length: 60 }).notNull().default("wholesaling"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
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
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertContractDocumentSchema = createInsertSchema(contractDocuments).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type ContractDocument = typeof contractDocuments.$inferSelect;
export type InsertContractDocument = z.infer<typeof insertContractDocumentSchema>;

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
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertNotificationPreferenceSchema = createInsertSchema(notificationPreferences).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type NotificationPreference = typeof notificationPreferences.$inferSelect;
export type InsertNotificationPreference = z.infer<typeof insertNotificationPreferenceSchema>;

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
  // M26: dedup key — matches the partial unique index in 0051_phase5_ops.sql.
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
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertTaskSchema = createInsertSchema(tasks).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  reminderSentAt: true,
  overdueAlertSentAt: true,
} as any);
export type Task = typeof tasks.$inferSelect;
export type InsertTask = z.infer<typeof insertTaskSchema>;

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

// BUYERS TABLE (Cash Buyers CRM)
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
  dealsPerMonth: integer("deals_per_month"),
  proofOfFunds: boolean("proof_of_funds").default(false),
  proofOfFundsVerifiedAt: timestamp("proof_of_funds_verified_at"),
  proofOfFundsNotes: text("proof_of_funds_notes"),
  isVip: boolean("is_vip").default(false),
  status: varchar("status", { length: 50 }).default("active"),
  totalDeals: integer("total_deals").default(0),
  totalRevenue: decimal("total_revenue", { precision: 12, scale: 2 }).default("0"),
  notes: text("notes"),
  tags: text("tags").array(),
  lastContactDate: timestamp("last_contact_date"),
  programSlug: varchar("program_slug", { length: 60 }).notNull().default("wholesaling"),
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

// DEAL ASSIGNMENTS TABLE (Linking buyers to properties for closing)
export const dealAssignments = pgTable("deal_assignments", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  propertyId: integer("property_id").notNull(),
  // Nullable: a deal can close (fee collected) before an end-buyer row is
  // linked in the CRM. Matches migration 0065 which dropped NOT NULL on the
  // live database (the declaration below was never updated to match).
  buyerId: integer("buyer_id"),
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
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertDealAssignmentSchema = createInsertSchema(dealAssignments).omit({ id: true, createdAt: true, updatedAt: true } as any);
export type DealAssignment = typeof dealAssignments.$inferSelect;
export type InsertDealAssignment = z.infer<typeof insertDealAssignmentSchema>;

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
  contactName: varchar("contact_name", { length: 255 }),
  contactEmail: varchar("contact_email", { length: 255 }),
  contactPhone: varchar("contact_phone", { length: 20 }),
  viewCount: integer("view_count").default(0).notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
  publishedAt: timestamp("published_at"),
  expiresAt: timestamp("expires_at"),
});

export const insertPublicListingSchema = createInsertSchema(publicListings).omit({ id: true, createdAt: true, updatedAt: true, viewCount: true } as any);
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
  ip: varchar("ip", { length: 50 }),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const insertBuyerInquirySchema = createInsertSchema(buyerInquiries).omit({ id: true, createdAt: true, updatedAt: true, status: true, assignedToUserId: true } as any);
export type BuyerInquiry = typeof buyerInquiries.$inferSelect;
export type InsertBuyerInquiry = z.infer<typeof insertBuyerInquirySchema>;

// OPPORTUNITY EVENTS TABLE
export const opportunityEvents = pgTable("opportunity_events", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  opportunityId: integer("opportunity_id").notNull(),
  eventType: varchar("event_type", { length: 100 }).notNull(),
  actorType: varchar("actor_type", { length: 50 }).default("user"),
  actorUserId: integer("actor_user_id"),
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description"),
  metadataJson: text("metadata_json"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertOpportunityEventSchema = createInsertSchema(opportunityEvents).omit({ id: true, createdAt: true } as any);
export type OpportunityEvent = typeof opportunityEvents.$inferSelect;
export type InsertOpportunityEvent = z.infer<typeof insertOpportunityEventSchema>;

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

// ── Municipal distress signals (Phase 1: free-tool build plan) ──
// Stack code violations, tax delinquency, vacancy, court filings, permits,
// water shutoffs, fire damage, evictions on a parcel key for timeline view.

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
  occurredAt: date("occurred_at"),
  discoveredAt: timestamp("discovered_at").defaultNow(),
  rawData: jsonb("raw_data"),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at").defaultNow(),
});
export type DistressSignal = typeof distressSignals.$inferSelect;
export type InsertDistressSignal = typeof distressSignals.$inferInsert;

/** Normalize address parts into a dedupe-friendly parcel key. */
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
