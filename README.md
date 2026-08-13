# Goalhouse

**Every Goal comes home with evidence. The next Goal starts smarter.**

Goalhouse is a Codex skill for explicit, long-running Goals. It recalls nearby Goal episodes before planning, chooses the smallest durable orchestration plane, and compounds the outcome into the next run.

[![Goalhouse architecture — Sol, Terra, Luna, Command Center, and the episode loop](docs/architecture/goalhouse.png)](docs/architecture/goalhouse.html)

The diagram is generated from [`goalhouse.architecture.json`](docs/architecture/goalhouse.architecture.json) with [tt-a1i/archify v2.14.0](https://github.com/tt-a1i/archify/releases/tag/v2.14.0). The standalone HTML is interactive; the PNG is the README and slide-safe render.

## Why this exists

Native Codex Goal is an excellent active-run envelope, but it exposes only the current objective, status, aggregate tokens, and elapsed time. It does not preserve gate evidence, checkpoints, rework lineage, or a durable history API.

Goalhouse fills that gap without copying conversations. It scans only native Goal call/result envelopes and stores privacy-safe episode events under `${GOALHOUSE_HOME:-~/.local/share/goalhouse}` with private filesystem permissions.

An actual local reconstruction on 2026-08-12 found 42 Goal episodes: 37 complete, 3 blocked, and 2 active or unterminated. Completed runs had a median 357,713 tokens and 1,364 seconds. The lesson is not “use Goal everywhere”; it is “retrieve the costly lessons whenever Goal is explicitly chosen.”

## The two patterns

### 1. One session: Sol → Terra / Luna

Sol owns the objective, decomposition, integration, verifier, and native Goal status decision. Terra receives coherent implementation/analysis/verification lanes. Luna receives high-volume, easily checked search or transformation lanes when the runtime actually exposes Luna. Workers return `artifact + verification + blocker`; they do not each receive a micro-Goal. Sol-only closure is enforceable only when the host can deny Goal mutation tools to workers and attest the caller; otherwise Goalhouse labels it best-effort.

### 2. Command Center / Home → Codex tasks

A Home task is router-only. It resolves a task by `domain × privacy × workspace × task kind`, sends a bounded handoff, monitors compact status, and returns artifact locators. The domain task may then run its own Sol → Terra/Luna loop. Mixed or privacy-drifted tasks are quarantined instead of accumulating more context.

The pattern was calibrated against the user's long-lived Home task `019f40e2-e5ae-78b3-9d5f-f9520ad48343`: 34 days, 139 user turns, and zero native Goals. That evidence is why Home remains a durable router rather than becoming another Goal loop.

Creating a user-visible Codex task requires an explicit user request or standing Command Center authority.

## One personal taste: 검사맡기기 패킷

Before a major checkpoint or completion claim, Goalhouse renders one Korean review surface in this order:

1. 요구 원문 / 정규화된 의도
2. 무엇이 바뀌었나
3. Gate별 증거 locator
4. 빠진 것 · 불확실성 · 다음 행동

This preserves the user's habitual review sequence without turning every reversible action into an approval request.

## Quick start

```bash
bun install
bun run goalhouse sync
bun run goalhouse stats
bun run goalhouse recall "bilingual Goal presentation with Sol and Terra" --limit 3
```

Record a gate and render the inspection packet:

```bash
bun run goalhouse checkpoint \
  --episode "<thread_id>:<native_created_at>" \
  --gate render --status passed \
  --change "Rebuilt the deck" \
  --evidence "/absolute/path/to/montage.png" \
  --missing "User visual review" \
  --next "Open the montage"

bun run goalhouse packet --episode "<thread_id>:<native_created_at>"
bun run goalhouse ready --episode "<thread_id>:<native_created_at>"
bun run goalhouse close-receipt --episode "<thread_id>:<native_created_at>" --actor sol
```

## Install the skill

Clone the public repository and symlink the canonical skill into a Codex skill directory:

```bash
git clone https://github.com/team-attention/goalhouse.git
ln -s "$PWD/goalhouse/skills/goalhouse" "$HOME/.codex/skills/goalhouse"
```

The canonical skill is [`skills/goalhouse/SKILL.md`](skills/goalhouse/SKILL.md). Detailed contracts live in [`episode-contract.md`](skills/goalhouse/references/episode-contract.md) and [`orchestration-protocol.md`](skills/goalhouse/references/orchestration-protocol.md).

## Verification

```bash
bun test
bun run typecheck
uv run --with pyyaml python \
  ~/.codex/skills/.system/skill-creator/scripts/quick_validate.py \
  skills/goalhouse
```

Archify is pinned to commit `a3bf80c25a824f5d5c46dfdbfdb96cc52dd4742a` (v2.14.0) for diagram validation and delivery.

Goalhouse is MIT licensed. The generated Archify artifact retains its attribution in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
