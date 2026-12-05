import assert from "node:assert/strict";
import test from "node:test";
import { buildServer, buildTwiml, websocketUrl } from "../server.js";
import { RuleBasedAgent } from "../src/agent.js";
import { DispatchStore } from "../src/data.js";

test("builds a Conversation Relay TwiML response", () => {
  const previous = process.env.PUBLIC_WSS_URL;
  process.env.PUBLIC_WSS_URL = "wss://demo.example/ws";
  try {
    assert.equal(websocketUrl(), "wss://demo.example/ws");
    const twiml = buildTwiml();
    assert.match(twiml, /<ConversationRelay/);
    assert.match(twiml, /url="wss:\/\/demo.example\/ws"/);
    assert.match(twiml, /interruptible="speech"/);
  } finally {
    if (previous === undefined) delete process.env.PUBLIC_WSS_URL;
    else process.env.PUBLIC_WSS_URL = previous;
  }
});

test("serves health, load, event, and TwiML endpoints", async () => {
  const store = new DispatchStore();
  const app = buildServer({ store, agent: new RuleBasedAgent({ store }) });
  try {
    const health = await app.inject({ method: "GET", url: "/healthz" });
    assert.equal(health.statusCode, 200);
    assert.equal(health.json().ok, true);

    const loads = await app.inject({ method: "GET", url: "/api/loads" });
    assert.equal(loads.statusCode, 200);
    assert.equal(loads.json().loads.length, 3);

    const events = await app.inject({ method: "GET", url: "/api/events" });
    assert.equal(events.statusCode, 200);
    assert.deepEqual(events.json().events, []);

    const twiml = await app.inject({ method: "POST", url: "/twiml", payload: {} });
    assert.equal(twiml.statusCode, 200);
    assert.match(twiml.headers["content-type"], /text\/xml/);
    assert.match(twiml.body, /ConversationRelay/);
  } finally {
    await app.close();
  }
});
