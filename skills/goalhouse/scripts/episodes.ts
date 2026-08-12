#!/usr/bin/env bun

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { chmod, mkdir, readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";

export type GoalStatus = "active" | "paused" | "blocked" | "usage_limited" | "budget_limited" | "complete" | string;

export interface GoalEpisode {
  episodeId: string;
  threadId: string;
  createdAt: number;
  updatedAt: number;
  objective: string;
  status: GoalStatus;
  tokensUsed: number;
  timeUsedSeconds: number;
  cwd?: string;
  sourceRollout: string;
  syncHash: string;
  episodeSequence?: number;
  supersedesEpisodeId?: string;
}

export interface CheckpointInput {
  episodeId: string;
  gate: string;
  required?: boolean;
  status: "pending" | "passed" | "failed" | "blocked";
  changes: string[];
  evidence: string[];
  missing: string[];
  nextAction: string;
}

interface NativeSnapshotEvent {
  schemaVersion: "1.0";
  eventType: "native_snapshot";
  recordedAt: string;
  episode: GoalEpisode;
}

interface CheckpointEvent extends CheckpointInput {
  schemaVersion: "1.0";
  eventType: "checkpoint";
  recordedAt: string;
}

interface CompletionReceiptEvent {
  schemaVersion: "1.0";
  eventType: "completion_receipt";
  recordedAt: string;
  episodeId: string;
  actor: "sol";
  nativeAction: "update_goal:complete";
}

type LedgerEvent = NativeSnapshotEvent | CheckpointEvent | CompletionReceiptEvent;

export interface Ledger {
  episodes: Map<string, GoalEpisode>;
  checkpoints: Map<string, CheckpointEvent[]>;
  completions: Map<string, CompletionReceiptEvent>;
  fingerprints: Set<string>;
}

interface NativeGoal {
  threadId: string;
  objective: string;
  status: GoalStatus;
  tokensUsed?: number;
  timeUsedSeconds?: number;
  createdAt: number;
  updatedAt?: number;
}

const DEFAULT_HOME = process.env.GOALHOUSE_HOME
  ? resolve(process.env.GOALHOUSE_HOME)
  : join(homedir(), ".local", "share", "goalhouse");
export const DEFAULT_STORE = join(DEFAULT_HOME, "episodes.jsonl");

function redactText(value: string): string {
  return value
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]")
    .replace(/\b(?:sk|rk|pk|ghp|github_pat)-[A-Za-z0-9_-]{16,}\b/g, "[REDACTED_SECRET]")
    .replace(/\b(?:\+?82[- ]?)?0?1[016789][ -]?\d{3,4}[ -]?\d{4}\b/g, "[REDACTED_PHONE]")
    .replace(/\b(?:client|customer|partner)[-_ ]?(?:name|id)?\s*[:=]\s*[A-Za-z0-9._-]+\b/gi, "[REDACTED_CLIENT]");
}

function stableHash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 20);
}

function stripJsLiteralsAndComments(source: string): string {
  let output = "";
  let state: "code" | "single" | "double" | "template" | "line_comment" | "block_comment" = "code";
  let escaped = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    const next = source[index + 1];
    if (state === "code") {
      if (char === "/" && next === "/") {
        state = "line_comment";
        output += "  ";
        index += 1;
      } else if (char === "/" && next === "*") {
        state = "block_comment";
        output += "  ";
        index += 1;
      } else if (char === "'") {
        state = "single";
        output += " ";
      } else if (char === '"') {
        state = "double";
        output += " ";
      } else if (char === "`") {
        state = "template";
        output += " ";
      } else output += char;
      continue;
    }
    if (state === "line_comment") {
      if (char === "\n") {
        state = "code";
        output += "\n";
      } else output += " ";
      continue;
    }
    if (state === "block_comment") {
      if (char === "*" && next === "/") {
        state = "code";
        output += "  ";
        index += 1;
      } else output += char === "\n" ? "\n" : " ";
      continue;
    }
    if (escaped) {
      escaped = false;
      output += " ";
    } else if (char === "\\") {
      escaped = true;
      output += " ";
    } else if ((state === "single" && char === "'") || (state === "double" && char === '"') || (state === "template" && char === "`")) {
      state = "code";
      output += " ";
    } else output += char === "\n" ? "\n" : " ";
  }
  return output;
}

