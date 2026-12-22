import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyRecurrenteFixtureEvent,
  emptyRecurrenteLedger,
  type RecurrenteFixtureEvent,
} from "./recurrente-contract";

const sandboxId = "sb_fixture_nunca_real";
const subscriptionId = "sub_fixture_01";

type FixtureEventBody =
  | { eventId: string; eventType: "subscription.create"; status: "active" }
  | {
      eventId: string;
      eventType: "intent.succeeded";
      intentId: string;
      billingReason: string;
      billingPeriod?: { start: string; end: string };
    }
  | { eventId: string; eventType: "intent.failed"; intentId: string; billingReason: string }
  | { eventId: string; eventType: "subscription.past_due" }
  | { eventId: string; eventType: "subscription.cancel" };

function event<T extends FixtureEventBody>(value: T): T & Pick<RecurrenteFixtureEvent, "sandboxId" | "subscriptionId"> {
  return { ...value, sandboxId, subscriptionId };
}

test("separa la activación inicial, la renovación del ciclo y los cargos adicionales", () => {
  let ledger = emptyRecurrenteLedger(sandboxId, subscriptionId);

  const created = applyRecurrenteFixtureEvent(ledger, event({
    eventId: "evt_create_01",
    eventType: "subscription.create",
    status: "active",
  }));
  assert.equal(created.applied, true);
  ledger = created.ledger;

  const initialCharge = applyRecurrenteFixtureEvent(ledger, event({
    eventId: "evt_initial_01",
    eventType: "intent.succeeded",
    intentId: "in_initial_01",
    billingReason: "subscription_create",
  }));
  assert.equal(initialCharge.applied, true);
  ledger = initialCharge.ledger;

  const renewal = applyRecurrenteFixtureEvent(ledger, event({
    eventId: "evt_renewal_01",
    eventType: "intent.succeeded",
    intentId: "in_renewal_01",
    billingReason: "subscription_cycle",
    billingPeriod: { start: "2026-12-15T00:00:00Z", end: "2027-01-15T00:00:00Z" },
  }));
  assert.equal(renewal.applied, true);
  ledger = renewal.ledger;

  const addOn = applyRecurrenteFixtureEvent(ledger, event({
    eventId: "evt_addon_01",
    eventType: "intent.succeeded",
    intentId: "in_addon_01",
    billingReason: "subscription_charge",
    billingPeriod: { start: "2026-12-15T00:00:00Z", end: "2027-01-15T00:00:00Z" },
  }));

  assert.equal(addOn.applied, true);
  assert.equal(addOn.ledger.status, "active");
  assert.deepEqual(addOn.ledger.paidRenewals, [{
    intentId: "in_renewal_01",
    billingPeriod: { start: "2026-12-15T00:00:00Z", end: "2027-01-15T00:00:00Z" },
  }]);
});

test("registra rechazo y atraso sin contar una renovación pagada, y permite recuperar el estado", () => {
  let ledger = applyRecurrenteFixtureEvent(
    emptyRecurrenteLedger(sandboxId, subscriptionId),
    event({ eventId: "evt_create_02", eventType: "subscription.create", status: "active" }),
  ).ledger;

  ledger = applyRecurrenteFixtureEvent(ledger, event({
    eventId: "evt_failed_01",
    eventType: "intent.failed",
    intentId: "in_failed_01",
    billingReason: "subscription_cycle",
  })).ledger;
  assert.equal(ledger.status, "active");
  assert.deepEqual(ledger.failedRenewalIntentIds, ["in_failed_01"]);
  assert.equal(ledger.paidRenewals.length, 0);

  const pastDueEvent = event({ eventId: "evt_past_due_01", eventType: "subscription.past_due" });
  ledger = applyRecurrenteFixtureEvent(ledger, pastDueEvent).ledger;
  assert.equal(ledger.status, "past_due");

  const duplicate = applyRecurrenteFixtureEvent(ledger, pastDueEvent);
  assert.deepEqual(duplicate, { applied: false, reason: "duplicate_event", ledger });

  ledger = applyRecurrenteFixtureEvent(ledger, event({
    eventId: "evt_recovered_01",
    eventType: "intent.succeeded",
    intentId: "in_recovered_01",
    billingReason: "subscription_cycle",
    billingPeriod: { start: "2027-01-15T00:00:00Z", end: "2027-02-15T00:00:00Z" },
  })).ledger;
  assert.equal(ledger.status, "active");
  assert.equal(ledger.paidRenewals.length, 1);
});

test("a fixture from another sandbox or subscription cannot change the ledger", () => {
  const ledger = emptyRecurrenteLedger(sandboxId, subscriptionId);
  const foreignSandboxEvent: RecurrenteFixtureEvent = {
    eventId: "evt_foreign_sandbox",
    eventType: "subscription.create",
    sandboxId: "sb_other_fixture",
    subscriptionId,
    status: "active",
  };
  const foreignSubscriptionEvent: RecurrenteFixtureEvent = {
    eventId: "evt_foreign_subscription",
    eventType: "subscription.create",
    sandboxId,
    subscriptionId: "sub_other_fixture",
    status: "active",
  };

  assert.deepEqual(applyRecurrenteFixtureEvent(ledger, foreignSandboxEvent), {
    applied: false,
    reason: "wrong_sandbox",
    ledger,
  });
  assert.deepEqual(applyRecurrenteFixtureEvent(ledger, foreignSubscriptionEvent), {
    applied: false,
    reason: "wrong_subscription",
    ledger,
  });
});

test("a delayed success can be recorded after cancellation without reopening the subscription", () => {
  let ledger = applyRecurrenteFixtureEvent(
    emptyRecurrenteLedger(sandboxId, subscriptionId),
    event({ eventId: "evt_create_03", eventType: "subscription.create", status: "active" }),
  ).ledger;
  ledger = applyRecurrenteFixtureEvent(ledger, event({
    eventId: "evt_cancel_01",
    eventType: "subscription.cancel",
  })).ledger;

  ledger = applyRecurrenteFixtureEvent(ledger, event({
    eventId: "evt_late_success_01",
    eventType: "intent.succeeded",
    intentId: "in_late_01",
    billingReason: "subscription_cycle",
    billingPeriod: { start: "2026-11-15T00:00:00Z", end: "2026-12-15T00:00:00Z" },
  })).ledger;

  assert.equal(ledger.status, "cancelled");
  assert.equal(ledger.paidRenewals.length, 1);
});
