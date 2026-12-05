const state = {
  loads: [],
  events: [],
  socket: null,
  pendingAgentText: "",
  callStartedAt: Date.now(),
};

const el = {
  modeLabel: document.querySelector("#modeLabel"),
  clock: document.querySelector("#clock"),
  loadCount: document.querySelector("#loadCount"),
  eventCount: document.querySelector("#eventCount"),
  loads: document.querySelector("#loads"),
  events: document.querySelector("#events"),
  refreshButton: document.querySelector("#refreshButton"),
  transcript: document.querySelector("#transcript"),
  promptForm: document.querySelector("#promptForm"),
  promptInput: document.querySelector("#promptInput"),
  callStatus: document.querySelector("#callStatus"),
  callTimer: document.querySelector("#callTimer"),
  quickPrompts: document.querySelector(".quick-prompts"),
};

function updateClock() {
  el.clock.textContent = new Intl.DateTimeFormat([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date());
}

function humanize(value) {
  return String(value ?? "").replaceAll("_", " ");
}

function renderLoads() {
  el.loads.replaceChildren();
  el.loadCount.textContent = String(state.loads.length).padStart(2, "0");
  for (const load of state.loads) {
    const card = document.createElement("article");
    card.className = "load-card";
    card.dataset.status = load.status;

    const info = document.createElement("div");
    const title = document.createElement("h4");
    title.textContent = load.id;
    const route = document.createElement("p");
    route.className = "route";
    route.append(load.origin, document.createTextNode("  →  "));
    const destination = document.createElement("b");
    destination.textContent = load.destination;
    route.append(destination);
    info.append(title, route);

    const meta = document.createElement("div");
    meta.className = "load-meta";
    for (const [label, value] of [
      ["Driver", load.driver],
      ["Location", load.location],
      ["ETA", load.eta],
      ["Trailer", load.temperatureF == null ? load.trailer : `${load.trailer} · ${load.temperatureF}°F`],
    ]) {
      const item = document.createElement("div");
      const small = document.createElement("small");
      small.textContent = label;
      const span = document.createElement("span");
      span.textContent = value;
      item.append(small, span);
      meta.append(item);
    }
    info.append(meta);

    const status = document.createElement("span");
    status.className = "status";
    status.textContent = humanize(load.status);
    card.append(info, status);
    el.loads.append(card);
  }
}

function renderEvents() {
  el.events.replaceChildren();
  el.eventCount.textContent = String(state.events.length).padStart(2, "0");
  if (state.events.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "No call has changed a load yet.";
    el.events.append(empty);
    return;
  }
  for (const event of state.events) {
    const item = document.createElement("article");
    item.className = "event";
    const top = document.createElement("div");
    top.className = "event-top";
    const type = document.createElement("span");
    type.textContent = humanize(event.type);
    const time = document.createElement("time");
    time.textContent = new Date(event.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    top.append(type, time);
    const copy = document.createElement("p");
    if (event.type === "driver_update") {
      copy.textContent = `${event.loadId} · ${humanize(event.changes.status)} · ${event.changes.location}`;
    } else if (event.type === "issue_escalation") {
      copy.textContent = `${event.loadId} · ${event.category} · ${event.summary}`;
    } else {
      copy.textContent = `${event.loadId} · ${event.reason}`;
    }
    item.append(top, copy);
    el.events.append(item);
  }
}

async function refreshData() {
  const [loadsResponse, eventsResponse, healthResponse] = await Promise.all([
    fetch("/api/loads"),
    fetch("/api/events?limit=12"),
    fetch("/healthz"),
  ]);
  const loads = await loadsResponse.json();
  const events = await eventsResponse.json();
  const health = await healthResponse.json();
  state.loads = loads.loads;
  state.events = events.events;
  el.modeLabel.textContent = health.mode === "live-ai" ? "Live AI agent" : "Local AI simulator";
  renderLoads();
  renderEvents();
}

function appendBubble(text, role) {
  const bubble = document.createElement("div");
  bubble.className = `bubble ${role}`;
  bubble.textContent = text;
  el.transcript.append(bubble);
  el.transcript.scrollTop = el.transcript.scrollHeight;
  return bubble;
}

function connectSimulator() {
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  state.socket = new WebSocket(`${protocol}//${location.host}/ws`);
  el.callStatus.textContent = "CONNECTING";
  state.socket.addEventListener("open", () => {
    state.callStartedAt = Date.now();
    el.callStatus.textContent = "CONNECTED";
    state.socket.send(JSON.stringify({
      type: "setup",
      callSid: `sim-${crypto.randomUUID()}`,
      from: "+15550101042",
    }));
  });
  state.socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.type !== "text") return;
    state.pendingAgentText += message.token ?? "";
    if (message.last) {
      appendBubble(state.pendingAgentText || "I did not catch that.", "agent");
      state.pendingAgentText = "";
      void refreshData();
    }
  });
  state.socket.addEventListener("close", () => {
    el.callStatus.textContent = "RECONNECTING";
    window.setTimeout(connectSimulator, 1500);
  });
}

function sendPrompt(text) {
  const prompt = String(text ?? "").trim();
  if (!prompt) return;
  if (state.socket?.readyState !== WebSocket.OPEN) {
    appendBubble("The simulator is still connecting. Try again in a moment.", "status");
    return;
  }
  appendBubble(prompt, "user");
  state.socket.send(JSON.stringify({ type: "prompt", voicePrompt: prompt }));
}

el.refreshButton.addEventListener("click", () => void refreshData());
el.promptForm.addEventListener("submit", (event) => {
  event.preventDefault();
  sendPrompt(el.promptInput.value);
  el.promptInput.value = "";
});
el.quickPrompts.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-prompt]");
  if (button) sendPrompt(button.dataset.prompt);
});

updateClock();
window.setInterval(updateClock, 1000);
window.setInterval(() => {
  if (!state.socket || state.socket.readyState !== WebSocket.OPEN) return;
  const seconds = Math.floor((Date.now() - state.callStartedAt) / 1000);
  el.callTimer.textContent = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}, 1000);

refreshData().catch(console.error);
connectSimulator();
