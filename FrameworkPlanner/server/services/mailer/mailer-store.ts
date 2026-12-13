// Gap 4: mailer enrollment persistence on the campaigns skeleton, keyed to
// opportunity (source lead optional). Manual send only — marking is a human
// action recorded here; nothing in this module sends mail.
import { sql } from "drizzle-orm";
import { db } from "../../db.js";
import { applyMailerMark, mailerSteps, shouldStopSequence, type MailerStatus } from "./mailer.js";

export type MailerEnrollmentRow = {
  id: number; campaignId: number; campaignName: string | null; userId: number;
  leadId: number | null; opportunityId: number | null; status: MailerStatus;
  ownerName: string | null; mailingAddress: string | null;
  propertyAddress: string | null; offerPrice: string | null;
  pdfDocumentId: number | null; pdfStorageKey: string | null;
  pdfSha256: string | null; hasPdfBase64: boolean;
  markedAt: string | null; markNote: string | null;
  createdAt: string | null; updatedAt: string | null;
};

function mapRow(r: any): MailerEnrollmentRow {
  return {
    id: Number(r.id), campaignId: Number(r.campaign_id),
    campaignName: r.campaign_name ?? null, userId: Number(r.user_id),
    leadId: r.lead_id == null ? null : Number(r.lead_id),
    opportunityId: r.opportunity_id == null ? null : Number(r.opportunity_id),
    status: String(r.status || "queued") as MailerStatus,
    ownerName: r.owner_name ?? null, mailingAddress: r.mailing_address ?? null,
    propertyAddress: r.property_address ?? null,
    offerPrice: r.offer_price == null ? null : String(r.offer_price),
    pdfDocumentId: r.pdf_document_id == null ? null : Number(r.pdf_document_id),
    pdfStorageKey: r.pdf_storage_key ?? null, pdfSha256: r.pdf_sha256 ?? null,
    hasPdfBase64: Boolean(r.has_pdf_base64),
    markedAt: r.marked_at ?? null, markNote: r.mark_note ?? null,
    createdAt: r.created_at ?? null, updatedAt: r.updated_at ?? null,
  };
}

const SELECT = sql`
  SELECT e.*, c.name AS campaign_name, c.user_id,
         (e.pdf_base64 IS NOT NULL) AS has_pdf_base64
  FROM campaign_enrollments e JOIN campaigns c ON c.id = e.campaign_id`;

export async function createMailerEnrollment(input: {
  campaignId: number; opportunityId: number | null; leadId: number | null;
  ownerName: string | null; mailingAddress: string; propertyAddress: string;
  offerPrice: number | null; pdfDocumentId: number | null;
  pdfStorageKey: string | null; pdfSha256: string; pdfBase64: string | null;
}): Promise<MailerEnrollmentRow> {
  const res: any = await db.execute(sql`
    INSERT INTO campaign_enrollments
      (campaign_id, lead_id, opportunity_id, status, started_at, next_step_order, next_run_at,
       owner_name, mailing_address, property_address, offer_price,
       pdf_document_id, pdf_storage_key, pdf_sha256, pdf_base64)
    VALUES (${input.campaignId}, ${input.leadId}, ${input.opportunityId}, 'queued', NOW(), 0, NOW(),
       ${input.ownerName}, ${input.mailingAddress}, ${input.propertyAddress}, ${input.offerPrice},
       ${input.pdfDocumentId}, ${input.pdfStorageKey}, ${input.pdfSha256}, ${input.pdfBase64})
    RETURNING id`);
  const id = Number(res?.rows?.[0]?.id);
  // Follow-up delivery rows (+0/+21/+45) so sent/returned/replied tracking and
  // stop-on-reply have something concrete to act on.
  for (const step of mailerSteps()) {
    await db.execute(sql`
      INSERT INTO campaign_deliveries
        (enrollment_id, campaign_id, lead_id, opportunity_id, channel, status, scheduled_for)
      VALUES (${id}, ${input.campaignId}, ${input.leadId}, ${input.opportunityId},
              'mail', 'queued', ${step.scheduledFor})`);
  }
  const row = await getMailerEnrollment(id);
  if (!row) throw new Error("Mailer enrollment insert did not return a row");
  return row;
}

export async function getMailerEnrollment(id: number): Promise<MailerEnrollmentRow | null> {
  const res: any = await db.execute(sql`${SELECT} WHERE e.id = ${id} LIMIT 1`);
  const r = res?.rows?.[0];
  return r ? mapRow(r) : null;
}

export async function listMailerEnrollments(userId: number, limit = 100): Promise<MailerEnrollmentRow[]> {
  const res: any = await db.execute(sql`
    ${SELECT} WHERE c.user_id = ${userId} AND e.property_address IS NOT NULL
    ORDER BY e.created_at DESC LIMIT ${Math.min(Math.max(limit, 1), 500)}`);
  return (res?.rows || []).map(mapRow);
}

export async function getMailerPdfBase64(id: number): Promise<string | null> {
  const res: any = await db.execute(sql`
    SELECT pdf_base64 FROM campaign_enrollments WHERE id = ${id} LIMIT 1`);
  return res?.rows?.[0]?.pdf_base64 ?? null;
}

/** Record a human marking event; stops remaining follow-ups on terminal events. */
export async function markMailerEnrollment(
  id: number, event: string, note: string | null,
): Promise<MailerEnrollmentRow> {
  const current = await getMailerEnrollment(id);
  if (!current) throw Object.assign(new Error("Mailer enrollment not found"), { statusCode: 404 });
  const next = applyMailerMark(current.status, event); // throws on bad transition
  await db.execute(sql`
    UPDATE campaign_enrollments
    SET status = ${next}, marked_at = NOW(), mark_note = ${note}, updated_at = NOW()
    WHERE id = ${id}`);
  if (event === "sent") {
    // Earliest still-queued delivery is the one the human just mailed.
    await db.execute(sql`
      UPDATE campaign_deliveries SET status = 'sent', sent_at = NOW()
      WHERE id = (SELECT id FROM campaign_deliveries
                  WHERE enrollment_id = ${id} AND status = 'queued'
                  ORDER BY scheduled_for ASC NULLS LAST, id ASC LIMIT 1)`);
  }
  if (event === "returned") {
    await db.execute(sql`
      UPDATE campaign_deliveries SET status = 'returned', returned_reason = ${note}
      WHERE enrollment_id = ${id} AND status = 'sent'`);
  }
  if (event === "replied") {
    await db.execute(sql`
      UPDATE campaign_deliveries SET replied_at = NOW()
      WHERE enrollment_id = ${id} AND status IN ('sent','delivered')`);
  }
  if (shouldStopSequence(next)) {
    await db.execute(sql`
      UPDATE campaign_deliveries SET status = 'stopped'
      WHERE enrollment_id = ${id} AND status = 'queued'`);
  }
  const updated = await getMailerEnrollment(id);
  if (!updated) throw new Error("Mailer enrollment disappeared during update");
  return updated;
}