function operationFromCall(payload: Record<string, unknown>): string | undefined {
  const name = String(payload.name ?? "");
  if (["create_goal", "get_goal", "update_goal"].includes(name)) return name;
  const input = stripJsLiteralsAndComments(String(payload.input ?? payload.arguments ?? ""));
  for (const operation of ["create_goal", "get_goal", "update_goal"]) {
    if (new RegExp(`\\btools\\.${operation}\\s*\\(`).test(input)) return operation;
  }
  return undefined;
}

function outputText(output: unknown): string {
  if (typeof output === "string") return output;
  if (Array.isArray(output)) {
    return output
      .map((item) => (item && typeof item === "object" && "text" in item ? String((item as { text: unknown }).text) : JSON.stringify(item)))
      .join("\n");
  }
  return output == null ? "" : JSON.stringify(output);
}

function balancedObjects(text: string): unknown[] {
  const found: unknown[] = [];
  for (let start = 0; start < text.length; start += 1) {
    if (text[start] !== "{") continue;
    let depth = 0;
    let quoted = false;
    let escaped = false;
    for (let index = start; index < text.length; index += 1) {
      const char = text[index];
      if (quoted) {
        if (escaped) escaped = false;
        else if (char === "\\") escaped = true;
        else if (char === '"') quoted = false;
        continue;
      }
      if (char === '"') quoted = true;
      else if (char === "{") depth += 1;
      else if (char === "}") {
        depth -= 1;
        if (depth === 0) {
          try {
            found.push(JSON.parse(text.slice(start, index + 1)));
            start = index;
          } catch {
            // Tool output can wrap JSON in prose; try the next opening brace.
          }
          break;
        }
      }
    }
  }
  return found;
}

function findNativeGoal(value: unknown): NativeGoal | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  if (record.goal && typeof record.goal === "object") {
    const goal = record.goal as Record<string, unknown>;
    if (typeof goal.threadId === "string" && typeof goal.objective === "string" && typeof goal.createdAt === "number") {
      return goal as unknown as NativeGoal;
    }
  }
  for (const child of Object.values(record)) {
    const result = findNativeGoal(child);
    if (result) return result;
  }
  return undefined;
}

function goalFromOutput(output: unknown): NativeGoal | undefined {
  for (const candidate of balancedObjects(outputText(output))) {
    const goal = findNativeGoal(candidate);
    if (goal) return goal;
  }
  return undefined;
}

export async function scanRollout(filePath: string): Promise<GoalEpisode[]> {
  const calls = new Map<string, string>();
  const snapshots = new Map<string, GoalEpisode>();
  let cwd: string | undefined;
  const lines = createInterface({ input: createReadStream(filePath), crlfDelay: Infinity });

  for await (const line of lines) {
    let entry: any;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (entry.type === "session_meta" && typeof entry.payload?.cwd === "string") cwd = entry.payload.cwd;
    if (entry.type !== "response_item" || !entry.payload) continue;
    const payload = entry.payload as Record<string, unknown>;
    const kind = String(payload.type ?? "");
    const callId = String(payload.call_id ?? "");

    if (kind === "function_call" || kind === "custom_tool_call") {
      const operation = operationFromCall(payload);
      if (operation && callId) calls.set(callId, operation);
      continue;
    }
    if (!kind.endsWith("_output") || !callId || !calls.has(callId)) continue;
    const goal = goalFromOutput(payload.output);
    if (!goal) continue;

    const core = {
      episodeId: `${goal.threadId}:${goal.createdAt}`,
      threadId: goal.threadId,
      createdAt: goal.createdAt,
      updatedAt: goal.updatedAt ?? goal.createdAt,
      objective: redactText(goal.objective),
      status: goal.status,
      tokensUsed: goal.tokensUsed ?? 0,
      timeUsedSeconds: goal.timeUsedSeconds ?? 0,
      cwd,
      sourceRollout: basename(filePath),
    };
    const episode: GoalEpisode = { ...core, syncHash: stableHash(core) };
    const previous = snapshots.get(episode.episodeId);
    if (!previous || episode.updatedAt >= previous.updatedAt) snapshots.set(episode.episodeId, episode);
  }
  return [...snapshots.values()];
}

