# ClearRoad architecture

## Call flow

1. Twilio receives a call and requests `/twiml` from the app.
2. The app returns `<Connect><ConversationRelay>` with a public `wss://` endpoint.
3. Conversation Relay sends a `setup` event containing the call SID and caller number.
4. Each transcribed caller turn arrives as a `prompt` event.
5. The agent receives the call transcript, system policy, and four JSON-schema tools.
6. The model can look up a load, read it back in natural language, and later call a write tool after confirmation.
7. The server validates every write independently of the model. An unconfirmed update is rejected.
8. ClearRoad streams short text tokens back to Conversation Relay with `last: true` on the final packet.
9. The dashboard polls the load store and audit trail so a human can review what changed.

## Trust boundaries

- **Twilio → app:** Optional `X-Twilio-Signature` validation with the configured auth token.
- **Model → store:** No direct store access. The model must call a narrow tool with a strict argument schema.
- **Store:** The only code allowed to mutate a load. It validates status values, text sizes, temperature range, and explicit confirmation.
- **Human boundary:** Safety issues and callbacks are queued; they are never represented as resolved by the agent.

## Failure handling

- A new prompt cancels the active generation, matching conversational interruption behavior.
- Invalid or unknown tool calls return a structured error to the model and do not alter state.
- Model failures produce a fallback that explicitly says no load was changed.
- A webhook with an invalid signature is rejected when production validation is enabled.
- Unknown callers can request a callback without being associated with a synthetic load.

## Data lifecycle

The demo store is in memory and resets when the process restarts. It contains synthetic data only. For a production deployment, the tool boundary would be retained and the store replaced with an authenticated dispatch system. Transcript retention, PII policy, rate limits, and idempotency keys would be added before handling real operational data.
