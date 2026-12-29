import { db } from "./db.js";
import { relasPatch } from "./services/leadScoring/derive.js";
import { opportunityFinancialPatch } from "./services/deals/deal-math.js";
import { buyerIdentityKey, contactIdentityKey, propertyIdentityKey } from "./services/intake/dedupe.js";
import { followUpForStageChange, opportunityMatchesSearch } from "./services/queue/daily-queue.js";
import { asc, desc, sql } from "drizzle-orm";
import { auditEventHash, safeParseJson } from "./services/esign/core.js";

// P0 #5: customer-facing booking reference (PNR-style). Unambiguous
// alphabet (no 0/O/1/I) so codes read aloud or typed without mistakes.
const XP_REF_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function generateXpBookingReference(): string {
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += XP_REF_ALPHABET[Math.floor(Math.random() * XP_REF_ALPHABET.length)];
  }
  return `OL-${code}`;
}
import { 
  leads, leadNotes, savedViews, leadBulkActionJobs, aiActionLogs, aiActionUndo, appAuditRuns, appAuditFindings, properties, contacts, contracts, contractTemplates, contractDocuments, contractEnvelopes, contractSigners, contractEvents, contractFields, esignWebhookSubscriptions, esignWebhookDeliveries, esignApiKeys, documentVersions, lois,
  users, twoFactorAuth, backupCodes, teams, teamMembers, teamActivityLogs, notificationPreferences, userGoals, userNotifications, tasks, offers, workCategories, timesheetEntries, timeClockSessions, workerProfiles, categoryRateOverrides, payPeriods, approvalEvents, commissionEvents, dealParticipants, commissionLedgerEntries, globalActivityLogs,
  buyers, buyerCommunications, dealAssignments, payments, callLogs, callMedia, numberReputation, pipelineConfigs, underwritingTemplates, playgroundPropertySessions, userFeatureFlags, skipTraceResults, skipTraceJobs, skipTraceJobEvents, skipTraceEvidence, leadScoreSnapshots, leadSourceOptions, campaigns, campaignSteps, campaignEnrollments, campaignDeliveries, rvmAudioAssets, rvmCampaigns, rvmDrops, syncIdempotency, fieldMediaAssets, compSnapshots, compSnapshotRows, dealBuyerMatches, xpExperiences, xpTimeSlots, xpBlackouts, xpBookings, xpStripeEvents, skipTraceSpendLedger, skipTraceAlerts, skipTraceSettings, campaignRecipients, campaignMessages, campaignRuns,
  companies, companyPeople, companyLinks, documents, documentLinks, vaultDocumentVersions, automations, automationTriggers, automationConditions, automationActions, automationRuns, auditEvents,
  opportunityParties, publicListings, buyerInquiries, opportunityEvents, buyerOffers, propertyUnits, commissionSnapshots,
  internalMessages, calendarEvents, appSettings, smsMessages, callSessions, callSessionEvents, agentPhoneSettings, callDispositions, aiCallQualifications,
  type BuyerOffer, type InsertBuyerOffer, type SmsMessage, type InsertSmsMessage, type AppSetting,
  type CallSession, type InsertCallSession, type CallSessionEvent, type InsertCallSessionEvent,
  type AgentPhoneSetting, type InsertAgentPhoneSetting, type CallDisposition, type InsertCallDisposition,
  type AiCallQualification, type InsertAiCallQualification,
  type PropertyUnit, type InsertPropertyUnit,
  type CommissionSnapshot, type InsertCommissionSnapshot,
  storedFiles, type StoredFile, type InsertStoredFile
} from "./shared-schema.js";
// PARKED-COLUMNS-HOTFIX: prod-existing column subsets (see parked-columns-hotfix.ts)
import {
  leadsProd, propertiesProd, campaignsProd, contractsProd, tasksProd, buyersProd,
  fillParkedFields, fillParkedRows, stripParkedFields, parkedProgramSlugWhere, parkedLeadProgramWhere,
} from "./parked-columns-hotfix.js";
import { hydrateProgramRow, hydrateProgramRows } from "../shared/program-intake.js";
import { 
  type Lead, type InsertLead, 
  type LeadNote, type InsertLeadNote,
  type SavedView, type InsertSavedView,
  type LeadBulkActionJob, type InsertLeadBulkActionJob,
  type AiActionLog, type InsertAiActionLog,
  type AiActionUndo, type InsertAiActionUndo,
  type AppAuditRun, type InsertAppAuditRun,
  type AppAuditFinding, type InsertAppAuditFinding,
  type Property, type InsertProperty, 
  type Contact, type InsertContact, 
  type Contract, type InsertContract,
  type ContractTemplate, type InsertContractTemplate,
  type ContractDocument, type InsertContractDocument,
  type ContractEnvelope, type InsertContractEnvelope,
  type ContractSigner, type InsertContractSigner,
  type ContractEvent, type InsertContractEvent,
  type ContractField, type InsertContractField,
  type SyncIdempotency, type InsertSyncIdempotency,
  type FieldMediaAsset, type InsertFieldMediaAsset,
  type CompSnapshot, type InsertCompSnapshot,
  type CompSnapshotRow, type InsertCompSnapshotRow,
  type DealBuyerMatch, type InsertDealBuyerMatch,
  type DocumentVersion, type InsertDocumentVersion,
  type Loi, type InsertLoi,
  type User, type InsertUser,
  type TwoFactorAuth, type InsertTwoFactorAuth,
  type BackupCode, type InsertBackupCode,
  type InternalMessage, type InsertInternalMessage,
  type CalendarEvent, type InsertCalendarEvent,
  type Team, type InsertTeam,
  type TeamMember, type InsertTeamMember,
  type TeamActivityLog, type InsertTeamActivityLog,
  type NotificationPreference, type InsertNotificationPreference,
  type UserGoal, type InsertUserGoal,
  type UserNotification, type InsertUserNotification,
  type Task, type InsertTask,
  type Offer, type InsertOffer,
  type WorkCategory, type InsertWorkCategory,
  type TimesheetEntry, type InsertTimesheetEntry,
  type TimeClockSession, type InsertTimeClockSession,
  type WorkerProfile, type InsertWorkerProfile,
  type CategoryRateOverride, type InsertCategoryRateOverride,
  type PayPeriod, type InsertPayPeriod,
  type ApprovalEvent, type InsertApprovalEvent,
  type CommissionEvent, type InsertCommissionEvent,
  type DealParticipant, type InsertDealParticipant,
  type CommissionLedgerEntry, type InsertCommissionLedgerEntry,
  type GlobalActivityLog, type InsertGlobalActivityLog,
  type Buyer, type InsertBuyer,
  type BuyerCommunication, type InsertBuyerCommunication,
  type DealAssignment, type InsertDealAssignment,
  type Payment, type InsertPayment,
  type CallLog, type InsertCallLog,
  type CallMedia, type InsertCallMedia,
  type NumberReputation, type InsertNumberReputation,
  type PipelineConfig, type InsertPipelineConfig,
  type UnderwritingTemplate, type InsertUnderwritingTemplate,
  type PlaygroundPropertySession, type InsertPlaygroundPropertySession,
  type UserFeatureFlag, type InsertUserFeatureFlag,
  type SkipTraceResult, type InsertSkipTraceResult,
  type SkipTraceJob, type InsertSkipTraceJob,
  type SkipTraceJobEvent, type InsertSkipTraceJobEvent,
  type SkipTraceEvidence, type InsertSkipTraceEvidence,
  type SkipTraceSpendLedger, type InsertSkipTraceSpendLedger,
  type SkipTraceAlert, type InsertSkipTraceAlert,
  type SkipTraceSetting, type InsertSkipTraceSetting,
  type LeadScoreSnapshot, type InsertLeadScoreSnapshot,
  type LeadSourceOption, type InsertLeadSourceOption,
  type Campaign, type InsertCampaign,
  type CampaignStep, type InsertCampaignStep,
  type CampaignEnrollment, type InsertCampaignEnrollment,
  type CampaignDelivery, type InsertCampaignDelivery,
  type RvmAudioAsset, type InsertRvmAudioAsset,
  type RvmCampaign, type InsertRvmCampaign,
  type RvmDrop, type InsertRvmDrop,
  type XpExperience, type InsertXpExperience,
  type XpTimeSlot, type InsertXpTimeSlot,
  type XpBlackout, type InsertXpBlackout,
  type XpBooking, type InsertXpBooking,
  type XpStripeEvent, type InsertXpStripeEvent,
  type XpLocation, type InsertXpLocation,
  type XpVehicle, type InsertXpVehicle,
  type XpBookingAssignment,
  type XpBookingNote, type InsertXpBookingNote,
  xpLocations,
  xpVehicles,
  xpBookingAssignments,
  xpBookingNotes,
  type Company, type InsertCompany,
  type CompanyPerson, type InsertCompanyPerson,
  type CompanyLink, type InsertCompanyLink,
  type Document, type InsertDocument,
  type DocumentLink, type InsertDocumentLink,
  type VaultDocumentVersion, type InsertVaultDocumentVersion,
  type Automation, type InsertAutomation,
  type AutomationTrigger, type InsertAutomationTrigger,
  type AutomationCondition, type InsertAutomationCondition,
  type AutomationAction, type InsertAutomationAction,
  type AutomationRun, type InsertAutomationRun,
  type AuditEvent, type InsertAuditEvent,
  type OpportunityParty, type InsertOpportunityParty,
  type PublicListing, type InsertPublicListing,
  type BuyerInquiry, type InsertBuyerInquiry,
  type OpportunityEvent, type InsertOpportunityEvent,
  type DocsCategory, type InsertDocsCategory,
  type DocsPage, type InsertDocsPage,
  docsCategories, docsPages
} from "./shared-schema.js";
import { eq, and, gte, lte, isNull, inArray, or, ne, isNotNull, like } from "drizzle-orm";


// RELAS write-back (Slice 1): score is computed in the same write as the
// create/update, so every path (routes, import, cron conversion) is
// covered. Snapshot history is kept only when the score actually changes;
// scoring must never break CRUD, so snapshot failures are swallowed.
async function snapshotRelasScore(entityType: "lead" | "opportunity", entityId: number, patch: Record<string, unknown>, beforeScore: unknown) {
  try {
    const score = patch.relasScore;
    if (typeof score !== "number" || score === beforeScore) return;
    const reasons = Array.isArray(patch.relasReasons) ? patch.relasReasons as any[] : [];
    await db.insert(leadScoreSnapshots).values({
      entityType,
      entityId,
      scoreTotal: score,
      confidence: patch.relasConfidence != null ? String(patch.relasConfidence) : null,
      reasonSummary: reasons.map((r) => `${r.label} +${r.points}`).join(", ") || null,
      factorsJson: { reasons } as any,
    } as any);
  } catch {}
}

export interface IStorage {
  // Leads
  getLeads(limit?: number, offset?: number): Promise<Lead[]>;
  listLeads(input: {
    q?: string;
    status?: string;
    owner?: string;
    zip?: string;
    state?: string;
    city?: string;
    county?: string;
    leadType?: string;
    source?: string;
    assignedTo?: number | "unassigned";
    tags?: string[];
    tagsMode?: "any" | "all";
    contactPresence?: "phone_only" | "email_only" | "both" | "none";
    scoreMin?: number;
    scoreMax?: number;
    archived?: "exclude" | "include" | "only";
    hasNotes?: boolean;
    noteUpdatedWithinDays?: number;
    lastTouchFrom?: Date;
    lastTouchTo?: Date;
    nextFollowUpFrom?: Date;
    nextFollowUpTo?: Date;
    sortKey?:
      | "newest_imported"
      | "oldest_imported"
      | "highest_score"
      | "lowest_score"
      | "highest_value"
      | "recently_updated"
      | "oldest_untouched"
      | "most_recent_contact"
      | "status_age"
      | "assigned_user";
    sortDir?: "asc" | "desc";
    createdFrom?: Date;
    createdTo?: Date;
    allowedAssignedToUserIds?: number[];
    programSlug?: string;
    limit?: number;
    offset?: number;
  }): Promise<{ items: Lead[]; total: number }>;
  getLeadById(id: number): Promise<Lead | undefined>;
  getLeadByPhone(phone: string): Promise<Lead | undefined>;
  createLead(lead: InsertLead): Promise<Lead>;
  updateLead(id: number, lead: Partial<InsertLead>): Promise<Lead>;
  deleteLead(id: number): Promise<void>;

  listLeadNotes(leadId: number, limit?: number): Promise<LeadNote[]>;
  createLeadNote(input: InsertLeadNote): Promise<LeadNote>;
  getLeadNotesAggByLeadIds(
    leadIds: number[],
  ): Promise<Array<{ leadId: number; notesCount: number; lastNoteAt: Date | null; lastNotePreview: string | null }>>;

  listSavedViews(input: { entityType: string; userId: number; teamIds: number[] }): Promise<SavedView[]>;
  getSavedViewById(id: number): Promise<SavedView | undefined>;
  getSavedViewByShareToken(token: string): Promise<SavedView | undefined>;
  createSavedView(input: InsertSavedView): Promise<SavedView>;
  updateSavedView(id: number, patch: Partial<InsertSavedView>): Promise<SavedView>;
  deleteSavedView(id: number): Promise<void>;

  createLeadBulkActionJob(input: InsertLeadBulkActionJob): Promise<LeadBulkActionJob>;
  getLeadBulkActionJobById(id: number): Promise<LeadBulkActionJob | undefined>;
  updateLeadBulkActionJob(id: number, patch: Partial<InsertLeadBulkActionJob>): Promise<LeadBulkActionJob>;

  createAiActionLog(input: InsertAiActionLog): Promise<AiActionLog>;
  createAiActionUndo(input: InsertAiActionUndo): Promise<AiActionUndo>;
  getAiActionUndoByActionId(aiActionLogId: number): Promise<AiActionUndo | undefined>;
  updateAiActionUndo(id: number, patch: Partial<InsertAiActionUndo>): Promise<AiActionUndo>;

  createAppAuditRun(input: InsertAppAuditRun): Promise<AppAuditRun>;
  listAppAuditRuns(input: { createdBy: number; limit?: number }): Promise<AppAuditRun[]>;
  createAppAuditFinding(input: InsertAppAuditFinding): Promise<AppAuditFinding>;
  listAppAuditFindings(input: { runId: number; limit?: number }): Promise<AppAuditFinding[]>;
  updateAppAuditFinding(id: number, patch: Partial<InsertAppAuditFinding>): Promise<AppAuditFinding>;

  getLatestSkipTraceForLead(leadId: number): Promise<SkipTraceResult | undefined>;
  getLatestSkipTraceForProperty(propertyId: number): Promise<SkipTraceResult | undefined>;
  getLatestSkipTraceByCacheKey(cacheKey: string): Promise<SkipTraceResult | undefined>;
  createSkipTraceResult(input: InsertSkipTraceResult): Promise<SkipTraceResult>;
  updateSkipTraceResult(id: number, patch: Partial<InsertSkipTraceResult>): Promise<SkipTraceResult>;

  createSkipTraceJob(input: InsertSkipTraceJob): Promise<SkipTraceJob>;
  updateSkipTraceJob(id: number, patch: Partial<InsertSkipTraceJob>): Promise<SkipTraceJob>;
  getSkipTraceJobById(id: number): Promise<SkipTraceJob | undefined>;
  listSkipTraceJobsForEntity(entityType: string, entityId: number, limit?: number): Promise<SkipTraceJob[]>;
  listQueuedSkipTraceJobs(limit?: number): Promise<SkipTraceJob[]>;
  claimSkipTraceJobForRun(id: number, startedAt: Date): Promise<SkipTraceJob | undefined>;
  createSkipTraceJobEvent(input: InsertSkipTraceJobEvent): Promise<SkipTraceJobEvent>;
  listSkipTraceJobEvents(jobId: number, limit?: number): Promise<SkipTraceJobEvent[]>;
  createSkipTraceEvidence(input: InsertSkipTraceEvidence): Promise<SkipTraceEvidence>;
  listSkipTraceEvidence(jobId: number, limit?: number): Promise<SkipTraceEvidence[]>;
  recordSkipTraceSpend(input: InsertSkipTraceSpendLedger): Promise<SkipTraceSpendLedger>;
  getSkipTraceSpendSince(since: Date): Promise<number>;
  createSkipTraceAlert(input: InsertSkipTraceAlert): Promise<SkipTraceAlert>;
  listUnresolvedSkipTraceAlerts(limit?: number): Promise<SkipTraceAlert[]>;
  resolveSkipTraceAlert(id: number): Promise<SkipTraceAlert | undefined>;
  getSkipTraceSetting(key: string): Promise<SkipTraceSetting | undefined>;
  setSkipTraceSetting(key: string, value: string): Promise<SkipTraceSetting>;
  createLeadScoreSnapshot(input: InsertLeadScoreSnapshot): Promise<LeadScoreSnapshot>;
  getLatestLeadScoreSnapshot(entityType: string, entityId: number): Promise<LeadScoreSnapshot | undefined>;
  listLeadScoreSnapshotsByJobId(jobId: number): Promise<LeadScoreSnapshot[]>;

  getLeadSourceOptions(userId: number): Promise<LeadSourceOption[]>;
  upsertLeadSourceOption(input: InsertLeadSourceOption): Promise<LeadSourceOption>;

  getCampaigns(userId: number): Promise<Campaign[]>;
  createCampaign(input: InsertCampaign): Promise<Campaign>;
  updateCampaign(id: number, patch: Partial<InsertCampaign>): Promise<Campaign>;
  deleteCampaign(id: number): Promise<void>;
  getCampaignSteps(campaignId: number): Promise<CampaignStep[]>;
  replaceCampaignSteps(campaignId: number, steps: InsertCampaignStep[]): Promise<CampaignStep[]>;
  enrollCampaignLeads(campaignId: number, leadIds: number[]): Promise<void>;
  getCampaignStats(campaignId: number): Promise<{ sends: number; failed: number }>;

  getRvmAudioAssets(userId: number): Promise<RvmAudioAsset[]>;
  getRvmAudioAssetById(id: number): Promise<RvmAudioAsset | undefined>;
  createRvmAudioAsset(input: InsertRvmAudioAsset): Promise<RvmAudioAsset>;
  deleteRvmAudioAsset(id: number): Promise<void>;
  getRvmCampaigns(userId: number): Promise<RvmCampaign[]>;
  getRvmCampaignById(id: number): Promise<RvmCampaign | undefined>;
  countRvmDropsTodayForUser(userId: number): Promise<number>;
  createRvmCampaign(input: InsertRvmCampaign): Promise<RvmCampaign>;
  updateRvmCampaign(id: number, patch: Partial<InsertRvmCampaign>): Promise<RvmCampaign>;
  deleteRvmCampaign(id: number): Promise<void>;
  createRvmDrops(drops: InsertRvmDrop[]): Promise<void>;
  getPendingRvmDrops(limit?: number): Promise<RvmDrop[]>;
  updateRvmDrop(id: number, patch: Partial<InsertRvmDrop>): Promise<RvmDrop>;
  getRvmCampaignDrops(campaignId: number, limit?: number): Promise<RvmDrop[]>;

  // Properties
  getProperties(limit?: number, offset?: number, assignedTo?: number): Promise<Property[]>;
  getPropertyById(id: number): Promise<Property | undefined>;
  getPropertyBySourceLeadId(sourceLeadId: number): Promise<Property | undefined>;
  getPropertiesBySourceLeadIds(sourceLeadIds: number[]): Promise<Array<{ id: number; sourceLeadId: number }>>;
  createProperty(property: InsertProperty): Promise<Property>;
  updateProperty(id: number, property: Partial<InsertProperty>): Promise<Property>;
  deleteProperty(id: number): Promise<void>;

  // Contacts
  getContacts(limit?: number, offset?: number): Promise<Contact[]>;
  getContactById(id: number): Promise<Contact | undefined>;
  createContact(contact: InsertContact): Promise<Contact>;
  updateContact(id: number, contact: Partial<InsertContact>): Promise<Contact>;
  deleteContact(id: number): Promise<void>;

  // Companies
  listCompanies(input: { teamId: number; q?: string; companyType?: string; limit?: number; offset?: number }): Promise<{ items: Company[]; total: number }>;
  getCompanyById(id: number): Promise<Company | undefined>;
  createCompany(company: InsertCompany): Promise<Company>;
  updateCompany(id: number, patch: Partial<InsertCompany>): Promise<Company>;
  deleteCompany(id: number): Promise<void>;
  getCompanyPeople(companyId: number): Promise<Array<{ companyPerson: CompanyPerson; contact: Contact }>>;
  createCompanyPerson(input: InsertCompanyPerson): Promise<CompanyPerson>;
  deleteCompanyPerson(id: number): Promise<void>;
  listCompanyLinksForEntity(input: { teamId: number; entityType: string; entityId: number }): Promise<Array<{ link: CompanyLink; company: Company }>>;
  createCompanyLink(input: InsertCompanyLink): Promise<CompanyLink>;
  deleteCompanyLinkForTeam(teamId: number, id: number): Promise<void>;

  // Document Vault
  listDocuments(input: {
    teamId: number;
    q?: string;
    tag?: string;
    entityType?: string;
    entityId?: number;
    limit?: number;
    offset?: number;
  }): Promise<{ items: Document[]; total: number }>;
  getDocumentById(id: number): Promise<Document | undefined>;
  createDocument(input: InsertDocument): Promise<Document>;
  updateDocument(id: number, patch: Partial<InsertDocument>): Promise<Document>;
  deleteDocument(id: number): Promise<void>;
  getDocumentLinksByDocumentId(documentId: number): Promise<DocumentLink[]>;
  getDocumentLinkById(id: number): Promise<DocumentLink | undefined>;
  createDocumentLink(input: InsertDocumentLink): Promise<DocumentLink>;
  deleteDocumentLink(id: number): Promise<void>;
  deleteDocumentLinkForTeam(teamId: number, id: number): Promise<void>;
  getVaultDocumentVersions(documentId: number): Promise<VaultDocumentVersion[]>;
  createVaultDocumentVersion(input: InsertVaultDocumentVersion): Promise<VaultDocumentVersion>;

  // Automations
  listAutomations(teamId: number, limit?: number, offset?: number): Promise<Automation[]>;
  getAutomationById(id: number): Promise<Automation | undefined>;
  createAutomation(input: InsertAutomation): Promise<Automation>;
  updateAutomation(id: number, patch: Partial<InsertAutomation>): Promise<Automation>;
  deleteAutomation(id: number): Promise<void>;
  getAutomationTriggers(automationId: number): Promise<AutomationTrigger[]>;
  replaceAutomationTriggers(teamId: number, automationId: number, triggers: Array<{ eventType: string; configJson: string }>): Promise<AutomationTrigger[]>;
  getAutomationCondition(automationId: number): Promise<AutomationCondition | undefined>;
  upsertAutomationCondition(teamId: number, automationId: number, configJson: string): Promise<AutomationCondition>;
  getAutomationActions(automationId: number): Promise<AutomationAction[]>;
  replaceAutomationActions(
    teamId: number,
    automationId: number,
    actions: Array<{ actionType: string; configJson: string; sortOrder: number }>,
  ): Promise<AutomationAction[]>;
  createAutomationRun(input: InsertAutomationRun): Promise<AutomationRun>;
  updateAutomationRun(id: number, patch: Partial<InsertAutomationRun>): Promise<AutomationRun>;
  listAutomationRuns(teamId: number, automationId: number, limit?: number, offset?: number): Promise<AutomationRun[]>;
  getEnabledAutomationsForEvent(teamId: number, eventType: string): Promise<
    Array<{ automation: Automation; triggers: AutomationTrigger[]; condition: AutomationCondition | null; actions: AutomationAction[] }>
  >;

  // Contracts
  getContracts(limit?: number, offset?: number, opts?: { includeArchived?: boolean }): Promise<Contract[]>;
  getContractsByPropertyId(propertyId: number, limit?: number, offset?: number, opts?: { includeArchived?: boolean }): Promise<Contract[]>;
  getContractById(id: number): Promise<Contract | undefined>;
  createContract(contract: InsertContract): Promise<Contract>;
  updateContract(id: number, contract: Partial<InsertContract>): Promise<Contract>;
  archiveContract(id: number, archived: boolean): Promise<Contract | undefined>;
  deleteContract(id: number): Promise<void>;

  // Contract Templates
  getContractTemplates(opts?: {
    limit?: number;
    offset?: number;
    category?: string;
    jurisdiction?: string;
    status?: string;
    q?: string;
    ownerUserId?: number;
    includeArchived?: boolean;
  }): Promise<ContractTemplate[]>;
  getContractTemplateById(id: number): Promise<ContractTemplate | undefined>;
  createContractTemplate(template: InsertContractTemplate): Promise<ContractTemplate>;
  updateContractTemplate(id: number, template: Partial<InsertContractTemplate>): Promise<ContractTemplate>;
  approveContractTemplate(id: number, userId: number): Promise<ContractTemplate | undefined>;
  cloneContractTemplate(parentId: number, ownerUserId: number): Promise<ContractTemplate | undefined>;
  deleteContractTemplate(id: number): Promise<void>;

  // Contract Documents
  getContractDocuments(limit?: number, offset?: number): Promise<ContractDocument[]>;
  getContractDocumentById(id: number): Promise<ContractDocument | undefined>;
  createContractDocument(document: InsertContractDocument): Promise<ContractDocument>;
  updateContractDocument(id: number, document: Partial<InsertContractDocument>): Promise<ContractDocument>;
  deleteContractDocument(id: number): Promise<void>;

  // Contract Envelopes
  getContractEnvelopesByDocument(documentId: number): Promise<ContractEnvelope[]>;
  getContractEnvelopeById(id: number): Promise<ContractEnvelope | undefined>;
  getContractEnvelopeByTokenHash(tokenHash: string): Promise<ContractEnvelope | undefined>;
  createContractEnvelope(input: InsertContractEnvelope): Promise<ContractEnvelope>;
  updateContractEnvelope(id: number, patch: Partial<InsertContractEnvelope>): Promise<ContractEnvelope>;
  getContractEnvelopesForLifecycle(limit?: number): Promise<ContractEnvelope[]>;
  getContractsForLifecycle(limit?: number): Promise<Contract[]>;

  // Contract Signers
  getContractSignersByContract(contractId: number): Promise<ContractSigner[]>;
  getContractSignerById(id: number): Promise<ContractSigner | undefined>;
  getContractSignerByTokenHash(tokenHash: string): Promise<ContractSigner | undefined>;
  createContractSigner(input: InsertContractSigner): Promise<ContractSigner>;
  updateContractSigner(id: number, patch: Partial<InsertContractSigner>): Promise<ContractSigner>;

  // Contract Events
  getContractEventsByContract(contractId: number): Promise<ContractEvent[]>;
  createContractEvent(input: InsertContractEvent): Promise<ContractEvent>;

  // Contract Fields
  getContractFieldsByContract(contractId: number): Promise<ContractField[]>;
  getContractFieldById(id: number): Promise<ContractField | undefined>;
  createContractField(input: InsertContractField): Promise<ContractField>;
  updateContractField(id: number, patch: Partial<InsertContractField>): Promise<ContractField>;
  deleteContractField(id: number): Promise<void>;

  // E-sign webhooks + API keys (slice 8)
  createEsignWebhookSubscription(input: any): Promise<any>;
  listEsignWebhookSubscriptions(ownerUserId: number): Promise<any[]>;
  getEsignWebhookSubscriptionById(id: number): Promise<any | undefined>;
  updateEsignWebhookSubscription(id: number, patch: any): Promise<any>;
  deleteEsignWebhookSubscription(id: number): Promise<void>;
  listActiveEsignWebhookSubscriptionsForOwner(ownerUserId: number): Promise<any[]>;
  createEsignWebhookDelivery(input: any): Promise<any>;
  updateEsignWebhookDelivery(id: number, patch: any): Promise<any>;
  listEsignWebhookDeliveries(subscriptionId: number, limit?: number): Promise<any[]>;
  listDueEsignWebhookDeliveries(limit?: number): Promise<any[]>;
  createEsignApiKey(input: any): Promise<any>;
  listEsignApiKeys(ownerUserId: number): Promise<any[]>;
  getEsignApiKeyByHash(keyHash: string): Promise<any | undefined>;
  updateEsignApiKey(id: number, patch: any): Promise<any>;

  // Sync
  getSyncIdempotency(userId: number, key: string): Promise<SyncIdempotency | undefined>;
  createSyncIdempotency(input: InsertSyncIdempotency): Promise<SyncIdempotency>;

  // Field Media
  createFieldMediaAsset(input: InsertFieldMediaAsset): Promise<FieldMediaAsset>;
  getFieldMediaAssetsByLead(leadId: number, limit?: number): Promise<FieldMediaAsset[]>;

  // Comps
  createCompSnapshot(input: InsertCompSnapshot): Promise<CompSnapshot>;
  getCompSnapshotsByProperty(propertyId: number, limit?: number): Promise<CompSnapshot[]>;
  replaceCompSnapshotRows(opportunityId: number, rows: Omit<InsertCompSnapshotRow, "opportunityId">[]): Promise<void>;
  insertCompSnapshotRow(row: Omit<InsertCompSnapshotRow, "id" | "createdAt">): Promise<CompSnapshotRow>;
  getCompSnapshotRowsByOpportunity(opportunityId: number, limit?: number): Promise<CompSnapshotRow[]>;

  // Buyer matching
  replaceDealBuyerMatches(propertyId: number, matches: Omit<InsertDealBuyerMatch, "propertyId">[]): Promise<void>;
  getDealBuyerMatches(propertyId: number, limit?: number): Promise<DealBuyerMatch[]>;

  // Document Versions
  getDocumentVersions(documentId: number): Promise<DocumentVersion[]>;
  createDocumentVersion(version: InsertDocumentVersion): Promise<DocumentVersion>;

  // LOIs
  getLois(limit?: number, offset?: number): Promise<Loi[]>;
  getLoiById(id: number): Promise<Loi | undefined>;
  createLoi(loi: InsertLoi): Promise<Loi>;
  updateLoi(id: number, loi: Partial<InsertLoi>): Promise<Loi>;
  deleteLoi(id: number): Promise<void>;

  // Users
  getUsers(limit?: number, offset?: number): Promise<User[]>;
  getUserById(id: number): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  updateUser(id: number, user: Partial<InsertUser>): Promise<User>;
  deleteUser(id: number): Promise<void>;

  getUserFeatureFlag(userId: number, flag: string): Promise<UserFeatureFlag | undefined>;
  upsertUserFeatureFlag(input: InsertUserFeatureFlag): Promise<UserFeatureFlag>;

  // Two Factor Auth
  getTwoFactorAuthByUserId(userId: number): Promise<TwoFactorAuth | undefined>;
  createTwoFactorAuth(auth: InsertTwoFactorAuth): Promise<TwoFactorAuth>;
  updateTwoFactorAuth(userId: number, auth: Partial<InsertTwoFactorAuth>): Promise<TwoFactorAuth>;
  deleteTwoFactorAuth(userId: number): Promise<void>;

  // Backup Codes
  getBackupCodesByUserId(userId: number): Promise<BackupCode[]>;
  createBackupCode(code: InsertBackupCode): Promise<BackupCode>;
  useBackupCode(userId: number, code: string): Promise<boolean>;
  deleteBackupCodes(userId: number): Promise<void>;

