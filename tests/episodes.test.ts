import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  appendCheckpoint,
  appendCompletionReceipt,
  assertCompletable,
  buildInspectionPacket,
  loadLedger,
  recallEpisodes,
  scanRollout,
  syncRollouts,
} from "../skills/goalhouse/scripts/episodes";

const fixture = new URL("./fixtures/create-and-complete.jsonl", import.meta.url).pathname;
const tempDirs: string[] = [];

async function tempStore() {
  const root = await mkdtemp(join(tmpdir(), "goalhouse-test-"));
  tempDirs.push(root);
  return join(root, "episodes.jsonl");
}

afterEach(() => {
  tempDirs.length = 0;
});

describe("Goal episode reconstruction", () => {
  test("reconstructs one episode from native Goal snapshots", async () => {
    const episodes = await scanRollout(fixture);
    expect(episodes).toHaveLength(1);
    expect(episodes[0]).toMatchObject({
      episodeId: "019f-test-thread:1000",
      threadId: "019f-test-thread",
      status: "complete",
      tokensUsed: 42000,
      timeUsedSeconds: 599,
      cwd: "/workspace/product",
    });
  });

  test("sync is append-only and idempotent for unchanged snapshots", async () => {
    const store = await tempStore();
    const first = await syncRollouts([fixture], store);
    const second = await syncRollouts([fixture], store);
    expect(first.appended).toBe(1);
    expect(second.appended).toBe(0);
    expect((await readFile(store, "utf8")).trim().split("\n")).toHaveLength(1);
    expect((await stat(store)).mode & 0o777).toBe(0o600);
  });

  test("never copies conversation payloads and redacts obvious secrets", async () => {
    const source = `${fixture}.private`;
    const content = (await readFile(fixture, "utf8"))
      .replaceAll("Build and verify a bilingual launch deck", "Email me at owner@example.com with sk-test-12345678901234567890")
      .concat('\n{"type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"PRIVATE RAW TRANSCRIPT"}]}}\n');
    await Bun.write(source, content);
    const episodes = await scanRollout(source);
    expect(JSON.stringify(episodes)).not.toContain("PRIVATE RAW TRANSCRIPT");
    expect(episodes[0].objective).toContain("[REDACTED_EMAIL]");
    expect(episodes[0].objective).toContain("[REDACTED_SECRET]");
    await Bun.file(source).delete();
  });

  test("does not mistake quoted source-code searches for native Goal calls", async () => {
    const source = `${fixture}.search`;
    await Bun.write(source, [
      '{"type":"session_meta","payload":{"cwd":"/workspace"}}',
      '{"type":"response_item","payload":{"type":"custom_tool_call","name":"exec","call_id":"search-1","input":"const q = \\\"rg tools.create_goal ~/.codex/sessions\\\"; await tools.exec_command({cmd:q});"}}',
      '{"type":"response_item","payload":{"type":"custom_tool_call_output","call_id":"search-1","output":"{\\\"goal\\\":{\\\"threadId\\\":\\\"false-positive\\\",\\\"objective\\\":\\\"quoted history\\\",\\\"status\\\":\\\"complete\\\",\\\"createdAt\\\":1,\\\"updatedAt\\\":2}}"}}',
      '{"type":"response_item","payload":{"type":"custom_tool_call","name":"exec","call_id":"real-1","input":"const result = await tools.create_goal({objective: \\\"real\\\"}); text(result);"}}',
      '{"type":"response_item","payload":{"type":"custom_tool_call_output","call_id":"real-1","output":"{\\\"goal\\\":{\\\"threadId\\\":\\\"real-goal\\\",\\\"objective\\\":\\\"real\\\",\\\"status\\\":\\\"active\\\",\\\"createdAt\\\":3,\\\"updatedAt\\\":3}}"}}',
    ].join("\n"));
    const episodes = await scanRollout(source);
    expect(episodes.map((episode) => episode.threadId)).toEqual(["real-goal"]);
    await Bun.file(source).delete();
  });
});

