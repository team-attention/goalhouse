# Goalhouse Orchestration Protocol

## Plane 1 — within one Codex session

Sol sends each worker a bounded contract:

```yaml
owner: terra | luna
objective: one coherent lane
allowed_inputs: exact files or locators
owned_outputs: exact file/module or read-only responsibility
done_when: observable checks
stop_rule: when to return instead of expanding scope
return: artifact + verification + blocker
```

Run independent lanes concurrently. Sol keeps integration context and is the only role that decides whether the parent Goal is complete. Enforce this by denying Goal mutation tools to workers when the host supports it. Without host caller attestation, describe Sol-only closure as best-effort policy rather than proven provenance.

Terra is the default builder/analyst/verifier. Luna is for high-volume, easy-to-check work when Luna is actually exposed by the runtime. A missing Luna route is a capability fact, not a reason to pretend another model is Luna.

## Plane 2 — across Codex tasks

The Home or Command Center sends a bounded envelope:

```yaml
objective: exact bounded outcome
route_key: domain × privacy_class × workspace_root × task_kind
allowed_input_locators: []
expected_artifact: {type, allowed_output_prefix}
authority: {read, write, external_action}
done_when: []
stop_rule: explicit impasse or review boundary
return: {status, artifact_locators, evidence_boundary, decision_needed, next_review}
```

Home does not research, code, draft, or edit the substantive artifact. It checks live task state, reuses only a compatible route, sends the handoff, waits on compact status, and returns the receipt.

Execute the host-tool flow in this order:

1. list or resolve the named target;
2. read compact live state immediately before reuse;
3. compute the exact route-tuple decision with `scripts/routing.ts` semantics;
4. quarantine and create a successor only with creation authority, otherwise send one bounded handoff;
5. perform one bounded compact wait;
6. validate a receipt containing only `taskId`, `status`, `artifactLocators`, `evidenceBoundary`, `decisionNeeded`, and `nextReview`.

Receipt text is intentionally non-expressive: `evidenceBoundary`, `decisionNeeded`, and `nextReview` are closed enums, while `artifactLocators` accepts locators only. Put substantive details in the destination artifact, never in the cross-task receipt.

For `client-confidential` and `legal-private`, global episode recall is opt-in. `sync` requires both an approved explicit `--root` and a dedicated `--store`; it never falls back to global roots. Use only an approved route-specific ledger or no history.

## Task creation boundary

Creating a Codex task makes user-visible state. Only create one when:

- the user explicitly asks to create/split/control another task; or
- the current Command Center has explicit standing authority from the user.

Otherwise reuse a compatible existing task or remain in-session. Feature-detect list/read/send/wait/create tools; do not invent unavailable tool names.

## Context and privacy drift

Do not reuse a task merely because its title matches. A route conflict, mixed client context, privacy-class change, workspace mismatch, or incompatible authority means the route is quarantined. Pass only approved locators into a clean successor.
