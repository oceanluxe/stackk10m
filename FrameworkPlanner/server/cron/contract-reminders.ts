import { storage } from "../storage.js";
import { sendContractReminderEmail } from "../services/contracts/email.js";
import { mintSignerToken, signerSigningUrl } from "../services/esign/signer-flow.js";
import { appendEnvelopeAudit, reminderDue, roleMustAct } from "../services/esign/core.js";
import { dispatchEsignWebhook, retryDueEsignWebhooks } from "../services/esign/webhooks.js";

/**
 * Hourly e-sign reminder sweep (slices 4+8):
 * - Store A signers (serial-aware: waiting/cc recipients are never reminded)
 * - Store B envelopes (previously got no reminders at all)
 * - Due webhook delivery retries
 * Reminder links re-mint the token (only sha256(token) is stored), so the
 * reminder link is the live one and earlier links stop working.
 */
const REMINDER_LIMIT = 50;

export async function runContractReminders() {
  console.log("[ContractReminders] Running reminder check...");
  let sent = 0;
  try {
    const contracts = await storage.getContractsForLifecycle(REMINDER_LIMIT);
    for (const contract of contracts as any[]) {
      if (!["sent", "viewed", "partially_signed"].includes(String(contract.status))) continue;
      const signers = await storage.getContractSignersByContract(contract.id);
      for (const signer of signers as any[]) {
        if (!roleMustAct(signer.role)) continue;
        if (["signed", "approved", "declined", "waiting", "voided"].includes(String(signer.status))) continue;
        if (!signer.email) continue;
        if (!reminderDue({
          sentAt: signer.sentAt, lastReminderAt: signer.lastReminderAt,
          reminderCount: signer.reminderCount, expiresAt: signer.expiresAt,
        })) continue;
        try {
          const { token, tokenHash } = mintSignerToken();
          await storage.updateContractSigner(signer.id, { tokenHash } as any);
          await sendContractReminderEmail({
            to: signer.email,
            signerName: signer.name,
            contractTitle: contract.title || contract.notes || `Contract #${contract.id}`,
            signingUrl: signerSigningUrl(process.env.APP_URL || "http://localhost:3000", token),
            expiresAt: signer.expiresAt ? new Date(signer.expiresAt).toISOString() : undefined,
            requiresAccessCode: !!signer.accessCodeHash,
          });
          await storage.updateContractSigner(signer.id, {
            reminderCount: (Number(signer.reminderCount) || 0) + 1,
            lastReminderAt: new Date(),
          } as any);
          await storage.createContractEvent({
            contractId: contract.id,
            actorType: "system",
            eventType: "reminded",
            signerId: signer.id,
            payloadJson: JSON.stringify({ signerId: signer.id, reminderCount: (Number(signer.reminderCount) || 0) + 1 }),
          } as any);
          await dispatchEsignWebhook(storage, {
            ownerUserId: contract.ownerUserId, event: "esign.reminded", kind: "contract",
            recordId: contract.id, title: contract.title || null,
            status: contract.status, actorEmail: signer.email,
          });
          sent++;
        } catch (e) {
          console.error(`[ContractReminders] Failed to send reminder for signer ${signer.id}:`, e);
        }
      }
    }

    // Store B envelopes.
    const envelopes = await storage.getContractEnvelopesForLifecycle(REMINDER_LIMIT);
    for (const env of envelopes as any[]) {
      if (!env.signerEmail) continue;
      if (!reminderDue({
        sentAt: env.sentAt, lastReminderAt: env.lastReminderAt,
        reminderCount: env.reminderCount, expiresAt: env.expiresAt,
      })) continue;
      try {
        const doc: any = await storage.getContractDocumentById(env.documentId);
        const { token, tokenHash } = mintSignerToken();
        const origin = (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
        await sendContractReminderEmail({
          to: env.signerEmail,
          signerName: env.signerName || "",
          contractTitle: String(doc?.title || "Document"),
          signingUrl: `${origin}/sign/${token}`,
          expiresAt: env.expiresAt ? new Date(env.expiresAt).toISOString() : undefined,
          requiresAccessCode: !!env.accessCodeHash,
        });
        await storage.updateContractEnvelope(env.id, {
          tokenHash,
          reminderCount: (Number(env.reminderCount) || 0) + 1,
          lastReminderAt: new Date(),
          auditJson: appendEnvelopeAudit(env, {
            event: "reminded", actor: "system",
            reminderCount: (Number(env.reminderCount) || 0) + 1,
          }),
        } as any);
        await dispatchEsignWebhook(storage, {
          ownerUserId: env.ownerUserId, event: "esign.reminded", kind: "envelope",
          recordId: env.id, title: doc?.title || null, status: env.status,
          actorEmail: env.signerEmail,
        });
        sent++;
      } catch (e) {
        console.error(`[ContractReminders] Failed to send reminder for envelope ${env.id}:`, e);
      }
    }
    console.log(`[ContractReminders] Sent ${sent} reminders`);
  } catch (error) {
    console.error("[ContractReminders] Error:", error);
  }
  // Webhook retries ride the same hourly sweep.
  await retryDueEsignWebhooks(storage).catch(() => 0);
  return sent;
}

export function startContractReminderWorker(intervalMs = 3600_000) {
  runContractReminders();
  setInterval(runContractReminders, intervalMs);
  console.log(`[ContractReminders] Worker started (${intervalMs}ms interval)`);
}