describe("Goal compounding", () => {
  test("ranks a related completed Goal above an unrelated one", () => {
    const episodes = [
      { episodeId: "a:1", threadId: "a", createdAt: 1, updatedAt: 2, objective: "Build and verify a bilingual launch deck", status: "complete", tokensUsed: 10, timeUsedSeconds: 2, cwd: "/deck", sourceRollout: "a", syncHash: "a" },
      { episodeId: "b:1", threadId: "b", createdAt: 1, updatedAt: 2, objective: "Install a bedroom hardware sensor", status: "complete", tokensUsed: 20, timeUsedSeconds: 3, cwd: "/hardware", sourceRollout: "b", syncHash: "b" },
    ] as const;
    expect(recallEpisodes(episodes as any, "presentation deck bilingual", 1)[0].episode.episodeId).toBe("a:1");
  });

  test("brings the nearest same-thread rework episode with a direct match", () => {
    const episodes = [
      { episodeId: "deck:1", threadId: "deck", createdAt: 1, updatedAt: 2, objective: "Build a bilingual presentation deck", status: "complete", tokensUsed: 10, timeUsedSeconds: 2, sourceRollout: "a", syncHash: "a" },
      { episodeId: "deck:3", threadId: "deck", createdAt: 3, updatedAt: 4, objective: "Rebuild it with a different visual system", status: "complete", tokensUsed: 20, timeUsedSeconds: 3, sourceRollout: "a", syncHash: "b" },
      { episodeId: "hardware:1", threadId: "hardware", createdAt: 1, updatedAt: 2, objective: "Build a hardware sensor", status: "complete", tokensUsed: 20, timeUsedSeconds: 3, sourceRollout: "b", syncHash: "c" },
    ] as any;
    const recalled = recallEpisodes(episodes, "bilingual presentation", 2);
    expect(recalled.map((item) => item.episode.episodeId)).toEqual(["deck:1", "deck:3"]);
    expect(recalled[1].relation).toBe("same-thread-lineage");
    expect(recalled[1].episode.supersedesEpisodeId).toBe("deck:1");
  });

  test("builds the single 검사맡기기 packet in the required order", async () => {
    const store = await tempStore();
    await syncRollouts([fixture], store);
    await appendCheckpoint(store, {
      episodeId: "019f-test-thread:1000",
      gate: "render",
      status: "passed",
      changes: ["Rebuilt 38 slides"],
      evidence: ["renders/montage.png"],
      missing: ["User visual review"],
      nextAction: "Open the montage",
    });
    const ledger = await loadLedger(store);
    const packet = buildInspectionPacket(ledger, "019f-test-thread:1000");
    expect(packet).toContain("1. 요구 원문 / 정규화된 의도");
    expect(packet).toContain("2. 무엇이 바뀌었나");
    expect(packet).toContain("3. Gate별 증거 locator");
    expect(packet).toContain("4. 빠진 것 · 불확실성 · 다음 행동");
    expect(packet.indexOf("1. 요구 원문")).toBeLessThan(packet.indexOf("2. 무엇이 바뀌었나"));
    expect(packet).toContain("완료 준비: NO");
    expect(() => assertCompletable(ledger, "019f-test-thread:1000")).toThrow("not completable");
  });

  test("allows completion only when every required gate passed with evidence and no gaps", async () => {
    const store = await tempStore();
    await syncRollouts([fixture], store);
    await appendCheckpoint(store, {
      episodeId: "019f-test-thread:1000",
      gate: "build",
      required: true,
      status: "passed",
      changes: ["Built the source"],
      evidence: ["dist/index.html"],
      missing: [],
      nextAction: "Close",
    });
    const ledger = await loadLedger(store);
    expect(assertCompletable(ledger, "019f-test-thread:1000").ready).toBe(true);
    expect(buildInspectionPacket(ledger, "019f-test-thread:1000")).toContain("완료 준비: YES");
  });

  test("reduces append-only retry history to the latest checkpoint per gate", async () => {
    const store = await tempStore();
    await syncRollouts([fixture], store);
    await appendCheckpoint(store, { episodeId: "019f-test-thread:1000", gate: "render", required: true, status: "failed", changes: [], evidence: [], missing: ["overflow"], nextAction: "repair" });
    await appendCheckpoint(store, { episodeId: "019f-test-thread:1000", gate: "render", required: true, status: "passed", changes: ["fixed overflow"], evidence: ["renders/final.png"], missing: [], nextAction: "close" });
    expect(assertCompletable(await loadLedger(store), "019f-test-thread:1000").ready).toBe(true);
  });

  test("records a Sol completion receipt only after readiness", async () => {
    const store = await tempStore();
    await syncRollouts([fixture], store);
    await appendCheckpoint(store, { episodeId: "019f-test-thread:1000", gate: "build", required: true, status: "passed", changes: ["built"], evidence: ["dist/index.html"], missing: [], nextAction: "close" });
    await appendCompletionReceipt(store, { episodeId: "019f-test-thread:1000", actor: "sol", nativeAction: "update_goal:complete" });
    const ledger = await loadLedger(store);
    expect(ledger.completions.get("019f-test-thread:1000")?.actor).toBe("sol");
    await expect(appendCompletionReceipt(store, { episodeId: "019f-test-thread:1000", actor: "terra" as any, nativeAction: "update_goal:complete" })).rejects.toThrow("Sol-only");
  });

  test("returns no relevant history for a zero-overlap query", () => {
    const episodes = [{ episodeId: "a:1", threadId: "a", createdAt: 1, updatedAt: 2, objective: "bilingual slide deck", status: "complete", tokensUsed: 10, timeUsedSeconds: 2, sourceRollout: "a", syncHash: "a" }] as any;
    expect(recallEpisodes(episodes, "bedroom hardware sensor", 3)).toEqual([]);
  });

  test("CLI rejects unscoped confidential history access", async () => {
    const process = Bun.spawn(["bun", new URL("../skills/goalhouse/scripts/episodes.ts", import.meta.url).pathname, "sync", "--privacy-class", "client-confidential"], { stdout: "pipe", stderr: "pipe" });
    expect(await process.exited).not.toBe(0);
    expect(await new Response(process.stderr).text()).toContain("requires --scope approved");
  });

  test("CLI rejects confidential sync without an explicit root even with approval and a dedicated store", async () => {
    const store = await tempStore();
    const process = Bun.spawn([
      "bun",
      new URL("../skills/goalhouse/scripts/episodes.ts", import.meta.url).pathname,
      "sync",
      "--privacy-class",
      "client-confidential",
      "--scope",
      "approved",
      "--store",
      store,
    ], { stdout: "pipe", stderr: "pipe" });
    expect(await process.exited).not.toBe(0);
    expect(await new Response(process.stderr).text()).toContain("requires at least one explicit --root");
  });
});
