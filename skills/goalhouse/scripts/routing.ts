export interface RouteTuple {
  domain: string;
  privacyClass: "founder-private" | "company-internal" | "client-confidential" | "public-safe" | "legal-private";
  workspaceRoot: string;
  taskKind: "research" | "build" | "review" | "monitor" | "decision-support" | "project-home";
}

export interface InspectedTask extends RouteTuple {
  taskId: string;
  liveState: "idle" | "running" | "complete" | "missing";
  inspectedAt: string;
  mixed: boolean;
}

export function decideRoute(input: { requested: RouteTuple; inspected?: InspectedTask; canCreate: boolean; now?: Date }) {
  const { requested, inspected, canCreate } = input;
  const now = input.now ?? new Date();
  let quarantineReason: string | null = null;
  if (inspected?.mixed) quarantineReason = "mixed-context";
  else if (inspected && !Number.isFinite(Date.parse(inspected.inspectedAt))) quarantineReason = "invalid-live-state-time";
  else if (inspected && now.getTime() - Date.parse(inspected.inspectedAt) > 60_000) quarantineReason = "stale-live-state";
  else if (inspected && inspected.liveState !== "idle") quarantineReason = "task-not-idle";
  else if (inspected && inspected.domain !== requested.domain) quarantineReason = "domain-mismatch";
  else if (inspected && inspected.privacyClass !== requested.privacyClass) quarantineReason = "privacy-mismatch";
  else if (inspected && inspected.workspaceRoot !== requested.workspaceRoot) quarantineReason = "workspace-mismatch";
  else if (inspected && inspected.taskKind !== requested.taskKind) quarantineReason = "task-kind-mismatch";
  else if (inspected?.liveState === "missing") quarantineReason = "task-missing";

  if (inspected && !quarantineReason) return { requestedTuple: requested, inspectedTask: inspected, compatible: true, quarantineReason, action: "reuse" as const };
  if (canCreate) return { requestedTuple: requested, inspectedTask: inspected ?? null, compatible: false, quarantineReason: quarantineReason ?? "no-compatible-task", action: "create-successor" as const };
  return { requestedTuple: requested, inspectedTask: inspected ?? null, compatible: false, quarantineReason: quarantineReason ?? "no-compatible-task", action: "needs-decision" as const };
}

const locatorPattern = /^(?:\/[A-Za-z0-9._~()\- /]+|https?:\/\/\S+|[0-9a-f]{8}-[0-9a-f-]{20,})$/i;
const evidenceBoundaries = new Set(["public-only", "approved-locators-only", "no-payload-shared", "not-applicable"]);
const decisionStates = new Set(["none", "sol-review-required", "user-decision-required", "authority-required"]);
const reviewStates = new Set(["none", "after-sol-review", "after-user-decision", "after-authority-grant", "scheduled"]);

export function validateReceipt(value: unknown): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!value || typeof value !== "object") return { ok: false, errors: ["receipt must be an object"] };
  const receipt = value as Record<string, unknown>;
  const allowed = new Set(["taskId", "status", "artifactLocators", "evidenceBoundary", "decisionNeeded", "nextReview"]);
  for (const key of Object.keys(receipt)) if (!allowed.has(key)) errors.push(`unexpected field: ${key}`);
  if (typeof receipt.taskId !== "string" || !receipt.taskId) errors.push("taskId required");
  if (!Array.isArray(receipt.artifactLocators) || receipt.artifactLocators.some((item) => typeof item !== "string" || !locatorPattern.test(item) || item.length > 500)) errors.push("artifactLocators must contain locators only");
  if (typeof receipt.evidenceBoundary !== "string" || !evidenceBoundaries.has(receipt.evidenceBoundary)) errors.push("evidenceBoundary must be a closed enum");
  if (typeof receipt.status !== "string" || !["complete", "blocked", "needs-decision", "in-progress"].includes(receipt.status)) errors.push("status must be compact enum");
  if (receipt.decisionNeeded !== null && (typeof receipt.decisionNeeded !== "string" || !decisionStates.has(receipt.decisionNeeded))) errors.push("decisionNeeded must be null or a closed enum");
  if (receipt.nextReview !== null && (typeof receipt.nextReview !== "string" || !reviewStates.has(receipt.nextReview))) errors.push("nextReview must be null or a closed enum");
  return { ok: errors.length === 0, errors };
}
