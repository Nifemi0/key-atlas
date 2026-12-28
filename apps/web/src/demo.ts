import type { AuditManifest, AuditReport, KeeperInventory } from "@soroban-key-auditor/audit-core";
import deployment from "../../../evidence/testnet/deployment.json";
import capturedAudit from "../../../evidence/testnet/audit-report.json";
import manifest from "../../../fixtures/testnet/manifest.json";
import keeper from "../../../fixtures/testnet/keeper-inventory.json";

export const DEMO_RPC = deployment.rpcUrl;
export const DEMO_START_LEDGER = deployment.demoStartLedger;
export const DEMO_CONTRACT_URL = `https://lab.stellar.org/r/testnet/contract/${deployment.contractId}`;

export const demoManifest = manifest as AuditManifest;
export const demoKeeper = keeper as KeeperInventory;
export const demoManifestText = JSON.stringify(demoManifest, null, 2);
export const demoKeeperText = JSON.stringify(demoKeeper, null, 2);

export function loadRecordedAudit() {
  const report = capturedAudit as AuditReport;
  return { kind: "recorded", report, capturedAtLedger: capturedAudit.source.checkedAtLedger } as const;
}