async function ensureStore(store: string): Promise<void> {
  await mkdir(dirname(store), { recursive: true, mode: 0o700 });
  await chmod(dirname(store), 0o700);
}

async function appendEvent(store: string, event: LedgerEvent): Promise<void> {
  await ensureStore(store);
  const file = Bun.file(store);
  const existing = (await file.exists()) ? await file.text() : "";
  await Bun.write(store, `${existing}${JSON.stringify(event)}\n`);
  await chmod(store, 0o600);
}

export async function loadLedger(store = DEFAULT_STORE): Promise<Ledger> {
  const ledger: Ledger = { episodes: new Map(), checkpoints: new Map(), completions: new Map(), fingerprints: new Set() };
  let content = "";
  try {
    content = await readFile(store, "utf8");
  } catch (error: any) {
    if (error?.code === "ENOENT") return ledger;
    throw error;
  }
  for (const line of content.split("\n")) {
    if (!line.trim()) continue;
    let event: LedgerEvent;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (event.eventType === "native_snapshot") {
      ledger.fingerprints.add(event.episode.syncHash);
      const prior = ledger.episodes.get(event.episode.episodeId);
      if (!prior || event.episode.updatedAt >= prior.updatedAt) ledger.episodes.set(event.episode.episodeId, event.episode);
    } else if (event.eventType === "checkpoint") {
      const list = ledger.checkpoints.get(event.episodeId) ?? [];
      list.push(event);
      ledger.checkpoints.set(event.episodeId, list);
    } else if (event.eventType === "completion_receipt") {
      ledger.completions.set(event.episodeId, event);
    }
  }
  return ledger;
}

export async function syncRollouts(files: string[], store = DEFAULT_STORE): Promise<{ scanned: number; found: number; appended: number }> {
  const ledger = await loadLedger(store);
  let found = 0;
  let appended = 0;
  for (const file of files) {
    const episodes = await scanRollout(file);
    found += episodes.length;
    for (const episode of episodes) {
      if (ledger.fingerprints.has(episode.syncHash)) continue;
      await appendEvent(store, { schemaVersion: "1.0", eventType: "native_snapshot", recordedAt: new Date().toISOString(), episode });
      ledger.fingerprints.add(episode.syncHash);
      appended += 1;
    }
  }
  return { scanned: files.length, found, appended };
}

function tokens(value: string): Set<string> {
  const normalized = value.toLocaleLowerCase().normalize("NFKC");
  const terms = normalized.match(/[a-z0-9_-]{2,}|[가-힣]{2,}/g) ?? [];
  const result = new Set(terms);
  for (const term of terms.filter((term) => /[가-힣]/.test(term))) {
    for (let index = 0; index < term.length - 1; index += 1) result.add(term.slice(index, index + 2));
  }
  return result;
}

function similarity(left: Set<string>, right: Set<string>): number {
  const intersection = [...left].filter((term) => right.has(term)).length;
  const union = new Set([...left, ...right]).size;
  return union ? intersection / union : 0;
}

