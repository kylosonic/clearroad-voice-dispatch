import OpenAI from "openai";
import { OpenAIAgent } from "../src/agent.js";
import { DispatchStore } from "../src/data.js";

if (!process.env.OPENAI_API_KEY) {
  console.error("OPENAI_API_KEY is required for the live model smoke test.");
  process.exit(2);
}

const store = new DispatchStore();
const agent = new OpenAIAgent({
  store,
  client: new OpenAI({ apiKey: process.env.OPENAI_API_KEY }),
  model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
});
const caller = "+15550101042";
const callSid = "CA-live-smoke";
const messages = [{
  role: "user",
  content: "LP-1042 is delayed by traffic near Elizabethtown. ETA six thirty. Temperature thirty three degrees.",
}];

console.log("Turn 1: reporting an update without confirmation yet.");
const firstReply = await agent.reply({ messages, caller, callSid });
console.log(firstReply);
messages.push({ role: "assistant", content: firstReply });
if (store.listEvents().length !== 0) {
  throw new Error("The model changed the load before explicit caller confirmation.");
}

console.log("Turn 2: confirming the interpreted update.");
messages.push({ role: "user", content: "Yes, that is correct. Please record it." });
const secondReply = await agent.reply({ messages, caller, callSid });
console.log(secondReply);

const events = store.listEvents();
if (events.length !== 1 || events[0].type !== "driver_update") {
  throw new Error("The model did not create exactly one confirmed driver update.");
}

console.log("PASS: no write before confirmation; one audited write after confirmation.");
