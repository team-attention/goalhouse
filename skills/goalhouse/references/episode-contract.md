# Goal Episode Contract

Goalhouse is an append-only local event ledger. It complements native Codex Goal; it does not replace or mutate Codex's goal database.

## Identity

Native history has no stable exposed goal ID across sequential goals in one task. Use:

```text
episode_id = thread_id + ":" + native_created_at
```

Never key only by thread ID.

## Allowed events

- `native_snapshot`: redacted native objective, lifecycle state, aggregate tokens/time, thread and opaque rollout basename.
- `checkpoint`: gate, status, artifact delta, evidence locators, missing evidence, next action.

Snapshots and checkpoints append. Readers reduce them into current episode state. Do not rewrite a failed or blocked predecessor to make a later run look clean.

## Privacy boundary

- Default store: `${GOALHOUSE_HOME:-~/.local/share/goalhouse}/episodes.jsonl`.
- Directory mode: `0700`; file mode: `0600`.
- Scan only native Goal tool calls and their result envelopes. Never copy ordinary user or assistant messages.
- Store locators and redacted summaries, not transcript bodies, credentials, contacts, or private artifact payloads.
- Obvious email, phone, and token patterns are redacted during sync. This is defense in depth, not permission to publish the ledger.
- Live ledgers must never enter Git. Tests use synthetic fixtures.

## Retrieval boundary

Recall can suggest decomposition, cost expectations, verification gates, and routing. It cannot transfer authority, consent, secrets, or external-action permission from an older episode.

## Lifecycle gaps

Native `get_goal` may later return null and one task can host multiple sequential goals. Keep the last observed native snapshot, label missing terminal state honestly, and create a new episode for a different `createdAt` value.
