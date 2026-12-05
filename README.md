# ClearRoad Voice Dispatch

ClearRoad is a hands-free dispatch line for independent truck drivers. It uses Twilio Conversation Relay and an LLM with tools to read a load, clarify a driver update, read the interpreted facts back, and record a change only after explicit confirmation.

The project is built for **Track 1: The Voice AI Agent** in the Twilio Voice AI Hackathon.

## The problem

Drivers often need to report an ETA, location, temperature, delay, or issue while away from a screen. Generic support bots create a different problem: they sound confident even when they do not have a verified load state. A dispatch update that is invented or ambiguous can trigger the wrong customer promise or leave a real exception unowned.

ClearRoad is deliberately evidence-safe:

- It reads the load before discussing it.
- It asks one question at a time and tolerates interruptions.
- It reads back the update and requires a spoken confirmation before writing.
- It never promises dispatch acceptance, appointment clearance, payment, or safety certification.
- It queues safety and mechanical issues for a human dispatcher.
- Unknown callers and unsupported requests get a human handoff rather than fabricated context.

All demo loads are synthetic.

## What is implemented

- Twilio `<ConversationRelay>` webhook and WebSocket integration.
- OpenAI tool-calling agent with a constrained dispatch policy.
- Four tools: load lookup, confirmed update, issue escalation, and human handoff.
- In-memory operational store with an audit trail.
- Interruption handling and turn cancellation on the WebSocket.
- Responsive dispatch console and browser voice-flow simulator.
- Optional webhook signature validation.
- Deterministic local agent for testing without API credentials.
- Unit and HTTP integration tests.

## Quick start

Requires Node.js 22 or newer.

```bash
npm install
npm test
npm run check
npm run demo
npm start
```

Open <http://localhost:8080>. Without an OpenAI key, the dashboard uses the deterministic local agent so the complete confirmation flow remains testable.

## Live Conversation Relay setup

1. Create a Twilio account and redeem the hackathon promo credit. Conversation Relay requires an upgraded account.
2. Copy `.env.example` to `.env` and set `OPENAI_API_KEY` and `OPENAI_MODEL`.
3. Start an HTTPS tunnel: `ngrok http 8080`.
4. Set `PUBLIC_HOST` to the tunnel host, such as `abc123.ngrok.app`.
5. Start the server with `npm start`.
6. On the Twilio phone number, set the incoming call webhook to `https://<PUBLIC_HOST>/twiml` using HTTP POST or GET.
7. Call the number and use the phrase: “Load LP-1042 is delayed by traffic near Elizabethtown. ETA six thirty.”
8. Confirm only after ClearRoad reads the update back.

The app derives `wss://${PUBLIC_HOST}/ws` for Conversation Relay. Set `PUBLIC_WSS_URL` when the deployed WebSocket endpoint has a different path.

## Architecture

```text
phone caller
    │
    ▼
Twilio Conversation Relay
  speech-to-text · turn-taking · interruption · text-to-speech
    │  WebSocket text events
    ▼
ClearRoad server
    │
    ├── dispatch policy + OpenAI tool calls
    ├── validated in-memory load store
    ├── audit trail
    └── human-review queue
```

The model receives only the current call transcript and the tool schemas. A write is rejected in the server if `confirmed` is not exactly `true`, even if the model tries to call the tool earlier.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the event flow and failure handling.

## Demo commands

```bash
npm run demo
```

This prints a complete three-turn driver interaction and the resulting audit event without making an external API call.

## Environment

| Variable | Purpose |
| --- | --- |
| `PUBLIC_HOST` | Public HTTPS host Twilio uses to reach the app |
| `PUBLIC_WSS_URL` | Optional explicit Conversation Relay WebSocket URL |
| `PORT` | Local HTTP port, default `8080` |
| `OPENAI_API_KEY` | Enables the live LLM agent; omitted means local deterministic mode |
| `OPENAI_MODEL` | Tool-capable OpenAI model, default `gpt-4.1-mini` |
| `TWILIO_AUTH_TOKEN` | Enables webhook signature validation |
| `ALLOW_UNSIGNED_WEBHOOKS` | Local-only override for simulator tests |

Never commit `.env` files, Twilio auth tokens, OpenAI keys, or phone numbers intended to remain private.

## Container deployment

The included Dockerfile is designed for a long-lived WebSocket host such as Fly.io, Render, Railway, or a standard VPS:

```bash
docker build -t clearroad-voice-dispatch .
docker run --rm -p 8080:8080 --env-file .env clearroad-voice-dispatch
```

The public host must support WebSocket upgrades and remain available during judging. Set `PUBLIC_HOST` to the deployed host before configuring the Twilio webhook.

## Safety and scope

ClearRoad is a hackathon prototype, not an emergency-dispatch service. It does not determine whether a vehicle is safe to operate, promise a delivery window, or replace a human dispatcher. For immediate danger, the agent directs the caller to emergency services and queues a factual escalation.

The starter structure was adapted from Kelley Robinson's MIT-licensed Conversation Relay demo. See [LICENSE](LICENSE).
