import type { AuditReport, KeyAuditResult } from "@soroban-key-auditor/audit-core";

export type ResultFilter = "all" | "actionable" | "healthy" | "incomplete";

export function isIncomplete(key: KeyAuditResult): boolean {
  return key.livePolicy.status === "unknown" ||
    key.observation === "observation-incomplete" ||
    key.findings.some((finding) => finding.severity === "incomplete");
}

export function isActionable(key: KeyAuditResult): boolean {
  return key.findings.some((finding) =>
    finding.severity === "error" || finding.severity === "warning");
}

export function isHealthy(key: KeyAuditResult): boolean {
  return key.livePolicy.status === "healthy" && !isActionable(key) && !isIncomplete(key);
}

export function filterResults(results: KeyAuditResult[], filter: ResultFilter): KeyAuditResult[] {
  if (filter === "actionable") return results.filter(isActionable);
  if (filter === "healthy") return results.filter(isHealthy);
  if (filter === "incomplete") return results.filter(isIncomplete);
  return results;
}

export function summarize(report: AuditReport) {
  return {
    total: report.keyResults.length,
    actionable: report.keyResults.filter(isActionable).length,
    healthy: report.keyResults.filter(isHealthy).length,
    incomplete: report.keyResults.filter(isIncomplete).length,
  };
}
