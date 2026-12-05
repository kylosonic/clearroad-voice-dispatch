import Fastify from "fastify";
import fastifyFormBody from "@fastify/formbody";
import fastifyWs from "@fastify/websocket";
import dotenv from "dotenv";
import OpenAI from "openai";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import twilio from "twilio";
import { OpenAIAgent, RuleBasedAgent } from "./src/agent.js";
import { defaultStore, DispatchStore } from "./src/data.js";

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WELCOME_GREETING = "ClearRoad dispatch. Tell me your load number and what has changed.";

function publicHost() {
  return process.env.PUBLIC_HOST?.trim().replace(/^https?:\/\//, "").replace(/\/$/, "") ?? "";
}

export function websocketUrl() {
  if (process.env.PUBLIC_WSS_URL) return process.env.PUBLIC_WSS_URL.replace(/^https:/, "wss:");
  const host = publicHost();
  return host ? `wss://${host}/ws` : "wss://example.invalid/ws";
}

function xmlEscape(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export function buildTwiml() {
  const url = xmlEscape(websocketUrl());
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect>
    <ConversationRelay
      url="${url}"
      welcomeGreeting="${xmlEscape(WELCOME_GREETING)}"
      welcomeGreetingInterruptible="speech"
      interruptible="speech"
      reportInputDuringAgentSpeech="speech"
      language="en-US"
      ttsProvider="Google"
      voice="en-US-Journey-O"
      transcriptionProvider="Deepgram"
      applicationReconnect="true"
    />
  </Connect>
</Response>`;
}

function validateTwilioSignature(request) {
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const allowUnsigned = process.env.ALLOW_UNSIGNED_WEBHOOKS === "true" || process.env.NODE_ENV !== "production";
  if (!authToken || allowUnsigned) return true;
  const host = publicHost();
  if (!host) return false;
  const signature = request.headers["x-twilio-signature"];
  if (typeof signature !== "string") return false;
  const body = request.body && typeof request.body === "object" ? request.body : {};
  return twilio.validateRequest(authToken, signature, `https://${host}${request.url}`, body);
}

function safeSend(socket, payload) {
  if (socket.readyState === 1) socket.send(JSON.stringify(payload));
}

function tokenChunks(text) {
  const chunks = String(text).match(/\S+\s*/g) ?? [];
  const grouped = [];
  for (const chunk of chunks) {
    const previous = grouped.at(-1);
    if (previous && previous.length + chunk.length <= 72) grouped[grouped.length - 1] = previous + chunk;
    else grouped.push(chunk);
  }
  return grouped;
}

function speak(socket, text) {
  for (const token of tokenChunks(text)) safeSend(socket, { type: "text", token, last: false });
  safeSend(socket, { type: "text", token: "", last: true });
}

export function createAgent({ store }) {
  if (!process.env.OPENAI_API_KEY) return new RuleBasedAgent({ store });
  return new OpenAIAgent({
    store,
    client: new OpenAI({ apiKey: process.env.OPENAI_API_KEY }),
    model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
  });
}

export function buildServer({ store = defaultStore, agent = createAgent({ store }) } = {}) {
  const fastify = Fastify({ logger: false });
  fastify.register(fastifyWs);
  fastify.register(fastifyFormBody);

  fastify.get("/healthz", async () => ({ ok: true, mode: process.env.OPENAI_API_KEY ? "live-ai" : "local-demo" }));
  fastify.get("/api/loads", async () => ({ loads: store.listLoads() }));
  fastify.get("/api/events", async (request) => {
    const limit = Number(request.query?.limit ?? 20);
    return { events: store.listEvents(Number.isFinite(limit) ? limit : 20) };
  });
  for (const [url, file, contentType] of [
    ["/", "index.html", "text/html; charset=utf-8"],
    ["/app.js", "app.js", "text/javascript; charset=utf-8"],
    ["/styles.css", "styles.css", "text/css; charset=utf-8"],
  ]) {
    fastify.get(url, async (_request, reply) => reply.type(contentType).send(await readFile(path.join(__dirname, "public", file))));
  }
  fastify.route({
    method: ["GET", "POST"],
    url: "/twiml",
    handler: async (request, reply) => {
      if (!validateTwilioSignature(request)) return reply.code(403).send({ error: "Invalid Twilio signature" });
      return reply.type("text/xml").send(buildTwiml());
    },
  });

  fastify.register(async (instance) => {
    instance.get("/ws", { websocket: true }, (socket) => {
      let session = null;
      let controller = null;
      let generation = 0;

      const runTurn = async () => {
        if (!session || session.messages.at(-1)?.role !== "user" || session.busy) return;
        const current = session;
        const turn = ++generation;
        controller = new AbortController();
        current.busy = true;
        try {
          const reply = await agent.reply({
            messages: current.messages,
            caller: current.caller,
            callSid: current.callSid,
            signal: controller.signal,
          });
          if (turn !== generation) return;
          current.messages.push({ role: "assistant", content: reply });
          speak(socket, reply);
        } catch (error) {
          if (error?.name !== "AbortError" && turn === generation) {
            console.error("Voice turn failed", error);
            const fallback = "I hit a dispatch-system error. I have not changed the load. Please call back or ask for a human dispatcher.";
            current.messages.push({ role: "assistant", content: fallback });
            speak(socket, fallback);
          }
        } finally {
          if (turn === generation) current.busy = false;
        }
      };

      socket.on("message", (data) => {
        let message;
        try {
          message = JSON.parse(String(data));
        } catch {
          safeSend(socket, { type: "text", token: "I could not read that message.", last: true });
          return;
        }

        if (message.type === "setup") {
          session = {
            callSid: message.callSid || `local-${Date.now()}`,
            caller: message.from || "unknown",
            messages: [],
            busy: false,
          };
          return;
        }

        if (!session) return;
        if (message.type === "prompt" && message.voicePrompt) {
          if (controller) controller.abort();
          generation += 1;
          session.busy = false;
          session.messages.push({ role: "user", content: String(message.voicePrompt).slice(0, 2000) });
          void runTurn();
          return;
        }

        if (message.type === "interrupt") {
          controller?.abort();
          generation += 1;
          session.busy = false;
          return;
        }

        if (message.type === "error") console.error("Conversation Relay error", message);
      });

      socket.on("close", () => controller?.abort());
    });
  });

  fastify.setErrorHandler((error, request, reply) => {
    request.log.error(error);
    reply.code(500).send({ error: "Internal server error" });
  });

  return fastify;
}

async function start() {
  const store = new DispatchStore();
  const app = buildServer({ store });
  const port = Number(process.env.PORT || 8080);
  await app.listen({ host: "0.0.0.0", port });
  console.log(`ClearRoad listening on http://localhost:${port}`);
  console.log(`Twilio webhook: https://${publicHost() || "YOUR_TUNNEL"}/twiml`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  start().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