  // Teams
  getTeams(): Promise<Team[]>;
  getTeamById(id: number): Promise<Team | undefined>;
  getTeamsByOwnerId(ownerId: number): Promise<Team[]>;
  getTeamsForUser(userId: number): Promise<Team[]>;
  getTeamByInviteCode(inviteCode: string): Promise<Team | undefined>;
  createTeam(team: InsertTeam): Promise<Team>;
  updateTeam(id: number, team: Partial<InsertTeam>): Promise<Team>;
  deleteTeam(id: number): Promise<void>;

  // Team Members
  getTeamMembers(teamId: number): Promise<TeamMember[]>;
  getTeamMembersWithUsers(teamId: number): Promise<any[]>;
  getTeamMemberByTeamAndUser(teamId: number, userId: number): Promise<TeamMember | undefined>;
  getTeamMemberById(id: number): Promise<TeamMember | undefined>;
  createTeamMember(member: InsertTeamMember): Promise<TeamMember>;
  updateTeamMember(id: number, member: Partial<InsertTeamMember>): Promise<TeamMember>;
  deleteTeamMember(id: number): Promise<void>;

  // Team Activity Logs
  getTeamActivityLogs(teamId: number, limit?: number): Promise<TeamActivityLog[]>;
  createTeamActivityLog(log: InsertTeamActivityLog): Promise<TeamActivityLog>;

  // Team Pulse (simplified daily standup aggregated from global_activity_logs)
  getTeamPulseWindow(hours: number): Promise<Array<{ userId: number; action: string; count: number; lastAt: Date | string | null }>>;

  // Notification Preferences
  getNotificationPreferencesByUserId(userId: number): Promise<NotificationPreference | undefined>;
  createNotificationPreferences(prefs: InsertNotificationPreference): Promise<NotificationPreference>;
  updateNotificationPreferences(userId: number, prefs: Partial<InsertNotificationPreference>): Promise<NotificationPreference>;

  // User Notifications (actual notification messages)
  getUserNotifications(userId: number, limit?: number, offset?: number): Promise<UserNotification[]>;
  getUserNotificationById(id: number): Promise<UserNotification | undefined>;
  createUserNotification(notification: InsertUserNotification): Promise<UserNotification>;
  markNotificationAsRead(id: number): Promise<UserNotification>;
  deleteUserNotification(id: number): Promise<void>;
  deleteAllUserNotifications(userId: number): Promise<void>;
  markAllNotificationsAsRead(userId: number): Promise<void>;
  getUnreadNotificationCount(userId: number): Promise<number>;
  createUserNotificationDedup(notification: InsertUserNotification): Promise<UserNotification | null>;

  // Internal Messages
  createInternalMessage(message: InsertInternalMessage): Promise<InternalMessage>;
  getInternalMessages(userId: number, withUserId?: number, limit?: number, offset?: number): Promise<InternalMessage[]>;
  getInternalMessageUnreadCount(userId: number): Promise<number>;
  markInternalMessagesRead(userId: number, withUserId?: number): Promise<void>;
  getInternalMessageConversations(userId: number): Promise<any[]>;

  // Calendar Events
  createCalendarEvent(event: InsertCalendarEvent): Promise<CalendarEvent>;
  getCalendarEventsForUser(userId: number, from?: Date, to?: Date): Promise<CalendarEvent[]>;
  updateCalendarEvent(id: number, patch: Partial<InsertCalendarEvent>): Promise<CalendarEvent>;
  deleteCalendarEvent(id: number): Promise<void>;
  getCalendarEventById(id: number): Promise<CalendarEvent | undefined>;

  // User Goals
  getUserGoals(userId: number): Promise<UserGoal[]>;
  getUserGoalById(id: number): Promise<UserGoal | undefined>;
  createUserGoal(goal: InsertUserGoal): Promise<UserGoal>;
  updateUserGoal(id: number, goal: Partial<InsertUserGoal>): Promise<UserGoal>;
  deleteUserGoal(id: number): Promise<void>;

  // Tasks
  listTasks(
    auth: { userId: number; isManager: boolean },
    input: {
      assignedToUserId?: number;
      createdByUserId?: number;
      status?: string;
      type?: string;
      priority?: string;
      relatedEntityType?: string;
      relatedEntityId?: number;
      dueFrom?: Date;
      dueTo?: Date;
      programSlug?: string;
      includeCompleted?: boolean;
      limit?: number;
      offset?: number;
    },
  ): Promise<{ items: Task[]; total: number }>;
  getTaskById(id: number): Promise<Task | undefined>;
  createTask(input: InsertTask): Promise<Task>;
  updateTask(id: number, patch: Partial<InsertTask>): Promise<Task>;
  deleteTask(id: number): Promise<void>;
  completeTask(id: number, input: { completedAt: Date; status?: string }): Promise<Task>;

  // Offers
  getOffers(limit?: number, offset?: number): Promise<Offer[]>;
  getOfferById(id: number): Promise<Offer | undefined>;
  getOffersByUserId(userId: number): Promise<Offer[]>;
  getOffersByPropertyId(propertyId: number): Promise<Offer[]>;
  createOffer(offer: InsertOffer): Promise<Offer>;
  updateOffer(id: number, offer: Partial<InsertOffer>): Promise<Offer>;
  deleteOffer(id: number): Promise<void>;

  // Timesheet Entries
  getTimesheetEntries(userId: number, limit?: number, offset?: number): Promise<TimesheetEntry[]>;
  getTimesheetEntriesFiltered(input: { userId?: number; from?: string; to?: string; limit?: number; offset?: number }): Promise<TimesheetEntry[]>;
  getTimesheetEntryById(id: number): Promise<TimesheetEntry | undefined>;
  createTimesheetEntry(entry: InsertTimesheetEntry): Promise<TimesheetEntry>;
  updateTimesheetEntry(id: number, entry: Partial<InsertTimesheetEntry>): Promise<TimesheetEntry>;
  deleteTimesheetEntry(id: number): Promise<void>;

  getOpenTimeClockSession(userId: number): Promise<TimeClockSession | undefined>;
  createTimeClockSession(input: InsertTimeClockSession): Promise<TimeClockSession>;
  updateOpenTimeClockSession(userId: number, partial: Partial<InsertTimeClockSession>): Promise<TimeClockSession | undefined>;
  closeOpenTimeClockSessionAndCreateEntry(userId: number, input: { clockOutAt: Date; tzOffsetMinutes: number }): Promise<{ session: TimeClockSession; entry: TimesheetEntry } | undefined>;

  // Work Categories
  getWorkCategories(input?: { includeInactive?: boolean }): Promise<WorkCategory[]>;
  createWorkCategory(input: InsertWorkCategory): Promise<WorkCategory>;
  updateWorkCategory(id: number, patch: Partial<InsertWorkCategory>): Promise<WorkCategory>;

  // Worker Profiles
  listWorkerProfiles(): Promise<WorkerProfile[]>;
  upsertWorkerProfile(userId: number, patch: Partial<InsertWorkerProfile>): Promise<WorkerProfile>;

  // Category Rate Overrides
  getCategoryRateOverridesByUser(userId: number): Promise<CategoryRateOverride[]>;
  upsertCategoryRateOverride(userId: number, categoryId: number, patch: Partial<InsertCategoryRateOverride>): Promise<CategoryRateOverride>;
  deleteCategoryRateOverride(userId: number, categoryId: number): Promise<void>;

  // Pay Periods
  upsertPayPeriod(input: InsertPayPeriod): Promise<PayPeriod>;

  // Approval Events
  createApprovalEvent(input: InsertApprovalEvent): Promise<ApprovalEvent>;

  // Commissions
  upsertCommissionEvent(input: InsertCommissionEvent): Promise<CommissionEvent>;
  listCommissionEvents(input: { from?: Date; to?: Date; sourceType?: string; sourceId?: number; limit?: number; offset?: number }): Promise<CommissionEvent[]>;
  listDealParticipants(input: { sourceType: string; sourceId: number }): Promise<DealParticipant[]>;
  upsertDealParticipant(input: InsertDealParticipant): Promise<DealParticipant>;
  deleteDealParticipant(id: number): Promise<void>;
  listCommissionLedgerEntries(input: { userId?: number; status?: string; eventId?: number; limit?: number; offset?: number }): Promise<CommissionLedgerEntry[]>;
  getCommissionLedgerEntryById(id: number): Promise<CommissionLedgerEntry | undefined>;
  upsertCommissionLedgerEntry(input: InsertCommissionLedgerEntry): Promise<CommissionLedgerEntry>;
  updateCommissionLedgerEntry(id: number, patch: Partial<InsertCommissionLedgerEntry>): Promise<CommissionLedgerEntry>;

  // Payments (P0 slice 3): internal received-money records, create/list only.
  createPayment(input: InsertPayment): Promise<Payment>;
  listPayments(input: { opportunityId?: number; universalOpportunityId?: number; leadId?: number; contractId?: number; contractDocumentId?: number; dealAssignmentId?: number; programSlug?: string; limit?: number; offset?: number }): Promise<Payment[]>;
  // Program memberships (P0 slice 4): behind storage so scope decisions are testable.
  listUserProgramMemberships(userId: number): Promise<string[]>;
  programHasMembers(slug: string): Promise<boolean>;

  // Payroll
  getPayrollSummary(input: { from: string; to: string; userId?: number }): Promise<any>;

  // Global Activity Logs
  getGlobalActivityLogs(limit?: number, offset?: number): Promise<GlobalActivityLog[]>;
  createGlobalActivity(log: InsertGlobalActivityLog): Promise<GlobalActivityLog>;

  getPlaygroundPropertySessionById(id: number): Promise<PlaygroundPropertySession | undefined>;
  getPlaygroundPropertySessionByAddressKey(userId: number, addressKey: string): Promise<PlaygroundPropertySession | undefined>;
  createPlaygroundPropertySession(input: InsertPlaygroundPropertySession): Promise<PlaygroundPropertySession>;
  updatePlaygroundPropertySession(id: number, patch: Partial<InsertPlaygroundPropertySession>): Promise<PlaygroundPropertySession>;
  deletePlaygroundPropertySession(id: number): Promise<void>;
  listRecentPlaygroundPropertySessions(userId: number, limit?: number): Promise<PlaygroundPropertySession[]>;

  // Pipeline Configs
  getPipelineConfig(userId: number, entityType: string): Promise<PipelineConfig | undefined>;
  upsertPipelineConfig(userId: number, entityType: string, columns: string): Promise<PipelineConfig>;

  getUnderwritingTemplates(userId: number): Promise<UnderwritingTemplate[]>;
  getUnderwritingTemplateById(id: number): Promise<UnderwritingTemplate | undefined>;
  createUnderwritingTemplate(template: InsertUnderwritingTemplate): Promise<UnderwritingTemplate>;
  updateUnderwritingTemplate(id: number, patch: Partial<InsertUnderwritingTemplate>): Promise<UnderwritingTemplate>;
  deleteUnderwritingTemplate(id: number): Promise<void>;

  // Buyers
  getBuyers(limit?: number, offset?: number): Promise<Buyer[]>;
  getBuyerById(id: number): Promise<Buyer | undefined>;
  createBuyer(buyer: InsertBuyer): Promise<Buyer>;
  updateBuyer(id: number, buyer: Partial<InsertBuyer>): Promise<Buyer>;
  deleteBuyer(id: number): Promise<void>;

  // Buyer Communications
  getBuyerCommunications(buyerId: number, limit?: number, offset?: number): Promise<BuyerCommunication[]>;
  createBuyerCommunication(comm: InsertBuyerCommunication): Promise<BuyerCommunication>;
  deleteBuyerCommunication(id: number): Promise<void>;

  // Deal Assignments
  getDealAssignments(limit?: number, offset?: number): Promise<DealAssignment[]>;
  getDealAssignmentById(id: number): Promise<DealAssignment | undefined>;
  getDealAssignmentsByPropertyId(propertyId: number): Promise<DealAssignment[]>;
  getDealAssignmentsByBuyerId(buyerId: number): Promise<DealAssignment[]>;
  getDealAssignmentsByStatus(status: string, limit?: number, offset?: number): Promise<DealAssignment[]>;
  createDealAssignment(assignment: InsertDealAssignment): Promise<DealAssignment>;
  updateDealAssignment(id: number, assignment: Partial<InsertDealAssignment>): Promise<DealAssignment>;
  deleteDealAssignment(id: number): Promise<void>;

  listXpExperiences(input?: { activeOnly?: boolean }): Promise<XpExperience[]>;
  getXpExperienceBySlug(slug: string): Promise<XpExperience | undefined>;
  getXpExperienceById(id: number): Promise<XpExperience | undefined>;
  createXpExperience(input: InsertXpExperience): Promise<XpExperience>;
  updateXpExperience(id: number, patch: Partial<InsertXpExperience>): Promise<XpExperience>;
  deactivateXpExperience(id: number): Promise<XpExperience>;

  listXpTimeSlots(experienceId: number, input?: { from?: Date; to?: Date; activeOnly?: boolean }): Promise<XpTimeSlot[]>;
  getXpTimeSlotById(id: number): Promise<XpTimeSlot | undefined>;
  createXpTimeSlot(input: InsertXpTimeSlot): Promise<XpTimeSlot>;
  deleteXpTimeSlot(id: number): Promise<void>;

  listXpBlackouts(experienceId: number, input?: { from?: Date; to?: Date }): Promise<XpBlackout[]>;
  createXpBlackout(input: InsertXpBlackout): Promise<XpBlackout>;
  deleteXpBlackout(id: number): Promise<void>;

  listXpLocations(input?: { activeOnly?: boolean }): Promise<XpLocation[]>;
  createXpLocation(input: InsertXpLocation): Promise<XpLocation>;
  updateXpLocation(id: number, patch: Partial<InsertXpLocation>): Promise<XpLocation>;
  deactivateXpLocation(id: number): Promise<XpLocation>;

  listXpVehicles(input?: { activeOnly?: boolean; locationId?: number }): Promise<XpVehicle[]>;
  createXpVehicle(input: InsertXpVehicle): Promise<XpVehicle>;
  updateXpVehicle(id: number, patch: Partial<InsertXpVehicle>): Promise<XpVehicle>;
  deactivateXpVehicle(id: number): Promise<XpVehicle>;

  listXpConciergeUsers(): Promise<User[]>;

  upsertXpBookingAssignment(input: { bookingId: number; locationId?: number | null; vehicleId?: number | null; conciergeUserId?: number | null }): Promise<XpBookingAssignment>;
  listXpBookingNotes(bookingId: number): Promise<Array<XpBookingNote & { author?: { id: number; email: string; firstName?: string | null; lastName?: string | null } | null }>>;
  createXpBookingNote(input: InsertXpBookingNote): Promise<XpBookingNote>;

  listXpBookings(input?: {
    experienceId?: number;
    status?: string;
    kind?: string;
    from?: Date;
    to?: Date;
    conciergeUserId?: number;
    locationId?: number;
    vehicleId?: number;
    limit?: number;
    offset?: number;
  }): Promise<{
    items: Array<XpBooking & { assignment?: { locationId: number | null; locationName: string | null; vehicleId: number | null; vehicleName: string | null; conciergeUserId: number | null; conciergeName: string | null; conciergeEmail: string | null; assignedAt: Date | null } | null }>;
    total: number;
  }>;
  getXpBookingById(id: number): Promise<(XpBooking & { assignment?: { locationId: number | null; locationName: string | null; vehicleId: number | null; vehicleName: string | null; conciergeUserId: number | null; conciergeName: string | null; conciergeEmail: string | null; assignedAt: Date | null } | null; notes?: Array<XpBookingNote & { author?: { id: number; email: string; firstName?: string | null; lastName?: string | null } | null }> }) | undefined>;
  createXpBookingPending(input: InsertXpBooking): Promise<XpBooking>;
  updateXpBookingStripeSession(id: number, stripeCheckoutSessionId: string): Promise<XpBooking | undefined>;
  getXpBookingByStripeSessionId(sessionId: string): Promise<XpBooking | undefined>;
  confirmXpBookingByStripeSessionId(input: { sessionId: string; paymentIntentId?: string | null; stripeCustomerId?: string | null }): Promise<XpBooking | undefined>;
  cancelXpBooking(id: number): Promise<XpBooking | undefined>;

  hasStripeEvent(eventId: string): Promise<boolean>;
  recordStripeEvent(input: InsertXpStripeEvent): Promise<XpStripeEvent>;

  countXpActiveBookingsOverlapping(input: { experienceId: number; kind: string; startAt: Date; endAt: Date }): Promise<number>;
  hasXpBlackoutOverlap(input: { experienceId: number; startAt: Date; endAt: Date }): Promise<boolean>;

  // Call Logs
  // When userId is provided, only that user's outbound logs plus account-wide
  // inbound logs (user_id 0) are returned.
  getCallLogs(limit?: number, offset?: number, status?: string, contactId?: number, userId?: number): Promise<CallLog[]>;
  getAdminCallLogs(opts?: { limit?: number; offset?: number; userId?: number; status?: string; disposition?: string; fromDate?: Date; toDate?: Date }): Promise<any[]>;
  listCallSessions(opts?: { limit?: number; offset?: number; userId?: number; mode?: string; status?: string; disposition?: string; fromDate?: Date; toDate?: Date }): Promise<any[]>;

  createCallLog(log: InsertCallLog): Promise<CallLog>;
  updateCallLog(id: number, patch: Partial<InsertCallLog & { status?: string; endedAt?: Date; durationMs?: number; errorCode?: string; errorMessage?: string }>): Promise<CallLog>;
  getActiveOutboundCallForUser(userId: number, windowMs?: number): Promise<CallLog | undefined>;
  getCallLogByCallControlId(callControlId: string): Promise<CallLog | undefined>;

  // App settings — DB override layer for env-driven config
  getAppSetting(key: string): Promise<string | null>;
  setAppSetting(key: string, value: string | null, userId?: number): Promise<void>;
  getAllAppSettings(): Promise<AppSetting[]>;

  // SMS message threads
  createSmsMessage(input: InsertSmsMessage): Promise<SmsMessage>;
  getSmsThreads(userId: number, limit?: number): Promise<Array<SmsMessage & { messageCount: number; lastAt?: string }>>;
  getSmsThreadMessages(phone: string, userId: number, limit?: number): Promise<SmsMessage[]>;
  getSmsThreadByBuyer(buyerId: number): Promise<SmsMessage[]>;
  setBuyerDnc(buyerId: number, dnc: boolean): Promise<Buyer>;

  // Call sessions — two-legged click-to-dial + AI screening/handoff
  createCallSession(input: InsertCallSession): Promise<CallSession>;
  getCallSessionById(id: number): Promise<CallSession | undefined>;
  getCallSessionByLegCallControlId(callControlId: string): Promise<CallSession | undefined>;
  getRecentAiScreeningSessions(limit?: number): Promise<CallSession[]>;
  getCallDispositionsBySession(sessionId: number): Promise<any[]>;
  updateCallSession(id: number, patch: Partial<InsertCallSession>): Promise<CallSession>;
  getStaleCallSessions(maxAgeSecs: number, limit?: number): Promise<CallSession[]>;
  createCallSessionEvent(input: InsertCallSessionEvent): Promise<CallSessionEvent>;
  getCallSessionEvents(sessionId: number, limit?: number): Promise<CallSessionEvent[]>;
  getAgentPhoneSetting(userId: number): Promise<AgentPhoneSetting | undefined>;
  setAgentPhoneSetting(input: InsertAgentPhoneSetting): Promise<AgentPhoneSetting>;
  createCallDisposition(input: InsertCallDisposition): Promise<CallDisposition>;
  getCallDispositionBySession(sessionId: number): Promise<CallDisposition | undefined>;
  createAiCallQualification(input: InsertAiCallQualification): Promise<AiCallQualification>;
  getAiCallQualificationBySession(sessionId: number): Promise<AiCallQualification | undefined>;

  // Opportunity Parties
  getOpportunityParties(opportunityId: number): Promise<OpportunityParty[]>;
  getOpportunityPartyById(id: number): Promise<OpportunityParty | undefined>;
  createOpportunityParty(party: InsertOpportunityParty): Promise<OpportunityParty>;
  updateOpportunityParty(id: number, patch: Partial<InsertOpportunityParty>): Promise<OpportunityParty>;
  deleteOpportunityParty(id: number): Promise<void>;

  // Public Listings
  getPublicListingBySlug(slug: string): Promise<PublicListing | undefined>;
  getPublicListingByToken(token: string): Promise<PublicListing | undefined>;
  getPublicListingById(id: number): Promise<PublicListing | undefined>;
  getPublicListingsByOpportunity(opportunityId: number): Promise<PublicListing[]>;
  createPublicListing(listing: InsertPublicListing): Promise<PublicListing>;
  updatePublicListing(id: number, patch: Partial<InsertPublicListing>): Promise<PublicListing>;
  incrementListingViews(id: number): Promise<void>;
  deletePublicListing(id: number): Promise<void>;

  // Property Units (multi-unit / commercial rent roll)
  getPropertyUnitsByOpportunity(opportunityId: number): Promise<PropertyUnit[]>;
  getPropertyUnitById(id: number): Promise<PropertyUnit | undefined>;
  createPropertyUnit(unit: InsertPropertyUnit): Promise<PropertyUnit>;
  updatePropertyUnit(id: number, patch: Partial<InsertPropertyUnit>): Promise<PropertyUnit>;
  deletePropertyUnit(id: number): Promise<void>;

  // Commission snapshots (per-agent payout projections on an opportunity)
  getCommissionSnapshotsByOpportunity(opportunityId: number): Promise<CommissionSnapshot[]>;
  getCommissionSnapshotsByUser(opportunityId: number, userId: number): Promise<CommissionSnapshot[]>;
  getCommissionSnapshotById(id: number): Promise<CommissionSnapshot | undefined>;
  createCommissionSnapshot(snapshot: InsertCommissionSnapshot): Promise<CommissionSnapshot>;
  updateCommissionSnapshot(id: number, patch: Partial<InsertCommissionSnapshot>): Promise<CommissionSnapshot>;
  deleteCommissionSnapshot(id: number): Promise<void>;

  // Buyer Inquiries
  getBuyerInquiries(opportunityId: number): Promise<BuyerInquiry[]>;
  getBuyerInquiryById(id: number): Promise<BuyerInquiry | undefined>;
  getBuyerInquiriesByListing(listingId: number): Promise<BuyerInquiry[]>;
  createBuyerInquiry(inquiry: InsertBuyerInquiry): Promise<BuyerInquiry>;
  updateBuyerInquiry(id: number, patch: Partial<InsertBuyerInquiry>): Promise<BuyerInquiry>;

  // Opportunity Events
  getOpportunityEvents(opportunityId: number, limit?: number): Promise<OpportunityEvent[]>;
  createOpportunityEvent(event: InsertOpportunityEvent): Promise<OpportunityEvent>;

  // Documentation (playbook / knowledge base)
  listDocsCategories(teamId: number): Promise<DocsCategory[]>;
  createDocsCategory(category: InsertDocsCategory): Promise<DocsCategory>;
  updateDocsCategory(id: number, patch: Partial<InsertDocsCategory>): Promise<DocsCategory>;
  deleteDocsCategory(id: number): Promise<void>;
  listDocsPages(teamId: number, opts?: { categoryId?: number; q?: string; includeUnpublished?: boolean }): Promise<Omit<DocsPage, "body">[]>;
  getDocsPageBySlug(teamId: number, slug: string): Promise<DocsPage | undefined>;
  getDocsPageById(id: number): Promise<DocsPage | undefined>;
  createDocsPage(page: InsertDocsPage): Promise<DocsPage>;
  updateDocsPage(id: number, patch: Partial<InsertDocsPage>): Promise<DocsPage>;
  deleteDocsPage(id: number): Promise<void>;

  // Buyer Offers
  getBuyerOffersByOpportunity(opportunityId: number): Promise<BuyerOffer[]>;
  getBuyerOfferById(id: number): Promise<BuyerOffer | undefined>;
  createBuyerOffer(offer: InsertBuyerOffer): Promise<BuyerOffer>;
  updateBuyerOffer(id: number, patch: Partial<InsertBuyerOffer>): Promise<BuyerOffer>;

  // Tasks
  getTasksByRelatedEntity(entityType: string, entityId: number): Promise<Task[]>;
}

function normalizeGlobalActivityAction(action: string) {
  const a = String(action || "").trim();
  if (!a) return a;
  const map: Record<string, string> = {
    call_started: "telephony.call.started",
    call_answered: "telephony.call.answered",
    call_missed: "telephony.call.missed",
    call_failed: "telephony.call.failed",
    call_inbound: "telephony.call.inbound",
    call_dispositioned: "telephony.call.dispositioned",
    call_transferred: "telephony.call.transferred",
    followup_scheduled: "telephony.followup.scheduled",
    followup_task_created: "telephony.followup.task_created",
    sms_sent: "telephony.sms.sent",
    sms_received: "telephony.sms.received",
    voicemail_received: "telephony.voicemail.received",
    created_lead: "lead.created",
    deleted_lead: "lead.deleted",
    converted_lead_to_property: "lead.converted_to_opportunity",
    auto_converted_lead: "lead.auto_converted_to_opportunity",
    created_opportunity: "opportunity.created",
    deleted_opportunity: "opportunity.deleted",
    created_property: "opportunity.created",
    updated_property: "opportunity.updated",
    deleted_property: "opportunity.deleted",
    added_note: "note.added",
    playground_open_session: "playground.session.opened",
    playground_send_to_crm: "playground.sent_to_crm",
    playground_voice_append_note: "playground.note.appended_by_voice",
    lead_voice_add_note: "lead.note.added_by_voice",
    campaign_enrolled: "campaign.enrolled",
    rvm_campaign_launched: "rvm.campaign.launched",
    campaign_opt_out: "campaign.opt_out",
    skip_trace_cached: "skip_trace.cached",
    skip_trace_requested: "skip_trace.requested",
    skip_trace_success: "skip_trace.success",
    skip_trace_failed: "skip_trace.failed",
    ai_assistant_config_updated: "ai_assistant.config_updated",
  };
  return map[a] || a;
}

const MAX_TIME_ENTRY_HOURS = 16;
const MIN_TIME_ENTRY_MINUTES = 5;

function parseTimeHm(raw: string) {
  const s = String(raw || "").trim();
  const m = s.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number.parseInt(m[1], 10);
  const min = Number.parseInt(m[2], 10);
  if (!Number.isFinite(h) || !Number.isFinite(min)) return null;
  if (h < 0 || h > 23) return null;
  if (min < 0 || min > 59) return null;
  return { h, m: min };
}

function computeTimeEntryDuration(input: { date: string; startTime: string; endTime: string }) {
  const start = parseTimeHm(input.startTime);
  const end = parseTimeHm(input.endTime);
  if (!start || !end) {
    return { ok: false as const, error: "Invalid startTime/endTime" };
  }

  const startMinutes = start.h * 60 + start.m;
  const endMinutes = end.h * 60 + end.m;
  let durationMinutes = endMinutes - startMinutes;
  let overnight = false;
  if (durationMinutes < 0) {
    durationMinutes += 24 * 60;
    overnight = true;
  }

  if (durationMinutes === 0) {
    return { ok: false as const, error: "Start and end times are the same" };
  }

  const hours = durationMinutes / 60;
  const flags: string[] = [];
  let status: string = "draft";
  let payableHours: number | null = null;

  if (durationMinutes > MAX_TIME_ENTRY_HOURS * 60) {
    flags.push("duration_over_max");
    status = "disputed";
    payableHours = 0;
  } else if (durationMinutes < MIN_TIME_ENTRY_MINUTES) {
    flags.push("too_short");
    status = "disputed";
    payableHours = 0;
  }

  return { ok: true as const, hours, durationMinutes, overnight, status, payableHours, flags };
}

// Cache for automation event configs. getEnabledAutomationsForEvent() is read
// on EVERY entity write (automation dispatch) but automations change rarely;
// without the cache each write pays 2+ extra queries. Cleared by the mutation
// methods below so edits take effect immediately.
const automationConfigCache = new Map<string, { at: number; value: any[] }>();
const AUTOMATION_CONFIG_CACHE_TTL_MS = 30_000;

export class DatabaseStorage implements IStorage {
  // Leads
  async getLeads(limit?: number, offset: number = 0): Promise<Lead[]> {
    let q: any = db.select().from(leadsProd);
    if (typeof limit === "number") q = q.limit(limit).offset(offset);
    return hydrateProgramRows(fillParkedRows("leads", await q)) as unknown as Lead[]; // PARKED-COLUMNS-HOTFIX
  }

