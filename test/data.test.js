import assert from "node:assert/strict";
import test from "node:test";
import { DispatchStore } from "../src/data.js";

function store() {
  return new DispatchStore({ clock: () => new Date("2026-12-05T12:00:00.000Z") });
}

test("finds a seeded load by caller phone", () => {
  const dispatch = store();
  assert.equal(dispatch.findByPhone("+15550101042")?.id, "LP-1042");
  assert.equal(dispatch.findByPhone("+19999999999"), null);
});

test("requires explicit confirmation before changing a load", () => {
  const dispatch = store();
  assert.throws(
    () => dispatch.recordUpdate({ loadId: "LP-1042", status: "delayed", confirmed: false }),
    /confirmation is required/,
  );
  assert.equal(dispatch.getLoad("LP-1042").status, "in_transit");
});

test("records a confirmed update and an audit event", () => {
  const dispatch = store();
  const { load, event } = dispatch.recordUpdate({
    loadId: "lp-1042",
    caller: "+15550101042",
    callSid: "CA123",
    status: "delayed",
    eta: "6:30 PM",
    location: "Elizabethtown, KY",
    temperatureF: 33,
    note: "Traffic delay",
    confirmed: true,
  });
  assert.equal(load.status, "delayed");
  assert.equal(load.location, "Elizabethtown, KY");
  assert.equal(event.type, "driver_update");
  assert.deepEqual(dispatch.listEvents(1), [event]);
});

test("escalates an issue into the human-review queue", () => {
  const dispatch = store();
  const { load, event } = dispatch.escalateIssue({
    loadId: "LP-1042",
    caller: "+15550101042",
    callSid: "CA456",
    category: "safety",
    summary: "Driver reports brake smoke",
    immediateDanger: true,
  });
  assert.equal(load.status, "issue");
  assert.equal(event.queuedForDispatcher, true);
  assert.equal(event.immediateDanger, true);
});

test("queues an unidentified caller without assigning a fake load", () => {
  const dispatch = store();
  const { load, event } = dispatch.requestHumanHandoff({
    loadId: null,
    caller: "+15559999999",
    callSid: "CA789",
    reason: "Unknown caller requested dispatch",
  });
  assert.equal(load, null);
  assert.equal(event.loadId, "UNKNOWN");
});