export function recallEpisodes(episodes: GoalEpisode[], query: string, limit = 3, cwd?: string) {
  const queryTokens = tokens(query);
  const linked = episodes.map((episode) => ({ ...episode }));
  const byThread = new Map<string, GoalEpisode[]>();
  for (const episode of linked) {
    const group = byThread.get(episode.threadId) ?? [];
    group.push(episode);
    byThread.set(episode.threadId, group);
  }
  for (const threadEpisodes of byThread.values()) {
    threadEpisodes.sort((left, right) => left.createdAt - right.createdAt);
    threadEpisodes.forEach((episode, index) => {
      episode.episodeSequence = index + 1;
      if (index > 0) episode.supersedesEpisodeId = threadEpisodes[index - 1].episodeId;
    });
  }
  const ranked = linked
    .map((episode) => {
      let score = similarity(queryTokens, tokens(episode.objective));
      if (episode.status === "complete") score += 0.04;
      if (cwd && episode.cwd === cwd) score += 0.12;
      return { episode, score: Number(score.toFixed(4)), relation: "direct" as "direct" | "same-thread-lineage" };
    })
    .sort((a, b) => b.score - a.score || b.episode.updatedAt - a.episode.updatedAt);
  if (!ranked.length || limit < 1 || ranked[0].score <= 0.04) return [];

  const result = [ranked[0]];
  const seen = new Set([ranked[0].episode.episodeId]);
  if (ranked[0].score > 0.04 && limit > 1) {
    const sibling = linked
      .filter((episode) => episode.threadId === ranked[0].episode.threadId && !seen.has(episode.episodeId))
      .sort((left, right) => Math.abs(left.createdAt - ranked[0].episode.createdAt) - Math.abs(right.createdAt - ranked[0].episode.createdAt))[0];
    if (sibling) {
      result.push({ episode: sibling, score: ranked[0].score, relation: "same-thread-lineage" });
      seen.add(sibling.episodeId);
    }
  }
  for (const candidate of ranked) {
    if (result.length >= limit) break;
    if (!seen.has(candidate.episode.episodeId)) {
      result.push(candidate);
      seen.add(candidate.episode.episodeId);
    }
  }
  return result;
}

export async function appendCheckpoint(store: string, input: CheckpointInput): Promise<void> {
  const ledger = await loadLedger(store);
  if (!ledger.episodes.has(input.episodeId)) throw new Error(`Unknown episode: ${input.episodeId}`);
  const sanitized = {
    ...input,
    changes: input.changes.map(redactText),
    evidence: input.evidence.map(redactText),
    missing: input.missing.map(redactText),
    nextAction: redactText(input.nextAction),
  };
  await appendEvent(store, { schemaVersion: "1.0", eventType: "checkpoint", recordedAt: new Date().toISOString(), ...sanitized });
}

export function assertCompletable(ledger: Ledger, episodeId: string): { ready: true; gates: number } {
  if (!ledger.episodes.has(episodeId)) throw new Error(`Unknown episode: ${episodeId}`);
  const checkpoints = ledger.checkpoints.get(episodeId) ?? [];
  const latestByGate = new Map<string, CheckpointEvent>();
  for (const checkpoint of checkpoints) latestByGate.set(checkpoint.gate, checkpoint);
  const required = [...latestByGate.values()].filter((item) => item.required !== false);
  const reasons: string[] = [];
  if (!required.length) reasons.push("no required gates recorded");
  for (const gate of required) {
    if (gate.status !== "passed") reasons.push(`${gate.gate}: status=${gate.status}`);
    if (!gate.evidence.length) reasons.push(`${gate.gate}: no evidence locator`);
    if (gate.missing.length) reasons.push(`${gate.gate}: unresolved=${gate.missing.join(", ")}`);
  }
  if (reasons.length) throw new Error(`Episode ${episodeId} is not completable: ${reasons.join("; ")}`);
  return { ready: true, gates: required.length };
}