  async listLeads(input: {
    q?: string;
    status?: string;
    statusIn?: string[];
    owner?: string;
    zip?: string;
    state?: string;
    city?: string;
    county?: string;
    leadType?: string;
    source?: string;
    assignedTo?: number | "unassigned";
    tags?: string[];
    tagsMode?: "any" | "all";
    contactPresence?: "phone_only" | "email_only" | "both" | "none";
    scoreMin?: number;
    scoreMax?: number;
    archived?: "exclude" | "include" | "only";
    hasNotes?: boolean;
    noteUpdatedWithinDays?: number;
    lastTouchFrom?: Date;
    lastTouchTo?: Date;
    nextFollowUpFrom?: Date;
    nextFollowUpTo?: Date;
    sortKey?:
      | "newest_imported"
      | "oldest_imported"
      | "highest_score"
      | "lowest_score"
      | "highest_value"
      | "recently_updated"
      | "oldest_untouched"
      | "most_recent_contact"
      | "status_age"
      | "assigned_user";
    sortDir?: "asc" | "desc";
    createdFrom?: Date;
    createdTo?: Date;
    allowedAssignedToUserIds?: number[];
    programSlug?: string;
    limit?: number;
    offset?: number;
  }): Promise<{ items: Lead[]; total: number }> {
    const limit = typeof input.limit === "number" ? input.limit : 200;
    const offset = typeof input.offset === "number" ? input.offset : 0;

    if (Array.isArray(input.allowedAssignedToUserIds)) {
      const ids = input.allowedAssignedToUserIds.map((x) => Number(x)).filter((n) => Number.isFinite(n) && n > 0);
      if (!ids.length) return { items: [], total: 0 };
    }

    const whereParts: any[] = [];

    const archivedMode = input.archived || "exclude";
    if (archivedMode === "exclude") whereParts.push(isNull(leads.archivedAt));
    if (archivedMode === "only") whereParts.push(isNotNull(leads.archivedAt));

    const statusInRaw = Array.isArray(input.statusIn) ? input.statusIn : [];
    const statusIn = statusInRaw
      .map((s) => String(s || "").trim())
      .filter(Boolean)
      .slice(0, 10);
    if (statusIn.length) {
      whereParts.push(inArray(leads.status, statusIn as any));
    } else {
      const status = String(input.status || "").trim();
      if (status && status !== "all") whereParts.push(eq(leads.status, status));
    }

    const programSlug = String((input as any).programSlug || "").trim();
    if (programSlug) whereParts.push(parkedLeadProgramWhere(programSlug)); // PARKED-COLUMNS-HOTFIX
    const zip = String(input.zip || "").trim();
    if (zip) whereParts.push(eq(leads.zipCode, zip));

    const state = String(input.state || "").trim();
    if (state) whereParts.push(eq(leads.state, state));

    const city = String(input.city || "").trim();
    if (city) whereParts.push(eq(leads.city, city));

    const county = String(input.county || "").trim();
    if (county) whereParts.push(eq(leads.county, county));

    const leadType = String(input.leadType || "").trim();
    if (leadType) whereParts.push(eq(leads.leadType, leadType));

    const source = String(input.source || "").trim();
    if (source) whereParts.push(sql`lower(${leads.source}) = ${source.toLowerCase()}`);

    const owner = String(input.owner || "").trim().toLowerCase();
    if (owner) {
      const needle = `%${owner}%`;
      whereParts.push(sql`lower(${leads.ownerName}) LIKE ${needle}`);
    }

    const qRaw = String(input.q || "").trim().toLowerCase();
    if (qRaw) {
      const needle = `%${qRaw}%`;
      whereParts.push(
        or(
          sql`lower(${leads.address}) LIKE ${needle}`,
          sql`lower(${leads.city}) LIKE ${needle}`,
          sql`lower(${leads.ownerName}) LIKE ${needle}`,
          sql`lower(${leads.ownerPhone}) LIKE ${needle}`,
          sql`lower(${leads.ownerEmail}) LIKE ${needle}`,
          sql`lower(${leads.zipCode}) LIKE ${needle}`,
        ),
      );
    }

    if (typeof input.assignedTo === "number") whereParts.push(eq(leads.assignedTo, input.assignedTo));
    if (input.assignedTo === "unassigned") whereParts.push(isNull(leads.assignedTo));

    if (Array.isArray(input.tags) && input.tags.length) {
      const cleaned = input.tags.map((t) => String(t || "").trim()).filter(Boolean);
      if (cleaned.length) {
        const arr = sql`ARRAY[${sql.join(cleaned.map((t) => sql`${t}`), sql`,`) }]::text[]`;
        const mode = input.tagsMode || "any";
        if (mode === "all") whereParts.push(sql`${leads.tags} @> ${arr}`);
        else whereParts.push(sql`${leads.tags} && ${arr}`);
      }
    }

    if (typeof input.scoreMin === "number" && Number.isFinite(input.scoreMin)) whereParts.push(gte(leads.relasScore, input.scoreMin));
    if (typeof input.scoreMax === "number" && Number.isFinite(input.scoreMax)) whereParts.push(lte(leads.relasScore, input.scoreMax));

    const contactPresence = input.contactPresence;
    if (contactPresence) {
      const hasPhone = sql`COALESCE(NULLIF(TRIM(${leads.ownerPhone}), ''), NULL) IS NOT NULL`;
      const hasEmail = sql`COALESCE(NULLIF(TRIM(${leads.ownerEmail}), ''), NULL) IS NOT NULL`;
      if (contactPresence === "phone_only") whereParts.push(and(hasPhone, sql`NOT (${hasEmail})`));
      if (contactPresence === "email_only") whereParts.push(and(hasEmail, sql`NOT (${hasPhone})`));
      if (contactPresence === "both") whereParts.push(and(hasPhone, hasEmail));
      if (contactPresence === "none") whereParts.push(and(sql`NOT (${hasPhone})`, sql`NOT (${hasEmail})`));
    }

    if (typeof input.hasNotes === "boolean") {
      if (input.hasNotes) whereParts.push(sql`EXISTS (SELECT 1 FROM lead_notes ln WHERE ln.lead_id = ${leads.id})`);
      else whereParts.push(sql`NOT EXISTS (SELECT 1 FROM lead_notes ln WHERE ln.lead_id = ${leads.id})`);
    }

    if (typeof input.noteUpdatedWithinDays === "number" && Number.isFinite(input.noteUpdatedWithinDays) && input.noteUpdatedWithinDays > 0) {
      whereParts.push(
        sql`EXISTS (SELECT 1 FROM lead_notes ln WHERE ln.lead_id = ${leads.id} AND ln.created_at >= NOW() - (${input.noteUpdatedWithinDays}::int * INTERVAL '1 day'))`,
      );
    }

    if (input.createdFrom) whereParts.push(gte(leads.createdAt, input.createdFrom));
    if (input.createdTo) whereParts.push(lte(leads.createdAt, input.createdTo));
    if (input.lastTouchFrom) whereParts.push(gte(leads.lastTouchAt, input.lastTouchFrom));
    if (input.lastTouchTo) whereParts.push(lte(leads.lastTouchAt, input.lastTouchTo));
    if (input.nextFollowUpFrom) whereParts.push(gte(leads.nextFollowUpAt, input.nextFollowUpFrom));
    if (input.nextFollowUpTo) whereParts.push(lte(leads.nextFollowUpAt, input.nextFollowUpTo));

    if (Array.isArray(input.allowedAssignedToUserIds)) {
      const ids = input.allowedAssignedToUserIds.map((x) => Number(x)).filter((n) => Number.isFinite(n) && n > 0);
      whereParts.push(inArray(leads.assignedTo, ids));
    }

    const whereClause = whereParts.length ? and(...whereParts) : undefined;

    const dir = input.sortDir === "asc" ? "asc" : "desc";
    const dirSql = dir === "asc" ? sql`ASC` : sql`DESC`;
    const sortKey = input.sortKey || "newest_imported";
    const orderByParts: any[] = [];
    if (sortKey === "newest_imported") orderByParts.push(desc(leads.createdAt), desc(leads.id));
    else if (sortKey === "oldest_imported") orderByParts.push(asc(leads.createdAt), asc(leads.id));
    else if (sortKey === "highest_score") orderByParts.push(sql`${leads.relasScore} DESC NULLS LAST`, desc(leads.createdAt), desc(leads.id));
    else if (sortKey === "lowest_score") orderByParts.push(sql`${leads.relasScore} ASC NULLS LAST`, desc(leads.createdAt), desc(leads.id));
    else if (sortKey === "highest_value") orderByParts.push(sql`${leads.estimatedValue} ${dirSql} NULLS LAST`, desc(leads.createdAt), desc(leads.id));
    else if (sortKey === "recently_updated") orderByParts.push(sql`${leads.updatedAt} ${dirSql}`, desc(leads.id));
    else if (sortKey === "oldest_untouched") orderByParts.push(sql`COALESCE(${leads.lastTouchAt}, ${leads.createdAt}) ASC`, asc(leads.id));
    else if (sortKey === "most_recent_contact") orderByParts.push(sql`${leads.lastTouchAt} DESC NULLS LAST`, desc(leads.createdAt), desc(leads.id));
    else if (sortKey === "status_age") orderByParts.push(sql`${leads.statusChangedAt} ${dirSql} NULLS LAST`, desc(leads.createdAt), desc(leads.id));
    else if (sortKey === "assigned_user") orderByParts.push(sql`${leads.assignedTo} ${dirSql} NULLS LAST`, desc(leads.createdAt), desc(leads.id));
    else orderByParts.push(desc(leads.createdAt), desc(leads.id));

    let q: any = db.select().from(leadsProd);
    if (whereClause) q = q.where(whereClause);
    q = q.orderBy(...orderByParts).limit(limit).offset(offset);
    const items = hydrateProgramRows(fillParkedRows("leads", await q)) as unknown as Lead[]; // PARKED-COLUMNS-HOTFIX

    let cq: any = db.select({ count: sql<number>`count(*)::int` }).from(leads);
    if (whereClause) cq = cq.where(whereClause);
    const countRows = await cq;
    const total = Number((countRows as any)?.[0]?.count || 0);

    return { items, total };
  }

  async getLeadByPhone(phone: string): Promise<Lead | undefined> {
    const clean = String(phone || "").trim().toLowerCase();
    if (!clean) return undefined;
    // Exact E.164 match first, then normalized trailing-10-digit fallback.
    const exact: any = await db.execute(sql`
      SELECT * FROM leads
      WHERE lower(trim(owner_phone)) = ${clean}
      ORDER BY id DESC LIMIT 1
    `);
    if ((exact as any).rows?.[0]) return (exact as any).rows[0] as unknown as Lead;
    const digits = clean.replace(/\D/g, "");
    if (digits.length >= 10) {
      const tail = digits.slice(-10);
      const like: any = await db.execute(sql`
        SELECT * FROM leads
        WHERE translate(owner_phone, ' -()', '') LIKE '%' || ${tail} || '%'
        ORDER BY id DESC LIMIT 1
      `);
      if ((like as any).rows?.[0]) return (like as any).rows[0] as unknown as Lead;
    }
    return undefined;
  }
  async getLeadById(id: number): Promise<Lead | undefined> {
    const result = await db.select().from(leadsProd).where(eq(leads.id, id)).limit(1);
    return result[0] ? hydrateProgramRow(fillParkedFields("leads", result[0])) : result[0]; // PARKED-COLUMNS-HOTFIX
  }

  async createLead(lead: InsertLead): Promise<Lead> {
    const patch = relasPatch(lead as any);
    // Intake dedupe choke point: every create path stamps the canonical
    // v2 identity key (partial unique index enforces zero duplicates).
    const dedupeKey = propertyIdentityKey(lead as any);
    const result = await db.insert(leadsProd).values(stripParkedFields("leads", { ...(lead as any), ...patch, ...(dedupeKey ? { dedupeKey } : {}) })).returning(); // PARKED-COLUMNS-HOTFIX
    if (result[0]) await snapshotRelasScore("lead", result[0].id, patch, null);
    return result[0] ? hydrateProgramRow(fillParkedFields("leads", result[0])) : result[0]; // PARKED-COLUMNS-HOTFIX
  }

  async updateLead(id: number, lead: Partial<InsertLead>): Promise<Lead> {
    const before = await this.getLeadById(id);
    const merged: any = { ...(before as any), ...(lead as any) };
    const patch = relasPatch(merged);
    // Re-stamp canonical identity on any write (self-heals legacy keys),
    // unless another row already holds it — that duplicate belongs to the
    // merge tool, and an innocent notes edit must not fail on it.
    const dedupeKey = propertyIdentityKey(merged);
    let stamp: any = {};
    if (dedupeKey && dedupeKey !== (before as any)?.dedupeKey) {
      const holder: any = await db.execute(sql`SELECT id FROM leads WHERE dedupe_key = ${dedupeKey} AND id <> ${id} LIMIT 1`).catch(() => ({ rows: [] }));
      if (!(holder as any).rows?.length) stamp = { dedupeKey };
    }
    const result = await db.update(leadsProd).set(stripParkedFields("leads", { ...(lead as any), ...patch, ...stamp })).where(eq(leads.id, id)).returning(); // PARKED-COLUMNS-HOTFIX
    if (result[0]) await snapshotRelasScore("lead", id, patch, (before as any)?.relasScore ?? null);
    return result[0] ? hydrateProgramRow(fillParkedFields("leads", result[0])) : result[0]; // PARKED-COLUMNS-HOTFIX
  }

  async deleteLead(id: number): Promise<void> {
    await db.delete(leads).where(eq(leads.id, id));
  }

  async listLeadNotes(leadId: number, limit: number = 50): Promise<LeadNote[]> {
    const n = Number.isFinite(limit) ? Math.max(1, Math.min(500, limit)) : 50;
    return db
      .select()
      .from(leadNotes)
      .where(eq(leadNotes.leadId, leadId))
      .orderBy(desc(leadNotes.createdAt), desc(leadNotes.id))
      .limit(n);
  }

  async createLeadNote(input: InsertLeadNote): Promise<LeadNote> {
    const result = await db.insert(leadNotes).values(input as any).returning();
    return result[0];
  }

  // M15: note lifecycle — get one, update body, delete.
  async getLeadNoteById(id: number): Promise<LeadNote | undefined> {
    const rows = await db.select().from(leadNotes).where(eq(leadNotes.id, id)).limit(1);
    return rows[0];
  }

  async updateLeadNote(id: number, body: string): Promise<LeadNote | undefined> {
    const rows = await db.update(leadNotes).set({ body }).where(eq(leadNotes.id, id)).returning();
    return rows[0];
  }

  async deleteLeadNote(id: number): Promise<boolean> {
    const rows = await db.delete(leadNotes).where(eq(leadNotes.id, id)).returning({ id: leadNotes.id });
    return rows.length > 0;
  }

  async getLeadNotesAggByLeadIds(
    leadIds: number[],
  ): Promise<Array<{ leadId: number; notesCount: number; lastNoteAt: Date | null; lastNotePreview: string | null }>> {
    const ids = (leadIds || []).map((x) => Number(x)).filter((n) => Number.isFinite(n) && n > 0);
    if (!ids.length) return [];

    const rows = await db
      .select({
        leadId: leadNotes.leadId,
        notesCount: sql<number>`count(*)::int`,
        lastNoteAt: sql<Date | null>`max(${leadNotes.createdAt})`,
      })
      .from(leadNotes)
      .where(inArray(leadNotes.leadId, ids))
      .groupBy(leadNotes.leadId);

    const latestRows: any = await db.execute(sql`
      SELECT DISTINCT ON (lead_id)
        lead_id as "leadId",
        body as "body",
        created_at as "createdAt"
      FROM lead_notes
      WHERE lead_id IN (${sql.join(ids.map((id) => sql`${id}`), sql`,`)})
      ORDER BY lead_id, created_at DESC, id DESC
    `);

    const latestByLeadId = new Map<number, { body: string; createdAt: Date | null }>();
    for (const r of (latestRows as any).rows || []) {
      const lid = Number(r.leadId);
      if (!Number.isFinite(lid) || lid <= 0) continue;
      latestByLeadId.set(lid, { body: String(r.body || ""), createdAt: r.createdAt ? new Date(r.createdAt) : null });
    }

    return rows.map((r) => {
      const lid = Number((r as any).leadId);
      const latest = latestByLeadId.get(lid);
      return {
        leadId: lid,
        notesCount: Number((r as any).notesCount || 0),
        lastNoteAt: (r as any).lastNoteAt ? new Date((r as any).lastNoteAt) : latest?.createdAt ?? null,
        lastNotePreview: latest ? String(latest.body || "").trim().slice(0, 280) || null : null,
      };
    });
  }

  async listSavedViews(input: { entityType: string; userId: number; teamIds: number[] }): Promise<SavedView[]> {
    const entityType = String(input.entityType || "").trim();
    const userId = Number(input.userId);
    const teamIds = (input.teamIds || []).map((x) => Number(x)).filter((n) => Number.isFinite(n) && n > 0);
    if (!entityType || !Number.isFinite(userId) || userId <= 0) return [];

    const whereParts: any[] = [eq(savedViews.entityType, entityType)];
    const scopes: any[] = [eq(savedViews.ownerUserId, userId)];
    if (teamIds.length) scopes.push(and(eq(savedViews.visibility, "team"), inArray(savedViews.teamId, teamIds)));
    scopes.push(and(eq(savedViews.visibility, "link"), eq(savedViews.ownerUserId, userId)));
    whereParts.push(or(...scopes));

    return db.select().from(savedViews).where(and(...whereParts)).orderBy(desc(savedViews.updatedAt), desc(savedViews.id));
  }

  async getSavedViewById(id: number): Promise<SavedView | undefined> {
    const out = await db.select().from(savedViews).where(eq(savedViews.id, id)).limit(1);
    return out[0];
  }

  async getSavedViewByShareToken(token: string): Promise<SavedView | undefined> {
    const t = String(token || "").trim();
    if (!t) return undefined;
    const out = await db
      .select()
      .from(savedViews)
      .where(and(eq(savedViews.shareToken, t), eq(savedViews.visibility, "link")))
      .limit(1);
    return out[0];
  }

  async createSavedView(input: InsertSavedView): Promise<SavedView> {
    const result = await db.insert(savedViews).values(input as any).returning();
    return result[0];
  }

  async updateSavedView(id: number, patch: Partial<InsertSavedView>): Promise<SavedView> {
    const result = await db
      .update(savedViews)
      .set({ ...(patch as any), updatedAt: new Date() } as any)
      .where(eq(savedViews.id, id))
      .returning();
    return result[0];
  }

  async deleteSavedView(id: number): Promise<void> {
    await db.delete(savedViews).where(eq(savedViews.id, id));
  }

  async createLeadBulkActionJob(input: InsertLeadBulkActionJob): Promise<LeadBulkActionJob> {
    const result = await db.insert(leadBulkActionJobs).values(input as any).returning();
    return result[0];
  }

  async getLeadBulkActionJobById(id: number): Promise<LeadBulkActionJob | undefined> {
    const out = await db.select().from(leadBulkActionJobs).where(eq(leadBulkActionJobs.id, id)).limit(1);
    return out[0];
  }

  async updateLeadBulkActionJob(id: number, patch: Partial<InsertLeadBulkActionJob>): Promise<LeadBulkActionJob> {
    const result = await db
      .update(leadBulkActionJobs)
      .set({ ...(patch as any), updatedAt: new Date() } as any)
      .where(eq(leadBulkActionJobs.id, id))
      .returning();
    return result[0];
  }

  async createAiActionLog(input: InsertAiActionLog): Promise<AiActionLog> {
    const result = await db.insert(aiActionLogs).values(input as any).returning();
    return result[0];
  }

  async createAiActionUndo(input: InsertAiActionUndo): Promise<AiActionUndo> {
    const result = await db.insert(aiActionUndo).values(input as any).returning();
    return result[0];
  }

  async getAiActionUndoByActionId(aiActionLogId: number): Promise<AiActionUndo | undefined> {
    const out = await db.select().from(aiActionUndo).where(eq(aiActionUndo.aiActionLogId, aiActionLogId)).limit(1);
    return out[0];
  }

  async updateAiActionUndo(id: number, patch: Partial<InsertAiActionUndo>): Promise<AiActionUndo> {
    const result = await db.update(aiActionUndo).set(patch as any).where(eq(aiActionUndo.id, id)).returning();
    return result[0];
  }

  async createAppAuditRun(input: InsertAppAuditRun): Promise<AppAuditRun> {
    const result = await db.insert(appAuditRuns).values(input as any).returning();
    return result[0];
  }

  async listAppAuditRuns(input: { createdBy: number; limit?: number }): Promise<AppAuditRun[]> {
    const n = typeof input.limit === "number" ? Math.max(1, Math.min(200, input.limit)) : 50;
    return db
      .select()
      .from(appAuditRuns)
      .where(eq(appAuditRuns.createdBy, input.createdBy))
      .orderBy(desc(appAuditRuns.createdAt), desc(appAuditRuns.id))
      .limit(n);
  }

  async createAppAuditFinding(input: InsertAppAuditFinding): Promise<AppAuditFinding> {
    const result = await db.insert(appAuditFindings).values(input as any).returning();
    return result[0];
  }

  async listAppAuditFindings(input: { runId: number; limit?: number }): Promise<AppAuditFinding[]> {
    const n = typeof input.limit === "number" ? Math.max(1, Math.min(1000, input.limit)) : 200;
    return db
      .select()
      .from(appAuditFindings)
      .where(eq(appAuditFindings.runId, input.runId))
      .orderBy(desc(appAuditFindings.updatedAt), desc(appAuditFindings.id))
      .limit(n);
  }

  async updateAppAuditFinding(id: number, patch: Partial<InsertAppAuditFinding>): Promise<AppAuditFinding> {
    const result = await db
      .update(appAuditFindings)
      .set({ ...(patch as any), updatedAt: new Date() } as any)
      .where(eq(appAuditFindings.id, id))
      .returning();
    return result[0];
  }

  async getLatestSkipTraceForLead(leadId: number): Promise<SkipTraceResult | undefined> {
    const result = await db
      .select()
      .from(skipTraceResults)
      .where(eq(skipTraceResults.leadId, leadId))
      .orderBy(desc(skipTraceResults.requestedAt))
      .limit(1);
    return result[0];
  }

  async getLatestSkipTraceForProperty(propertyId: number): Promise<SkipTraceResult | undefined> {
    const result = await db
      .select()
      .from(skipTraceResults)
      .where(eq(skipTraceResults.propertyId, propertyId))
      .orderBy(desc(skipTraceResults.requestedAt))
      .limit(1);
    return result[0];
  }

  async getLatestSkipTraceByCacheKey(cacheKey: string): Promise<SkipTraceResult | undefined> {
    const result = await db
      .select()
      .from(skipTraceResults)
      .where(eq(skipTraceResults.cacheKey, cacheKey))
      .orderBy(desc(skipTraceResults.requestedAt))
      .limit(1);
    return result[0];
  }

  async createSkipTraceResult(input: InsertSkipTraceResult): Promise<SkipTraceResult> {
    const result = await db.insert(skipTraceResults).values(input as any).returning();
    return result[0];
  }

  async updateSkipTraceResult(id: number, patch: Partial<InsertSkipTraceResult>): Promise<SkipTraceResult> {
    const result = await db.update(skipTraceResults).set(patch as any).where(eq(skipTraceResults.id, id)).returning();
    return result[0];
  }

  async createSkipTraceJob(input: InsertSkipTraceJob): Promise<SkipTraceJob> {
    const result = await db.insert(skipTraceJobs).values(input as any).returning();
    return result[0];
  }

  async updateSkipTraceJob(id: number, patch: Partial<InsertSkipTraceJob>): Promise<SkipTraceJob> {
    const result = await db.update(skipTraceJobs).set(patch as any).where(eq(skipTraceJobs.id, id)).returning();
    return result[0];
  }

  async getSkipTraceJobById(id: number): Promise<SkipTraceJob | undefined> {
    const result = await db.select().from(skipTraceJobs).where(eq(skipTraceJobs.id, id)).limit(1);
    return result[0];
  }

  async listSkipTraceJobsForEntity(entityType: string, entityId: number, limit: number = 20): Promise<SkipTraceJob[]> {
    return db
      .select()
      .from(skipTraceJobs)
      .where(and(eq(skipTraceJobs.entityType, entityType), eq(skipTraceJobs.entityId, entityId)))
      .orderBy(desc(skipTraceJobs.createdAt), desc(skipTraceJobs.id))
      .limit(limit);
  }

  async listQueuedSkipTraceJobs(limit: number = 25): Promise<SkipTraceJob[]> {
    return db
      .select()
      .from(skipTraceJobs)
      .where(eq(skipTraceJobs.status, "queued"))
      .orderBy(asc(skipTraceJobs.createdAt), asc(skipTraceJobs.id))
      .limit(limit);
  }

  async claimSkipTraceJobForRun(id: number, startedAt: Date): Promise<SkipTraceJob | undefined> {
    const result = await db
      .update(skipTraceJobs)
      .set({ status: "running", startedAt, errorMessage: null } as any)
      .where(and(eq(skipTraceJobs.id, id), eq(skipTraceJobs.status, "queued")))
      .returning();
    return result[0];
  }

  async createSkipTraceJobEvent(input: InsertSkipTraceJobEvent): Promise<SkipTraceJobEvent> {
    const result = await db.insert(skipTraceJobEvents).values(input as any).returning();
    return result[0];
  }

  async listSkipTraceJobEvents(jobId: number, limit: number = 200): Promise<SkipTraceJobEvent[]> {
    return db
      .select()
      .from(skipTraceJobEvents)
      .where(eq(skipTraceJobEvents.jobId, jobId))
      .orderBy(asc(skipTraceJobEvents.createdAt), asc(skipTraceJobEvents.id))
      .limit(limit);
  }

  async createSkipTraceEvidence(input: InsertSkipTraceEvidence): Promise<SkipTraceEvidence> {
    const result = await db.insert(skipTraceEvidence).values(input as any).returning();
    return result[0];
  }

  async listSkipTraceEvidence(jobId: number, limit: number = 500): Promise<SkipTraceEvidence[]> {
    return db
      .select()
      .from(skipTraceEvidence)
      .where(eq(skipTraceEvidence.jobId, jobId))
      .orderBy(desc(skipTraceEvidence.collectedAt), desc(skipTraceEvidence.id))
      .limit(limit);
  }

  async recordSkipTraceSpend(input: InsertSkipTraceSpendLedger): Promise<SkipTraceSpendLedger> {
    const result = await db.insert(skipTraceSpendLedger).values(input as any).returning();
    return result[0];
  }

  async getSkipTraceSpendSince(since: Date): Promise<number> {
    const rows = await db
      .select({ total: sql<number>`COALESCE(SUM(${skipTraceSpendLedger.costCents}), 0)::int` })
      .from(skipTraceSpendLedger)
      .where(gte(skipTraceSpendLedger.createdAt, since));
    return Number(rows?.[0]?.total || 0);
  }

  async createSkipTraceAlert(input: InsertSkipTraceAlert): Promise<SkipTraceAlert> {
    const result = await db.insert(skipTraceAlerts).values(input as any).returning();
    return result[0];
  }

  async listUnresolvedSkipTraceAlerts(limit: number = 20): Promise<SkipTraceAlert[]> {
    return db
      .select()
      .from(skipTraceAlerts)
      .where(isNull(skipTraceAlerts.resolvedAt))
      .orderBy(desc(skipTraceAlerts.createdAt), desc(skipTraceAlerts.id))
      .limit(limit);
  }

  async resolveSkipTraceAlert(id: number): Promise<SkipTraceAlert | undefined> {
    const result = await db
      .update(skipTraceAlerts)
      .set({ resolvedAt: new Date() } as any)
      .where(eq(skipTraceAlerts.id, id))
      .returning();
    return result[0];
  }

  async getSkipTraceSetting(key: string): Promise<SkipTraceSetting | undefined> {
    const result = await db.select().from(skipTraceSettings).where(eq(skipTraceSettings.key, key)).limit(1);
    return result[0];
  }

  async setSkipTraceSetting(key: string, value: string): Promise<SkipTraceSetting> {
    const result = await db
      .insert(skipTraceSettings)
      .values({ key, value } as any)
      .onConflictDoUpdate({ target: skipTraceSettings.key, set: { value, updatedAt: new Date() } as any })
      .returning();
    return result[0];
  }

  async createLeadScoreSnapshot(input: InsertLeadScoreSnapshot): Promise<LeadScoreSnapshot> {
    const result = await db.insert(leadScoreSnapshots).values(input as any).returning();
    return result[0];
  }

  async getLatestLeadScoreSnapshot(entityType: string, entityId: number): Promise<LeadScoreSnapshot | undefined> {
    const result = await db
      .select()
      .from(leadScoreSnapshots)
      .where(and(eq(leadScoreSnapshots.entityType, entityType), eq(leadScoreSnapshots.entityId, entityId)))
      .orderBy(desc(leadScoreSnapshots.createdAt), desc(leadScoreSnapshots.id))
      .limit(1);
    return result[0];
  }

  async listLeadScoreSnapshotsByJobId(jobId: number): Promise<LeadScoreSnapshot[]> {
    return db
      .select()
      .from(leadScoreSnapshots)
      .where(eq(leadScoreSnapshots.jobId, jobId))
      .orderBy(desc(leadScoreSnapshots.createdAt), desc(leadScoreSnapshots.id));
  }

  async getLeadSourceOptions(userId: number): Promise<LeadSourceOption[]> {
    return db
      .select()
      .from(leadSourceOptions)
      .where(and(eq(leadSourceOptions.isActive, true), or(isNull(leadSourceOptions.userId), eq(leadSourceOptions.userId, userId))))
      .orderBy(leadSourceOptions.sortOrder);
  }

  async upsertLeadSourceOption(input: InsertLeadSourceOption): Promise<LeadSourceOption> {
    const v: any = input as any;
    const existing = await db
      .select()
      .from(leadSourceOptions)
      .where(and(eq(leadSourceOptions.userId, v.userId as any), eq(leadSourceOptions.value, v.value)))
      .limit(1);

    if (existing[0]) {
      const result = await db
        .update(leadSourceOptions)
        .set({ label: v.label, isActive: v.isActive, sortOrder: v.sortOrder, updatedAt: new Date() } as any)
        .where(eq(leadSourceOptions.id, existing[0].id))
        .returning();
      return result[0];
    }

    const result = await db.insert(leadSourceOptions).values(input as any).returning();
    return result[0];
  }

  async getCampaigns(userId: number): Promise<Campaign[]> {
    return fillParkedRows("campaigns", await db.select().from(campaignsProd).where(eq(campaigns.userId, userId)).orderBy(desc(campaigns.createdAt))); // PARKED-COLUMNS-HOTFIX
  }

  async createCampaign(input: InsertCampaign): Promise<Campaign> {
    const result = await db.insert(campaignsProd).values(stripParkedFields("campaigns", input as any)).returning(); // PARKED-COLUMNS-HOTFIX
    return result[0] ? fillParkedFields("campaigns", result[0]) : result[0]; // PARKED-COLUMNS-HOTFIX
  }

  async updateCampaign(id: number, patch: Partial<InsertCampaign>): Promise<Campaign> {
    const result = await db.update(campaignsProd).set(stripParkedFields("campaigns", { ...patch, updatedAt: new Date() } as any)).where(eq(campaigns.id, id)).returning(); // PARKED-COLUMNS-HOTFIX
    return result[0] ? fillParkedFields("campaigns", result[0]) : result[0]; // PARKED-COLUMNS-HOTFIX
  }

  async deleteCampaign(id: number): Promise<void> {
    await db.delete(campaignDeliveries).where(eq(campaignDeliveries.campaignId, id));
    await db.delete(campaignEnrollments).where(eq(campaignEnrollments.campaignId, id));
    await db.delete(campaignSteps).where(eq(campaignSteps.campaignId, id));
    await db.delete(campaignRuns).where(eq(campaignRuns.campaignId, id));
    await db.delete(campaignRecipients).where(eq(campaignRecipients.campaignId, id));
    await db.delete(campaignMessages).where(eq(campaignMessages.campaignId, id));
    await db.delete(campaigns).where(eq(campaigns.id, id));
  }

  async getCampaignSteps(campaignId: number): Promise<CampaignStep[]> {
    return db.select().from(campaignSteps).where(eq(campaignSteps.campaignId, campaignId)).orderBy(campaignSteps.stepOrder);
  }

  async replaceCampaignSteps(campaignId: number, steps: InsertCampaignStep[]): Promise<CampaignStep[]> {
    await db.delete(campaignSteps).where(eq(campaignSteps.campaignId, campaignId));
    if (!steps.length) return [];
    const result = await db.insert(campaignSteps).values(steps.map((s) => ({ ...s, campaignId })) as any).returning();
    return result;
  }

  async enrollCampaignLeads(campaignId: number, leadIds: number[]): Promise<void> {
    const deduped = Array.from(new Set((leadIds || []).filter((n) => Number.isFinite(n))));
    if (!deduped.length) return;
    for (const leadId of deduped) {
      await db.execute(sql`
        INSERT INTO campaign_enrollments (campaign_id, lead_id, status, started_at, next_step_order, next_run_at)
        VALUES (${campaignId}, ${leadId}, 'active', NOW(), 0, NOW())
        ON CONFLICT DO NOTHING
      `);
    }
  }

  async getCampaignStats(campaignId: number): Promise<{ sends: number; failed: number }> {
    const rows: any = await db.execute(sql`
      SELECT
        SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END)::int AS sends,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END)::int AS failed
      FROM campaign_deliveries
      WHERE campaign_id = ${campaignId}
    `);
    const r = (rows as any).rows?.[0] || {};
    return { sends: Number(r.sends || 0), failed: Number(r.failed || 0) };
  }

  async getRvmAudioAssets(userId: number): Promise<RvmAudioAsset[]> {
    return db.select().from(rvmAudioAssets).where(eq(rvmAudioAssets.userId, userId)).orderBy(desc(rvmAudioAssets.createdAt));
  }

  async getRvmAudioAssetById(id: number): Promise<RvmAudioAsset | undefined> {
    const result = await db.select().from(rvmAudioAssets).where(eq(rvmAudioAssets.id, id)).limit(1);
    return result[0];
  }

  async createRvmAudioAsset(input: InsertRvmAudioAsset): Promise<RvmAudioAsset> {
    const result = await db.insert(rvmAudioAssets).values(input as any).returning();
    return result[0];
  }

