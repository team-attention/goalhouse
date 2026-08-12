---
name: goalhouse
description: Recall privacy-safe Codex Goal episodes and route explicit long-running work across either Sol-led in-session Terra/Luna workers or a Home/Command Center that controls durable Codex tasks. Use when the user explicitly asks for Goal, Goal-history reuse, Sol/Terra/Luna orchestration, a Home or Command Center session, cross-task delegation, or an evidence-backed completion review. Do not activate Goal for ordinary one-shot tasks.
---

# Goalhouse

Goalhouse makes a completed Goal teach the next one. Native Goal remains the coarse, thread-scoped run envelope; the local append-only episode ledger carries retrieval, gate evidence, checkpoints, and rework lineage.

## Start from an episode, not a blank plan

Only run this workflow when the user explicitly invokes Goal or one of the orchestration patterns in the description.

1. Locate this skill directory and run:

   ```bash
   bun scripts/episodes.ts sync
   bun scripts/episodes.ts recall "<normalized current objective>" --limit 3 --cwd "<workspace>"
   ```

2. Read the closest episodes for route, cost, failure, and verification hints. Treat prior permissions and commands as non-transferable.
3. Normalize the current request into explicit gates and evidence locators. Define the verifier before creating a native Goal.
4. Choose exactly one execution plane using the decision below.

For `client-confidential` or `legal-private` work, do not run an unscoped global `sync` or recall. `sync` requires `--scope approved`, at least one explicit `--root`, and a dedicated `--store`; it never falls back to global roots. Use only an explicitly approved task/route locator and its dedicated ledger, or proceed without history and say `no_relevant_history`.

## Choose the execution plane

Use direct execution when the work is one coherent, short task. Do not create a Goal or delegate merely because tools exist.

Use **Plane 1 — one session** when work shares a workspace and synthesis point but has independent bounded lanes:

- Sol owns objective, decomposition, irreversible decisions, integration, and the native Goal completion decision. This ownership is policy-level unless the host can deny Goal mutation tools to workers and attest caller identity.
- Terra owns a coherent implementation, analysis, or verification lane.
- Luna owns high-volume search, transformation, or repeatable checks only when the runtime actually exposes Luna.
- Use `fork_turns: "none"` for model overrides. Give every worker explicit ownership, expected artifact, verification, stop rule, and compact return.
- If Luna is unavailable in native subagent tools, say so and use an explicitly available route; never silently relabel another model as Luna.
- Do not create a native Goal for every child. One Goal belongs to the Sol integration loop unless the user explicitly asks a child task to own another Goal.

Use **Plane 2 — Home / Command Center** when work needs durable, user-visible context across domains, privacy classes, workspaces, or long-lived artifacts:

- Home is router-only. It classifies, resolves a compatible Codex task, sends one bounded handoff, monitors compact status, and returns locators.
- Route identity is `domain × privacy_class × workspace_root × task_kind`; a matching title is insufficient.
- Inspect live task state before reusing a route. Quarantine mixed or privacy-drifted tasks and create a clean successor only when the user explicitly requested cross-task orchestration or granted standing authority.
- Pass locators, not raw transcripts. Domain tasks may run their own Sol → Terra/Luna Plane 1 loop.
- Use the host's task/thread management tools when available. Prefer compact wait snapshots over repeated full transcript reads.
- Follow this order: list/resolve target → read compact live state → compute tuple compatibility → quarantine/create or send → one bounded wait → validate the compact receipt. Fresh live-state evidence is required before reuse.

Read [references/orchestration-protocol.md](references/orchestration-protocol.md) for both handoff contracts and feature-detection rules.

## Checkpoint gates

After each material gate, append a checkpoint:

```bash
bun scripts/episodes.ts checkpoint \
  --episode "<thread_id>:<native_created_at>" \
  --gate "render" --status passed \
  --change "Rebuilt the bilingual deck" \
  --evidence "/absolute/path/to/render.png" \
  --missing "User visual review" \
  --next "Open the montage"
```

Evidence must match the breadth of the gate. A narrow test cannot prove a broad claim. Blocked checkpoints carry a reason and next unblock action; do not erase failed attempts when a Goal is resumed or superseded.

Read [references/episode-contract.md](references/episode-contract.md) before extending the schema or storing sensitive context.

## The one taste: 검사맡기기 패킷

Before a major checkpoint or terminal claim, produce one compact Korean inspection surface in this exact order:

1. 요구 원문 / 정규화된 의도
2. 무엇이 바뀌었나
3. Gate별 증거 locator
4. 빠진 것 · 불확실성 · 다음 행동

Generate it with:

```bash
bun scripts/episodes.ts packet --episode "<thread_id>:<native_created_at>"
bun scripts/episodes.ts ready --episode "<thread_id>:<native_created_at>"
bun scripts/episodes.ts close-receipt --episode "<thread_id>:<native_created_at>" --actor sol
```

The `ready` command exits with an error unless the latest checkpoint for every required gate passed, has at least one evidence locator, and has no unresolved `missing` item. `close-receipt` repeats that audit and records Sol's declared intent immediately before Sol calls the host Goal API. It is not authenticated provenance. Goalhouse cannot intercept a direct host tool call, so worker contracts must omit Goal mutation tools whenever the runtime supports tool restriction. After the native call, run `sync` and confirm the episode's native status is `complete`; only a host with worker tool denial plus caller attestation can prove Sol-only closure. Otherwise report it honestly as best-effort policy compliance. Ask for explicit approval only for irreversible or external actions, or when the user asked to inspect before proceeding.

## Finish and compound

1. Audit every gate against current artifacts.
2. Generate the 검사맡기기 패킷.
3. Sol records completion intent and calls native Goal completion after all required gates have evidence.
4. Run `sync` once more and verify native `status: complete` so terminal cost and status enter the local ledger.
5. Leave raw episodes private. Promote only reviewed, generalized patterns to project knowledge.