export async function appendCompletionReceipt(store: string, input: { episodeId: string; actor: "sol"; nativeAction: "update_goal:complete" }): Promise<void> {
  if (input.actor !== "sol") throw new Error("Sol-only completion receipt rejected");
  const ledger = await loadLedger(store);
  assertCompletable(ledger, input.episodeId);
  await appendEvent(store, { schemaVersion: "1.0", eventType: "completion_receipt", recordedAt: new Date().toISOString(), ...input });
}

function bullet(values: string[], empty: string): string {
  return values.length ? values.map((value) => `- ${value}`).join("\n") : `- ${empty}`;
}

export function buildInspectionPacket(ledger: Ledger, episodeId: string): string {
  const episode = ledger.episodes.get(episodeId);
  if (!episode) throw new Error(`Unknown episode: ${episodeId}`);
  const checkpoints = ledger.checkpoints.get(episodeId) ?? [];
  const changes = checkpoints.flatMap((item) => item.changes);
  const missing = checkpoints.flatMap((item) => item.missing);
  const nextAction = [...checkpoints].reverse().find((item) => item.nextAction)?.nextAction ?? "다음 gate를 정의합니다.";
  const evidence = checkpoints.flatMap((item) => item.evidence.map((locator) => `[${item.gate} · ${item.status}] ${locator}`));
  let readiness = "YES";
  try {
    assertCompletable(ledger, episodeId);
  } catch {
    readiness = "NO · 완료 선언 금지";
  }
  return [
    "# 검사맡기기 패킷",
    `완료 준비: ${readiness}`,
    "",
    "## 1. 요구 원문 / 정규화된 의도",
    episode.objective,
    "",
    "## 2. 무엇이 바뀌었나",
    bullet(changes, "기록된 변경점 없음"),
    "",
    "## 3. Gate별 증거 locator",
    bullet(evidence, "기록된 증거 없음 — 완료 선언 금지"),
    "",
    "## 4. 빠진 것 · 불확실성 · 다음 행동",
    bullet(missing, "기록된 미확실성 없음"),
    `- 다음 행동: ${nextAction}`,
  ].join("\n");
}

async function discoverJsonl(root: string): Promise<string[]> {
  const result: string[] = [];
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    return result;
  }
  for (const entry of entries) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) result.push(...(await discoverJsonl(path)));
    else if (entry.isFile() && entry.name.endsWith(".jsonl")) result.push(path);
  }
  return result;
}

function flag(args: string[], name: string, fallback?: string): string | undefined {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
}

function multiFlag(args: string[], name: string): string[] {
  return args.flatMap((value, index) => (value === name && args[index + 1] ? [args[index + 1]] : []));
}

function withoutFlags(args: string[]): string[] {
  const takesValue = new Set(["--store", "--root", "--limit", "--cwd", "--episode", "--gate", "--status", "--change", "--evidence", "--missing", "--next", "--privacy-class", "--scope", "--actor"]);
  const result: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    if (takesValue.has(args[index])) index += 1;
    else if (!args[index].startsWith("--")) result.push(args[index]);
  }
  return result;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}