  async deleteRvmAudioAsset(id: number): Promise<void> {
    await db.delete(rvmAudioAssets).where(eq(rvmAudioAssets.id, id));
  }

  async getRvmCampaigns(userId: number): Promise<RvmCampaign[]> {
    return db.select().from(rvmCampaigns).where(eq(rvmCampaigns.userId, userId)).orderBy(desc(rvmCampaigns.createdAt));
  }

  async getRvmCampaignById(id: number): Promise<RvmCampaign | undefined> {
    const rows = await db.select().from(rvmCampaigns).where(eq(rvmCampaigns.id, id)).limit(1);
    return rows[0];
  }

  async countRvmDropsTodayForUser(userId: number): Promise<number> {
    const res: any = await db.execute(sql`
      SELECT COUNT(*)::int AS cnt
      FROM rvm_drops d
      JOIN rvm_campaigns c ON c.id = d.campaign_id
      WHERE c.user_id = ${userId}
        AND d.requested_at >= date_trunc('day', NOW())
    `);
    return Number((res as any).rows?.[0]?.cnt || 0);
  }

  async createRvmCampaign(input: InsertRvmCampaign): Promise<RvmCampaign> {
    const result = await db.insert(rvmCampaigns).values(input as any).returning();
    return result[0];
  }

  async updateRvmCampaign(id: number, patch: Partial<InsertRvmCampaign>): Promise<RvmCampaign> {
    const result = await db.update(rvmCampaigns).set({ ...patch, updatedAt: new Date() } as any).where(eq(rvmCampaigns.id, id)).returning();
    return result[0];
  }

  async deleteRvmCampaign(id: number): Promise<void> {
    await db.delete(rvmDrops).where(eq(rvmDrops.campaignId, id));
    await db.delete(rvmCampaigns).where(eq(rvmCampaigns.id, id));
  }

  async createRvmDrops(drops: InsertRvmDrop[]): Promise<void> {
    if (!drops.length) return;
    await db.insert(rvmDrops).values(drops as any);
  }

  async getPendingRvmDrops(limit = 100): Promise<RvmDrop[]> {
    return db
      .select()
      .from(rvmDrops)
      .where(inArray(rvmDrops.status, ["queued", "sending"] as any))
      .orderBy(desc(rvmDrops.requestedAt))
      .limit(limit);
  }

  async updateRvmDrop(id: number, patch: Partial<InsertRvmDrop>): Promise<RvmDrop> {
    const result = await db.update(rvmDrops).set(patch as any).where(eq(rvmDrops.id, id)).returning();
    return result[0];
  }

  async getRvmCampaignDrops(campaignId: number, limit = 200): Promise<RvmDrop[]> {
    return db.select().from(rvmDrops).where(eq(rvmDrops.campaignId, campaignId)).orderBy(desc(rvmDrops.requestedAt)).limit(limit);
  }

  // Properties
  async getProperties(limit?: number, offset: number = 0, assignedTo?: number): Promise<Property[]> {
    let q: any = db.select().from(propertiesProd);
    if (typeof assignedTo === "number" && Number.isFinite(assignedTo)) q = q.where(eq(properties.assignedTo, assignedTo));
    if (typeof limit === "number") q = q.limit(limit).offset(offset);
    return hydrateProgramRows(fillParkedRows("properties", await q)) as unknown as Property[]; // PARKED-COLUMNS-HOTFIX
  }

  async getPropertyById(id: number): Promise<Property | undefined> {
    const result = await db.select().from(propertiesProd).where(eq(properties.id, id)).limit(1);
    return result[0] ? hydrateProgramRow(fillParkedFields("properties", result[0])) : result[0]; // PARKED-COLUMNS-HOTFIX
  }

  async getPropertyBySourceLeadId(sourceLeadId: number): Promise<Property | undefined> {
    const result = await db.select().from(propertiesProd).where(eq(properties.sourceLeadId, sourceLeadId)).limit(1);
    return result[0] ? hydrateProgramRow(fillParkedFields("properties", result[0])) : result[0]; // PARKED-COLUMNS-HOTFIX
  }

  async getPropertiesBySourceLeadIds(sourceLeadIds: number[]): Promise<Array<{ id: number; sourceLeadId: number }>> {
    const unique = Array.from(new Set((sourceLeadIds || []).filter((v) => typeof v === "number" && Number.isFinite(v) && v > 0)));
    if (!unique.length) return [];
    const rows = await db
      .select({ id: properties.id, sourceLeadId: properties.sourceLeadId })
      .from(properties)
      .where(inArray(properties.sourceLeadId, unique));
    return rows as any;
  }

  async createProperty(property: InsertProperty): Promise<Property> {
    const sourceLead = (property as any).sourceLeadId
      ? await this.getLeadById((property as any).sourceLeadId) : undefined;
    const mergedCreate:any = { ...(sourceLead as any), ...(property as any) };
    const patch = { ...opportunityFinancialPatch(mergedCreate), ...relasPatch(mergedCreate) };
    const dedupeKey = propertyIdentityKey({ ...(sourceLead as any), ...(property as any) });
    const result = await db.insert(propertiesProd).values(stripParkedFields("properties", { ...(property as any), ...patch, ...(dedupeKey ? { dedupeKey } : {}) })).returning(); // PARKED-COLUMNS-HOTFIX
    if (result[0]) await snapshotRelasScore("opportunity", result[0].id, patch, null);
    return result[0] ? hydrateProgramRow(fillParkedFields("properties", result[0])) : result[0]; // PARKED-COLUMNS-HOTFIX
  }

  async updateProperty(id: number, property: Partial<InsertProperty>): Promise<Property> {
    const before = await this.getPropertyById(id);
    const merged: any = { ...(before as any), ...(property as any) };
    const sourceLead = merged.sourceLeadId ? await this.getLeadById(merged.sourceLeadId) : undefined;
    const patch = { ...opportunityFinancialPatch(merged), ...relasPatch({ ...(sourceLead as any), ...merged }) };
    const dedupeKey = propertyIdentityKey(merged);
    let stamp: any = {};
    if (dedupeKey && dedupeKey !== (before as any)?.dedupeKey) {
      const holder: any = await db.execute(sql`SELECT id FROM properties WHERE dedupe_key = ${dedupeKey} AND id <> ${id} LIMIT 1`).catch(() => ({ rows: [] }));
      if (!(holder as any).rows?.length) stamp = { dedupeKey };
    }
    const result = await db.update(propertiesProd).set(stripParkedFields("properties", { ...(property as any), ...patch, ...stamp })).where(eq(properties.id, id)).returning(); // PARKED-COLUMNS-HOTFIX
    if (result[0]) await snapshotRelasScore("opportunity", id, patch, (before as any)?.relasScore ?? null);
    // Slice 3: dated follow-up on stage change (only with a real assignee as creator)
    try {
      const stageChanged = (property as any).stage && before && (property as any).stage !== (before as any).stage;
      const fu = stageChanged ? followUpForStageChange((property as any).stage) : null;
      const creator = Number(result[0]?.assignedTo || (before as any)?.assignedTo || 0);
      if (fu && creator > 0) await db.insert(tasksProd).values({ title: fu.title, type: fu.type, dueAt: fu.dueAt, status: "open", relatedEntityType: "opportunity", relatedEntityId: id, assignedToUserId: creator, createdBy: creator } as any);
    } catch {}
    return result[0] ? hydrateProgramRow(fillParkedFields("properties", result[0])) : result[0]; // PARKED-COLUMNS-HOTFIX
  }

  async deleteProperty(id: number): Promise<void> {
    await db.delete(properties).where(eq(properties.id, id));
  }

  // Contacts
  async getContacts(limit?: number, offset: number = 0): Promise<Contact[]> {
    let q: any = db.select().from(contacts);
    if (typeof limit === "number") q = q.limit(limit).offset(offset);
    return q as unknown as Promise<Contact[]>;
  }

  async getContactById(id: number): Promise<Contact | undefined> {
    const result = await db.select().from(contacts).where(eq(contacts.id, id)).limit(1);
    return result[0];
  }

  async createContact(contact: InsertContact): Promise<Contact> {
    const dedupeKey = contactIdentityKey(contact as any);
    const result = await db.insert(contacts).values({ ...(contact as any), dedupeKey }).returning();
    return result[0];
  }

  async updateContact(id: number, contact: Partial<InsertContact>): Promise<Contact> {
    const result = await db.update(contacts).set(contact as any).where(eq(contacts.id, id)).returning();
    return result[0];
  }

  async deleteContact(id: number): Promise<void> {
    await db.delete(contacts).where(eq(contacts.id, id));
  }

  // Companies
  async listCompanies(input: { teamId: number; q?: string; companyType?: string; limit?: number; offset?: number }): Promise<{ items: Company[]; total: number }> {
    const limit = typeof input.limit === "number" ? input.limit : 50;
    const offset = typeof input.offset === "number" ? input.offset : 0;

    const whereParts: any[] = [eq(companies.teamId, input.teamId)];

    const companyType = String(input.companyType || "").trim();
    if (companyType && companyType !== "all") whereParts.push(eq(companies.companyType, companyType));

    const qRaw = String(input.q || "").trim().toLowerCase();
    if (qRaw) {
      const needle = `%${qRaw}%`;
      whereParts.push(or(sql`lower(${companies.name}) LIKE ${needle}`, sql`lower(${companies.email}) LIKE ${needle}`));
    }

    const whereClause = and(...whereParts);

    const items = (await db
      .select()
      .from(companies)
      .where(whereClause)
      .orderBy(asc(companies.name), asc(companies.id))
      .limit(limit)
      .offset(offset)) as unknown as Company[];

    const countRows = await db.select({ count: sql<number>`count(*)::int` }).from(companies).where(whereClause);
    const total = Number((countRows as any)?.[0]?.count || 0);

    return { items, total };
  }

  async getCompanyById(id: number): Promise<Company | undefined> {
    const result = await db.select().from(companies).where(eq(companies.id, id)).limit(1);
    return result[0];
  }

  async createCompany(company: InsertCompany): Promise<Company> {
    const result = await db.insert(companies).values(company as any).returning();
    return result[0];
  }

  async updateCompany(id: number, patch: Partial<InsertCompany>): Promise<Company> {
    const result = await db.update(companies).set(patch as any).where(eq(companies.id, id)).returning();
    return result[0];
  }

  async deleteCompany(id: number): Promise<void> {
    await db.delete(companies).where(eq(companies.id, id));
  }

  async getCompanyPeople(companyId: number): Promise<Array<{ companyPerson: CompanyPerson; contact: Contact }>> {
    const rows = await db
      .select({ companyPerson: companyPeople, contact: contacts })
      .from(companyPeople)
      .innerJoin(contacts, eq(companyPeople.contactId, contacts.id))
      .where(eq(companyPeople.companyId, companyId))
      .orderBy(desc(companyPeople.isPrimary), asc(companyPeople.id));
    return rows as any;
  }

  async createCompanyPerson(input: InsertCompanyPerson): Promise<CompanyPerson> {
    const result = await db.insert(companyPeople).values(input as any).returning();
    return result[0];
  }

  async deleteCompanyPerson(id: number): Promise<void> {
    await db.delete(companyPeople).where(eq(companyPeople.id, id));
  }

  async listCompanyLinksForEntity(input: { teamId: number; entityType: string; entityId: number }): Promise<Array<{ link: CompanyLink; company: Company }>> {
    const rows = await db
      .select({ link: companyLinks, company: companies })
      .from(companyLinks)
      .innerJoin(companies, eq(companyLinks.companyId, companies.id))
      .where(and(eq(companyLinks.teamId, input.teamId), eq(companyLinks.entityType, input.entityType), eq(companyLinks.entityId, input.entityId)))
      .orderBy(asc(companies.name), asc(companyLinks.id));
    return rows as any;
  }

  async createCompanyLink(input: InsertCompanyLink): Promise<CompanyLink> {
    const rows = await db.insert(companyLinks).values(input as any).returning();
    return rows[0];
  }

  async deleteCompanyLinkForTeam(teamId: number, id: number): Promise<void> {
    await db.delete(companyLinks).where(and(eq(companyLinks.id, id), eq(companyLinks.teamId, teamId)));
  }

  // Document Vault
  async listDocuments(input: {
    teamId: number;
    q?: string;
    tag?: string;
    entityType?: string;
    entityId?: number;
    limit?: number;
    offset?: number;
  }): Promise<{ items: Document[]; total: number }> {
    const limit = typeof input.limit === "number" ? input.limit : 50;
    const offset = typeof input.offset === "number" ? input.offset : 0;

    const whereParts: any[] = [eq(documents.teamId, input.teamId)];

    const qRaw = String(input.q || "").trim().toLowerCase();
    if (qRaw) {
      const needle = `%${qRaw}%`;
      whereParts.push(or(sql`lower(${documents.title}) LIKE ${needle}`, sql`lower(${documents.kind}) LIKE ${needle}`));
    }

    const tag = String(input.tag || "").trim();
    if (tag) {
      whereParts.push(sql`coalesce(${documents.tags}, ARRAY[]::text[]) @> ARRAY[${tag}]::text[]`);
    }

    const entityType = String(input.entityType || "").trim();
    const entityId = typeof input.entityId === "number" ? input.entityId : undefined;

    const whereDocs = whereParts.length ? and(...whereParts) : undefined;

    if (entityType && typeof entityId === "number" && Number.isFinite(entityId)) {
      const whereLinks = and(eq(documentLinks.teamId, input.teamId), eq(documentLinks.entityType, entityType), eq(documentLinks.entityId, entityId));
      const joinWhere = whereDocs ? and(whereDocs, whereLinks) : whereLinks;

      const idRows = await db
        .select({ id: documents.id })
        .from(documents)
        .innerJoin(documentLinks, eq(documentLinks.documentId, documents.id))
        .where(joinWhere)
        .groupBy(documents.id)
        .orderBy(desc(documents.createdAt), desc(documents.id))
        .limit(limit)
        .offset(offset);

      const ids = (idRows as any[]).map((r) => Number(r.id)).filter((n) => Number.isFinite(n) && n > 0);
      const items =
        ids.length > 0
          ? ((await db
              .select()
              .from(documents)
              .where(inArray(documents.id, ids))
              .orderBy(desc(documents.createdAt), desc(documents.id))) as unknown as Document[])
          : [];

      const countRows = await db
        .select({ count: sql<number>`count(distinct ${documents.id})::int` })
        .from(documents)
        .innerJoin(documentLinks, eq(documentLinks.documentId, documents.id))
        .where(joinWhere);
      const total = Number((countRows as any)?.[0]?.count || 0);

      return { items, total };
    }

    let q: any = db.select().from(documents);
    if (whereDocs) q = q.where(whereDocs);
    q = q.orderBy(desc(documents.createdAt), desc(documents.id)).limit(limit).offset(offset);
    const items = (await q) as unknown as Document[];

    let cq: any = db.select({ count: sql<number>`count(*)::int` }).from(documents);
    if (whereDocs) cq = cq.where(whereDocs);
    const countRows = await cq;
    const total = Number((countRows as any)?.[0]?.count || 0);

    return { items, total };
  }

  async getDocumentById(id: number): Promise<Document | undefined> {
    const result = await db.select().from(documents).where(eq(documents.id, id)).limit(1);
    return result[0];
  }

  async createDocument(input: InsertDocument): Promise<Document> {
    const result = await db.insert(documents).values(input as any).returning();
    return result[0];
  }

  async updateDocument(id: number, patch: Partial<InsertDocument>): Promise<Document> {
    const result = await db.update(documents).set(patch as any).where(eq(documents.id, id)).returning();
    return result[0];
  }

  async deleteDocument(id: number): Promise<void> {
    await db.delete(documents).where(eq(documents.id, id));
  }

  async getDocumentLinksByDocumentId(documentId: number): Promise<DocumentLink[]> {
    const rows = await db
      .select()
      .from(documentLinks)
      .where(eq(documentLinks.documentId, documentId))
      .orderBy(desc(documentLinks.createdAt), desc(documentLinks.id));
    return rows as any;
  }

  async getDocumentLinkById(id: number): Promise<DocumentLink | undefined> {
    const rows = await db.select().from(documentLinks).where(eq(documentLinks.id, id)).limit(1);
    return rows[0];
  }

  async createDocumentLink(input: InsertDocumentLink): Promise<DocumentLink> {
    const result = await db.insert(documentLinks).values(input as any).returning();
    return result[0];
  }

  async deleteDocumentLink(id: number): Promise<void> {
    await db.delete(documentLinks).where(eq(documentLinks.id, id));
  }

  async deleteDocumentLinkForTeam(teamId: number, id: number): Promise<void> {
    await db.delete(documentLinks).where(and(eq(documentLinks.id, id), eq(documentLinks.teamId, teamId)));
  }

  async getVaultDocumentVersions(documentId: number): Promise<VaultDocumentVersion[]> {
    const rows = await db
      .select()
      .from(vaultDocumentVersions)
      .where(eq(vaultDocumentVersions.documentId, documentId))
      .orderBy(desc(vaultDocumentVersions.version), desc(vaultDocumentVersions.id));
    return rows as any;
  }

  async createVaultDocumentVersion(input: InsertVaultDocumentVersion): Promise<VaultDocumentVersion> {
    const result = await db.insert(vaultDocumentVersions).values(input as any).returning();
    return result[0];
  }

  // Automations
  async listAutomations(teamId: number, limit?: number, offset: number = 0): Promise<Automation[]> {
    let q: any = db.select().from(automations).where(eq(automations.teamId, teamId)).orderBy(desc(automations.updatedAt), desc(automations.id));
    if (typeof limit === "number") q = q.limit(limit).offset(offset);
    return q as unknown as Promise<Automation[]>;
  }

  async getAutomationById(id: number): Promise<Automation | undefined> {
    const rows = await db.select().from(automations).where(eq(automations.id, id)).limit(1);
    return rows[0];
  }

  async createAutomation(input: InsertAutomation): Promise<Automation> {
    automationConfigCache.clear();
    const rows = await db.insert(automations).values(input as any).returning();
    return rows[0];
  }

  async updateAutomation(id: number, patch: Partial<InsertAutomation>): Promise<Automation> {
    automationConfigCache.clear();
    const rows = await db.update(automations).set(patch as any).where(eq(automations.id, id)).returning();
    return rows[0];
  }

  async deleteAutomation(id: number): Promise<void> {
    automationConfigCache.clear();
    await db.delete(automations).where(eq(automations.id, id));
  }

  async getAutomationTriggers(automationId: number): Promise<AutomationTrigger[]> {
    const rows = await db
      .select()
      .from(automationTriggers)
      .where(eq(automationTriggers.automationId, automationId))
      .orderBy(asc(automationTriggers.id));
    return rows as any;
  }

  async replaceAutomationTriggers(teamId: number, automationId: number, triggers: Array<{ eventType: string; configJson: string }>): Promise<AutomationTrigger[]> {
    automationConfigCache.clear();
    await db.delete(automationTriggers).where(eq(automationTriggers.automationId, automationId));
    if (!triggers.length) return [];
    const rows = await db
      .insert(automationTriggers)
      .values(
        triggers.map((t) => ({
          teamId,
          automationId,
          eventType: String(t.eventType || "").trim(),
          configJson: String(t.configJson || "{}"),
        })) as any,
      )
      .returning();
    return rows as any;
  }

  async getAutomationCondition(automationId: number): Promise<AutomationCondition | undefined> {
    const rows = await db.select().from(automationConditions).where(eq(automationConditions.automationId, automationId)).limit(1);
    return rows[0];
  }

  async upsertAutomationCondition(teamId: number, automationId: number, configJson: string): Promise<AutomationCondition> {
    automationConfigCache.clear();
    const existing = await this.getAutomationCondition(automationId);
    if (existing) {
      const rows = await db
        .update(automationConditions)
        .set({ configJson: String(configJson || "{}") } as any)
        .where(eq(automationConditions.id, existing.id))
        .returning();
      return rows[0];
    }
    const rows = await db
      .insert(automationConditions)
      .values({ teamId, automationId, configJson: String(configJson || "{}") } as any)
      .returning();
    return rows[0];
  }

  async getAutomationActions(automationId: number): Promise<AutomationAction[]> {
    const rows = await db
      .select()
      .from(automationActions)
      .where(eq(automationActions.automationId, automationId))
      .orderBy(asc(automationActions.sortOrder), asc(automationActions.id));
    return rows as any;
  }

  async replaceAutomationActions(
    teamId: number,
    automationId: number,
    actions: Array<{ actionType: string; configJson: string; sortOrder: number }>,
  ): Promise<AutomationAction[]> {
    automationConfigCache.clear();
    await db.delete(automationActions).where(eq(automationActions.automationId, automationId));
    if (!actions.length) return [];
    const rows = await db
      .insert(automationActions)
      .values(
        actions.map((a) => ({
          teamId,
          automationId,
          actionType: String(a.actionType || "").trim(),
          configJson: String(a.configJson || "{}"),
          sortOrder: typeof a.sortOrder === "number" ? a.sortOrder : 0,
        })) as any,
      )
      .returning();
    return rows as any;
  }

  async createAutomationRun(input: InsertAutomationRun): Promise<AutomationRun> {
    const rows = await db.insert(automationRuns).values(input as any).returning();
    return rows[0];
  }

  async updateAutomationRun(id: number, patch: Partial<InsertAutomationRun>): Promise<AutomationRun> {
    const rows = await db.update(automationRuns).set(patch as any).where(eq(automationRuns.id, id)).returning();
    return rows[0];
  }

  async listAutomationRuns(teamId: number, automationId: number, limit?: number, offset: number = 0): Promise<AutomationRun[]> {
    let q: any = db
      .select()
      .from(automationRuns)
      .where(and(eq(automationRuns.teamId, teamId), eq(automationRuns.automationId, automationId)))
      .orderBy(desc(automationRuns.createdAt), desc(automationRuns.id));
    if (typeof limit === "number") q = q.limit(limit).offset(offset);
    return q as unknown as Promise<AutomationRun[]>;
  }

  async getEnabledAutomationsForEvent(teamId: number, eventType: string): Promise<
    Array<{ automation: Automation; triggers: AutomationTrigger[]; condition: AutomationCondition | null; actions: AutomationAction[] }>
  > {
    const cacheKey = `${teamId}:${eventType}`;
    const cached = automationConfigCache.get(cacheKey);
    if (cached && Date.now() - cached.at < AUTOMATION_CONFIG_CACHE_TTL_MS) {
      return cached.value as any;
    }

    const rows = await db
      .select({ automation: automations, trigger: automationTriggers })
      .from(automations)
      .innerJoin(automationTriggers, eq(automationTriggers.automationId, automations.id))
      .where(and(eq(automations.teamId, teamId), eq(automations.enabled, true as any), eq(automationTriggers.eventType, eventType)));

    const byAutomationId = new Map<number, { automation: Automation; triggers: AutomationTrigger[] }>();
    for (const r of rows as any[]) {
      const a = r.automation as Automation;
      const t = r.trigger as AutomationTrigger;
      const id = Number((a as any).id);
      const existing = byAutomationId.get(id);
      if (existing) existing.triggers.push(t);
      else byAutomationId.set(id, { automation: a, triggers: [t] });
    }

    const out: Array<{ automation: Automation; triggers: AutomationTrigger[]; condition: AutomationCondition | null; actions: AutomationAction[] }> = [];
    for (const [id, bundle] of byAutomationId.entries()) {
      const condition = (await this.getAutomationCondition(id)) || null;
      const actions = await this.getAutomationActions(id);
      out.push({ automation: bundle.automation, triggers: bundle.triggers, condition, actions });
    }
    automationConfigCache.set(cacheKey, { at: Date.now(), value: out });
    return out;
  }

  // Contracts
  async getContracts(limit?: number, offset: number = 0, opts?: { includeArchived?: boolean }): Promise<Contract[]> {
    // Item 7 (2026-09-16 audit): archived contracts are excluded by default;
    // callers opt in explicitly.
    let q: any = db.select().from(contractsProd);
    if (!opts?.includeArchived) q = q.where(isNull(contracts.archivedAt));
    if (typeof limit === "number") q = q.limit(limit).offset(offset);
    return fillParkedRows("contracts", await q) as unknown as Contract[]; // PARKED-COLUMNS-HOTFIX
  }

  async getContractsByPropertyId(propertyId: number, limit?: number, offset: number = 0, opts?: { includeArchived?: boolean }): Promise<Contract[]> {
    let q: any = db.select().from(contractsProd).where(eq(contracts.propertyId, propertyId));
    if (!opts?.includeArchived) q = q.where(and(eq(contracts.propertyId, propertyId), isNull(contracts.archivedAt)));
    if (typeof limit === "number") q = q.limit(limit).offset(offset);
    return fillParkedRows("contracts", await q) as unknown as Contract[]; // PARKED-COLUMNS-HOTFIX
  }

  async archiveContract(id: number, archived: boolean): Promise<Contract | undefined> {
    // Item 7: genuine archive/unarchive — the list endpoints exclude archived.
    const result = await db
      .update(contractsProd)
      .set({ archivedAt: archived ? new Date() : null } as any)
      .where(eq(contracts.id, id))
      .returning();
    return result[0] ? fillParkedFields("contracts", result[0]) : result[0]; // PARKED-COLUMNS-HOTFIX
  }

  async getContractById(id: number): Promise<Contract | undefined> {
    const result = await db.select().from(contractsProd).where(eq(contracts.id, id)).limit(1);
    return result[0] ? fillParkedFields("contracts", result[0]) : result[0]; // PARKED-COLUMNS-HOTFIX
  }

  async createContract(contract: InsertContract): Promise<Contract> {
    const result = await db.insert(contractsProd).values(stripParkedFields("contracts", contract as any)).returning(); // PARKED-COLUMNS-HOTFIX
    return result[0] ? fillParkedFields("contracts", result[0]) : result[0]; // PARKED-COLUMNS-HOTFIX
  }

  async updateContract(id: number, contract: Partial<InsertContract>): Promise<Contract> {
    const result = await db.update(contractsProd).set(stripParkedFields("contracts", contract as any)).where(eq(contracts.id, id)).returning(); // PARKED-COLUMNS-HOTFIX
    return result[0] ? fillParkedFields("contracts", result[0]) : result[0]; // PARKED-COLUMNS-HOTFIX
  }

  async deleteContract(id: number): Promise<void> {
    await db.delete(contracts).where(eq(contracts.id, id));
  }

  // Contract Templates
  async getContractTemplates(opts?: {
    limit?: number;
    offset?: number;
    category?: string;
    jurisdiction?: string;
    status?: string;
    q?: string;
    ownerUserId?: number;
    includeArchived?: boolean;
  }): Promise<ContractTemplate[]> {
    const conds: any[] = [];
    if (opts?.category) conds.push(eq(contractTemplates.category, opts.category));
    if (opts?.jurisdiction) conds.push(eq(contractTemplates.jurisdiction, opts.jurisdiction));
    if (opts?.status) conds.push(eq(contractTemplates.status, opts.status));
    if (typeof opts?.ownerUserId === "number") conds.push(eq(contractTemplates.ownerUserId, opts.ownerUserId));
    if (!opts?.includeArchived) conds.push(ne(contractTemplates.status, "archived"));
    if (opts?.q) {
      const pattern = `%${String(opts.q).toLowerCase()}%`;
      conds.push(or(like(contractTemplates.name, pattern), like(contractTemplates.category, pattern)));
    }
    let q: any = conds.length
      ? db.select().from(contractTemplates).where(and(...conds))
      : db.select().from(contractTemplates);
    if (typeof opts?.limit === "number") q = q.limit(opts.limit).offset(opts.offset || 0);
    return q as unknown as Promise<ContractTemplate[]>;
  }

  async getContractTemplateById(id: number): Promise<ContractTemplate | undefined> {
    const result = await db.select().from(contractTemplates).where(eq(contractTemplates.id, id)).limit(1);
    return result[0];
  }

  async createContractTemplate(template: InsertContractTemplate): Promise<ContractTemplate> {
    const result = await db.insert(contractTemplates).values(template as any).returning();
    return result[0];
  }

  async updateContractTemplate(id: number, template: Partial<InsertContractTemplate>): Promise<ContractTemplate> {
    const result = await db.update(contractTemplates).set(template as any).where(eq(contractTemplates.id, id)).returning();
    return result[0];
  }

  async approveContractTemplate(id: number, userId: number): Promise<ContractTemplate | undefined> {
    const result = await db
      .update(contractTemplates)
      .set({
        status: "approved",
        approvedByUserId: userId,
        approvedAt: new Date(),
        lastReviewedAt: new Date(),
        isActive: true,
      } as any)
      .where(eq(contractTemplates.id, id))
      .returning();
    return result[0];
  }

  async cloneContractTemplate(parentId: number, ownerUserId: number): Promise<ContractTemplate | undefined> {
    const parent = await this.getContractTemplateById(parentId);
    if (!parent) return undefined;
    const nextVersion = Number(parent.version || 1) + 1;
    const result = await db
      .insert(contractTemplates)
      .values({
        name: parent.name,
        description: parent.description,
        category: parent.category,
        content: parent.content,
        mergeFields: parent.mergeFields,
        isActive: false,
        jurisdiction: parent.jurisdiction,
        status: "draft",
        ownerUserId,
        version: nextVersion,
        sourceFormat: parent.sourceFormat,
        parentTemplateId: parent.id,
      } as any)
      .returning();
    return result[0];
  }

  async deleteContractTemplate(id: number): Promise<void> {
    await db.delete(contractTemplates).where(eq(contractTemplates.id, id));
  }

  // Contract Documents
  async getContractDocuments(limit?: number, offset: number = 0): Promise<ContractDocument[]> {
    let q: any = db.select().from(contractDocuments);
    if (typeof limit === "number") q = q.limit(limit).offset(offset);
    return q as unknown as Promise<ContractDocument[]>;
  }

  async getContractDocumentById(id: number): Promise<ContractDocument | undefined> {
    const result = await db.select().from(contractDocuments).where(eq(contractDocuments.id, id)).limit(1);
    return result[0];
  }

  async createContractDocument(document: InsertContractDocument): Promise<ContractDocument> {
    const result = await db.insert(contractDocuments).values(document as any).returning();
    return result[0];
  }

  async updateContractDocument(id: number, document: Partial<InsertContractDocument>): Promise<ContractDocument> {
    const result = await db.update(contractDocuments).set(document as any).where(eq(contractDocuments.id, id)).returning();
    return result[0];
  }

  async deleteContractDocument(id: number): Promise<void> {
    await db.delete(contractDocuments).where(eq(contractDocuments.id, id));
  }

  async getContractEnvelopesByDocument(documentId: number): Promise<ContractEnvelope[]> {
    return db.select().from(contractEnvelopes).where(eq(contractEnvelopes.documentId, documentId)).orderBy(desc(contractEnvelopes.createdAt));
  }

  async getContractEnvelopeById(id: number): Promise<ContractEnvelope | undefined> {
    const result = await db.select().from(contractEnvelopes).where(eq(contractEnvelopes.id, id)).limit(1);
    return result[0];
  }

  async getContractEnvelopeByTokenHash(tokenHash: string): Promise<ContractEnvelope | undefined> {
    const result = await db.select().from(contractEnvelopes).where(eq(contractEnvelopes.tokenHash, tokenHash)).limit(1);
    return result[0];
  }

  async createContractEnvelope(input: InsertContractEnvelope): Promise<ContractEnvelope> {
    const result = await db.insert(contractEnvelopes).values(input as any).returning();
    return result[0];
  }

