export type SubscriptionStatus = "not_created" | "active" | "past_due" | "cancelled";

export interface PaidRenewal {
  intentId: string;
  billingPeriod: { start: string; end: string };
}

export interface RecurrenteLedger {
  sandboxId: string;
  subscriptionId: string;
  status: SubscriptionStatus;
  processedEventIds: readonly string[];
  paidRenewals: readonly PaidRenewal[];
  failedRenewalIntentIds: readonly string[];
}

interface BaseEvent {
  eventId: string;
  sandboxId: string;
  subscriptionId: string;
}

export type RecurrenteFixtureEvent =
  | (BaseEvent & { eventType: "subscription.create"; status: "active" })
  | (BaseEvent & {
      eventType: "intent.succeeded";
      intentId: string;
      billingReason: string;
      billingPeriod?: { start: string; end: string };
    })
  | (BaseEvent & {
      eventType: "intent.failed";
      intentId: string;
      billingReason: string;
    })
  | (BaseEvent & { eventType: "subscription.past_due" })
  | (BaseEvent & { eventType: "subscription.cancel" });

export type IgnoredEventReason = "wrong_sandbox" | "wrong_subscription" | "duplicate_event";

export type ApplyEventResult =
  | { applied: true; ledger: RecurrenteLedger }
  | { applied: false; reason: IgnoredEventReason; ledger: RecurrenteLedger };

export function emptyRecurrenteLedger(sandboxId: string, subscriptionId: string): RecurrenteLedger {
  return {
    sandboxId,
    subscriptionId,
    status: "not_created",
    processedEventIds: [],
    paidRenewals: [],
    failedRenewalIntentIds: [],
  };
}

export function applyRecurrenteFixtureEvent(
  ledger: RecurrenteLedger,
  event: RecurrenteFixtureEvent,
): ApplyEventResult {
  if (event.sandboxId !== ledger.sandboxId) {
    return { applied: false, reason: "wrong_sandbox", ledger };
  }

  if (event.subscriptionId !== ledger.subscriptionId) {
    return { applied: false, reason: "wrong_subscription", ledger };
  }

  if (ledger.processedEventIds.includes(event.eventId)) {
    return { applied: false, reason: "duplicate_event", ledger };
  }

  let status = ledger.status;
  let paidRenewals = ledger.paidRenewals;
  let failedRenewalIntentIds = ledger.failedRenewalIntentIds;

  switch (event.eventType) {
    case "subscription.create":
      if (status === "not_created") status = event.status;
      break;
    case "intent.succeeded":
      if (event.billingReason === "subscription_cycle" && event.billingPeriod) {
        const alreadyRecorded = paidRenewals.some(({ intentId }) => intentId === event.intentId);
        if (!alreadyRecorded) {
          paidRenewals = [...paidRenewals, { intentId: event.intentId, billingPeriod: event.billingPeriod }];
        }
        if (status !== "cancelled") status = "active";
      }
      break;
    case "intent.failed":
      if (event.billingReason === "subscription_cycle" && !failedRenewalIntentIds.includes(event.intentId)) {
        failedRenewalIntentIds = [...failedRenewalIntentIds, event.intentId];
      }
      break;
    case "subscription.past_due":
      if (status !== "cancelled") status = "past_due";
      break;
    case "subscription.cancel":
      status = "cancelled";
      break;
  }

  return {
    applied: true,
    ledger: {
      ...ledger,
      status,
      processedEventIds: [...ledger.processedEventIds, event.eventId],
      paidRenewals,
      failedRenewalIntentIds,
    },
  };
}