function usage(): never {
  console.error(`Goalhouse\n\nCommands:\n  sync [--root PATH] [--store PATH] [--privacy-class CLASS --scope approved]\n  recall QUERY [--limit 3] [--cwd PATH] [--store PATH] [--privacy-class CLASS --scope approved]\n  stats [--store PATH]\n  checkpoint --episode ID --gate ID --status passed --change TEXT --evidence LOCATOR --missing TEXT --next TEXT\n  packet --episode ID [--store PATH]\n  ready --episode ID [--store PATH]\n  close-receipt --episode ID --actor sol [--store PATH]\n  doctor [--store PATH]`);
  process.exit(2);
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const store = resolve(flag(args, "--store", DEFAULT_STORE)!);
  const privacyClass = flag(args, "--privacy-class");
  if ((command === "sync" || command === "recall") && ["client-confidential", "legal-private"].includes(privacyClass ?? "") && flag(args, "--scope") !== "approved") {
    throw new Error(`${privacyClass} history access requires --scope approved and an explicitly scoped --root/--store`);
  }
  if ((command === "sync" || command === "recall") && ["client-confidential", "legal-private"].includes(privacyClass ?? "") && !args.includes("--store")) {
    throw new Error(`${privacyClass} history access requires a dedicated --store`);
  }
  if (command === "sync" && ["client-confidential", "legal-private"].includes(privacyClass ?? "") && multiFlag(args, "--root").length === 0) {
    throw new Error(`${privacyClass} sync requires at least one explicit --root; global session roots are forbidden`);
  }
  if (command === "sync") {
    const roots = multiFlag(args, "--root");
    const defaultRoots = [join(homedir(), ".codex", "sessions"), join(homedir(), ".codex", "archived_sessions")];
    const files = (await Promise.all((roots.length ? roots : defaultRoots).map((root) => discoverJsonl(resolve(root))))).flat();
    console.log(JSON.stringify({ store, ...(await syncRollouts(files, store)) }, null, 2));
  } else if (command === "recall") {
    const query = withoutFlags(args).join(" ").trim();
    if (!query) usage();
    const ledger = await loadLedger(store);
    console.log(JSON.stringify(recallEpisodes([...ledger.episodes.values()], query, Number(flag(args, "--limit", "3")), flag(args, "--cwd")), null, 2));
  } else if (command === "stats") {
    const ledger = await loadLedger(store);
    const episodes = [...ledger.episodes.values()];
    const complete = episodes.filter((episode) => episode.status === "complete");
    console.log(JSON.stringify({ episodes: episodes.length, complete: complete.length, blocked: episodes.filter((episode) => episode.status === "blocked").length, medianTokens: median(complete.map((episode) => episode.tokensUsed)), medianSeconds: median(complete.map((episode) => episode.timeUsedSeconds)), checkpoints: [...ledger.checkpoints.values()].flat().length }, null, 2));
  } else if (command === "checkpoint") {
    const episodeId = flag(args, "--episode");
    const gate = flag(args, "--gate");
    const status = flag(args, "--status") as CheckpointInput["status"] | undefined;
    if (!episodeId || !gate || !status || !["pending", "passed", "failed", "blocked"].includes(status)) usage();
    await appendCheckpoint(store, { episodeId, gate, status, changes: multiFlag(args, "--change"), evidence: multiFlag(args, "--evidence"), missing: multiFlag(args, "--missing"), nextAction: flag(args, "--next", "Define the next gate")! });
    console.log(JSON.stringify({ appended: true, episodeId, gate, store }, null, 2));
  } else if (command === "packet") {
    const episodeId = flag(args, "--episode");
    if (!episodeId) usage();
    console.log(buildInspectionPacket(await loadLedger(store), episodeId));
  } else if (command === "ready") {
    const episodeId = flag(args, "--episode");
    if (!episodeId) usage();
    console.log(JSON.stringify(assertCompletable(await loadLedger(store), episodeId), null, 2));
  } else if (command === "close-receipt") {
    const episodeId = flag(args, "--episode");
    const actor = flag(args, "--actor");
    if (!episodeId || actor !== "sol") throw new Error("close-receipt is Sol-only and requires --actor sol");
    await appendCompletionReceipt(store, { episodeId, actor: "sol", nativeAction: "update_goal:complete" });
    console.log(JSON.stringify({ ready: true, actor: "sol", next: "Sol may now call update_goal with status complete" }, null, 2));
  } else if (command === "doctor") {
    const ledger = await loadLedger(store);
    console.log(JSON.stringify({ ok: true, runtime: `bun ${Bun.version}`, store, episodes: ledger.episodes.size, basename: basename(store) }, null, 2));
  } else usage();
}

if (import.meta.main) await main();
