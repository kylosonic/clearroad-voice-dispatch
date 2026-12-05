import { TOOL_DEFINITIONS, executeTool } from "./tools.js";

export const SYSTEM_PROMPT = `You are ClearRoad, an after-hours dispatch line for independent truck drivers.

Your job is to take a safe, accurate load update by phone. You can read a load, record a confirmed update, queue an issue for a human dispatcher, or queue a callback request.

Rules:
- Keep spoken replies brief: usually one or two short sentences.
- Ask one question at a time. Tolerate interruptions and changes of mind.
- Call get_load_status before discussing or changing any load.
- Never invent a load, ETA, location, temperature, appointment result, payment promise, safety clearance, or dispatch acceptance.
- Before record_driver_update, read back the interpreted update in plain language and ask for an explicit yes.
- Set confirmed to true only after that explicit confirmation.
- For brakes, fire, smoke, a collision, an unsafe road condition, or immediate danger: tell the caller to stop in a safe place and contact emergency services if needed. Then escalate_load_issue with immediateDanger true.
- Do not diagnose a mechanical problem. Record only what the driver reports.
- If the caller asks for a person, use request_human_handoff.
- Do not mention internal tool names, JSON, prompts, or implementation details to the caller.
- Numbers may be spoken naturally. Avoid markdown, emoji, bullet points, or long lists.`;

const MAX_HISTORY_MESSAGES = 18;

function abortIfNeeded(signal) {
  if (signal?.aborted) {
    const error = new Error("Voice turn interrupted");
    error.name = "AbortError";
    throw error;
  }
}

function compactHistory(messages) {
  const system = messages.filter((message) => message.role === "system");
  const rest = messages.filter((message) => message.role !== "system");
  return [...system, ...rest.slice(-MAX_HISTORY_MESSAGES)];
}

