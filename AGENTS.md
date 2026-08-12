# Goalhouse

- Use Bun for scripts, tests, and package management.
- Write a failing test before changing runtime behavior.
- Keep live Goal episodes outside Git. Never add session transcripts, populated ledgers, credentials, contact data, or private artifact payloads.
- Sol owns goal lifecycle, synthesis, and completion. Workers own only bounded artifacts and verification.
- Treat Codex task creation as user-visible state: create another task only when the user explicitly asks for cross-task orchestration or has granted standing authority in that Command Center.
- Run `bun test`, the skill validator, and the Archify showcase checks before reporting completion.
