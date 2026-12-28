import { MANIFEST_SCHEMA_VERSION, type AuditManifest, type Durability } from "./domain.js";

export const SCAN_LIMITATION = "Finds instance storage and keys touched by recent transactions that emitted events. Keys nobody has used in this window won't appear unless they are in instance storage or you supply them.";
export const SECONDS_PER_LEDGER_ESTIMATE = 5;
export const EXPIRING_SOON_LEDGERS = 17_280;
export type ScanNetwork = "testnet" | "mainnet";
export type ScanKeyStatus = "live" | "expiring-soon" | "archived-or-not-found" | "unknown";

export interface ScanKey {
  name: string;
  keyScValXdr: string;
  durability: Durability | "instance";
  source: "instance" | "footprint" | "supplied";
  status: ScanKeyStatus;
  checkedAtLedger?: number;
  liveUntilLedger?: number;
  remainingLedgers?: number;
  lastSeen?: { ledger: number; transactionHash: string };
  reason?: string;
}

export interface ContractScanReport {
  scanSchemaVersion: "1.0";
  generatedAt: string;
  contractId: string;
  network: ScanNetwork;
  networkPassphrase: string;
  rpcOrigin: string;
  instance: Omit<ScanKey, "name" | "keyScValXdr" | "durability" | "source" | "lastSeen">;
  coverage: {
    startLedger: number;
    endLedger: number;
    scannedThroughLedger: number;
    ledgersScanned: number;
    transactionsFound: number;
    transactionsDecoded: number;
    transactionCap: number;
    capHit: boolean;
    notes: string[];
  };
  keys: ScanKey[];
  limitation: string;
}

export function scanTtl(checkedAtLedger: number, liveUntilLedger: number) {
  const remainingLedgers = Math.max(liveUntilLedger - checkedAtLedger, 0);
  const status = remainingLedgers <= EXPIRING_SOON_LEDGERS ? "expiring-soon" : "live";
  return { checkedAtLedger, liveUntilLedger, remainingLedgers, status } as const;
}

export function sortScannedKeys(a: ScanKey, b: ScanKey): number {
  return (a.liveUntilLedger ?? Infinity) - (b.liveUntilLedger ?? Infinity) ||
    a.name.localeCompare(b.name) || a.durability.localeCompare(b.durability) ||
    a.keyScValXdr.localeCompare(b.keyScValXdr);
}

export function scanToManifest(report: ContractScanReport, compatibleEventSchema: string): AuditManifest {
  return {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    manifestVersion: `scan-${report.coverage.endLedger}`,
    contractId: report.contractId,
    networkPassphrase: report.networkPassphrase,
    compatibleEventSchema,
    entries: report.keys.flatMap((key) => key.durability === "instance" ? [] : [{
      label: key.name,
      keyScValXdr: key.keyScValXdr,
      durability: key.durability,
      contractId: report.contractId,
      networkPassphrase: report.networkPassphrase,
      criticality: "informational",
      requiredInKeeper: false,
    }]),
  };
}