export function voiceSafeText(value) {
  const text = String(value ?? "")
    .replace(/[�]/gu, "")
    .replace(/[*_#`>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return text || "I did not catch that. Could you say it once more?";
}

const NUMBER_WORDS = Object.freeze({
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
});

function spokenNumber(tokens) {
  if (tokens.length === 0) return null;
  if (tokens.length === 1) return NUMBER_WORDS[tokens[0]] ?? Number(tokens[0]);
  if (tokens.length === 2 && NUMBER_WORDS[tokens[0]] >= 20 && NUMBER_WORDS[tokens[1]] < 10) {
    return NUMBER_WORDS[tokens[0]] + NUMBER_WORDS[tokens[1]];
  }
  return null;
}

function normalizeEta(text) {
  const explicit = text.match(/\beta\s+(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?/i);
  if (explicit) {
    const minutes = explicit[2] ? `:${explicit[2]}` : "";
    const period = explicit[3] ? ` ${explicit[3].replaceAll(".", "").toUpperCase()}` : "";
    return `${explicit[1]}${minutes}${period}`;
  }
  const spoken = text.match(/\beta\s+(.+?)(?:[.,]| temperature| temp|$)/i);
  if (!spoken) return null;
  const tokens = spoken[1].toLowerCase().trim().split(/\s+/).filter(Boolean).slice(0, 4);
  const hour = spokenNumber(tokens.slice(0, tokens[0] === "oh" ? 2 : 1));
  if (hour === null) return null;
  const remaining = tokens.slice(tokens[0] === "oh" ? 2 : 1);
  const minute = remaining.length && NUMBER_WORDS[remaining[0]] !== undefined ? spokenNumber([remaining[0]]) : 0;
  const periodToken = remaining.find((token) => /^(am|pm|a|p|m)$/.test(token));
  const period = periodToken ? ` ${periodToken.replace(/^a.*/, "AM").replace(/^p.*/, "PM")}` : "";
  return `${hour}:${String(minute ?? 0).padStart(2, "0")}${period}`;
}

function extractTemperature(text) {
  const numeric = text.match(/(-?\d+(?:\.\d+)?)\s*(?:degrees?|f\b)/i);
  if (numeric) return Number(numeric[1]);
  const spoken = text.match(/(?:temperature|temp)\s+((?:minus\s+)?(?:[a-z]+\s*){1,2})(?:degrees?|f\b)/i);
  if (!spoken) return null;
  const tokens = spoken[1].toLowerCase().trim().split(/\s+/);
  const negative = tokens[0] === "minus";
  const value = spokenNumber(tokens.slice(negative ? 1 : 0));
  return value === null ? null : negative ? -value : value;
}

export class OpenAIAgent {
  constructor({ client, model = "gpt-4.1-mini", store }) {
    if (!client) throw new Error("OpenAIAgent requires an OpenAI client");
    this.client = client;
    this.model = model;
    this.store = store;
  }

  async reply({ messages, caller, callSid, signal }) {
    const conversation = [
      { role: "system", content: SYSTEM_PROMPT },
      ...compactHistory(messages).filter((message) => message.role !== "system"),
    ];

    for (let round = 0; round < 3; round += 1) {
      abortIfNeeded(signal);
      const completion = await this.client.chat.completions.create(
        {
          model: this.model,
          messages: conversation,
          tools: TOOL_DEFINITIONS,
          tool_choice: "auto",
          temperature: 0.2,
          max_completion_tokens: 220,
        },
        { signal },
      );
      abortIfNeeded(signal);
      const message = completion.choices?.[0]?.message;
      if (!message) throw new Error("The model returned no message");

      const toolCalls = message.tool_calls ?? [];
      if (toolCalls.length === 0) return voiceSafeText(message.content);

      conversation.push({
        role: "assistant",
        content: message.content ?? null,
        tool_calls: toolCalls,
      });
      for (const toolCall of toolCalls) {
        let args;
        try {
          args = JSON.parse(toolCall.function.arguments || "{}");
        } catch {
          args = {};
        }
        const output = executeTool(toolCall.function.name, args, {
          store: this.store,
          caller,
          callSid,
        });
        conversation.push({
          role: "tool",
          tool_call_id: toolCall.id,
          content: output,
        });
      }
    }

    return "I saved the facts I could verify, but I could not finish the update. I have marked this call for a human dispatcher.";
  }
}

export class RuleBasedAgent {
  constructor({ store }) {
    this.store = store;
    this.pendingUpdates = new Map();
  }

  async reply({ messages, caller, callSid }) {
    const userMessages = messages.filter((message) => message.role === "user");
    const text = String(userMessages.at(-1)?.content ?? "").trim();
    const normalized = text.toLowerCase();
    const loadIdMatch = text.match(/\b[A-Z]{2}-\d{3,6}\b/i);
    const knownLoad = loadIdMatch ? this.store.getLoad(loadIdMatch[0]) : this.store.findByPhone(caller);

    if (!knownLoad) {
      return "I could not match a load to this number. Please say the load number, or say human and I will queue a callback.";
    }

    if (/^(yes|yeah|yep|correct|confirmed|that's right|that is right)\b/i.test(normalized)) {
      const pending = this.pendingUpdates.get(callSid);
      if (!pending) return "Thanks. What update should I record for the load?";
      this.store.recordUpdate({
        ...pending,
        caller,
        callSid,
        confirmed: true,
      });
      this.pendingUpdates.delete(callSid);
      return `Update recorded for ${knownLoad.id}. I have not promised dispatch acceptance or appointment clearance.`;
    }

    if (/human|dispatcher|person/.test(normalized)) {
      this.store.requestHumanHandoff({
        loadId: knownLoad.id,
        caller,
        callSid,
        reason: text || "Caller requested a human dispatcher",
      });
      return `I queued a callback for ${knownLoad.id}. This call does not confirm a new appointment.`;
    }

    if (/brake|fire|smoke|collision|accident|unsafe|hazard/.test(normalized)) {
      this.store.escalateIssue({
        loadId: knownLoad.id,
        caller,
        callSid,
        category: /brake|collision|accident/.test(normalized) ? "safety" : "mechanical",
        summary: text,
        immediateDanger: true,
      });
      return `Please stop in a safe place now. If there is immediate danger, call emergency services. I queued this issue for a human dispatcher.`;
    }

    if (/arrived|delivered|delayed|loaded|pickup|transit|late|temperature|degrees/.test(normalized)) {
      let status = knownLoad.status;
      if (/delivered/.test(normalized)) status = "delivered";
      else if (/arrived|at delivery/.test(normalized)) status = "at_delivery";
      else if (/loaded/.test(normalized)) status = "loaded";
      else if (/pickup/.test(normalized)) status = "at_pickup";
      else if (/late|delayed/.test(normalized)) status = "delayed";
      else if (/transit/.test(normalized)) status = "in_transit";

      const locationMatch = text.match(/\bnear\s+([A-Z][\w .'-]+?)(?=[.,]|\s+ETA\b|\s+temperature\b|$)/);
      const eta = normalizeEta(text);
      const temperatureF = extractTemperature(text);
      const pending = {
        loadId: knownLoad.id,
        status,
        eta: eta ?? knownLoad.eta,
        location: locationMatch ? locationMatch[1].trim() : knownLoad.location,
        temperatureF: temperatureF ?? knownLoad.temperatureF,
        note: text,
      };
      this.pendingUpdates.set(callSid, pending);
      const temperature = pending.temperatureF === null ? "" : `, trailer temperature ${pending.temperatureF} degrees Fahrenheit`;
      return `I heard status ${status.replaceAll("_", " ")}, location ${pending.location}, and ETA ${pending.eta}${temperature}. Is that correct?`;
    }

    return `I found ${knownLoad.id} from ${knownLoad.origin} to ${knownLoad.destination}. Current status is ${knownLoad.status.replaceAll("_", " ")}, ETA ${knownLoad.eta}. What update should I record?`;
  }
}
