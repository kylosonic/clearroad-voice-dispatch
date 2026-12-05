import assert from "node:assert/strict";
import test from "node:test";
import { DispatchStore } from "../src/data.js";
import { executeTool } from "../src/tools.js";

const context = (store) => ({ store, caller: "+15550101042", callSid: "CA-TOOL" });

test("load lookup can use caller ID", () => {
  const store = new DispatchStore();
  const output = JSON.parse(executeTool("get_load_status", { loadId: "" }, context(store)));
  assert.equal(output.ok, true);
  assert.equal(output.load.id, "LP-1042");
});

test("the update tool rejects an unconfirmed model write", () => {
  const store = new DispatchStore();
  const output = JSON.parse(executeTool("record_driver_update", {
    loadId: "LP-1042",
    status: "delayed",
    eta: "6:30 PM",
    location: "Elizabethtown, KY",
    temperatureF: 33,
    note: "Traffic delay",
    confirmed: false,
  }, context(store)));
  assert.equal(output.ok, false);
  assert.match(output.error, /confirmation/);
});

test("the update tool records a confirmed model write", () => {
  const store = new DispatchStore();
  const output = JSON.parse(executeTool("record_driver_update", {
    loadId: "LP-1042",
    status: "delayed",
    eta: "6:30 PM",
    location: "Elizabethtown, KY",
    temperatureF: 33,
    note: "Traffic delay",
    confirmed: true,
  }, context(store)));
  assert.equal(output.ok, true);
  assert.equal(output.load.eta, "6:30 PM");
  assert.equal(store.listEvents(1)[0].type, "driver_update");
});

test("unknown callers receive an explicit human handoff path", () => {
  const store = new DispatchStore();
  const output = JSON.parse(executeTool("request_human_handoff", {
    loadId: "",
    reason: "Needs help",
  }, { store, caller: "+15559999999", callSid: "CA-UNKNOWN" }));
  assert.equal(output.ok, true);
  assert.equal(store.listEvents(1)[0].loadId, "UNKNOWN");
});
