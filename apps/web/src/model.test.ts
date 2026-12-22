import { describe, expect, it } from "vitest";
import type { AuditReport, KeyAuditResult } from "@soroban-key-auditor/audit-core";
import { filterResults, summarize } from "./model";

function key(overrides: Partial<KeyAuditResult>): KeyAuditResult {
  return {
    keyRef: "key",
    identity: { networkPassphrase: "test", contractId: "contract", durability: "persistent", keyScValXdr: "xdr" },
    declared: true,
    observation: "observed",
    keeperMembership: "present",
    livePolicy: { status: "healthy" },
    findings: [],
    ...overrides,
  };
}

describe("dashboard result model", () => {
  it("keeps healthy, actionable and incomplete states separate", () => {
    const results = [
      key({ keyRef: "healthy" }),
      key({ keyRef: "actionable", findings: [{ code: "observed-undeclared", severity: "warning", message: "Observed but undeclared", evidence: [], suggestedAction: "Review it" }] }),
      key({ keyRef: "unknown", livePolicy: { status: "unknown" } }),
    ];
    const report = { keyResults: results } as AuditReport;
    expect(summarize(report)).toEqual({ total: 3, healthy: 1, actionable: 1, incomplete: 1 });
    expect(filterResults(results, "incomplete").map((item) => item.keyRef)).toEqual(["unknown"]);
  });
});