  async updateContractEnvelope(id: number, patch: Partial<InsertContractEnvelope>): Promise<ContractEnvelope> {
    const result = await db.update(contractEnvelopes).set({ ...patch, updatedAt: new Date() } as any).where(eq(contractEnvelopes.id, id)).returning();
    return result[0];
  }

  async getContractsForLifecycle(limit: number = 200): Promise<Contract[]> {
    return db.select().from(contracts)
      .where(inArray(contracts.status, ["sent", "viewed", "partially_signed"]))
      .orderBy(asc(contracts.sentAt))
      .limit(limit);
  }

  async getContractEnvelopesForLifecycle(limit: number = 200): Promise<ContractEnvelope[]> {
    return db.select().from(contractEnvelopes)
      .where(inArray(contractEnvelopes.status, ["sent", "viewed"]))
      .orderBy(asc(contractEnvelopes.sentAt))
      .limit(limit);
  }

  async getContractSignersByContract(contractId: number): Promise<ContractSigner[]> {
    return db.select().from(contractSigners).where(eq(contractSigners.contractId, contractId)).orderBy(contractSigners.signingOrder);
  }

  async getContractSignerById(id: number): Promise<ContractSigner | undefined> {
    const result = await db.select().from(contractSigners).where(eq(contractSigners.id, id)).limit(1);
    return result[0];
  }

  async getContractSignerByTokenHash(tokenHash: string): Promise<ContractSigner | undefined> {
    const result = await db.select().from(contractSigners).where(eq(contractSigners.tokenHash, tokenHash)).limit(1);
    return result[0];
  }

  async createContractSigner(input: InsertContractSigner): Promise<ContractSigner> {
    const result = await db.insert(contractSigners).values(input as any).returning();
    return result[0];
  }

  async updateContractSigner(id: number, patch: Partial<InsertContractSigner>): Promise<ContractSigner> {
    const result = await db.update(contractSigners).set({ ...patch, updatedAt: new Date() } as any).where(eq(contractSigners.id, id)).returning();
    return result[0];
  }

  async getContractEventsByContract(contractId: number): Promise<ContractEvent[]> {
    return db.select().from(contractEvents).where(eq(contractEvents.contractId, contractId)).orderBy(desc(contractEvents.createdAt));
  }

