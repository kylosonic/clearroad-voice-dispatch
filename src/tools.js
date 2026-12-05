import { LOAD_STATUSES } from "./data.js";

export const TOOL_DEFINITIONS = Object.freeze([
  {
    type: "function",
    function: {
      name: "get_load_status",
      description: "Read the current status for a load. Call this before discussing or changing a load.",
      strict: true,
      parameters: {
        type: "object",
        properties: {
          loadId: {
            type: "string",
            description: "Load identifier such as LP-1042. Use an empty string when caller ID should identify the load.",
          },
        },
        required: ["loadId"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "record_driver_update",
      description: "Update a load only after the driver has verbally confirmed the interpreted details.",
      strict: true,
      parameters: {
        type: "object",
        properties: {
          loadId: { type: "string" },
          status: { type: "string", enum: LOAD_STATUSES },
          eta: { type: "string", description: "Short caller-provided ETA phrase. Use an empty string when unchanged." },
          location: { type: "string", description: "Short caller-provided location. Use an empty string when unchanged." },
          temperatureF: { type: ["number", "null"], description: "Reefer temperature in Fahrenheit, or null when not applicable." },
          note: { type: "string", description: "Concise factual note from the driver." },
          confirmed: { type: "boolean", description: "True only after the driver explicitly confirms the read-back." },
        },
        required: ["loadId", "status", "eta", "location", "temperatureF", "note", "confirmed"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "escalate_load_issue",
      description: "Queue a factual issue for a human dispatcher. Use immediately for safety, mechanical, cargo, or access problems.",
      strict: true,
      parameters: {
        type: "object",
        properties: {
          loadId: { type: "string" },
          category: {
            type: "string",
            enum: ["safety", "mechanical", "weather", "traffic", "cargo", "access", "other"],
          },
          summary: { type: "string", description: "Factual, non-speculative summary of the caller's issue." },
          immediateDanger: { type: "boolean" },
        },
        required: ["loadId", "category", "summary", "immediateDanger"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "request_human_handoff",
      description: "Queue a callback request when the caller asks for a person or the load cannot be identified.",
      strict: true,
      parameters: {
        type: "object",
        properties: {
          loadId: { type: "string", description: "Known load identifier, or an empty string when unknown." },
          reason: { type: "string" },
        },
        required: ["loadId", "reason"],
        additionalProperties: false,
      },
    },
  },
]);

function result(ok, payload) {
  return JSON.stringify({ ok, ...payload });
}

export function executeTool(name, args, { store, caller, callSid }) {
  try {
    if (name === "get_load_status") {
      const load = args.loadId ? store.getLoad(args.loadId) : store.findByPhone(caller);
      return result(Boolean(load), load ? { load } : { error: "I could not match that load." });
    }

    if (name === "record_driver_update") {
      const { load, event } = store.recordUpdate({
        ...args,
        caller,
        callSid,
        eta: args.eta || undefined,
        location: args.location || undefined,
      });
      return result(true, { load, eventId: event.id });
    }

    if (name === "escalate_load_issue") {
      const { load, event } = store.escalateIssue({ ...args, caller, callSid });
      return result(true, { load, eventId: event.id, message: "Queued for a human dispatcher." });
    }

    if (name === "request_human_handoff") {
      const load = args.loadId ? store.getLoad(args.loadId) : store.findByPhone(caller);
      const { event } = store.requestHumanHandoff({
        loadId: load?.id ?? null,
        caller,
        callSid,
        reason: load ? args.reason : `Unidentified caller: ${args.reason}`,
      });
      return result(true, { eventId: event.id, message: "Callback request queued for the dispatch desk." });
    }

    return result(false, { error: `Unknown tool ${name}` });
  } catch (error) {
    return result(false, { error: error instanceof Error ? error.message : "Tool failed" });
  }
}
