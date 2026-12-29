import { MANIFEST_SCHEMA_VERSION, type AuditManifest, type Durability } from "./domain.js";

export const SCAN_LIMITATION = "Finds instance storage and keys touched by recent transactions that emitted events. Keys nobody has used in this window won't appear unless they are in instance storage or you supply them.";
export const SECONDS_PER_LEDGER_ESTIMATE = 5;
export const EXPIRING_SOON_LEDGERS = 17_280;
export type ScanNetwork = "testnet" | "mainnet";
export type ScanKeyStatus = "live" | "expiring-soon" | "archived-or-not-found" | "unknown";
export type ScanLookback = number | "retained";

export interface ScanRenewal {
  kind: "renewed" | "created" | "restored";
  oldLiveUntilLedger: number | null;
  newLiveUntilLedger: number;
  ledger: number;
  applicationOrder: number;
  transactionHash: string;
  sourceAccount: string;
  operationIndex: number | null;
  source: "scan" | "supplied-transaction";
}

export interface SuppliedScanTransaction {
  hash: string;
  status: "inspected" | "invalid" | "not-found" | "unrelated" | "failed" | "rpc-error" | "skipped";
  detail: string;
  ledger?: number;
}

export function daysToLedgers(days: number): number {
  return days * 86_400 / SECONDS_PER_LEDGER_ESTIMATE;
}

export interface ScanKey {
  name: string;
  keyScValXdr: string;
  durability: Durability | "instance";
  source: "instance" | "footprint" | "supplied" | "supplied-transaction";
  status: ScanKeyStatus;
  checkedAtLedger?: number;
  liveUntilLedger?: number;
  remainingLedgers?: number;
  lastSeen?: { ledger: number; transactionHash: string };
  lastRenewal?: ScanRenewal;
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
  alternateNetwork?: { network: ScanNetwork; checkedAtLedger: number };
  alternateNetworkCheckFailed?: boolean;
  suppliedTransactions?: SuppliedScanTransaction[];
  coverage: {
    startLedger: number;
    endLedger: number;
    scannedThroughLedger: number;
    scannedFromLedger?: number;
    ledgersScanned: number;
    transactionsFound: number;
    transactionsDecoded: number;
    transactionsWithoutRenewalMetadata?: number;
    transactionCap: number;
    capHit: boolean;
    notes: string[];
  };
  keys: ScanKey[];
  limitation: string;
}

export function summarizeScan(report: Pick<ContractScanReport, "keys" | "instance">) {
  const entries = [report.instance, ...report.keys.filter((key) => key.durability === "persistent")];
  const expiries = entries.flatMap((entry) => entry.remainingLedgers === undefined ? [] : [entry.remainingLedgers]);
  return {
    keysFound: report.keys.filter((key) => key.source !== "supplied").length,
    soonestExpiryLedgers: expiries.length ? Math.min(...expiries) : undefined,
    within7Days: expiries.filter((ledgers) => ledgers <= daysToLedgers(7)).length,
    within30Days: expiries.filter((ledgers) => ledgers <= daysToLedgers(30)).length,
    archivedOrNotFound: Number(report.instance.status === "archived-or-not-found") +
      report.keys.filter((key) => key.durability !== "instance" && key.status === "archived-or-not-found").length,
  };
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
