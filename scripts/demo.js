import { RuleBasedAgent } from "../src/agent.js";
import { DispatchStore } from "../src/data.js";

const store = new DispatchStore();
const agent = new RuleBasedAgent({ store });
const messages = [];
const callSid = "CA-demo-call";
const caller = "+15550101042";

for (const prompt of [
  "Load LP-1042 status",
  "LP-1042 is delayed by traffic near Elizabethtown. ETA six thirty. Temperature thirty three degrees.",
  "Yes, that is correct.",
]) {
  messages.push({ role: "user", content: prompt });
  const reply = await agent.reply({ messages, caller, callSid });
  messages.push({ role: "assistant", content: reply });
  console.log(`DRIVER  ${prompt}`);
  console.log(`CLEARROAD  ${reply}\n`);
}

console.log("AUDIT EVENTS");
console.log(JSON.stringify(store.listEvents(10), null, 2));
