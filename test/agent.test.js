import assert from "node:assert/strict";
import test from "node:test";
import { OpenAIAgent, RuleBasedAgent, voiceSafeText } from "../src/agent.js";
import { DispatchStore } from "../src/data.js";

test("the local agent asks for confirmation before committing an update", async () => {
  const store = new DispatchStore();
  const agent = new RuleBasedAgent({ store });
  const messages = [{ role: "user", content: "LP-1042 is delayed by traffic near Elizabethtown. ETA six thirty." }];
  const readback = await agent.reply({ messages, caller: "+15550101042", callSid: "CA-MOCK" });
  assert.match(readback, /Is that correct/);
  assert.equal(store.getLoad("LP-1042").status, "in_transit");

  messages.push({ role: "assistant", content: readback });
  messages.push({ role: "user", content: "Yes, correct." });
  const confirmation = await agent.reply({ messages, caller: "+15550101042", callSid: "CA-MOCK" });
  assert.match(confirmation, /Update recorded/);
  assert.equal(store.getLoad("LP-1042").status, "delayed");
  assert.equal(store.listEvents(1).length, 1);
});

test("the OpenAI path executes a tool before producing its final answer", async () => {
  const store = new DispatchStore();
  const requests = [];
  const client = {
    chat: {
      completions: {
        create: async (body) => {
          requests.push(body);
          if (requests.length === 1) {
            return {
              choices: [{
                message: {
                  content: null,
                  tool_calls: [{
                    id: "call-1",
                    type: "function",
                    function: { name: "get_load_status", arguments: JSON.stringify({ loadId: "LP-1042" }) },
                  }],
                },
              }],
            };
          }
          return { choices: [{ message: { content: "LP-1042 is in transit to Louisville with a 4:35 PM ETA." } }] };
        },
      },
    },
  };
  const agent = new OpenAIAgent({ client, store });
  const reply = await agent.reply({
    messages: [{ role: "user", content: "What is the status of LP-1042?" }],
    caller: "+15550101042",
    callSid: "CA-LIVE",
  });
  assert.match(reply, /in transit/);
  assert.equal(requests.length, 2);
  assert.equal(requests[1].messages.at(-1).role, "tool");
});

test("voice output removes markdown control characters", () => {
  assert.equal(voiceSafeText("**ClearRoad:**  Update   saved."), "ClearRoad: Update saved.");
});
