import assert from "node:assert/strict";
import test from "node:test";
import WebSocket from "ws";
import { buildServer } from "../server.js";
import { RuleBasedAgent } from "../src/agent.js";
import { DispatchStore } from "../src/data.js";

function nextFinalReply(socket) {
  return new Promise((resolve, reject) => {
    let text = "";
    const timer = setTimeout(() => reject(new Error("Timed out waiting for voice reply")), 3000);
    const onMessage = (data) => {
      const message = JSON.parse(String(data));
      if (message.type !== "text") return;
      text += message.token ?? "";
      if (message.last) {
        clearTimeout(timer);
        socket.off("message", onMessage);
        resolve(text);
      }
    };
    socket.on("message", onMessage);
  });
}

test("the Conversation Relay websocket completes a confirmed update", async () => {
  const store = new DispatchStore();
  const app = buildServer({ store, agent: new RuleBasedAgent({ store }) });
  try {
    await app.listen({ host: "127.0.0.1", port: 0 });
    const address = app.server.address();
    const socket = new WebSocket(`ws://127.0.0.1:${address.port}/ws`);
    await new Promise((resolve, reject) => {
      socket.once("open", resolve);
      socket.once("error", reject);
    });
    socket.send(JSON.stringify({ type: "setup", callSid: "CA-WS", from: "+15550101042" }));

    let replyPromise = nextFinalReply(socket);
    socket.send(JSON.stringify({
      type: "prompt",
      voicePrompt: "LP-1042 is delayed near Elizabethtown. ETA six thirty.",
    }));
    const readback = await replyPromise;
    assert.match(readback, /Is that correct/);
    assert.equal(store.getLoad("LP-1042").status, "in_transit");

    replyPromise = nextFinalReply(socket);
    socket.send(JSON.stringify({ type: "prompt", voicePrompt: "Yes, that is correct." }));
    const confirmation = await replyPromise;
    assert.match(confirmation, /Update recorded/);
    assert.equal(store.getLoad("LP-1042").status, "delayed");
    assert.equal(store.listEvents().length, 1);
    socket.close();
  } finally {
    await app.close();
  }
});