  async createContractEvent(input: InsertContractEvent): Promise<ContractEvent> {
    // Slice 3: hash-chained, append-only audit trail. An advisory xact lock
    // per contract serializes chain appends so prev_hash cannot fork.
    const contractId = Number((input as any).contractId);
    const at = new Date();
    return db.transaction(async (tx: any) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${contractId})`);
      const last = await tx.select({ eventHash: contractEvents.eventHash })
        .from(contractEvents)
        .where(and(eq(contractEvents.contractId, contractId), isNotNull(contractEvents.eventHash)))
        .orderBy(desc(contractEvents.id))
        .limit(1);
      const prevHash: string | null = last[0]?.eventHash || null;
      const eventHash = auditEventHash(prevHash, {
        scope: `contract:${contractId}`,
        eventType: String((input as any).eventType),
        actor: (input as any).actorType || null,
        at: at.toISOString(),
        payload: safeParseJson((input as any).payloadJson) ?? {},
        ip: (input as any).ip || null,
        userAgent: (input as any).userAgent || null,
      });
      const result = await tx.insert(contractEvents).values({
        ...(input as any), prevHash, eventHash, createdAt: at,
      }).returning();
      return result[0];
    });
  }

  async getContractFieldsByContract(contractId: number): Promise<ContractField[]> {
    return db.select().from(contractFields).where(eq(contractFields.contractId, contractId));
  }

  async createContractField(input: InsertContractField): Promise<ContractField> {
    const result = await db.insert(contractFields).values(input as any).returning();
    return result[0];
  }

  async updateContractField(id: number, patch: Partial<InsertContractField>): Promise<ContractField> {
    const result = await db.update(contractFields).set({ ...patch, updatedAt: new Date() } as any).where(eq(contractFields.id, id)).returning();
    return result[0];
  }

  async deleteContractField(id: number): Promise<void> {
    await db.delete(contractFields).where(eq(contractFields.id, id));
  }

  async getContractFieldById(id: number): Promise<ContractField | undefined> {
    const result = await db.select().from(contractFields).where(eq(contractFields.id, id)).limit(1);
    return result[0];
  }

  // E-sign webhooks + API keys (slice 8)
  async createEsignWebhookSubscription(input: any): Promise<any> {
    const result = await db.insert(esignWebhookSubscriptions).values(input).returning();
    return result[0];
  }
  async listEsignWebhookSubscriptions(ownerUserId: number): Promise<any[]> {
    return db.select().from(esignWebhookSubscriptions)
      .where(eq(esignWebhookSubscriptions.ownerUserId, ownerUserId))
      .orderBy(desc(esignWebhookSubscriptions.createdAt));
  }
  async getEsignWebhookSubscriptionById(id: number): Promise<any | undefined> {
    const result = await db.select().from(esignWebhookSubscriptions)
      .where(eq(esignWebhookSubscriptions.id, id)).limit(1);
    return result[0];
  }
  async updateEsignWebhookSubscription(id: number, patch: any): Promise<any> {
    const result = await db.update(esignWebhookSubscriptions)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(esignWebhookSubscriptions.id, id)).returning();
    return result[0];
  }
  async deleteEsignWebhookSubscription(id: number): Promise<void> {
    await db.delete(esignWebhookDeliveries).where(eq(esignWebhookDeliveries.subscriptionId, id));
    await db.delete(esignWebhookSubscriptions).where(eq(esignWebhookSubscriptions.id, id));
  }
  async listActiveEsignWebhookSubscriptionsForOwner(ownerUserId: number): Promise<any[]> {
    return db.select().from(esignWebhookSubscriptions).where(and(
      eq(esignWebhookSubscriptions.ownerUserId, ownerUserId),
      eq(esignWebhookSubscriptions.isActive, true),
    ));
  }
  async createEsignWebhookDelivery(input: any): Promise<any> {
    const result = await db.insert(esignWebhookDeliveries).values(input).returning();
    return result[0];
  }
  async updateEsignWebhookDelivery(id: number, patch: any): Promise<any> {
    const result = await db.update(esignWebhookDeliveries)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(esignWebhookDeliveries.id, id)).returning();
    return result[0];
  }
  async listEsignWebhookDeliveries(subscriptionId: number, limit: number = 50): Promise<any[]> {
    return db.select().from(esignWebhookDeliveries)
      .where(eq(esignWebhookDeliveries.subscriptionId, subscriptionId))
      .orderBy(desc(esignWebhookDeliveries.createdAt)).limit(limit);
  }
  async listDueEsignWebhookDeliveries(limit: number = 50): Promise<any[]> {
    return db.select().from(esignWebhookDeliveries).where(and(
      eq(esignWebhookDeliveries.status, "pending"),
      lte(esignWebhookDeliveries.nextAttemptAt, new Date()),
    )).orderBy(asc(esignWebhookDeliveries.nextAttemptAt)).limit(limit);
  }
  async createEsignApiKey(input: any): Promise<any> {
    const result = await db.insert(esignApiKeys).values(input).returning();
    return result[0];
  }
  async listEsignApiKeys(ownerUserId: number): Promise<any[]> {
    return db.select().from(esignApiKeys)
      .where(eq(esignApiKeys.ownerUserId, ownerUserId))
      .orderBy(desc(esignApiKeys.createdAt));
  }
  async getEsignApiKeyByHash(keyHash: string): Promise<any | undefined> {
    const result = await db.select().from(esignApiKeys)
      .where(eq(esignApiKeys.keyHash, keyHash)).limit(1);
    return result[0];
  }
  async updateEsignApiKey(id: number, patch: any): Promise<any> {
    const result = await db.update(esignApiKeys).set(patch)
      .where(eq(esignApiKeys.id, id)).returning();
    return result[0];
  }

  async getSyncIdempotency(userId: number, key: string): Promise<SyncIdempotency | undefined> {
    const result = await db
      .select()
      .from(syncIdempotency)
      .where(and(eq(syncIdempotency.userId, userId), eq(syncIdempotency.idempotencyKey, key)))
      .limit(1);
    return result[0];
  }

  async createSyncIdempotency(input: InsertSyncIdempotency): Promise<SyncIdempotency> {
    const result = await db.insert(syncIdempotency).values(input as any).returning();
    return result[0];
  }

  async createFieldMediaAsset(input: InsertFieldMediaAsset): Promise<FieldMediaAsset> {
    const result = await db.insert(fieldMediaAssets).values(input as any).returning();
    return result[0];
  }

  async getFieldMediaAssetsByLead(leadId: number, limit = 50): Promise<FieldMediaAsset[]> {
    return db.select().from(fieldMediaAssets).where(eq(fieldMediaAssets.leadId, leadId)).orderBy(desc(fieldMediaAssets.createdAt)).limit(limit);
  }

  async createCompSnapshot(input: InsertCompSnapshot): Promise<CompSnapshot> {
    const result = await db.insert(compSnapshots).values(input as any).returning();
    return result[0];
  }

  async getCompSnapshotsByProperty(propertyId: number, limit = 20): Promise<CompSnapshot[]> {
    return db.select().from(compSnapshots).where(eq(compSnapshots.propertyId, propertyId)).orderBy(desc(compSnapshots.requestedAt)).limit(limit);
  }

  async replaceCompSnapshotRows(opportunityId: number, rows: Omit<InsertCompSnapshotRow, "opportunityId">[]): Promise<void> {
    // Manual comps are user-entered real data — the internal pull replaces only
    // its own rows and never wipes manual entries.
    await db
      .delete(compSnapshotRows)
      .where(and(eq(compSnapshotRows.opportunityId, opportunityId), eq(compSnapshotRows.isManual, false)));
    if (!rows.length) return;
    await db.insert(compSnapshotRows).values(rows.map((r) => ({ ...r, opportunityId })) as any);
  }

  async insertCompSnapshotRow(row: Omit<InsertCompSnapshotRow, "id" | "createdAt">): Promise<CompSnapshotRow> {
    const out = await db.insert(compSnapshotRows).values(row as any).returning();
    return (out as unknown as CompSnapshotRow[])[0];
  }

  async getCompSnapshotRowsByOpportunity(opportunityId: number, limit = 200): Promise<CompSnapshotRow[]> {
    return db
      .select()
      .from(compSnapshotRows)
      .where(eq(compSnapshotRows.opportunityId, opportunityId))
      .orderBy(desc(compSnapshotRows.createdAt))
      .limit(limit);
  }

  async replaceDealBuyerMatches(propertyId: number, matches: Omit<InsertDealBuyerMatch, "propertyId">[]): Promise<void> {
    await db.delete(dealBuyerMatches).where(eq(dealBuyerMatches.propertyId, propertyId));
    if (!matches.length) return;
    await db.insert(dealBuyerMatches).values(matches.map((m) => ({ ...m, propertyId })) as any);
  }

  async getDealBuyerMatches(propertyId: number, limit = 25): Promise<DealBuyerMatch[]> {
    return db.select().from(dealBuyerMatches).where(eq(dealBuyerMatches.propertyId, propertyId)).orderBy(desc(dealBuyerMatches.score)).limit(limit);
  }

  // Document Versions
  async getDocumentVersions(documentId: number, limit?: number, offset: number = 0): Promise<DocumentVersion[]> {
    let q: any = db.select().from(documentVersions).where(eq(documentVersions.documentId, documentId));
    if (typeof limit === "number") q = q.limit(limit).offset(offset);
    return q as unknown as Promise<DocumentVersion[]>;
  }

  async createDocumentVersion(version: InsertDocumentVersion): Promise<DocumentVersion> {
    const result = await db.insert(documentVersions).values(version as any).returning();
    return result[0];
  }

  // LOIs
  async getLois(limit?: number, offset: number = 0): Promise<Loi[]> {
    let q: any = db.select().from(lois);
    if (typeof limit === "number") q = q.limit(limit).offset(offset);
    return q as unknown as Promise<Loi[]>;
  }

  async getLoiById(id: number): Promise<Loi | undefined> {
    const result = await db.select().from(lois).where(eq(lois.id, id)).limit(1);
    return result[0];
  }

  async createLoi(loi: InsertLoi): Promise<Loi> {
    const result = await db.insert(lois).values(loi as any).returning();
    return result[0];
  }

  async updateLoi(id: number, loi: Partial<InsertLoi>): Promise<Loi> {
    const result = await db.update(lois).set(loi as any).where(eq(lois.id, id)).returning();
    return result[0];
  }

  async deleteLoi(id: number): Promise<void> {
    await db.delete(lois).where(eq(lois.id, id));
  }

  // Users
  async getUsers(limit?: number, offset: number = 0): Promise<User[]> {
    // Exclude heavy inline payload columns (multi-MB base64 blobs for some
    // accounts — they made every /api/users call take 10s+). Avatars are
    // served by /api/users/:id/avatar and banner payloads by /api/users/:id/banner.
    const { profilePicture: _pp, customBannerImages: _cbi, bannerConfig: _bc, ...cols } = users as any;
    let q: any = db
      .select({
        ...cols,
        hasProfilePicture: sql<boolean>`(${users.profilePicture} IS NOT NULL)`,
        hasCustomBannerImages: sql<boolean>`(${users.customBannerImages} IS NOT NULL)`,
        hasBannerConfig: sql<boolean>`(${users.bannerConfig} IS NOT NULL)`,
      })
      .from(users);
    if (typeof limit === "number") q = q.limit(limit).offset(offset);
    return q as unknown as Promise<User[]>;
  }

  // profile_picture / custom_banner_images / banner_config can hold multi-MB
  // base64 payloads, so the general-purpose getters never select them. Payloads
  // load through getUserPrivatePayloadById (see /api/users/:id/avatar).
  async getUserById(id: number): Promise<User | undefined> {
    const { profilePicture: _pp, customBannerImages: _cbi, bannerConfig: _bc, ...cols } = users as any;
    const result = await db
      .select({
        ...cols,
        hasProfilePicture: sql<boolean>`(${users.profilePicture} IS NOT NULL)`,
        hasCustomBannerImages: sql<boolean>`(${users.customBannerImages} IS NOT NULL)`,
        hasBannerConfig: sql<boolean>`(${users.bannerConfig} IS NOT NULL)`,
      })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    return result[0] as User | undefined;
  }

  // Single-purpose getter for the heavy payload columns. Only the dedicated
  // payload endpoints (avatar/banner) should call this.
  async getUserPrivatePayloadById(id: number): Promise<{ profilePicture: string | null; customBannerImages: unknown; bannerConfig: unknown } | undefined> {
    const result = await db
      .select({ profilePicture: users.profilePicture, customBannerImages: users.customBannerImages, bannerConfig: users.bannerConfig })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    return result[0] as any;
  }

  // Kept for compatibility — identical to getUserById (both are payload-free).
  async getUserByIdWithoutProfilePicture(id: number): Promise<User | undefined> {
    return this.getUserById(id);
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const normalizedEmail = String(email || "").trim().toLowerCase();
    if (!normalizedEmail) return undefined;
    const result = await db
      .select()
      .from(users)
      .where(sql`lower(${users.email}) = ${normalizedEmail}`)
      .limit(2);
    if (result.length > 1) {
      throw new Error("Multiple users found for email");
    }
    return result[0];
  }

  async createUser(user: InsertUser): Promise<User> {
    const result = await db.insert(users).values(user as any).returning();
    return result[0];
  }

  async updateUser(id: number, user: Partial<InsertUser>): Promise<User> {
    const result = await db.update(users).set(user as any).where(eq(users.id, id)).returning();
    return result[0];
  }

  async deleteUser(id: number): Promise<void> {
    await db.delete(users).where(eq(users.id, id));
  }

  async getUserFeatureFlag(userId: number, flag: string): Promise<UserFeatureFlag | undefined> {
    const result = await db
      .select()
      .from(userFeatureFlags)
      .where(and(eq(userFeatureFlags.userId, userId), eq(userFeatureFlags.flag, flag)))
      .limit(1);
    return result[0];
  }

  async upsertUserFeatureFlag(input: InsertUserFeatureFlag): Promise<UserFeatureFlag> {
    const v: any = input as any;
    const existing = await this.getUserFeatureFlag(v.userId, v.flag);
    if (existing) {
      const result = await db
        .update(userFeatureFlags)
        .set({ enabled: v.enabled, updatedAt: new Date() } as any)
        .where(eq(userFeatureFlags.id, existing.id))
        .returning();
      return result[0];
    }
    const result = await db.insert(userFeatureFlags).values(input as any).returning();
    return result[0];
  }

  // Two Factor Auth
  async getTwoFactorAuthByUserId(userId: number): Promise<TwoFactorAuth | undefined> {
    const result = await db.select().from(twoFactorAuth).where(eq(twoFactorAuth.userId, userId)).limit(1);
    return result[0];
  }

  async createTwoFactorAuth(auth: InsertTwoFactorAuth): Promise<TwoFactorAuth> {
    const result = await db.insert(twoFactorAuth).values(auth as any).returning();
    return result[0];
  }

  async updateTwoFactorAuth(userId: number, auth: Partial<InsertTwoFactorAuth>): Promise<TwoFactorAuth> {
    const result = await db.update(twoFactorAuth).set(auth as any).where(eq(twoFactorAuth.userId, userId)).returning();
    return result[0];
  }

  async deleteTwoFactorAuth(userId: number): Promise<void> {
    await db.delete(twoFactorAuth).where(eq(twoFactorAuth.userId, userId));
  }

  // Backup Codes
  async getBackupCodesByUserId(userId: number): Promise<BackupCode[]> {
    return db.select().from(backupCodes).where(eq(backupCodes.userId, userId));
  }

  async createBackupCode(code: InsertBackupCode): Promise<BackupCode> {
    const result = await db.insert(backupCodes).values(code as any).returning();
    return result[0];
  }

  async useBackupCode(userId: number, code: string): Promise<boolean> {
    const result = await db.update(backupCodes)
      .set({ isUsed: true, usedAt: new Date() } as any)
      .where(and(
        eq(backupCodes.userId, userId),
        eq(backupCodes.code, code),
        eq(backupCodes.isUsed, false)
      ))
      .returning();
    return result.length > 0;
  }

  async deleteBackupCodes(userId: number): Promise<void> {
    await db.delete(backupCodes).where(eq(backupCodes.userId, userId));
  }

  // Teams
  async getTeams(): Promise<Team[]> {
    return db.select().from(teams);
  }

  async getTeamById(id: number): Promise<Team | undefined> {
    const result = await db.select().from(teams).where(eq(teams.id, id)).limit(1);
    return result[0];
  }

  async getTeamsByOwnerId(ownerId: number): Promise<Team[]> {
    return db.select().from(teams).where(eq(teams.ownerId, ownerId));
  }

  async getTeamsForUser(userId: number): Promise<Team[]> {
    const rows = await db
      .select({ team: teams })
      .from(teamMembers)
      .innerJoin(teams, eq(teamMembers.teamId, teams.id))
      .where(eq(teamMembers.userId, userId));
    return rows.map((r) => r.team);
  }

  async getTeamByInviteCode(inviteCode: string): Promise<Team | undefined> {
    const code = String(inviteCode || "").trim();
    if (!code) return undefined;
    const result = await db.select().from(teams).where(eq(teams.inviteCode, code)).limit(1);
    return result[0];
  }

  async createTeam(team: InsertTeam): Promise<Team> {
    const result = await db.insert(teams).values(team as any).returning();
    return result[0];
  }

  async updateTeam(id: number, team: Partial<InsertTeam>): Promise<Team> {
    const result = await db.update(teams).set(team as any).where(eq(teams.id, id)).returning();
    return result[0];
  }

  async deleteTeam(id: number): Promise<void> {
    await db.delete(teams).where(eq(teams.id, id));
  }

  // Team Members
  async getTeamMembers(teamId: number): Promise<TeamMember[]> {
    return db.select().from(teamMembers).where(eq(teamMembers.teamId, teamId));
  }

  async getTeamMembersWithUsers(teamId: number): Promise<any[]> {
    // Exclude multi-MB payload columns from the joined user rows.
    const { profilePicture: _pp, customBannerImages: _cbi, bannerConfig: _bc, ...userCols } = users as any;
    const rows = await db
      .select({
        membership: teamMembers,
        user: {
          ...userCols,
          hasProfilePicture: sql<boolean>`(${users.profilePicture} IS NOT NULL)`,
          hasCustomBannerImages: sql<boolean>`(${users.customBannerImages} IS NOT NULL)`,
          hasBannerConfig: sql<boolean>`(${users.bannerConfig} IS NOT NULL)`,
        },
      })
      .from(teamMembers)
      .innerJoin(users, eq(teamMembers.userId, users.id))
      .where(eq(teamMembers.teamId, teamId));
    return rows.map((r) => ({ ...r.membership, user: r.user }));
  }

  async getTeamMemberByTeamAndUser(teamId: number, userId: number): Promise<TeamMember | undefined> {
    const result = await db
      .select()
      .from(teamMembers)
      .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, userId)))
      .limit(1);
    return result[0];
  }

  async getTeamMemberById(id: number): Promise<TeamMember | undefined> {
    const result = await db.select().from(teamMembers).where(eq(teamMembers.id, id)).limit(1);
    return result[0];
  }

  async createTeamMember(member: InsertTeamMember): Promise<TeamMember> {
    const result = await db.insert(teamMembers).values(member as any).returning();
    return result[0];
  }

  async updateTeamMember(id: number, member: Partial<InsertTeamMember>): Promise<TeamMember> {
    const result = await db.update(teamMembers).set(member as any).where(eq(teamMembers.id, id)).returning();
    return result[0];
  }

  async deleteTeamMember(id: number): Promise<void> {
    await db.delete(teamMembers).where(eq(teamMembers.id, id));
  }

  // Team Activity Logs
  async getTeamActivityLogs(teamId: number, limit: number = 50): Promise<TeamActivityLog[]> {
    return db.select().from(teamActivityLogs).where(eq(teamActivityLogs.teamId, teamId)).limit(limit);
  }

  async createTeamActivityLog(log: InsertTeamActivityLog): Promise<TeamActivityLog> {
    const result = await db.insert(teamActivityLogs).values(log as any).returning();
    return result[0];
  }

  // Team Pulse: per-user × per-action counts since a rolling window.
  // One GROUP BY over the global activity log — the whole result set is tiny
  // (users × action-buckets), so the standup page stays a single cheap query.
  async getTeamPulseWindow(hours: number): Promise<Array<{ userId: number; action: string; count: number; lastAt: Date | string | null }>> {
    const since = new Date(Date.now() - Math.max(1, Math.min(hours, 24 * 30)) * 60 * 60 * 1000);
    const rows = await db
      .select({
        userId: globalActivityLogs.userId,
        action: globalActivityLogs.action,
        count: sql<number>`count(*)::int`,
        lastAt: sql<Date | null>`max(${globalActivityLogs.createdAt})`,
      })
      .from(globalActivityLogs)
      .where(gte(globalActivityLogs.createdAt, since))
      .groupBy(globalActivityLogs.userId, globalActivityLogs.action);
    return rows as any;
  }

  // Notification Preferences
  async getNotificationPreferencesByUserId(userId: number): Promise<NotificationPreference | undefined> {
    const result = await db.select().from(notificationPreferences).where(eq(notificationPreferences.userId, userId)).limit(1);
    return result[0];
  }

  async createNotificationPreferences(prefs: InsertNotificationPreference): Promise<NotificationPreference> {
    const result = await db.insert(notificationPreferences).values(prefs as any).returning();
    return result[0];
  }

  async updateNotificationPreferences(userId: number, prefs: Partial<InsertNotificationPreference>): Promise<NotificationPreference> {
    const result = await db.update(notificationPreferences).set(prefs as any).where(eq(notificationPreferences.userId, userId)).returning();
    return result[0];
  }

  // User Notifications (actual notification messages)
  async getUserNotifications(userId: number, limit?: number, offset: number = 0): Promise<UserNotification[]> {
    let q: any = db.select().from(userNotifications).where(eq(userNotifications.userId, userId));
    if (typeof limit === "number") q = q.limit(limit).offset(offset);
    return q as unknown as Promise<UserNotification[]>;
  }

  async getUserNotificationById(id: number): Promise<UserNotification | undefined> {
    const result = await db.select().from(userNotifications).where(eq(userNotifications.id, id)).limit(1);
    return result[0];
  }

  async createUserNotification(notification: InsertUserNotification): Promise<UserNotification> {
    const result = await db.insert(userNotifications).values(notification as any).returning();
    return result[0];
  }

  async markNotificationAsRead(id: number): Promise<UserNotification> {
    const result = await db.update(userNotifications).set({ read: true }).where(eq(userNotifications.id, id)).returning();
    return result[0];
  }

  async deleteUserNotification(id: number): Promise<void> {
    await db.delete(userNotifications).where(eq(userNotifications.id, id));
  }

  async deleteAllUserNotifications(userId: number): Promise<void> {
    await db.delete(userNotifications).where(eq(userNotifications.userId, userId));
  }

  async markAllNotificationsAsRead(userId: number): Promise<void> {
    await db.update(userNotifications).set({ read: true }).where(eq(userNotifications.userId, userId));
  }

  async getUnreadNotificationCount(userId: number): Promise<number> {
    const rows: any = await db.execute(sql`
      SELECT COUNT(*)::int AS count FROM user_notifications
      WHERE user_id = ${userId} AND read = false
    `);
    return Number((rows as any).rows?.[0]?.count ?? 0);
  }

  async createUserNotificationDedup(notification: InsertUserNotification): Promise<UserNotification | null> {
    const result = await db
      .insert(userNotifications)
      .values(notification as any)
      .onConflictDoNothing()
      .returning();
    return result[0] ?? null;
  }

  // Internal Messages
  async createInternalMessage(message: InsertInternalMessage): Promise<InternalMessage> {
    const result = await db.insert(internalMessages).values(message as any).returning();
    return result[0];
  }

  async getInternalMessages(userId: number, withUserId?: number, limit: number = 100, offset: number = 0): Promise<InternalMessage[]> {
    if (withUserId) {
      return db
        .select()
        .from(internalMessages)
        .where(
          or(
            and(eq(internalMessages.senderUserId, userId), eq(internalMessages.recipientUserId, withUserId)),
            and(eq(internalMessages.senderUserId, withUserId), eq(internalMessages.recipientUserId, userId)),
          ),
        )
        .orderBy(asc(internalMessages.id))
        .limit(limit)
        .offset(offset);
    }
    return db
      .select()
      .from(internalMessages)
      .where(or(eq(internalMessages.recipientUserId, userId), eq(internalMessages.senderUserId, userId)))
      .orderBy(desc(internalMessages.id))
      .limit(limit)
      .offset(offset);
  }

  async getInternalMessageUnreadCount(userId: number): Promise<number> {
    const rows: any = await db.execute(sql`
      SELECT COUNT(*)::int AS count FROM internal_messages
      WHERE recipient_user_id = ${userId} AND read_at IS NULL
    `);
    return Number((rows as any).rows?.[0]?.count ?? 0);
  }

  async getInternalMessageConversations(userId: number): Promise<any[]> {
    const rows: any = await db.execute(sql`
      WITH pairs AS (
        SELECT
          CASE WHEN sender_user_id = ${userId} THEN recipient_user_id ELSE sender_user_id END AS counterpart_id,
          id, body, read_at, created_at,
          CASE WHEN recipient_user_id = ${userId} AND read_at IS NULL THEN 1 ELSE 0 END AS unread_flag
        FROM internal_messages
        WHERE sender_user_id = ${userId} OR recipient_user_id = ${userId}
      ),
      ranked AS (
        SELECT counterpart_id, id, body, read_at, created_at, unread_flag,
               ROW_NUMBER() OVER (PARTITION BY counterpart_id ORDER BY id DESC) AS rn
        FROM pairs
      ),
      summary AS (
        SELECT counterpart_id, MAX(id) AS last_id,
               COUNT(*) FILTER (WHERE unread_flag = 1)::int AS unread_count
        FROM pairs GROUP BY counterpart_id
      )
      SELECT r.counterpart_id, r.body AS last_message, r.created_at AS last_at, s.unread_count
      FROM ranked r
      JOIN summary s ON s.counterpart_id = r.counterpart_id
      WHERE r.rn = 1
      ORDER BY r.created_at DESC
    `);
    return (rows as any).rows ?? [];
  }

  async markInternalMessagesRead(userId: number, withUserId?: number): Promise<void> {
    if (withUserId) {
      await db
        .update(internalMessages)
        .set({ readAt: new Date() } as any)
        .where(
          and(
            eq(internalMessages.recipientUserId, userId),
            eq(internalMessages.senderUserId, withUserId),
          ),
        );
      return;
    }
    await db
      .update(internalMessages)
      .set({ readAt: new Date() } as any)
      .where(eq(internalMessages.recipientUserId, userId));
  }

  // Calendar Events
  async createCalendarEvent(event: InsertCalendarEvent): Promise<CalendarEvent> {
    const result = await db.insert(calendarEvents).values(event as any).returning();
    return result[0];
  }

  async getCalendarEventsForUser(userId: number, from?: Date, to?: Date): Promise<CalendarEvent[]> {
    const conditions: any[] = [or(sql`${userId} = ANY(calendar_events.invitee_user_ids)`, eq(calendarEvents.createdBy, userId))];
    if (from) conditions.push(gte(calendarEvents.startsAt, from));
    if (to) conditions.push(lte(calendarEvents.startsAt, to));
    return db
      .select()
      .from(calendarEvents)
      .where(and(...conditions))
      .orderBy(asc(calendarEvents.startsAt));
  }

  async updateCalendarEvent(id: number, patch: Partial<InsertCalendarEvent>): Promise<CalendarEvent> {
    const result = await db.update(calendarEvents).set(patch as any).where(eq(calendarEvents.id, id)).returning();
    return result[0];
  }

  async deleteCalendarEvent(id: number): Promise<void> {
    await db.delete(calendarEvents).where(eq(calendarEvents.id, id));
  }

  async getCalendarEventById(id: number): Promise<CalendarEvent | undefined> {
    const rows = await db.select().from(calendarEvents).where(eq(calendarEvents.id, id)).limit(1);
    return rows[0];
  }

  // User Goals
  async getUserGoals(userId: number): Promise<UserGoal[]> {
    return db.select().from(userGoals).where(eq(userGoals.userId, userId));
  }

  async getUserGoalById(id: number): Promise<UserGoal | undefined> {
    const result = await db.select().from(userGoals).where(eq(userGoals.id, id)).limit(1);
    return result[0];
  }

  async createUserGoal(goal: InsertUserGoal): Promise<UserGoal> {
    const result = await db.insert(userGoals).values(goal as any).returning();
    return result[0];
  }

  async updateUserGoal(id: number, goal: Partial<InsertUserGoal>): Promise<UserGoal> {
    const result = await db.update(userGoals).set(goal as any).where(eq(userGoals.id, id)).returning();
    return result[0];
  }

  async deleteUserGoal(id: number): Promise<void> {
    await db.delete(userGoals).where(eq(userGoals.id, id));
  }

  // Offers
  async getOffers(limit?: number, offset: number = 0): Promise<Offer[]> {
    let q: any = db.select().from(offers);
    if (typeof limit === "number") q = q.limit(limit).offset(offset);
    return q as unknown as Promise<Offer[]>;
  }

  async getOfferById(id: number): Promise<Offer | undefined> {
    const result = await db.select().from(offers).where(eq(offers.id, id)).limit(1);
    return result[0];
  }

  async getOffersByUserId(userId: number, limit?: number, offset: number = 0): Promise<Offer[]> {
    let q: any = db.select().from(offers).where(eq(offers.userId, userId));
    if (typeof limit === "number") q = q.limit(limit).offset(offset);
    return q as unknown as Promise<Offer[]>;
  }

  async getOffersByPropertyId(propertyId: number, limit?: number, offset: number = 0): Promise<Offer[]> {
    let q: any = db.select().from(offers).where(eq(offers.propertyId, propertyId));
    if (typeof limit === "number") q = q.limit(limit).offset(offset);
    return q as unknown as Promise<Offer[]>;
  }

  async createOffer(offer: InsertOffer): Promise<Offer> {
    const result = await db.insert(offers).values(offer as any).returning();
    return result[0];
  }

  async updateOffer(id: number, offer: Partial<InsertOffer>): Promise<Offer> {
    const result = await db.update(offers).set(offer as any).where(eq(offers.id, id)).returning();
    return result[0];
  }

  async deleteOffer(id: number): Promise<void> {
    await db.delete(offers).where(eq(offers.id, id));
  }

  // Timesheet Entries
  async getTimesheetEntries(userId: number, limit?: number, offset: number = 0): Promise<TimesheetEntry[]> {
    let q: any = db.select().from(timesheetEntries).where(eq(timesheetEntries.userId, userId));
    if (typeof limit === "number") q = q.limit(limit).offset(offset);
    return q as unknown as Promise<TimesheetEntry[]>;
  }

  async getTimesheetEntriesFiltered(input: { userId?: number; from?: string; to?: string; limit?: number; offset?: number }): Promise<TimesheetEntry[]> {
    const conditions: any[] = [];
    if (typeof input.userId === "number") conditions.push(eq(timesheetEntries.userId, input.userId));
    if (input.from) conditions.push(gte(timesheetEntries.date, input.from));
    if (input.to) conditions.push(lte(timesheetEntries.date, input.to));

    let q: any = db.select().from(timesheetEntries);
    if (conditions.length > 0) q = q.where(and(...conditions));
    q = q.orderBy(desc(timesheetEntries.date), desc(timesheetEntries.id));
    if (typeof input.limit === "number") q = q.limit(input.limit).offset(input.offset || 0);
    return q as unknown as Promise<TimesheetEntry[]>;
  }

  async getTimesheetEntryById(id: number): Promise<TimesheetEntry | undefined> {
    const result = await db.select().from(timesheetEntries).where(eq(timesheetEntries.id, id)).limit(1);
    return result[0];
  }

  async createTimesheetEntry(entry: InsertTimesheetEntry): Promise<TimesheetEntry> {
    const result = await db.insert(timesheetEntries).values(entry as any).returning();
    return result[0];
  }

  async updateTimesheetEntry(id: number, entry: Partial<InsertTimesheetEntry>): Promise<TimesheetEntry> {
    const result = await db.update(timesheetEntries).set(entry as any).where(eq(timesheetEntries.id, id)).returning();
    return result[0];
  }

  async deleteTimesheetEntry(id: number): Promise<void> {
    await db.delete(timesheetEntries).where(eq(timesheetEntries.id, id));
  }

  async getOpenTimeClockSession(userId: number): Promise<TimeClockSession | undefined> {
    const result = await db
      .select()
      .from(timeClockSessions)
      .where(and(eq(timeClockSessions.userId, userId), isNull(timeClockSessions.clockOutAt)))
      .limit(1);
    return result[0];
  }

  async createTimeClockSession(input: InsertTimeClockSession): Promise<TimeClockSession> {
    const result = await db.insert(timeClockSessions).values(input as any).returning();
    return result[0];
  }

  async updateOpenTimeClockSession(userId: number, partial: Partial<InsertTimeClockSession>): Promise<TimeClockSession | undefined> {
    const open = await this.getOpenTimeClockSession(userId);
    if (!open) return undefined;
    const result = await db
      .update(timeClockSessions)
      .set({ ...partial, updatedAt: new Date() } as any)
      .where(eq(timeClockSessions.id, open.id))
      .returning();
    return result[0];
  }

  async closeOpenTimeClockSessionAndCreateEntry(
    userId: number,
    input: { clockOutAt: Date; tzOffsetMinutes: number }
  ): Promise<{ session: TimeClockSession; entry: TimesheetEntry } | undefined> {
    const open = await this.getOpenTimeClockSession(userId);
    if (!open) return undefined;

    const msRaw = input.clockOutAt.getTime() - new Date(open.clockInAt as any).getTime();
    const hoursRaw = msRaw > 0 ? msRaw / 3_600_000 : 0;
    const flags: string[] = [];
    let status: string = "draft";
    let payableHours: number | null = null;
    let autoClosed = false;
    let autoClosedReason: string | null = null;

    if (hoursRaw > MAX_TIME_ENTRY_HOURS) {
      flags.push("duration_over_max");
      status = "disputed";
      payableHours = 0;
      autoClosed = true;
      autoClosedReason = "duration_over_max";
    } else if (msRaw > 0 && msRaw < MIN_TIME_ENTRY_MINUTES * 60_000) {
      flags.push("too_short");
      status = "disputed";
      payableHours = 0;
    }

    const closedRows = await db
      .update(timeClockSessions)
      .set({ clockOutAt: input.clockOutAt, updatedAt: new Date(), autoClosed, autoClosedReason } as any)
      .where(eq(timeClockSessions.id, open.id))
      .returning();
    const session = closedRows[0];
    if (!session?.clockOutAt) return undefined;

    const toLocalIso = (d: Date, tzOffsetMinutes: number) => {
      const localMs = d.getTime() - tzOffsetMinutes * 60_000;
      return new Date(localMs).toISOString();
    };

    const startIso = toLocalIso(new Date(session.clockInAt as any), session.tzOffsetMinutes);
    const endIso = toLocalIso(new Date(session.clockOutAt as any), session.tzOffsetMinutes);

    const date = startIso.slice(0, 10);
    const startTime = startIso.slice(11, 16);
    const endTime = endIso.slice(11, 16);

    const ms = new Date(session.clockOutAt as any).getTime() - new Date(session.clockInAt as any).getTime();
    const hours = Math.max(0, ms / 3_600_000);

    const entry = await this.createTimesheetEntry({
      userId: session.userId,
      date,
      employee: session.employee,
      task: session.task,
      startTime,
      endTime,
      hours: hours.toFixed(2) as any,
      status: status as any,
      payableHours: payableHours === null ? null : (Number(payableHours.toFixed(2)) as any),
      anomalyFlags: flags.length ? (flags as any) : null,
    } as any);

    return { session, entry };
  }

  async getWorkCategories(input?: { includeInactive?: boolean }): Promise<WorkCategory[]> {
    const includeInactive = !!input?.includeInactive;
    let q: any = db.select().from(workCategories);
    if (!includeInactive) q = q.where(eq(workCategories.isActive, true));
    q = q.orderBy(asc(workCategories.name));
    return q as unknown as Promise<WorkCategory[]>;
  }

  async createWorkCategory(input: InsertWorkCategory): Promise<WorkCategory> {
    const now = new Date();
    const result = await db.insert(workCategories).values({ ...(input as any), updatedAt: now } as any).returning();
    return result[0];
  }

  async updateWorkCategory(id: number, patch: Partial<InsertWorkCategory>): Promise<WorkCategory> {
    const result = await db.update(workCategories).set({ ...(patch as any), updatedAt: new Date() } as any).where(eq(workCategories.id, id)).returning();
    return result[0];
  }

  async listWorkerProfiles(): Promise<WorkerProfile[]> {
    return db.select().from(workerProfiles).orderBy(asc(workerProfiles.userId)) as unknown as Promise<WorkerProfile[]>;
  }

  async upsertWorkerProfile(userId: number, patch: Partial<InsertWorkerProfile>): Promise<WorkerProfile> {
    const now = new Date();
    const v: any = patch as any;
    const result = await db
      .insert(workerProfiles)
      .values({ userId, ...(patch as any), updatedAt: now } as any)
      .onConflictDoUpdate({
        target: [workerProfiles.userId] as any,
        set: { ...(v as any), updatedAt: now } as any,
      })
      .returning();
    return result[0];
  }

  async getCategoryRateOverridesByUser(userId: number): Promise<CategoryRateOverride[]> {
    return db
      .select()
      .from(categoryRateOverrides)
      .where(eq(categoryRateOverrides.userId, userId))
      .orderBy(asc(categoryRateOverrides.categoryId)) as unknown as Promise<CategoryRateOverride[]>;
  }

  async upsertCategoryRateOverride(userId: number, categoryId: number, patch: Partial<InsertCategoryRateOverride>): Promise<CategoryRateOverride> {
    const now = new Date();
    const v: any = patch as any;
    const result = await db
      .insert(categoryRateOverrides)
      .values({ userId, categoryId, ...(patch as any), updatedAt: now } as any)
      .onConflictDoUpdate({
        target: [categoryRateOverrides.userId, categoryRateOverrides.categoryId] as any,
        set: { ...(v as any), updatedAt: now } as any,
      })
      .returning();
    return result[0];
  }

  async deleteCategoryRateOverride(userId: number, categoryId: number): Promise<void> {
    await db.delete(categoryRateOverrides).where(and(eq(categoryRateOverrides.userId, userId), eq(categoryRateOverrides.categoryId, categoryId)));
  }

  async upsertPayPeriod(input: InsertPayPeriod): Promise<PayPeriod> {
    const now = new Date();
    const v: any = input as any;
    const result = await db
      .insert(payPeriods)
      .values({ ...(input as any), updatedAt: now } as any)
      .onConflictDoUpdate({
        target: [payPeriods.startDate, payPeriods.endDate] as any,
        set: { status: v.status as any, createdByUserId: v.createdByUserId as any, updatedAt: now } as any,
      })
      .returning();
    return result[0];
  }

  async createApprovalEvent(input: InsertApprovalEvent): Promise<ApprovalEvent> {
    const result = await db.insert(approvalEvents).values(input as any).returning();
    return result[0];
  }

  async upsertCommissionEvent(input: InsertCommissionEvent): Promise<CommissionEvent> {
    const now = new Date();
    const v: any = input as any;
    const result = await db
      .insert(commissionEvents)
      .values({ ...(input as any), updatedAt: now } as any)
      .onConflictDoUpdate({
        target: [commissionEvents.sourceType, commissionEvents.sourceId, commissionEvents.milestone] as any,
        set: { eventDate: v.eventDate as any, grossAmount: v.grossAmount as any, currency: v.currency as any, metadata: v.metadata as any, updatedAt: now } as any,
      })
      .returning();
    return result[0];
  }

  async listCommissionEvents(input: { from?: Date; to?: Date; sourceType?: string; sourceId?: number; limit?: number; offset?: number }): Promise<CommissionEvent[]> {
    const whereParts: any[] = [];
    if (input.sourceType) whereParts.push(eq(commissionEvents.sourceType, input.sourceType));
    if (typeof input.sourceId === "number") whereParts.push(eq(commissionEvents.sourceId, input.sourceId));
    if (input.from) whereParts.push(gte(commissionEvents.eventDate as any, input.from as any));
    if (input.to) whereParts.push(lte(commissionEvents.eventDate as any, input.to as any));
    let q: any = db.select().from(commissionEvents);
    if (whereParts.length) q = q.where(and(...whereParts));
    q = q.orderBy(desc(commissionEvents.eventDate), desc(commissionEvents.id));
    if (typeof input.limit === "number") q = q.limit(input.limit).offset(input.offset || 0);
    return q as unknown as Promise<CommissionEvent[]>;
  }

  async listDealParticipants(input: { sourceType: string; sourceId: number }): Promise<DealParticipant[]> {
    return db
      .select()
      .from(dealParticipants)
      .where(and(eq(dealParticipants.sourceType, input.sourceType), eq(dealParticipants.sourceId, input.sourceId)))
      .orderBy(asc(dealParticipants.id)) as unknown as Promise<DealParticipant[]>;
  }

  async upsertDealParticipant(input: InsertDealParticipant): Promise<DealParticipant> {
    const now = new Date();
    const v: any = input as any;
    const result = await db
      .insert(dealParticipants)
      .values({ ...(input as any), updatedAt: now } as any)
      .onConflictDoUpdate({
        target: [dealParticipants.sourceType, dealParticipants.sourceId, dealParticipants.userId, dealParticipants.role] as any,
        set: { splitPct: v.splitPct as any, updatedAt: now } as any,
      })
      .returning();
    return result[0];
  }

  async deleteDealParticipant(id: number): Promise<void> {
    await db.delete(dealParticipants).where(eq(dealParticipants.id, id));
  }

  async listCommissionLedgerEntries(input: { userId?: number; status?: string; eventId?: number; limit?: number; offset?: number }): Promise<CommissionLedgerEntry[]> {
    const whereParts: any[] = [];
    if (typeof input.userId === "number") whereParts.push(eq(commissionLedgerEntries.userId, input.userId));
    if (typeof input.eventId === "number") whereParts.push(eq(commissionLedgerEntries.eventId, input.eventId));
    if (input.status) whereParts.push(eq(commissionLedgerEntries.status, input.status));
    let q: any = db.select().from(commissionLedgerEntries);
    if (whereParts.length) q = q.where(and(...whereParts));
    q = q.orderBy(desc(commissionLedgerEntries.updatedAt), desc(commissionLedgerEntries.id));
    if (typeof input.limit === "number") q = q.limit(input.limit).offset(input.offset || 0);
    return q as unknown as Promise<CommissionLedgerEntry[]>;
  }

  async upsertCommissionLedgerEntry(input: InsertCommissionLedgerEntry): Promise<CommissionLedgerEntry> {
    const now = new Date();
    const v: any = input as any;
    const result = await db
      .insert(commissionLedgerEntries)
      .values({ ...(input as any), updatedAt: now } as any)
      .onConflictDoUpdate({
        target: [commissionLedgerEntries.eventId, commissionLedgerEntries.userId] as any,
        set: { amount: v.amount as any, status: v.status as any, ruleSnapshot: v.ruleSnapshot as any, updatedAt: now } as any,
      })
      .returning();
    return result[0];
  }

  async updateCommissionLedgerEntry(id: number, patch: Partial<InsertCommissionLedgerEntry>): Promise<CommissionLedgerEntry> {
    const result = await db
      .update(commissionLedgerEntries)
      .set({ ...(patch as any), updatedAt: new Date() } as any)
      .where(eq(commissionLedgerEntries.id, id))
      .returning();
    return result[0];
  }

  async getCommissionLedgerEntryById(id: number): Promise<CommissionLedgerEntry | undefined> {
    const result = await db.select().from(commissionLedgerEntries).where(eq(commissionLedgerEntries.id, id)).limit(1);
    return result[0];
  }

  async createPayment(input: InsertPayment): Promise<Payment> {
    const result = await db.insert(payments).values(input as any).returning();
    return result[0];
  }

  async listPayments(input: { opportunityId?: number; universalOpportunityId?: number; leadId?: number; contractId?: number; contractDocumentId?: number; dealAssignmentId?: number; programSlug?: string; limit?: number; offset?: number }): Promise<Payment[]> {
    const whereParts: any[] = [];
    if (typeof input.opportunityId === "number") whereParts.push(eq(payments.opportunityId, input.opportunityId));
    if (typeof input.universalOpportunityId === "number") whereParts.push(eq(payments.universalOpportunityId, input.universalOpportunityId));
    if (typeof input.leadId === "number") whereParts.push(eq(payments.leadId, input.leadId));
    if (typeof input.contractId === "number") whereParts.push(eq(payments.contractId, input.contractId));
    if (typeof input.contractDocumentId === "number") whereParts.push(eq(payments.contractDocumentId, input.contractDocumentId));
    if (typeof input.dealAssignmentId === "number") whereParts.push(eq(payments.dealAssignmentId, input.dealAssignmentId));
    if (input.programSlug) whereParts.push(eq(payments.programSlug, input.programSlug));
    let q: any = db.select().from(payments);
    if (whereParts.length) q = q.where(and(...whereParts));
    q = q.orderBy(desc(payments.paidAt), desc(payments.id));
    if (typeof input.limit === "number") q = q.limit(input.limit).offset(input.offset || 0);
    return q as unknown as Promise<Payment[]>;
  }

  async listUserProgramMemberships(userId: number): Promise<string[]> {
    try {
      const res: any = await db.execute(sql`SELECT program_slug FROM program_members WHERE user_id = ${userId}`);
      return (res?.rows || []).map((r: any) => String(r.program_slug)).filter(Boolean);
    } catch { return []; }
  }

  async programHasMembers(slug: string): Promise<boolean> {
    try {
      const res: any = await db.execute(sql`SELECT 1 FROM program_members WHERE program_slug = ${slug} LIMIT 1`);
      return (res?.rows || []).length > 0;
    } catch { return false; }
  }

  async getPayrollSummary(input: { from: string; to: string; userId?: number }): Promise<any> {
    const conditions: any[] = [gte(timesheetEntries.date, input.from), lte(timesheetEntries.date, input.to)];
    if (typeof input.userId === "number") conditions.push(eq(timesheetEntries.userId, input.userId));
    const entries: any[] = await db.select().from(timesheetEntries).where(and(...conditions));
    const profiles: any[] = await db.select().from(workerProfiles);
    const overrides: any[] = await db.select().from(categoryRateOverrides);
    const categories: any[] = await db.select().from(workCategories);

    const profileByUserId = new Map<number, any>();
    for (const p of profiles) profileByUserId.set(p.userId, p);

    const overrideByUserCategory = new Map<string, any>();
    for (const o of overrides) overrideByUserCategory.set(`${o.userId}:${o.categoryId}`, o);

    const categoryById = new Map<number, any>();
    for (const c of categories) categoryById.set(c.id, c);

    const agg = new Map<number, any>();
    for (const e of entries) {
      const uid = Number(e.userId);
      if (!agg.has(uid)) {
        agg.set(uid, {
          userId: uid,
          trackedHours: 0,
          payableHours: 0,
          approvedPayableHours: 0,
          hourlyAmount: 0,
          hourlyApprovedAmount: 0,
          disputedHours: 0,
          pendingHours: 0,
        });
      }
      const row = agg.get(uid);
      const tracked = Number.parseFloat(String(e.hours || 0));
      const payable = e.payableHours === null || typeof e.payableHours === "undefined" ? tracked : Number.parseFloat(String(e.payableHours || 0));
      const status = String(e.status || "draft");
      row.trackedHours += tracked;
      row.payableHours += payable;
      if (status === "approved" || status === "paid") row.approvedPayableHours += payable;
      if (status === "disputed") row.disputedHours += payable;
      if (status === "submitted" || status === "draft") row.pendingHours += payable;

      const profile = profileByUserId.get(uid);
      const payType = String(profile?.payType || "hourly");
      const baseRate = profile?.defaultHourlyRate !== null && typeof profile?.defaultHourlyRate !== "undefined"
        ? Number.parseFloat(String(profile.defaultHourlyRate))
        : null;
      const categoryId = e.categoryId ? Number(e.categoryId) : null;
      const override = categoryId ? overrideByUserCategory.get(`${uid}:${categoryId}`) : null;
      const category = categoryId ? categoryById.get(categoryId) : null;
      const categoryRate = override?.hourlyRate !== null && typeof override?.hourlyRate !== "undefined"
        ? Number.parseFloat(String(override.hourlyRate))
        : category?.defaultHourlyRate !== null && typeof category?.defaultHourlyRate !== "undefined"
          ? Number.parseFloat(String(category.defaultHourlyRate))
          : null;
      const rate = categoryRate !== null && typeof categoryRate !== "undefined" ? categoryRate : baseRate;
      const payoutRate = payType === "salary_shadow" || payType === "commission" ? 0 : (rate || 0);
      const amt = payable * payoutRate;
      row.hourlyAmount += amt;
      if (status === "approved" || status === "paid") row.hourlyApprovedAmount += amt;
    }

    return {
      from: input.from,
      to: input.to,
      rows: Array.from(agg.values()).sort((a, b) => a.userId - b.userId),
    };
  }

  // Global Activity Logs
  async getGlobalActivityLogs(limit: number = 50, offset: number = 0): Promise<GlobalActivityLog[]> {
    // Two bounded queries instead of a join: the joined plan timed out on the
    // cloud database. Actors are fetched by primary key and stitched in JS.
    const rows = (await db.select().from(globalActivityLogs).orderBy(desc(globalActivityLogs.createdAt)).offset(offset).limit(limit)) as any[];
    const actorIds = [...new Set(rows.map((r) => Number(r.userId)).filter((n) => Number.isFinite(n) && n > 0))];
    if (!actorIds.length) {
      return rows.map((r) => ({ ...r, action: normalizeGlobalActivityAction(r.action), user: null }));
    }
    const actors = (await db
      .select({
        id: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
        profilePicture: users.profilePicture,
      })
      .from(users)
      .where(inArray(users.id, actorIds))) as any[];
    const actorById = new Map(actors.map((a) => [Number(a.id), a]));
    return rows.map((r) => ({
      ...r,
      action: normalizeGlobalActivityAction(r.action),
      user: actorById.get(Number(r.userId)) ?? null,
    })) as any;
  }

  async createGlobalActivity(log: InsertGlobalActivityLog): Promise<GlobalActivityLog> {
    const normalized = { ...(log as any), action: normalizeGlobalActivityAction((log as any).action) };
    const result = await db.insert(globalActivityLogs).values(normalized).returning();
    return result[0];
  }

  async getPlaygroundPropertySessionById(id: number): Promise<PlaygroundPropertySession | undefined> {
    const result = await db.select().from(playgroundPropertySessions).where(eq(playgroundPropertySessions.id, id)).limit(1);
    return result[0];
  }

  async getPlaygroundPropertySessionByAddressKey(userId: number, addressKey: string): Promise<PlaygroundPropertySession | undefined> {
    const result = await db
      .select()
      .from(playgroundPropertySessions)
      .where(and(eq(playgroundPropertySessions.createdBy, userId), eq(playgroundPropertySessions.addressKey, addressKey)))
      .limit(1);
    return result[0];
  }

  async createPlaygroundPropertySession(input: InsertPlaygroundPropertySession): Promise<PlaygroundPropertySession> {
    const result = await db.insert(playgroundPropertySessions).values(input as any).returning();
    return result[0];
  }

  async updatePlaygroundPropertySession(id: number, patch: Partial<InsertPlaygroundPropertySession>): Promise<PlaygroundPropertySession> {
    const result = await db
      .update(playgroundPropertySessions)
      .set({ ...patch, updatedAt: new Date() } as any)
      .where(eq(playgroundPropertySessions.id, id))
      .returning();
    return result[0];
  }

  async deletePlaygroundPropertySession(id: number): Promise<void> {
    await db.delete(playgroundPropertySessions).where(eq(playgroundPropertySessions.id, id));
  }

  async listRecentPlaygroundPropertySessions(userId: number, limit: number = 20): Promise<PlaygroundPropertySession[]> {
    return db
      .select()
      .from(playgroundPropertySessions)
      .where(eq(playgroundPropertySessions.createdBy, userId))
      .orderBy(desc(playgroundPropertySessions.lastOpenedAt))
      .limit(limit);
  }

  async getPipelineConfig(userId: number, entityType: string): Promise<PipelineConfig | undefined> {
    const result = await db.select().from(pipelineConfigs).where(and(eq(pipelineConfigs.userId, userId), eq(pipelineConfigs.entityType, entityType))).limit(1);
    return result[0];
  }

  async upsertPipelineConfig(userId: number, entityType: string, columns: string): Promise<PipelineConfig> {
    const existing = await this.getPipelineConfig(userId, entityType);
    if (existing) {
      const result = await db.update(pipelineConfigs).set({ columns, updatedAt: new Date() } as any).where(eq(pipelineConfigs.id, existing.id)).returning();
      return result[0];
    }
    const result = await db.insert(pipelineConfigs).values({ userId, entityType, columns } as InsertPipelineConfig as any).returning();
    return result[0];
  }

  async getUnderwritingTemplates(userId: number): Promise<UnderwritingTemplate[]> {
    return db.select().from(underwritingTemplates).where(eq(underwritingTemplates.userId, userId)).orderBy(desc(underwritingTemplates.updatedAt));
  }

  async getUnderwritingTemplateById(id: number): Promise<UnderwritingTemplate | undefined> {
    const result = await db.select().from(underwritingTemplates).where(eq(underwritingTemplates.id, id)).limit(1);
    return result[0];
  }

  async createUnderwritingTemplate(template: InsertUnderwritingTemplate): Promise<UnderwritingTemplate> {
    const result = await db.insert(underwritingTemplates).values(template as any).returning();
    return result[0];
  }

  async updateUnderwritingTemplate(id: number, patch: Partial<InsertUnderwritingTemplate>): Promise<UnderwritingTemplate> {
    const result = await db
      .update(underwritingTemplates)
      .set({ ...patch, updatedAt: new Date() } as any)
      .where(eq(underwritingTemplates.id, id))
      .returning();
    return result[0];
  }

  async deleteUnderwritingTemplate(id: number): Promise<void> {
    await db.delete(underwritingTemplates).where(eq(underwritingTemplates.id, id));
  }

  // Buyers
  async getBuyers(limit?: number, offset: number = 0): Promise<Buyer[]> {
    // Newest first so freshly added buyers are immediately visible in the CRM list.
    let q: any = db.select().from(buyersProd).orderBy(desc(buyers.id));
    // No limit passed = no cap. Callers that page must pass an explicit limit.
    if (typeof limit === "number") q = q.limit(limit).offset(offset);
    return fillParkedRows("buyers", await q) as unknown as Buyer[]; // PARKED-COLUMNS-HOTFIX
  }

  async getBuyerById(id: number): Promise<Buyer | undefined> {
    const result = await db.select().from(buyersProd).where(eq(buyers.id, id)).limit(1);
    return result[0] ? fillParkedFields("buyers", result[0]) : result[0]; // PARKED-COLUMNS-HOTFIX
  }

  async createBuyer(buyer: InsertBuyer): Promise<Buyer> {
    // Dedupe: stamp the canonical v2 identity key (ours; the import
    // pipeline's computeBuyerDedupeKey delegates to the same function, so
    // manual creates, imports, and inquiry conversion key identically)
    // and treat a key conflict as "already exists" — return the existing
    // row instead of inserting a duplicate buyer (theirs, migration 0109).
    // No identity at all -> NULL key, never a shared empty-identity key.
    const hasIdentity = [(buyer as any).name, (buyer as any).company, (buyer as any).email, (buyer as any).phone]
      .some((v) => String(v ?? "").trim() !== "");
    const key = hasIdentity ? buyerIdentityKey(buyer as any) : null;
    const values = stripParkedFields("buyers", { ...(buyer as any), dedupeKey: key }); // PARKED-COLUMNS-HOTFIX
    const inserted = await db
      .insert(buyersProd)
      .values(values)
      .onConflictDoNothing({
        target: [buyers.dedupeKey],
        where: isNotNull(buyers.dedupeKey),
      })
      .returning();
    if (inserted[0]) return fillParkedFields("buyers", inserted[0]); // PARKED-COLUMNS-HOTFIX
    // Conflict: someone already holds this key — return the existing buyer.
    const [existing] = await db
      .select().from(buyersProd)
      .where(eq(buyers.dedupeKey, key as string))
      .limit(1);
    if (existing) return fillParkedFields("buyers", existing); // PARKED-COLUMNS-HOTFIX
    // Extremely rare race (key cleared between insert and select): fall back
    // to a plain insert so the hard create invariant in the route still holds.
    const retry = await db.insert(buyersProd).values(values).returning();
    return retry[0] ? fillParkedFields("buyers", retry[0]) : retry[0]; // PARKED-COLUMNS-HOTFIX
  }

  async updateBuyer(id: number, buyer: Partial<InsertBuyer>): Promise<Buyer> {
    const result = await db.update(buyersProd).set(stripParkedFields("buyers", buyer as any)).where(eq(buyers.id, id)).returning(); // PARKED-COLUMNS-HOTFIX
    return result[0] ? fillParkedFields("buyers", result[0]) : result[0]; // PARKED-COLUMNS-HOTFIX
  }

  async deleteBuyer(id: number): Promise<void> {
    await db.delete(buyers).where(eq(buyers.id, id));
  }

  // Buyer Communications
  async getBuyerCommunications(buyerId: number, limit?: number, offset: number = 0): Promise<BuyerCommunication[]> {
    let q: any = db.select().from(buyerCommunications).where(eq(buyerCommunications.buyerId, buyerId)).orderBy(desc(buyerCommunications.createdAt));
    if (typeof limit === "number") q = q.limit(limit).offset(offset);
    return q as unknown as Promise<BuyerCommunication[]>;
  }

  async createBuyerCommunication(comm: InsertBuyerCommunication): Promise<BuyerCommunication> {
    const result = await db.insert(buyerCommunications).values(comm as any).returning();
    return result[0];
  }

  async deleteBuyerCommunication(id: number): Promise<void> {
    await db.delete(buyerCommunications).where(eq(buyerCommunications.id, id));
  }

  // Deal Assignments
  async getDealAssignments(limit?: number, offset: number = 0): Promise<DealAssignment[]> {
    let q: any = db.select().from(dealAssignments);
    if (typeof limit === "number") q = q.limit(limit).offset(offset);
    return q as unknown as Promise<DealAssignment[]>;
  }

  async getDealAssignmentById(id: number): Promise<DealAssignment | undefined> {
    const result = await db.select().from(dealAssignments).where(eq(dealAssignments.id, id)).limit(1);
    return result[0];
  }

  async getDealAssignmentsByPropertyId(propertyId: number, limit?: number, offset: number = 0): Promise<DealAssignment[]> {
    let q: any = db.select().from(dealAssignments).where(eq(dealAssignments.propertyId, propertyId));
    if (typeof limit === "number") q = q.limit(limit).offset(offset);
    return q as unknown as Promise<DealAssignment[]>;
  }

  async getDealAssignmentsByBuyerId(buyerId: number, limit?: number, offset: number = 0): Promise<DealAssignment[]> {
    let q: any = db.select().from(dealAssignments).where(eq(dealAssignments.buyerId, buyerId));
    if (typeof limit === "number") q = q.limit(limit).offset(offset);
    return q as unknown as Promise<DealAssignment[]>;
  }

  async getDealAssignmentsByStatus(status: string, limit?: number, offset: number = 0): Promise<DealAssignment[]> {
    let q: any = db.select().from(dealAssignments).where(eq(dealAssignments.status, status));
    if (typeof limit === "number") q = q.limit(limit).offset(offset);
    return q as unknown as Promise<DealAssignment[]>;
  }

  async createDealAssignment(assignment: InsertDealAssignment): Promise<DealAssignment> {
    const result = await db.insert(dealAssignments).values(assignment as any).returning();
    return result[0];
  }

  async updateDealAssignment(id: number, assignment: Partial<InsertDealAssignment>): Promise<DealAssignment> {
    const result = await db.update(dealAssignments).set(assignment as any).where(eq(dealAssignments.id, id)).returning();
    return result[0];
  }

  async deleteDealAssignment(id: number): Promise<void> {
    await db.delete(dealAssignments).where(eq(dealAssignments.id, id));
  }

  // Call Logs
  async getCallLogs(limit?: number, offset: number = 0, status?: string, contactId?: number, userId?: number): Promise<CallLog[]> {
    let q: any = db.select().from(callLogs);
    if (status) q = q.where(eq(callLogs.status, status));
    if (contactId) q = q.where(eq(callLogs.contactId, contactId));
    if (typeof userId === "number") {
      q = q.where(or(eq(callLogs.userId, userId), eq(callLogs.userId, 0)));
    }
    if (typeof limit === "number") q = q.limit(limit).offset(offset);
    return q as unknown as Promise<CallLog[]>;
  }

  async getActiveOutboundCallForUser(userId: number, windowMs: number = 15 * 60 * 1000, graceMs: number = 3 * 60 * 1000): Promise<CallLog | undefined> {
    const since = new Date(Date.now() - windowMs);
    // Calls that started before (now - grace) and never progressed past
    // 'dialing' are stale (webhook lost, provider rejected pre-bridge, browser
    // crashed) — exclude them so one bad attempt can't wedge the dialer.
    const staleBefore = new Date(Date.now() - graceMs);
    const rows: any = await db.execute(sql`
      SELECT * FROM call_logs
      WHERE user_id = ${userId}
        AND direction = 'outbound'
        AND status IN ('dialing','ringing','answered')
        AND ended_at IS NULL
        AND started_at >= ${since}
        AND NOT (status = 'dialing' AND started_at < ${staleBefore})
      ORDER BY id DESC
      LIMIT 1
    `);
    const row = (rows as any).rows?.[0];
    return row ? (row as unknown as CallLog) : undefined;
  }

  async createCallLog(log: InsertCallLog): Promise<CallLog> {
    const result = await db.insert(callLogs).values(log as any).returning();
    return result[0];
  }

  async getAdminCallLogs(opts: any = {}): Promise<any[]> {
    const conds: any[] = [];
    if (opts.userId) conds.push(sql`cl.user_id = ${opts.userId}`);
    if (opts.status) conds.push(sql`cl.status = ${opts.status}`);
    if (opts.disposition) conds.push(sql`cl.disposition = ${opts.disposition}`);
    if (opts.fromDate) conds.push(sql`cl.started_at >= ${opts.fromDate}`);
    if (opts.toDate) conds.push(sql`cl.started_at <= ${opts.toDate}`);
    const where = conds.length ? sql`WHERE ${sql.join(conds, sql` AND `)}` : sql``;
    const limit = Math.min(Number(opts.limit) || 100, 500);
    const offset = Number(opts.offset) || 0;
    const result: any = await db.execute(sql`
      SELECT cl.*, u.first_name AS user_first_name, u.last_name AS user_last_name, u.email AS user_email
      FROM call_logs cl
      LEFT JOIN users u ON u.id = cl.user_id
      ${where}
      ORDER BY cl.started_at DESC
      LIMIT ${limit} OFFSET ${offset}
    `);
    return ((result as any).rows || []) as any[];
  }

  async listCallSessions(opts: any = {}): Promise<any[]> {
    const conds: any[] = [];
    if (opts.userId) conds.push(sql`(s.initiating_user_id = ${opts.userId} OR s.assigned_agent_user_id = ${opts.userId})`);
    if (opts.mode) conds.push(sql`s.mode = ${opts.mode}`);
    if (opts.status) conds.push(sql`s.status = ${opts.status}`);
    if (opts.disposition) conds.push(sql`s.final_disposition = ${opts.disposition}`);
    if (opts.fromDate) conds.push(sql`s.created_at >= ${opts.fromDate}`);
    if (opts.toDate) conds.push(sql`s.created_at <= ${opts.toDate}`);
    const where = conds.length ? sql`WHERE ${sql.join(conds, sql` AND `)}` : sql``;
    const limit = Math.min(Number(opts.limit) || 100, 500);
    const offset = Number(opts.offset) || 0;
    const result: any = await db.execute(sql`
      SELECT s.*, u.first_name AS agent_first_name, u.last_name AS agent_last_name, u.email AS agent_email,
             l.owner_name AS lead_name, l.owner_phone AS lead_phone
      FROM crm_call_sessions s
      LEFT JOIN users u ON u.id = COALESCE(s.assigned_agent_user_id, s.initiating_user_id)
      LEFT JOIN leads l ON l.id = s.lead_id
      ${where}
      ORDER BY s.created_at DESC
      LIMIT ${limit} OFFSET ${offset}
    `);
    return ((result as any).rows || []) as any[];
  }
  // Call sessions for one buyer (dialed + manual quick-log rows), newest first.
  async listCallSessionsByBuyer(buyerId: number, limit: number = 50): Promise<any[]> {
    const cap = Math.max(1, Math.min(200, Number(limit) || 50));
    const result: any = await db.execute(sql`
      SELECT s.*, u.first_name AS agent_first_name, u.last_name AS agent_last_name, u.email AS agent_email
      FROM crm_call_sessions s
      LEFT JOIN users u ON u.id = COALESCE(s.assigned_agent_user_id, s.initiating_user_id)
      WHERE s.buyer_id = ${buyerId}
      ORDER BY COALESCE(s.occurred_at, s.created_at) DESC
      LIMIT ${cap}
    `);
    return ((result as any).rows || []) as any[];
  }
  async updateCallLog(id: number, patch: Partial<InsertCallLog & { status?: string; endedAt?: Date; durationMs?: number; errorCode?: string; errorMessage?: string }>): Promise<CallLog> {
    const result = await db.update(callLogs).set(patch as any).where(eq(callLogs.id, id)).returning();
    return result[0];
  }

  async getCallLogByCallControlId(callControlId: string): Promise<CallLog | undefined> {
    if (!callControlId) return undefined;
    const result = await db.select().from(callLogs).where(eq(callLogs.callControlId, callControlId)).limit(1);
    return result[0];
  }

  async getAppSetting(key: string): Promise<string | null> {
    const result = await db.select().from(appSettings).where(eq(appSettings.key, key)).limit(1);
    return result[0]?.value ?? null;
  }

  async setAppSetting(key: string, value: string | null, userId?: number): Promise<void> {
    if (value === null || value === undefined || String(value).trim() === "") {
      await db.delete(appSettings).where(eq(appSettings.key, key));
      return;
    }
    await db
      .insert(appSettings)
      .values({ key, value: String(value), updatedBy: userId ?? null })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: { value: String(value), updatedBy: userId ?? null, updatedAt: new Date() },
      });
  }

  async getAllAppSettings(): Promise<AppSetting[]> {
    return db.select().from(appSettings) as unknown as Promise<AppSetting[]>;
  }

  async createSmsMessage(input: InsertSmsMessage): Promise<SmsMessage> {
    const result = await db.insert(smsMessages).values(input as any).returning();
    return result[0];
  }

  async getSmsThreads(userId: number, limit: number = 50): Promise<Array<SmsMessage & { messageCount: number; lastAt?: string }>> {
    const cap = Math.max(1, Math.min(200, limit));
    const countsRes: any = await db.execute(sql`
      SELECT
        counterpart,
        COUNT(*)::int AS message_count,
        MAX(created_at) AS last_at
      FROM (
        SELECT
          CASE WHEN direction = 'outbound' THEN to_number ELSE from_number END AS counterpart,
          created_at
        FROM crm_sms_messages
        WHERE (user_id = ${userId} OR user_id = 0)
          AND COALESCE(CASE WHEN direction = 'outbound' THEN to_number ELSE from_number END, '') <> ''
      ) t
      GROUP BY counterpart
      ORDER BY last_at DESC
      LIMIT ${cap}
    `);
    const counts = (countsRes as any).rows || [];
    if (!counts.length) return [];
    const lastRes: any = await db.execute(sql`
      SELECT DISTINCT ON (counterpart) counterpart, id, user_id, lead_id, direction, from_number, to_number, body, status, provider_message_id, metadata, created_at
      FROM (
        SELECT *,
          CASE WHEN direction = 'outbound' THEN to_number ELSE from_number END AS counterpart
        FROM crm_sms_messages
        WHERE (user_id = ${userId} OR user_id = 0)
          AND COALESCE(CASE WHEN direction = 'outbound' THEN to_number ELSE from_number END, '') <> ''
      ) t
      ORDER BY counterpart, id DESC
    `);
    const lastByPhone = new Map<string, any>();
    for (const row of (lastRes as any).rows || []) lastByPhone.set(String(row.counterpart), row);
    return counts.map((c: any) => {
      const last = lastByPhone.get(String(c.counterpart)) || {};
      return {
        id: last.id,
        userId: last.user_id,
        leadId: last.lead_id,
        direction: last.direction,
        fromNumber: last.from_number,
        toNumber: last.to_number,
        body: last.body,
        status: last.status,
        providerMessageId: last.provider_message_id,
        metadata: last.metadata,
        createdAt: last.created_at,
        messageCount: Number(c.message_count) || 0,
        lastAt: c.last_at,
      } as any;
    });
  }

  async getSmsThreadMessages(phone: string, userId: number, limit: number = 100): Promise<SmsMessage[]> {
    const cap = Math.max(1, Math.min(500, limit));
    const result: any = await db.execute(sql`
      SELECT * FROM crm_sms_messages
      WHERE (user_id = ${userId} OR user_id = 0)
        AND (from_number = ${phone} OR to_number = ${phone})
      ORDER BY id ASC
      LIMIT ${cap}
    `);
    return (result as any).rows || [];
  }

  async getSmsThreadByBuyer(buyerId: number): Promise<SmsMessage[]> {
    return db
      .select()
      .from(smsMessages)
      .where(eq(smsMessages.buyerId, buyerId))
      .orderBy(asc(smsMessages.createdAt)) as unknown as Promise<SmsMessage[]>;
  }

  async setBuyerDnc(buyerId: number, dnc: boolean): Promise<Buyer> {
    const result = await db
      .update(buyersProd)
      .set({ doNotCall: dnc, dncUpdatedAt: new Date(), updatedAt: new Date() } as any)
      .where(eq(buyers.id, buyerId))
      .returning();
    return result[0] ? fillParkedFields("buyers", result[0]) : result[0]; // PARKED-COLUMNS-HOTFIX
  }

  private mapCallSessionRow(row: any): CallSession {
    return {
      id: Number(row.id),
      leadId: row.lead_id ?? null,
      contactId: row.contact_id ?? null,
      campaignId: row.campaign_id ?? null,
      initiatingUserId: row.initiating_user_id ?? null,
      assignedAgentUserId: row.assigned_agent_user_id ?? null,
      mode: row.mode,
      status: row.status,
      agentPhoneE164: row.agent_phone_e164 ?? null,
      leadPhoneE164: row.lead_phone_e164 ?? null,
      agentLegCallControlId: row.agent_leg_call_control_id ?? null,
      leadLegCallControlId: row.lead_leg_call_control_id ?? null,
      aiLegCallControlId: row.ai_leg_call_control_id ?? null,
      bridgeRequestId: row.bridge_request_id ?? null,
      providerCallSessionId: row.provider_call_session_id ?? null,
      providerConnectionId: row.provider_connection_id ?? null,
      providerName: row.provider_name || 'telnyx',
      startedAt: row.started_at ?? null,
      agentAnsweredAt: row.agent_answered_at ?? null,
      leadAnsweredAt: row.lead_answered_at ?? null,
      bridgedAt: row.bridged_at ?? null,
      endedAt: row.ended_at ?? null,
      durationSeconds: row.duration_seconds ?? null,
      finalDisposition: row.final_disposition ?? null,
      providerHangupCause: row.provider_hangup_cause ?? null,
      aiSummary: row.ai_summary ?? null,
      aiQualificationScore: row.ai_qualification_score ?? null,
      aiConfidence: row.ai_confidence ?? null,
      idempotencyKey: row.idempotency_key ?? null,
      providerLastEventAt: row.provider_last_event_at ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    } as any;
  }

  async createCallSession(input: InsertCallSession): Promise<CallSession> {
    const result = await db.insert(callSessions).values(input as any).returning();
    return result[0];
  }

  async getCallSessionById(id: number): Promise<CallSession | undefined> {
    const result = await db.select().from(callSessions).where(eq(callSessions.id, id)).limit(1);
    return result[0];
  }

  async getCallSessionByLegCallControlId(callControlId: string): Promise<CallSession | undefined> {
    if (!callControlId) return undefined;
    const result: any = await db.execute(sql`
      SELECT * FROM crm_call_sessions
      WHERE agent_leg_call_control_id = ${callControlId} OR lead_leg_call_control_id = ${callControlId}
      ORDER BY id DESC LIMIT 1
    `);
    const row = (result as any).rows?.[0];
    return row ? this.mapCallSessionRow(row) : undefined;
  }

  async getRecentAiScreeningSessions(limit: number = 5): Promise<CallSession[]> {
    const lim = Math.max(1, Math.min(20, Math.floor(limit)));
    const result: any = await db.execute(sql`
      SELECT * FROM crm_call_sessions
      WHERE mode IN ('ai_screen', 'ai_screen_handoff')
      ORDER BY id DESC LIMIT ${lim}
    `);
    const rows = (result as any).rows || [];
    return rows.map((r: any) => this.mapCallSessionRow(r));
  }

  async getCallDispositionsBySession(sessionId: number): Promise<any[]> {
    const result: any = await db.execute(sql`
      SELECT * FROM crm_call_dispositions
      WHERE session_id = ${sessionId}
      ORDER BY id ASC
    `);
    return (result as any).rows || [];
  }

  async updateCallSession(id: number, patch: Partial<InsertCallSession>): Promise<CallSession> {
    const result = await db
      .update(callSessions)
      .set({ ...(patch as any), updatedAt: new Date() })
      .where(eq(callSessions.id, id))
      .returning();
    return result[0];
  }

  async getStaleCallSessions(maxAgeSecs: number, limit: number = 25): Promise<CallSession[]> {
    const age = Math.max(30, Math.min(7200, Math.floor(maxAgeSecs)));
    const lim = Math.max(1, Math.min(100, Math.floor(limit)));
    const result: any = await db.execute(sql`
      SELECT * FROM crm_call_sessions
      WHERE status NOT IN ('completed', 'failed', 'cancelled', 'validation_failed')
        AND COALESCE(provider_last_event_at, updated_at, created_at) < NOW() - ('' || ${age} || ' seconds')::interval
      ORDER BY COALESCE(provider_last_event_at, updated_at, created_at) ASC
      LIMIT ${lim}
    `);
    return ((result as any).rows || []).map((r: any) => this.mapCallSessionRow(r));
  }

  async createCallSessionEvent(input: InsertCallSessionEvent): Promise<CallSessionEvent> {
    const result = await db.insert(callSessionEvents).values(input as any).returning();
    return result[0];
  }

  async getCallSessionEvents(sessionId: number, limit: number = 200): Promise<CallSessionEvent[]> {
    const result = await db
      .select()
      .from(callSessionEvents)
      .where(eq(callSessionEvents.sessionId, sessionId))
      .orderBy(asc(callSessionEvents.id))
      .limit(Math.max(1, Math.min(500, limit)));
    return result as unknown as CallSessionEvent[];
  }

  async getAgentPhoneSetting(userId: number): Promise<AgentPhoneSetting | undefined> {
    const result = await db.select().from(agentPhoneSettings).where(eq(agentPhoneSettings.userId, userId)).limit(1);
    return result[0];
  }

  async setAgentPhoneSetting(input: InsertAgentPhoneSetting): Promise<AgentPhoneSetting> {
    const result = await db
      .insert(agentPhoneSettings)
      .values({ ...(input as any), updatedAt: new Date() })
      .onConflictDoUpdate({
        target: agentPhoneSettings.userId,
        set: {
          phoneE164: input.phoneE164,
          defaultCallMode: input.defaultCallMode,
          callerIdE164: input.callerIdE164 ?? null,
          recordingEnabled: input.recordingEnabled ?? true,
          verified: input.verified ?? false,
          updatedAt: new Date(),
        },
      })
      .returning();
    return result[0];
  }

  async createCallDisposition(input: InsertCallDisposition): Promise<CallDisposition> {
    const result = await db.insert(callDispositions).values(input as any).returning();
    return result[0];
  }

  async getCallDispositionBySession(sessionId: number): Promise<CallDisposition | undefined> {
    const result = await db.select().from(callDispositions).where(eq(callDispositions.sessionId, sessionId)).limit(1);
    return result[0];
  }

  async createAiCallQualification(input: InsertAiCallQualification): Promise<AiCallQualification> {
    const result = await db.insert(aiCallQualifications).values(input as any).returning();
    return result[0];
  }

  async getAiCallQualificationBySession(sessionId: number): Promise<AiCallQualification | undefined> {
    const result = await db.select().from(aiCallQualifications).where(eq(aiCallQualifications.sessionId, sessionId)).limit(1);
    return result[0];
  }

  async getNumberReputationByE164s(userId: number, e164s: string[]): Promise<NumberReputation[]> {
    const normalized = Array.from(new Set((e164s || []).map(v => String(v || "").trim()).filter(Boolean)));
    if (!normalized.length) return [];
    return db
      .select()
      .from(numberReputation)
      .where(and(eq(numberReputation.userId, userId), inArray(numberReputation.e164, normalized))) as unknown as Promise<NumberReputation[]>;
  }

  async upsertNumberReputation(input: InsertNumberReputation): Promise<NumberReputation> {
    const now = new Date();
    const v: any = input as any;
    const result = await db
      .insert(numberReputation)
      .values({ ...(input as any), updatedAt: now } as any)
      .onConflictDoUpdate({
        target: [numberReputation.userId, numberReputation.e164] as any,
        set: { label: v.label as any, reason: v.reason as any, updatedAt: now } as any,
      })
      .returning();
    return result[0];
  }

  async deleteNumberReputation(userId: number, e164: string): Promise<void> {
    await db.delete(numberReputation).where(and(eq(numberReputation.userId, userId), eq(numberReputation.e164, e164)));
  }

  async listTasks(
    auth: { userId: number; isManager: boolean },
    input: {
      assignedToUserId?: number;
      createdByUserId?: number;
      status?: string;
      type?: string;
      priority?: string;
      relatedEntityType?: string;
      relatedEntityId?: number;
      dueFrom?: Date;
      dueTo?: Date;
      programSlug?: string;
      includeCompleted?: boolean;
      limit?: number;
      offset?: number;
    },
  ): Promise<{ items: Task[]; total: number }> {
    const limit = typeof input.limit === "number" ? input.limit : 50;
    const offset = typeof input.offset === "number" ? input.offset : 0;

    const whereParts: any[] = [];
    if (!auth.isManager) {
      whereParts.push(
        or(eq(tasks.isPrivate, false), eq(tasks.createdBy, auth.userId), eq(tasks.assignedToUserId, auth.userId)),
      );
    }

    if (typeof input.assignedToUserId === "number") whereParts.push(eq(tasks.assignedToUserId, input.assignedToUserId));
    if (typeof input.createdByUserId === "number") whereParts.push(eq(tasks.createdBy, input.createdByUserId));
    if (input.status) whereParts.push(eq(tasks.status, input.status));
    if (input.type) whereParts.push(eq(tasks.type, input.type));
    if (input.priority) whereParts.push(eq(tasks.priority, input.priority));
    if (input.relatedEntityType) whereParts.push(eq(tasks.relatedEntityType, input.relatedEntityType));
    if ((input as any).programSlug) whereParts.push(parkedProgramSlugWhere(String((input as any).programSlug))); // PARKED-COLUMNS-HOTFIX
    if (typeof input.relatedEntityId === "number") whereParts.push(eq(tasks.relatedEntityId, input.relatedEntityId));

    if (!input.status && !input.includeCompleted) {
      whereParts.push(ne(tasks.status, "completed"));
    }

    if (input.dueFrom) whereParts.push(and(isNotNull(tasks.dueAt), gte(tasks.dueAt, input.dueFrom)));
    if (input.dueTo) whereParts.push(and(isNotNull(tasks.dueAt), lte(tasks.dueAt, input.dueTo)));

    const whereClause = whereParts.length ? and(...whereParts) : undefined;

    let q: any = db.select().from(tasksProd);
    if (whereClause) q = q.where(whereClause);
    q = q
      .orderBy(sql`due_at is null`, asc(tasks.dueAt), desc(tasks.createdAt))
      .limit(limit)
      .offset(offset);
    const items = fillParkedRows("tasks", await q) as unknown as Task[]; // PARKED-COLUMNS-HOTFIX

    let cq: any = db.select({ count: sql<number>`count(*)::int` }).from(tasks);
    if (whereClause) cq = cq.where(whereClause);
    const countRows = await cq;
    const total = Number((countRows as any)?.[0]?.count || 0);

    return { items, total };
  }

  async getTaskById(id: number): Promise<Task | undefined> {
    const result = await db.select().from(tasksProd).where(eq(tasks.id, id)).limit(1);
    return (result[0] ? fillParkedFields("tasks", result[0]) : result[0]) as any; // PARKED-COLUMNS-HOTFIX
  }

  async createTask(input: InsertTask): Promise<Task> {
    const result = await db.insert(tasksProd).values(stripParkedFields("tasks", input as any)).returning(); // PARKED-COLUMNS-HOTFIX
    return (result[0] ? fillParkedFields("tasks", result[0]) : result[0]) as any; // PARKED-COLUMNS-HOTFIX
  }

  async updateTask(id: number, patch: Partial<InsertTask>): Promise<Task> {
    const now = new Date();
    const updates: any = { ...(patch as any), updatedAt: now };
    if (Object.prototype.hasOwnProperty.call(patch, "dueAt")) {
      updates.reminderSentAt = null;
      updates.overdueAlertSentAt = null;
    }
    const result = await db.update(tasksProd).set(stripParkedFields("tasks", updates)).where(eq(tasks.id, id)).returning(); // PARKED-COLUMNS-HOTFIX
    return (result[0] ? fillParkedFields("tasks", result[0]) : result[0]) as any; // PARKED-COLUMNS-HOTFIX
  }

  async deleteTask(id: number): Promise<void> {
    await db.delete(tasks).where(eq(tasks.id, id));
  }

  async completeTask(id: number, input: { completedAt: Date; status?: string }): Promise<Task> {
    const now = new Date();
    const status = String(input.status || "completed");
    const result = await db
      .update(tasksProd)
      .set({
        status,
        completedAt: input.completedAt,
        updatedAt: now,
        reminderSentAt: null,
        overdueAlertSentAt: null,
      } as any)
      .where(eq(tasks.id, id))
      .returning();
    return (result[0] ? fillParkedFields("tasks", result[0]) : result[0]) as any; // PARKED-COLUMNS-HOTFIX
  }

  async listTelephonyMedia(userId: number, kind: string, limit: number = 50): Promise<CallMedia[]> {
    let q: any = db
      .select()
      .from(callMedia)
      .where(and(eq(callMedia.kind, kind), or(eq(callMedia.userId, userId), eq(callMedia.userId, 0))))
      .orderBy(desc(callMedia.createdAt));
    q = q.limit(limit);
    return q as unknown as Promise<CallMedia[]>;
  }

  async createCallMedia(input: InsertCallMedia): Promise<CallMedia> {
    const result = await db.insert(callMedia).values(input as any).returning();
    return result[0];
  }

  async updateCallMedia(id: number, patch: Partial<InsertCallMedia>): Promise<CallMedia> {
    const result = await db
      .update(callMedia)
      .set({ ...(patch as any), updatedAt: new Date() } as any)
      .where(eq(callMedia.id, id))
      .returning();
    return result[0];
  }

  async listXpExperiences(input?: { activeOnly?: boolean }): Promise<XpExperience[]> {
    const activeOnly = !!input?.activeOnly;
    let q: any = db.select().from(xpExperiences);
    if (activeOnly) q = q.where(eq(xpExperiences.active, true));
    q = q.orderBy(asc(xpExperiences.title));
    return q as unknown as Promise<XpExperience[]>;
  }

  async getXpExperienceBySlug(slug: string): Promise<XpExperience | undefined> {
    const s = String(slug || "").trim();
    if (!s) return undefined;
    const result = await db.select().from(xpExperiences).where(eq(xpExperiences.slug, s)).limit(1);
    return result[0];
  }

  async getXpExperienceById(id: number): Promise<XpExperience | undefined> {
    const result = await db.select().from(xpExperiences).where(eq(xpExperiences.id, id)).limit(1);
    return result[0];
  }

  async createXpExperience(input: InsertXpExperience): Promise<XpExperience> {
    const now = new Date();
    const result = await db.insert(xpExperiences).values({ ...(input as any), createdAt: now, updatedAt: now } as any).returning();
    return result[0];
  }

  async updateXpExperience(id: number, patch: Partial<InsertXpExperience>): Promise<XpExperience> {
    const result = await db.update(xpExperiences).set({ ...(patch as any), updatedAt: new Date() } as any).where(eq(xpExperiences.id, id)).returning();
    return result[0];
  }

  async deactivateXpExperience(id: number): Promise<XpExperience> {
    const result = await db.update(xpExperiences).set({ active: false, updatedAt: new Date() } as any).where(eq(xpExperiences.id, id)).returning();
    return result[0];
  }

  async listXpTimeSlots(experienceId: number, input?: { from?: Date; to?: Date; activeOnly?: boolean }): Promise<XpTimeSlot[]> {
    const whereParts: any[] = [eq(xpTimeSlots.experienceId, experienceId)];
    const activeOnly = input?.activeOnly !== false;
    if (activeOnly) whereParts.push(eq(xpTimeSlots.active, true));
    if (input?.from) whereParts.push(gte(xpTimeSlots.startAt, input.from));
    if (input?.to) whereParts.push(lte(xpTimeSlots.startAt, input.to));
    let q: any = db.select().from(xpTimeSlots).where(and(...whereParts)).orderBy(asc(xpTimeSlots.startAt));
    return q as unknown as Promise<XpTimeSlot[]>;
  }

  async getXpTimeSlotById(id: number): Promise<XpTimeSlot | undefined> {
    const result = await db.select().from(xpTimeSlots).where(eq(xpTimeSlots.id, id)).limit(1);
    return result[0];
  }

  async createXpTimeSlot(input: InsertXpTimeSlot): Promise<XpTimeSlot> {
    const now = new Date();
    const result = await db.insert(xpTimeSlots).values({ ...(input as any), createdAt: now, updatedAt: now } as any).returning();
    return result[0];
  }

  async deleteXpTimeSlot(id: number): Promise<void> {
    await db.delete(xpTimeSlots).where(eq(xpTimeSlots.id, id));
  }

  async listXpBlackouts(experienceId: number, input?: { from?: Date; to?: Date }): Promise<XpBlackout[]> {
    const whereParts: any[] = [eq(xpBlackouts.experienceId, experienceId)];
    if (input?.from && input?.to) {
      whereParts.push(sql`${xpBlackouts.startAt} < ${input.to} AND ${xpBlackouts.endAt} > ${input.from}`);
    } else if (input?.from) {
      whereParts.push(sql`${xpBlackouts.endAt} > ${input.from}`);
    } else if (input?.to) {
      whereParts.push(sql`${xpBlackouts.startAt} < ${input.to}`);
    }
    const q: any = db.select().from(xpBlackouts).where(and(...whereParts)).orderBy(asc(xpBlackouts.startAt));
    return q as unknown as Promise<XpBlackout[]>;
  }

  async createXpBlackout(input: InsertXpBlackout): Promise<XpBlackout> {
    const now = new Date();
    const result = await db.insert(xpBlackouts).values({ ...(input as any), createdAt: now, updatedAt: now } as any).returning();
    return result[0];
  }

  async deleteXpBlackout(id: number): Promise<void> {
    await db.delete(xpBlackouts).where(eq(xpBlackouts.id, id));
  }

  async listXpLocations(input?: { activeOnly?: boolean }): Promise<XpLocation[]> {
    const whereParts: any[] = [];
    if (input?.activeOnly) whereParts.push(eq(xpLocations.active, true));
    const whereClause = whereParts.length ? and(...whereParts) : undefined;
    let q: any = db.select().from(xpLocations);
    if (whereClause) q = q.where(whereClause);
    q = q.orderBy(asc(xpLocations.name));
    return q as unknown as Promise<XpLocation[]>;
  }

  async createXpLocation(input: InsertXpLocation): Promise<XpLocation> {
    const now = new Date();
    const result = await db.insert(xpLocations).values({ ...(input as any), createdAt: now, updatedAt: now } as any).returning();
    return result[0];
  }

  async updateXpLocation(id: number, patch: Partial<InsertXpLocation>): Promise<XpLocation> {
    const result = await db.update(xpLocations).set({ ...(patch as any), updatedAt: new Date() } as any).where(eq(xpLocations.id, id)).returning();
    return result[0];
  }

  async deactivateXpLocation(id: number): Promise<XpLocation> {
    const result = await db.update(xpLocations).set({ active: false, updatedAt: new Date() } as any).where(eq(xpLocations.id, id)).returning();
    return result[0];
  }

  async listXpVehicles(input?: { activeOnly?: boolean; locationId?: number }): Promise<XpVehicle[]> {
    const whereParts: any[] = [];
    if (input?.activeOnly) whereParts.push(eq(xpVehicles.active, true));
    if (typeof input?.locationId === "number") whereParts.push(eq(xpVehicles.locationId, input.locationId));
    const whereClause = whereParts.length ? and(...whereParts) : undefined;
    let q: any = db.select().from(xpVehicles);
    if (whereClause) q = q.where(whereClause);
    q = q.orderBy(asc(xpVehicles.name));
    return q as unknown as Promise<XpVehicle[]>;
  }

  async createXpVehicle(input: InsertXpVehicle): Promise<XpVehicle> {
    const now = new Date();
    const result = await db.insert(xpVehicles).values({ ...(input as any), createdAt: now, updatedAt: now } as any).returning();
    return result[0];
  }

  async updateXpVehicle(id: number, patch: Partial<InsertXpVehicle>): Promise<XpVehicle> {
    const result = await db.update(xpVehicles).set({ ...(patch as any), updatedAt: new Date() } as any).where(eq(xpVehicles.id, id)).returning();
    return result[0];
  }

  async deactivateXpVehicle(id: number): Promise<XpVehicle> {
    const result = await db.update(xpVehicles).set({ active: false, updatedAt: new Date() } as any).where(eq(xpVehicles.id, id)).returning();
    return result[0];
  }

  async listXpConciergeUsers(): Promise<User[]> {
    const q: any = db.select().from(users).where(and(eq(users.isActive, true), eq(users.role, "concierge"))).orderBy(asc(users.firstName));
    return q as unknown as Promise<User[]>;
  }

  async upsertXpBookingAssignment(input: { bookingId: number; locationId?: number | null; vehicleId?: number | null; conciergeUserId?: number | null }): Promise<XpBookingAssignment> {
    const bookingId = Number(input.bookingId);
    if (!Number.isFinite(bookingId)) throw new Error("Invalid bookingId");
    const existing = await db.select().from(xpBookingAssignments).where(eq(xpBookingAssignments.bookingId, bookingId)).limit(1);
    const now = new Date();
    const values: any = {
      bookingId,
      locationId: input.locationId ?? null,
      vehicleId: input.vehicleId ?? null,
      conciergeUserId: input.conciergeUserId ?? null,
      assignedAt: input.conciergeUserId ? now : null,
      updatedAt: now,
    };
    if (existing[0]) {
      const result = await db
        .update(xpBookingAssignments)
        .set(values)
        .where(eq(xpBookingAssignments.bookingId, bookingId))
        .returning();
      return result[0];
    }
    const result = await db.insert(xpBookingAssignments).values(values).returning();
    return result[0];
  }

  async listXpBookingNotes(bookingId: number): Promise<Array<XpBookingNote & { author?: { id: number; email: string; firstName?: string | null; lastName?: string | null } | null }>> {
    const id = Number(bookingId);
    if (!Number.isFinite(id)) return [];
    const rows: any = await db
      .select({
        id: xpBookingNotes.id,
        bookingId: xpBookingNotes.bookingId,
        authorUserId: xpBookingNotes.authorUserId,
        body: xpBookingNotes.body,
        createdAt: xpBookingNotes.createdAt,
        authorId: users.id,
        authorEmail: users.email,
        authorFirstName: users.firstName,
        authorLastName: users.lastName,
      })
      .from(xpBookingNotes)
      .leftJoin(users, eq(users.id, xpBookingNotes.authorUserId))
      .where(eq(xpBookingNotes.bookingId, id))
      .orderBy(desc(xpBookingNotes.createdAt));
    return rows.map((r: any) => ({
      id: r.id,
      bookingId: r.bookingId,
      authorUserId: r.authorUserId,
      body: r.body,
      createdAt: r.createdAt,
      author: r.authorId
        ? { id: r.authorId, email: r.authorEmail, firstName: r.authorFirstName, lastName: r.authorLastName }
        : null,
    }));
  }

  async createXpBookingNote(input: InsertXpBookingNote): Promise<XpBookingNote> {
    const result = await db.insert(xpBookingNotes).values(input as any).returning();
    return result[0];
  }

  async listXpBookings(input?: {
    experienceId?: number;
    status?: string;
    kind?: string;
    from?: Date;
    to?: Date;
    conciergeUserId?: number;
    locationId?: number;
    vehicleId?: number;
    limit?: number;
    offset?: number;
  }): Promise<{
    items: Array<
      XpBooking & {
        assignment?: {
          locationId: number | null;
          locationName: string | null;
          vehicleId: number | null;
          vehicleName: string | null;
          conciergeUserId: number | null;
          conciergeName: string | null;
          conciergeEmail: string | null;
          assignedAt: Date | null;
        } | null;
      }
    >;
    total: number;
  }> {
    const limit = typeof input?.limit === "number" ? input.limit : 50;
    const offset = typeof input?.offset === "number" ? input.offset : 0;

    const whereParts: any[] = [];
    if (typeof input?.experienceId === "number") whereParts.push(eq(xpBookings.experienceId, input.experienceId));
    if (input?.status) whereParts.push(eq(xpBookings.status, input.status));
    if (input?.kind) whereParts.push(eq(xpBookings.kind, input.kind));
    if (input?.from && input?.to) whereParts.push(sql`${xpBookings.startAt} < ${input.to} AND ${xpBookings.endAt} > ${input.from}`);
    if (typeof input?.conciergeUserId === "number") whereParts.push(eq(xpBookingAssignments.conciergeUserId, input.conciergeUserId));
    if (typeof input?.locationId === "number") whereParts.push(eq(xpBookingAssignments.locationId, input.locationId));
    if (typeof input?.vehicleId === "number") whereParts.push(eq(xpBookingAssignments.vehicleId, input.vehicleId));

    const whereClause = whereParts.length ? and(...whereParts) : undefined;      const rows: any = await db
      .select({
        id: xpBookings.id,
        referenceCode: xpBookings.referenceCode,
        experienceId: xpBookings.experienceId,
        kind: xpBookings.kind,
        customerName: xpBookings.customerName,
        customerEmail: xpBookings.customerEmail,
        customerPhone: xpBookings.customerPhone,
        startAt: xpBookings.startAt,
        endAt: xpBookings.endAt,
        status: xpBookings.status,
        currency: xpBookings.currency,
        depositAmount: xpBookings.depositAmount,
        stripeCheckoutSessionId: xpBookings.stripeCheckoutSessionId,
        stripePaymentIntentId: xpBookings.stripePaymentIntentId,
        stripeCustomerId: xpBookings.stripeCustomerId,
        createdAt: xpBookings.createdAt,
        updatedAt: xpBookings.updatedAt,
        assignmentLocationId: xpBookingAssignments.locationId,
        assignmentVehicleId: xpBookingAssignments.vehicleId,
        assignmentConciergeUserId: xpBookingAssignments.conciergeUserId,
        assignmentAssignedAt: xpBookingAssignments.assignedAt,
        locationName: xpLocations.name,
        vehicleName: xpVehicles.name,
        conciergeId: users.id,
        conciergeEmail: users.email,
        conciergeFirstName: users.firstName,
        conciergeLastName: users.lastName,
      })
      .from(xpBookings)
      .leftJoin(xpBookingAssignments, eq(xpBookingAssignments.bookingId, xpBookings.id))
      .leftJoin(xpLocations, eq(xpLocations.id, xpBookingAssignments.locationId))
      .leftJoin(xpVehicles, eq(xpVehicles.id, xpBookingAssignments.vehicleId))
      .leftJoin(users, eq(users.id, xpBookingAssignments.conciergeUserId))
      .where(whereClause)
      .orderBy(desc(xpBookings.createdAt))
      .limit(limit)
      .offset(offset);

    const totalRes: any = await db
      .select({ c: sql`count(*)` })
      .from(xpBookings)
      .leftJoin(xpBookingAssignments, eq(xpBookingAssignments.bookingId, xpBookings.id))
      .where(whereClause);
    const total = Number(totalRes?.[0]?.c || 0);

    const items = rows.map((r: any) => ({
      id: r.id,
      referenceCode: r.referenceCode,
      experienceId: r.experienceId,
      kind: r.kind,
      customerName: r.customerName,
      customerEmail: r.customerEmail,
      customerPhone: r.customerPhone,
      startAt: r.startAt,
      endAt: r.endAt,
      status: r.status,
      currency: r.currency,
      depositAmount: r.depositAmount,
      stripeCheckoutSessionId: r.stripeCheckoutSessionId,
      stripePaymentIntentId: r.stripePaymentIntentId,
      stripeCustomerId: r.stripeCustomerId,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      assignment:
        r.assignmentLocationId || r.assignmentVehicleId || r.assignmentConciergeUserId
          ? {
              locationId: r.assignmentLocationId ?? null,
              locationName: r.locationName ?? null,
              vehicleId: r.assignmentVehicleId ?? null,
              vehicleName: r.vehicleName ?? null,
              conciergeUserId: r.assignmentConciergeUserId ?? null,
              conciergeName: r.conciergeId ? [r.conciergeFirstName, r.conciergeLastName].filter(Boolean).join(" ") || null : null,
              conciergeEmail: r.conciergeEmail ?? null,
              assignedAt: r.assignmentAssignedAt ?? null,
            }
          : null,
    }));

    return { items, total };
  }

  async getXpBookingById(
    id: number,
  ): Promise<
    | (XpBooking & {
        assignment?: {
          locationId: number | null;
          locationName: string | null;
          vehicleId: number | null;
          vehicleName: string | null;
          conciergeUserId: number | null;
          conciergeName: string | null;
          conciergeEmail: string | null;
          assignedAt: Date | null;
        } | null;
        notes?: Array<XpBookingNote & { author?: { id: number; email: string; firstName?: string | null; lastName?: string | null } | null }>;
      })
    | undefined
  > {
    const rows: any = await db
      .select({
        id: xpBookings.id,
        experienceId: xpBookings.experienceId,
        kind: xpBookings.kind,
        customerName: xpBookings.customerName,
        customerEmail: xpBookings.customerEmail,
        customerPhone: xpBookings.customerPhone,
        startAt: xpBookings.startAt,
        endAt: xpBookings.endAt,
        status: xpBookings.status,
        currency: xpBookings.currency,
        depositAmount: xpBookings.depositAmount,
        stripeCheckoutSessionId: xpBookings.stripeCheckoutSessionId,
        stripePaymentIntentId: xpBookings.stripePaymentIntentId,
        stripeCustomerId: xpBookings.stripeCustomerId,
        createdAt: xpBookings.createdAt,
        updatedAt: xpBookings.updatedAt,
        assignmentLocationId: xpBookingAssignments.locationId,
        assignmentVehicleId: xpBookingAssignments.vehicleId,
        assignmentConciergeUserId: xpBookingAssignments.conciergeUserId,
        assignmentAssignedAt: xpBookingAssignments.assignedAt,
        locationId: xpLocations.id,
        locationName: xpLocations.name,
        vehicleId: xpVehicles.id,
        vehicleName: xpVehicles.name,
        conciergeId: users.id,
        conciergeEmail: users.email,
        conciergeFirstName: users.firstName,
        conciergeLastName: users.lastName,
      })
      .from(xpBookings)
      .leftJoin(xpBookingAssignments, eq(xpBookingAssignments.bookingId, xpBookings.id))
      .leftJoin(xpLocations, eq(xpLocations.id, xpBookingAssignments.locationId))
      .leftJoin(xpVehicles, eq(xpVehicles.id, xpBookingAssignments.vehicleId))
      .leftJoin(users, eq(users.id, xpBookingAssignments.conciergeUserId))
      .where(eq(xpBookings.id, id))
      .limit(1);
    const r = rows[0];
    if (!r) return undefined;
    const notes = await this.listXpBookingNotes(id);
    return {
      id: r.id,
      referenceCode: (r as any).referenceCode ?? null,
      experienceId: r.experienceId,
      kind: r.kind,
      customerName: r.customerName,
      customerEmail: r.customerEmail,
      customerPhone: r.customerPhone,
      startAt: r.startAt,
      endAt: r.endAt,
      status: r.status,
      currency: r.currency,
      depositAmount: r.depositAmount,
      stripeCheckoutSessionId: r.stripeCheckoutSessionId,
      stripePaymentIntentId: r.stripePaymentIntentId,
      stripeCustomerId: r.stripeCustomerId,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      assignment:
        r.assignmentLocationId || r.assignmentVehicleId || r.assignmentConciergeUserId
          ? {
              locationId: r.assignmentLocationId ?? null,
              locationName: r.locationName ?? null,
              vehicleId: r.assignmentVehicleId ?? null,
              vehicleName: r.vehicleName ?? null,
              conciergeUserId: r.assignmentConciergeUserId ?? null,
              conciergeName: r.conciergeId ? [r.conciergeFirstName, r.conciergeLastName].filter(Boolean).join(" ") || null : null,
              conciergeEmail: r.conciergeEmail ?? null,
              assignedAt: r.assignmentAssignedAt ?? null,
            }
          : null,
      notes,
    } as any;
  }

  async createXpBookingPending(input: InsertXpBooking): Promise<XpBooking> {
    const now = new Date();
    // P0: every booking gets a customer-facing reference code (PNR-style) used
    // on confirmations and as a searchable column in the admin grid.
    const referenceCode = (input as any).referenceCode || generateXpBookingReference();
    const result = await db
      .insert(xpBookings)
      .values({ ...(input as any), referenceCode, createdAt: now, updatedAt: now } as any)
      .returning();
    return result[0];
  }

  async updateXpBookingStripeSession(id: number, stripeCheckoutSessionId: string): Promise<XpBooking | undefined> {
    const sessionId = String(stripeCheckoutSessionId || "").trim();
    if (!sessionId) return undefined;
    const result = await db
      .update(xpBookings)
      .set({ stripeCheckoutSessionId: sessionId, updatedAt: new Date() } as any)
      .where(eq(xpBookings.id, id))
      .returning();
    return result[0];
  }

  async getXpBookingByStripeSessionId(sessionId: string): Promise<XpBooking | undefined> {
    const s = String(sessionId || "").trim();
    if (!s) return undefined;
    const result = await db.select().from(xpBookings).where(eq(xpBookings.stripeCheckoutSessionId, s)).limit(1);
    return result[0];
  }

  async confirmXpBookingByStripeSessionId(input: { sessionId: string; paymentIntentId?: string | null; stripeCustomerId?: string | null }): Promise<XpBooking | undefined> {
    const s = String(input.sessionId || "").trim();
    if (!s) return undefined;
    const result = await db
      .update(xpBookings)
      .set({
        status: "confirmed",
        stripePaymentIntentId: input.paymentIntentId ?? null,
        stripeCustomerId: input.stripeCustomerId ?? null,
        updatedAt: new Date(),
      } as any)
      .where(eq(xpBookings.stripeCheckoutSessionId, s))
      .returning();
    return result[0];
  }

  async cancelXpBooking(id: number): Promise<XpBooking | undefined> {
    const result = await db.update(xpBookings).set({ status: "cancelled", updatedAt: new Date() } as any).where(eq(xpBookings.id, id)).returning();
    return result[0];
  }

  async hasStripeEvent(eventId: string): Promise<boolean> {
    const e = String(eventId || "").trim();
    if (!e) return false;
    const result = await db.select().from(xpStripeEvents).where(eq(xpStripeEvents.eventId, e)).limit(1);
    return !!result[0];
  }

  async recordStripeEvent(input: InsertXpStripeEvent): Promise<XpStripeEvent> {
    const result = await db.insert(xpStripeEvents).values(input as any).returning();
    return result[0];
  }

  async countXpActiveBookingsOverlapping(input: { experienceId: number; kind: string; startAt: Date; endAt: Date }): Promise<number> {
    const rows: any = await db.execute(sql`
      SELECT COUNT(*)::int AS c
      FROM xp_bookings
      WHERE experience_id = ${input.experienceId}
        AND kind = ${input.kind}
        AND status IN ('pending_payment', 'confirmed')
        AND start_at < ${input.endAt}
        AND end_at > ${input.startAt}
    `);
    return Number((rows as any).rows?.[0]?.c || 0);
  }

  async hasXpBlackoutOverlap(input: { experienceId: number; startAt: Date; endAt: Date }): Promise<boolean> {
    const rows: any = await db.execute(sql`
      SELECT COUNT(*)::int AS c
      FROM xp_blackouts
      WHERE experience_id = ${input.experienceId}
        AND start_at < ${input.endAt}
        AND end_at > ${input.startAt}
    `);
    return Number((rows as any).rows?.[0]?.c || 0) > 0;
  }

  async getTelephonyAnalyticsSummary(userId: number, startDate: Date): Promise<{
    total: number; answered: number; missed: number; failed: number; talkSeconds: number;
    callSuccessRate: number | null;
    sms: { total: number; sent: number; delivered: number; failed: number; deliveredRate: number | null };
    optOuts: number;
    activeSessions: number; completedSessions: number; bridgeFailures: number;
    ai: { total: number; qualified: number; handoffs: number; qualifiedRate: number | null };
  }> {
    const rows: any = await db.execute(sql`
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE status = 'answered')::int AS answered,
        COUNT(*) FILTER (WHERE status = 'missed')::int AS missed,
        COUNT(*) FILTER (WHERE status = 'failed')::int AS failed,
        COALESCE(SUM(duration_ms) FILTER (WHERE status = 'answered'), 0)::bigint AS talk_ms
      FROM call_logs
      WHERE user_id = ${userId} AND started_at >= ${startDate}
    `);
    const row = (rows as any).rows?.[0] || {};
    const talkMs = Number(row.talk_ms || 0);
    const total = Number(row.total || 0);
    const answered = Number(row.answered || 0);

    let sms = { total: 0, sent: 0, delivered: 0, failed: 0, deliveredRate: null as number | null };
    let optOuts = 0;
    let activeSessions = 0;
    let completedSessions = 0;
    let bridgeFailures = 0;
    let ai = { total: 0, qualified: 0, handoffs: 0, qualifiedRate: null as number | null };
    try {
      const smsRows: any = await db.execute(sql`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE status IN ('sent', 'delivered', 'queued', 'accepted'))::int AS sent,
          COUNT(*) FILTER (WHERE status = 'delivered')::int AS delivered,
          COUNT(*) FILTER (WHERE status IN ('failed', 'undeliverable', 'error'))::int AS failed
        FROM crm_sms_messages
        WHERE user_id = ${userId} AND created_at >= ${startDate}
      `);
      const sr = (smsRows as any).rows?.[0] || {};
      const smsTotal = Number(sr.total || 0);
      sms = {
        total: smsTotal,
        sent: Number(sr.sent || 0),
        delivered: Number(sr.delivered || 0),
        failed: Number(sr.failed || 0),
        deliveredRate: smsTotal ? Math.round((Number(sr.delivered || 0) / smsTotal) * 100) : null,
      };

      const optRows: any = await db.execute(sql`
        SELECT COUNT(*)::int AS n FROM leads WHERE do_not_call = true AND created_at >= ${startDate}
      `);
      optOuts = Number((optRows as any).rows?.[0]?.n || 0);

      const sessRows: any = await db.execute(sql`
        SELECT
          COUNT(*) FILTER (WHERE status NOT IN ('completed', 'failed', 'cancelled', 'validation_failed'))::int AS active,
          COUNT(*) FILTER (WHERE status = 'completed')::int AS completed,
          COUNT(*) FILTER (WHERE status = 'completed' AND final_disposition = 'bridge_failed')::int AS bridge_failed
        FROM crm_call_sessions
        WHERE initiating_user_id = ${userId} AND created_at >= ${startDate}
      `);
      const sr2 = (sessRows as any).rows?.[0] || {};
      activeSessions = Number(sr2.active || 0);
      completedSessions = Number(sr2.completed || 0);
      bridgeFailures = Number(sr2.bridge_failed || 0);

      const aiRows: any = await db.execute(sql`
        SELECT
          COUNT(q.id)::int AS total,
          COUNT(q.id) FILTER (WHERE q.request_human = true)::int AS qualified,
          COUNT(q.id) FILTER (WHERE q.request_human = true AND s.mode = 'ai_screen_handoff')::int AS handoffs
        FROM crm_ai_call_qualifications q
        LEFT JOIN crm_call_sessions s ON s.id = q.session_id
        WHERE s.initiating_user_id = ${userId} AND q.created_at >= ${startDate}
      `);
      const ar = (aiRows as any).rows?.[0] || {};
      const aiTotal = Number(ar.total || 0);
      ai = {
        total: aiTotal,
        qualified: Number(ar.qualified || 0),
        handoffs: Number(ar.handoffs || 0),
        qualifiedRate: aiTotal ? Math.round((Number(ar.qualified || 0) / aiTotal) * 100) : null,
      };
    } catch (e) {
      console.error("Telephony analytics extras failed (tables may be missing):", e);
    }

    return {
      total,
      answered,
      missed: Number(row.missed || 0),
      failed: Number(row.failed || 0),
      talkSeconds: Math.round(talkMs / 1000),
      callSuccessRate: total ? Math.round((answered / total) * 100) : null,
      sms,
      optOuts,
      activeSessions,
      completedSessions,
      bridgeFailures,
      ai,
    };
  }

  async getOpportunityParties(opportunityId: number): Promise<OpportunityParty[]> {
    return db.select().from(opportunityParties).where(eq(opportunityParties.opportunityId, opportunityId)).orderBy(asc(opportunityParties.createdAt));
  }
  async getOpportunityPartyById(id: number): Promise<OpportunityParty | undefined> {
    const result = await db.select().from(opportunityParties).where(eq(opportunityParties.id, id)).limit(1);
    return result[0];
  }
  async createOpportunityParty(party: InsertOpportunityParty): Promise<OpportunityParty> {
    const result = await db.insert(opportunityParties).values(party as any).returning();
    return result[0];
  }
  async updateOpportunityParty(id: number, patch: Partial<InsertOpportunityParty>): Promise<OpportunityParty> {
    const result = await db.update(opportunityParties).set(patch as any).where(eq(opportunityParties.id, id)).returning();
    return result[0];
  }
  async deleteOpportunityParty(id: number): Promise<void> {
    await db.delete(opportunityParties).where(eq(opportunityParties.id, id));
  }

  // Public Listings
  async getPublicListingBySlug(slug: string): Promise<PublicListing | undefined> {
    const result = await db.select().from(publicListings).where(eq(publicListings.slug, slug)).limit(1);
    return result[0];
  }
  async getPublicListingByToken(token: string): Promise<PublicListing | undefined> {
    const result = await db.select().from(publicListings).where(eq(publicListings.token, token)).limit(1);
    return result[0];
  }
  async getPublicListingById(id: number): Promise<PublicListing | undefined> {
    const result = await db.select().from(publicListings).where(eq(publicListings.id, id)).limit(1);
    return result[0];
  }
  async getPublicListingsByOpportunity(opportunityId: number): Promise<PublicListing[]> {
    return db.select().from(publicListings).where(eq(publicListings.opportunityId, opportunityId)).orderBy(desc(publicListings.createdAt));
  }
  async createPublicListing(listing: InsertPublicListing): Promise<PublicListing> {
    const result = await db.insert(publicListings).values(listing as any).returning();
    return result[0];
  }
  async updatePublicListing(id: number, patch: Partial<InsertPublicListing>): Promise<PublicListing> {
    const result = await db.update(publicListings).set(patch as any).where(eq(publicListings.id, id)).returning();
    return result[0];
  }
  async incrementListingViews(id: number): Promise<void> {
    await db.update(publicListings).set({ viewCount: sql`${publicListings.viewCount} + 1` }).where(eq(publicListings.id, id));
  }
  async deletePublicListing(id: number): Promise<void> {
    await db.delete(publicListings).where(eq(publicListings.id, id));
  }

  // Property Units (multi-unit / commercial rent roll)
  async getPropertyUnitsByOpportunity(opportunityId: number): Promise<PropertyUnit[]> {
    return db.select().from(propertyUnits).where(eq(propertyUnits.opportunityId, opportunityId)).orderBy(asc(propertyUnits.id));
  }
  async getPropertyUnitById(id: number): Promise<PropertyUnit | undefined> {
    const result = await db.select().from(propertyUnits).where(eq(propertyUnits.id, id)).limit(1);
    return result[0];
  }
  async createPropertyUnit(unit: InsertPropertyUnit): Promise<PropertyUnit> {
    const result = await db.insert(propertyUnits).values(unit as any).returning();
    return result[0];
  }
  async updatePropertyUnit(id: number, patch: Partial<InsertPropertyUnit>): Promise<PropertyUnit> {
    const result = await db.update(propertyUnits).set(patch as any).where(eq(propertyUnits.id, id)).returning();
    return result[0];
  }
  async deletePropertyUnit(id: number): Promise<void> {
    await db.delete(propertyUnits).where(eq(propertyUnits.id, id));
  }

  // Commission snapshots (per-agent payout projections on an opportunity)
  async getCommissionSnapshotsByOpportunity(opportunityId: number): Promise<CommissionSnapshot[]> {
    return db.select().from(commissionSnapshots).where(eq(commissionSnapshots.opportunityId, opportunityId)).orderBy(desc(commissionSnapshots.createdAt));
  }
  async getCommissionSnapshotsByUser(opportunityId: number, userId: number): Promise<CommissionSnapshot[]> {
    return db
      .select()
      .from(commissionSnapshots)
      .where(and(eq(commissionSnapshots.opportunityId, opportunityId), eq(commissionSnapshots.userId, userId)))
      .orderBy(desc(commissionSnapshots.createdAt));
  }
  async getCommissionSnapshotById(id: number): Promise<CommissionSnapshot | undefined> {
    const result = await db.select().from(commissionSnapshots).where(eq(commissionSnapshots.id, id)).limit(1);
    return result[0];
  }
  async createCommissionSnapshot(snapshot: InsertCommissionSnapshot): Promise<CommissionSnapshot> {
    const result = await db.insert(commissionSnapshots).values(snapshot as any).returning();
    return result[0];
  }
  async updateCommissionSnapshot(id: number, patch: Partial<InsertCommissionSnapshot>): Promise<CommissionSnapshot> {
    const result = await db.update(commissionSnapshots).set(patch as any).where(eq(commissionSnapshots.id, id)).returning();
    return result[0];
  }
  async deleteCommissionSnapshot(id: number): Promise<void> {
    await db.delete(commissionSnapshots).where(eq(commissionSnapshots.id, id));
  }

  // Buyer Inquiries
  async getBuyerInquiries(opportunityId: number): Promise<BuyerInquiry[]> {
    return db.select().from(buyerInquiries).where(eq(buyerInquiries.opportunityId, opportunityId)).orderBy(desc(buyerInquiries.createdAt));
  }
  async getBuyerInquiryById(id: number): Promise<BuyerInquiry | undefined> {
    const result = await db.select().from(buyerInquiries).where(eq(buyerInquiries.id, id)).limit(1);
    return result[0];
  }
  async getBuyerInquiriesByListing(listingId: number): Promise<BuyerInquiry[]> {
    return db.select().from(buyerInquiries).where(eq(buyerInquiries.listingId, listingId)).orderBy(desc(buyerInquiries.createdAt));
  }
  async createBuyerInquiry(inquiry: InsertBuyerInquiry): Promise<BuyerInquiry> {
    const result = await db.insert(buyerInquiries).values(inquiry as any).returning();
    return result[0];
  }
  async updateBuyerInquiry(id: number, patch: Partial<InsertBuyerInquiry>): Promise<BuyerInquiry> {
    const result = await db.update(buyerInquiries).set(patch as any).where(eq(buyerInquiries.id, id)).returning();
    return result[0];
  }

  // Opportunity Events
  async getOpportunityEvents(opportunityId: number, limit: number = 100): Promise<OpportunityEvent[]> {
    return db.select().from(opportunityEvents).where(eq(opportunityEvents.opportunityId, opportunityId)).orderBy(desc(opportunityEvents.createdAt)).limit(limit);
  }
  async createOpportunityEvent(event: InsertOpportunityEvent): Promise<OpportunityEvent> {
    const result = await db.insert(opportunityEvents).values(event as any).returning();
    return result[0];
  }

  // Buyer Offers
  async getBuyerOffersByOpportunity(opportunityId: number): Promise<BuyerOffer[]> {
    return db
      .select()
      .from(buyerOffers)
      .where(eq(buyerOffers.opportunityId, opportunityId))
      .orderBy(desc(buyerOffers.createdAt));
  }
  async getBuyerOfferById(id: number): Promise<BuyerOffer | undefined> {
    const result = await db.select().from(buyerOffers).where(eq(buyerOffers.id, id)).limit(1);
    return result[0];
  }
  async createBuyerOffer(offer: InsertBuyerOffer): Promise<BuyerOffer> {
    const result = await db.insert(buyerOffers).values(offer as any).returning();
    return result[0];
  }
  async updateBuyerOffer(id: number, patch: Partial<InsertBuyerOffer>): Promise<BuyerOffer> {
    const result = await db
      .update(buyerOffers)
      .set({ ...(patch as any), updatedAt: new Date() })
      .where(eq(buyerOffers.id, id))
      .returning();
    return result[0];
  }

  // Tasks
  async getTasksByRelatedEntity(entityType: string, entityId: number): Promise<Task[]> {
    return fillParkedRows("tasks", await db // PARKED-COLUMNS-HOTFIX
      .select().from(tasksProd)
      .where(and(eq(tasks.relatedEntityType, entityType), eq(tasks.relatedEntityId, entityId)))
      .orderBy(desc(tasks.createdAt)));
  }

  // ===================== Documentation (playbook) =====================

  async listDocsCategories(teamId: number): Promise<DocsCategory[]> {
    return db
      .select()
      .from(docsCategories)
      .where(eq(docsCategories.teamId, teamId))
      .orderBy(docsCategories.sortOrder, docsCategories.name);
  }

  async createDocsCategory(category: InsertDocsCategory): Promise<DocsCategory> {
    const result = await db.insert(docsCategories).values(category as any).returning();
    return result[0];
  }

  async updateDocsCategory(id: number, patch: Partial<InsertDocsCategory>): Promise<DocsCategory> {
    const result = await db
      .update(docsCategories)
      .set({ ...patch, updatedAt: new Date() } as any)
      .where(eq(docsCategories.id, id))
      .returning();
    return result[0];
  }

  async deleteDocsCategory(id: number): Promise<void> {
    // Pages in a deleted category become uncategorized rather than vanishing.
    await db.update(docsPages).set({ categoryId: null } as any).where(eq(docsPages.categoryId, id));
    await db.delete(docsCategories).where(eq(docsCategories.id, id));
  }

  async listDocsPages(teamId: number, opts?: { categoryId?: number; q?: string; includeUnpublished?: boolean }): Promise<Omit<DocsPage, "body">[]> {
    const { categoryId, q, includeUnpublished } = opts || {};
    const cols = { id: docsPages.id, teamId: docsPages.teamId, categoryId: docsPages.categoryId, title: docsPages.title, slug: docsPages.slug, summary: docsPages.summary, tags: docsPages.tags, sortOrder: docsPages.sortOrder, isPublished: docsPages.isPublished, createdBy: docsPages.createdBy, updatedBy: docsPages.updatedBy, createdAt: docsPages.createdAt, updatedAt: docsPages.updatedAt } as const;
    const conditions: any[] = [eq(docsPages.teamId, teamId)];
    if (typeof categoryId === "number") conditions.push(eq(docsPages.categoryId, categoryId));
    if (!includeUnpublished) conditions.push(eq(docsPages.isPublished, true));
    if (q && String(q).trim()) {
      const term = `%${String(q).trim().toLowerCase()}%`;
      conditions.push(
        or(
          like(sql`lower(${docsPages.title})`, term),
          like(sql`lower(coalesce(${docsPages.summary}, ''))`, term),
          like(sql`lower(${docsPages.body})`, term),
        ) as any,
      );
    }
    return db
      .select(cols)
      .from(docsPages)
      .where(and(...conditions))
      .orderBy(docsPages.sortOrder, docsPages.title);
  }

  async getDocsPageBySlug(teamId: number, slug: string): Promise<DocsPage | undefined> {
    const result = await db
      .select()
      .from(docsPages)
      .where(and(eq(docsPages.teamId, teamId), eq(docsPages.slug, slug)))
      .limit(1);
    return result[0];
  }

  async getDocsPageById(id: number): Promise<DocsPage | undefined> {
    const result = await db.select().from(docsPages).where(eq(docsPages.id, id)).limit(1);
    return result[0];
  }

  async createDocsPage(page: InsertDocsPage): Promise<DocsPage> {
    const result = await db.insert(docsPages).values(page as any).returning();
    return result[0];
  }

  async updateDocsPage(id: number, patch: Partial<InsertDocsPage>): Promise<DocsPage> {
    const result = await db
      .update(docsPages)
      .set({ ...patch, updatedAt: new Date() } as any)
      .where(eq(docsPages.id, id))
      .returning();
    return result[0];
  }

  async deleteDocsPage(id: number): Promise<void> {
    await db.delete(docsPages).where(eq(docsPages.id, id));
  }

  // ── Ticket 18: stored_files registry ─────────────────
  async createStoredFile(row: InsertStoredFile): Promise<StoredFile> {
    const result = await db.insert(storedFiles).values(row as any).returning();
    return result[0];
  }

  async getStoredFile(id: number): Promise<StoredFile | undefined> {
    const result = await db.select().from(storedFiles).where(eq(storedFiles.id, id)).limit(1);
    return result[0];
  }

  async getStoredFileByKey(storageKey: string): Promise<StoredFile | undefined> {
    const result = await db.select().from(storedFiles).where(eq(storedFiles.storageKey, storageKey)).limit(1);
    return result[0];
  }

  async listStoredFiles(limit = 100, offset = 0): Promise<StoredFile[]> {
    return db.select().from(storedFiles).orderBy(desc(storedFiles.createdAt)).limit(limit).offset(offset);
  }

  async listStoredFilesByEntity(entityType: string, entityId: string): Promise<StoredFile[]> {
    return db
      .select()
      .from(storedFiles)
      .where(and(eq(storedFiles.entityType, entityType), eq(storedFiles.entityId, entityId)))
      .orderBy(desc(storedFiles.createdAt));
  }
}

export const storage = new DatabaseStorage();
