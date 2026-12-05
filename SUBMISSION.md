# Twilio Voice AI Hackathon submission

## Track

Track 1: The Voice AI Agent

## One-line pitch

ClearRoad gives independent truck drivers a hands-free check-in line that reads back facts and records updates only after explicit confirmation.

## Description

Truck drivers need to report changing ETAs, locations, temperatures, and exceptions while away from a screen. A generic voice assistant can sound fluent while silently inventing a load state, promised time, or dispatch decision.

ClearRoad is a tool-first voice dispatcher built with Twilio Conversation Relay. It reads the current load before speaking, asks one useful question at a time, tolerates interruptions, and requires an explicit spoken confirmation before changing anything. A server-side guard rejects any write that the model attempts before confirmation.

When a caller reports a safety or mechanical issue, ClearRoad tells them to stop safely and contact emergency services when appropriate, then queues the exact report for a human dispatcher. If the load cannot be identified or the caller asks for a person, the agent creates a human handoff instead of guessing.

The submitted dashboard uses synthetic freight data and shows every update or escalation in an audit trail.

## Built with

- Twilio Conversation Relay
- OpenAI tool calling
- Node.js and Fastify
- WebSockets
- HTML, CSS, and browser JavaScript

## Links

- Code repository: https://github.com/kylosonic/clearroad-voice-dispatch
- Demo video: `TO_BE_FILLED_AFTER_YOUTUBE_UPLOAD`
- Testing phone number: `TO_BE_FILLED_AFTER_TWILIO_PROVISIONING`
- Hosted dashboard: `TO_BE_FILLED_AFTER_DEPLOYMENT`

## Judge test script

1. Call the testing phone number.
2. Say: “Load LP-1042 is delayed by traffic near Elizabethtown. ETA six thirty.”
3. Confirm the read-back by saying: “Yes, that is correct.”
4. Open the dashboard and verify the load became delayed and a `driver_update` event appeared.
5. Call again and say: “LP-1042 has smoke coming from a brake. I am on the shoulder.”
6. Verify ClearRoad gives the safety response, does not claim resolution, and creates an `issue_escalation` event.
7. Say: “I need a person.”
8. Verify a `human_handoff_requested` event appears.

## Submission checklist

- [x] Working Conversation Relay implementation
- [x] Confirmation gate enforced outside the model
- [x] Human escalation path and audit trail
- [x] Public-code-ready open-source license
- [x] Automated tests and deterministic demo
- [ ] Create Twilio account and redeem hackathon credit
- [ ] Configure one public Twilio number
- [ ] Run a live call with OpenAI
- [ ] Publish the repository
- [ ] Deploy the dashboard and WebSocket service
- [ ] Record a public demo under three minutes
- [ ] Complete the Devpost project form
