import { describe, expect, test } from "bun:test";

describe("repository contract", () => {
  test("ships one discoverable Goalhouse skill", async () => {
    const plugin = await Bun.file(new URL("../.codex-plugin/plugin.json", import.meta.url)).json();
    const skill = await Bun.file(new URL("../skills/goalhouse/SKILL.md", import.meta.url)).text();
    expect(plugin.name).toBe("goalhouse");
    expect(plugin.skills).toBe("./skills/");
    expect(skill).toContain("name: goalhouse");
    expect(skill).not.toContain("TODO");
  });

  test("keeps live Goal history outside Git", async () => {
    const ignore = await Bun.file(new URL("../.gitignore", import.meta.url)).text();
    const source = await Bun.file(new URL("../skills/goalhouse/scripts/episodes.ts", import.meta.url)).text();
    expect(ignore).toContain("episodes.jsonl");
    expect(source).toContain("GOALHOUSE_HOME");
  });
});
