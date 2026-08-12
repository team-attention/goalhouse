import { describe, expect, test } from "bun:test";

import { decideRoute, validateReceipt } from "../skills/goalhouse/scripts/routing";

const requested = { domain: "client-a", privacyClass: "client-confidential", workspaceRoot: "/work/client-a", taskKind: "research" } as const;

describe("Home route decisions", () => {
  test("reuses only a fresh exact route", () => {
    expect(decideRoute({ requested, inspected: { ...requested, taskId: "task-a", liveState: "idle", inspectedAt: new Date().toISOString(), mixed: false }, canCreate: true }).action).toBe("reuse");
  });

  test("quarantines a mixed or privacy-drifted task and creates a clean successor when authorized", () => {
    const mixed = decideRoute({ requested, inspected: { ...requested, taskId: "task-a", liveState: "idle", inspectedAt: new Date().toISOString(), mixed: true }, canCreate: true });
    expect(mixed).toMatchObject({ action: "create-successor", quarantineReason: "mixed-context" });
    const mismatch = decideRoute({ requested, inspected: { ...requested, privacyClass: "company-internal", taskId: "task-a", liveState: "idle", inspectedAt: new Date().toISOString(), mixed: false }, canCreate: true });
    expect(mismatch.action).toBe("create-successor");
  });

  test("refuses new task creation without authority", () => {
    const decision = decideRoute({ requested, inspected: undefined, canCreate: false });
    expect(decision.action).toBe("needs-decision");
  });

  test("never reuses stale or completed live state", () => {
    const stale = decideRoute({ requested, now: new Date("2026-08-12T00:10:00Z"), inspected: { ...requested, taskId: "task-a", liveState: "idle", inspectedAt: "2026-08-12T00:00:00Z", mixed: false }, canCreate: true });
    expect(stale.quarantineReason).toBe("stale-live-state");
    const completed = decideRoute({ requested, inspected: { ...requested, taskId: "task-a", liveState: "complete", inspectedAt: new Date().toISOString(), mixed: false }, canCreate: true });
    expect(completed.quarantineReason).toBe("task-not-idle");
  });

  test("accepts locator-only compact receipts and rejects raw payloads", () => {
    expect(validateReceipt({ taskId: "task-a", status: "complete", artifactLocators: ["/work/client-a/result.md"], evidenceBoundary: "approved-locators-only", decisionNeeded: null, nextReview: null }).ok).toBe(true);
    expect(validateReceipt({ taskId: "task-a", status: "complete", artifactLocators: ["the full private transcript says ..."], evidenceBoundary: "raw transcript", decisionNeeded: null, nextReview: null } as any).ok).toBe(false);
    expect(validateReceipt({ taskId: "task-a", status: "complete", artifactLocators: ["/work/client-a/result.md"], evidenceBoundary: "approved-locators-only", decisionNeeded: "Acquisition price 4.2M buyer Northstar seller Acme", nextReview: "full email content: secret" } as any).ok).toBe(false);
  });
});
