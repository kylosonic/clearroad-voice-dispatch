export const LOAD_STATUSES = Object.freeze([
  "at_pickup",
  "loaded",
  "in_transit",
  "at_delivery",
  "delivered",
  "delayed",
  "issue",
]);

const DEFAULT_LOADS = [
  {
    id: "LP-1042",
    driver: "Maya R.",
    phone: "+15550101042",
    origin: "Nashville, TN",
    destination: "Louisville, KY",
    status: "in_transit",
    eta: "4:35 PM",
    location: "I-65 near Bowling Green",
    temperatureF: 34,
    trailer: "Reefer",
    dispatcher: "Avery",
  },
  {
    id: "LP-2037",
    driver: "Jordan K.",
    phone: "+15550102037",
    origin: "Memphis, TN",
    destination: "Dallas, TX",
    status: "loaded",
    eta: "Tomorrow, 9:10 AM",
    location: "Memphis shipper",
    temperatureF: null,
    trailer: "Dry van",
    dispatcher: "Avery",
  },
  {
    id: "LP-3091",
    driver: "Luis M.",
    phone: "+15550103091",
    origin: "Atlanta, GA",
    destination: "Charlotte, NC",
    status: "delayed",
    eta: "6:20 PM",
    location: "I-85 near Greenville",
    temperatureF: null,
    trailer: "Flatbed",
    dispatcher: "Morgan",
  },
];

function assertNonEmptyString(value, field, maxLength = 240) {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) {
    throw new Error(`${field} must be a non-empty string up to ${maxLength} characters`);
  }
  return value.trim();
}

function normalizeLoad(load) {
  return Object.freeze({ ...load });
}

export class DispatchStore {
  #events;
  #loads;
  #nextEventId;
  #clock;
  #maxEvents;

  constructor({ loads = DEFAULT_LOADS, clock = () => new Date(), maxEvents = 200 } = {}) {
    this.#clock = clock;
    this.#maxEvents = maxEvents;
    this.#loads = new Map(loads.map((load) => [load.id, normalizeLoad(load)]));
    this.#events = [];
    this.#nextEventId = 1;
  }

  getLoad(loadId) {
    return this.#loads.get(String(loadId ?? "").trim().toUpperCase()) ?? null;
  }

  findByPhone(phone) {
    return [...this.#loads.values()].find((load) => load.phone === phone) ?? null;
  }

  listLoads() {
    return [...this.#loads.values()];
  }

  listEvents(limit = 20) {
    return this.#events.slice(-Math.max(1, Math.min(limit, this.#maxEvents))).reverse();
  }

  recordUpdate({
    loadId,
    caller,
    callSid,
    status,
    eta,
    location,
    temperatureF,
    note,
    confirmed,
  }) {
    const load = this.getLoad(loadId);
    if (!load) throw new Error(`Unknown load ${loadId}`);
    if (confirmed !== true) throw new Error("Driver confirmation is required before recording an update");
    if (status !== undefined && !LOAD_STATUSES.includes(status)) {
      throw new Error(`Unsupported status ${status}`);
    }
    if (eta !== undefined) assertNonEmptyString(eta, "eta", 80);
    if (location !== undefined) assertNonEmptyString(location, "location", 120);
    if (note !== undefined) assertNonEmptyString(note, "note", 240);
    if (temperatureF !== undefined && temperatureF !== null) {
      if (typeof temperatureF !== "number" || !Number.isFinite(temperatureF) || temperatureF < -50 || temperatureF > 120) {
        throw new Error("temperatureF must be a number between -50 and 120");
      }
    }

    const next = normalizeLoad({
      ...load,
      ...(status !== undefined ? { status } : {}),
      ...(eta !== undefined ? { eta } : {}),
      ...(location !== undefined ? { location } : {}),
      ...(temperatureF !== undefined ? { temperatureF } : {}),
    });
    this.#loads.set(load.id, next);
    const event = this.#appendEvent({
      type: "driver_update",
      loadId: load.id,
      caller,
      callSid,
      note,
      changes: {
        status: next.status,
        eta: next.eta,
        location: next.location,
        temperatureF: next.temperatureF,
      },
    });
    return { load: next, event };
  }

  escalateIssue({ loadId, caller, callSid, category, summary, immediateDanger }) {
    const load = this.getLoad(loadId);
    if (!load) throw new Error(`Unknown load ${loadId}`);
    assertNonEmptyString(summary, "summary", 300);
    if (!["safety", "mechanical", "weather", "traffic", "cargo", "access", "other"].includes(category)) {
      throw new Error(`Unsupported issue category ${category}`);
    }
    const next = normalizeLoad({ ...load, status: "issue" });
    this.#loads.set(load.id, next);
    const event = this.#appendEvent({
      type: "issue_escalation",
      loadId: load.id,
      caller,
      callSid,
      category,
      summary: summary.trim(),
      immediateDanger: immediateDanger === true,
      queuedForDispatcher: true,
    });
    return { load: next, event };
  }

  requestHumanHandoff({ loadId, caller, callSid, reason }) {
    const load = loadId ? this.getLoad(loadId) : null;
    if (loadId && !load) throw new Error(`Unknown load ${loadId}`);
    const event = this.#appendEvent({
      type: "human_handoff_requested",
      loadId: load?.id ?? "UNKNOWN",
      caller,
      callSid,
      reason: assertNonEmptyString(reason, "reason", 240),
      queuedForDispatcher: true,
    });
    return { load, event };
  }

  #appendEvent(event) {
    const stored = Object.freeze({
      id: this.#nextEventId++,
      at: this.#clock().toISOString(),
      ...event,
    });
    this.#events.push(stored);
    if (this.#events.length > this.#maxEvents) this.#events.shift();
    return stored;
  }
}

export const defaultStore = new DispatchStore();
