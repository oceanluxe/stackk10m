import {
  buildWebhookPayload, deriveWebhookSecret, safeParseJson, signWebhookPayload,
  validateWebhookUrl, type EsignWebhookEvent,
} from "./core.js";

/**
 * Slice 8 webhook delivery. Storage is injected so the hourly cron and the
 * route handlers share one implementation without a circular import.
 * Deliveries are recorded first, attempted immediately, and retried with
 * backoff (max 5 attempts) by retryDueEsignWebhooks from the cron.
 */
export type EsignWebhookStorage = {
  listActiveEsignWebhookSubscriptionsForOwner(ownerUserId: number): Promise<any[]>;
  createEsignWebhookDelivery(input: any): Promise<any>;
  updateEsignWebhookDelivery(id: number, patch: any): Promise<any>;
  listDueEsignWebhookDeliveries(limit?: number): Promise<any[]>;
  getEsignWebhookSubscriptionById(id: number): Promise<any | undefined>;
};

export async function dispatchEsignWebhook(
  storage: EsignWebhookStorage,
  input: {
    ownerUserId: number | null | undefined;
    event: EsignWebhookEvent;
    kind: "contract" | "envelope";
    recordId: number;
    title?: string | null;
    status?: string | null;
    actorEmail?: string | null;
    documentHash?: string | null;
    sealedPdfHash?: string | null;
  },
): Promise<void> {
  try {
    if (!input.ownerUserId) return;
    const subs = await storage.listActiveEsignWebhookSubscriptionsForOwner(Number(input.ownerUserId));
    for (const sub of subs || []) {
      const events = safeParseJson(sub.events);
      if (Array.isArray(events) && events.length > 0 && !events.includes(input.event)) continue;
      const payload = buildWebhookPayload(input);
      const delivery = await storage.createEsignWebhookDelivery({
        subscriptionId: sub.id,
        eventType: input.event,
        payloadJson: JSON.stringify(payload),
        status: "pending",
        attempts: 0,
        nextAttemptAt: new Date(),
      });
      await attemptEsignWebhookDelivery(storage, sub, delivery).catch(() => {});
    }
  } catch (e: any) {
    console.error("[esign] webhook dispatch failed:", e?.message || e);
  }
}

export async function attemptEsignWebhookDelivery(
  storage: EsignWebhookStorage,
  sub: any,
  delivery: any,
): Promise<boolean> {
  const secret = deriveWebhookSecret(Number(sub.id), Number(sub.ownerUserId));
  const body = String(delivery.payloadJson || "{}");
  const attempts = (Number(delivery.attempts) || 0) + 1;
  const fail = async (message: string) => {
    const exhausted = attempts >= 5;
    await storage.updateEsignWebhookDelivery(delivery.id, {
      attempts,
      status: exhausted ? "failed" : "pending",
      lastError: message.slice(0, 500),
      nextAttemptAt: exhausted ? null : new Date(Date.now() + Math.min(3600, 60 * 2 ** attempts) * 1000),
    }).catch(() => {});
    return false;
  };
  if (!secret) return fail("ESIGN_WEBHOOK_SECRET is not configured");
  const urlError = validateWebhookUrl(sub.url);
  if (urlError) return fail(urlError);
  try {
    const ts = Math.floor(Date.now() / 1000);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    const resp = await fetch(String(sub.url), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Luxe-Esign-Event": String(delivery.eventType),
        "X-Luxe-Esign-Signature": signWebhookPayload(secret, ts, body),
      },
      body,
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    if (!resp.ok) return fail(`Receiver responded ${resp.status}`);
    await storage.updateEsignWebhookDelivery(delivery.id, {
      attempts, status: "delivered", lastError: null, nextAttemptAt: null,
    }).catch(() => {});
    return true;
  } catch (e: any) {
    return fail(String(e?.message || e));
  }
}

export async function retryDueEsignWebhooks(
  storage: EsignWebhookStorage,
  limit = 50,
): Promise<number> {
  let delivered = 0;
  try {
    const due = await storage.listDueEsignWebhookDeliveries(limit);
    for (const delivery of due || []) {
      const sub = await storage.getEsignWebhookSubscriptionById(delivery.subscriptionId);
      if (!sub || sub.isActive === false) {
        await storage.updateEsignWebhookDelivery(delivery.id, {
          status: "failed", lastError: "Subscription inactive or deleted", nextAttemptAt: null,
        }).catch(() => {});
        continue;
      }
      if (await attemptEsignWebhookDelivery(storage, sub, delivery)) delivered++;
    }
  } catch (e: any) {
    console.error("[esign] webhook retry sweep failed:", e?.message || e);
  }
  return delivered;
}
