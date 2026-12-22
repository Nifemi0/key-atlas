export const MANIFEST_SCHEMA_VERSION = "1.0" as const;
export const KEEPER_SCHEMA_VERSION = "1.0" as const;
export const REPORT_SCHEMA_VERSION = "1.0" as const;

export type Durability = "persistent" | "temporary";
export type Criticality = "critical" | "important" | "informational";
export type ObservationAction = "upsert" | "delete";

export interface KeyIdentityInput {
  networkPassphrase: string;
  contractId: string;
  durability: Durability;
  keyScValXdr: string;
}

export interface ManifestEntry extends KeyIdentityInput {
  label: string;
  criticality: Criticality;
  requiredInKeeper: boolean;
  minRemainingLedgers?: number;
}

export interface AuditManifest {
  schemaVersion: typeof MANIFEST_SCHEMA_VERSION;
  manifestVersion: string;
  contractId: string;
  networkPassphrase: string;
  compatibleEventSchema: string;
  entries: ManifestEntry[];
}

export interface KeeperEntry extends KeyIdentityInput {
  label?: string;
}

export interface KeeperInventory {
  schemaVersion: typeof KEEPER_SCHEMA_VERSION;
  inventoryVersion: string;
  contractId: string;
  networkPassphrase: string;
  entries: KeeperEntry[];
}

export interface KeyObservation extends KeyIdentityInput {
  eventSchema: string;
  action: ObservationAction;
  ledger: number;
  pagingToken: string;
  transactionHash: string;
}

export type CoverageStatus = "complete" | "partial" | "failed";

export interface EventCoverage {
  status: CoverageStatus;
  requestedStartLedger: number;
  requestedEndLedgerExclusive: number;
  effectiveStartLedger?: number;
  effectiveEndLedgerExclusive?: number;
  oldestAvailableLedger?: number;
  latestAvailableLedger?: number;
  checkpoint?: string;
  gaps: string[];
}

export type LedgerRead =
  | {
      status: "available";
      checkedAtLedger: number;
      liveUntilLedger: number;
      lastModifiedLedger?: number;
    }
  | {
      status: "unavailable";
      checkedAtLedger: number;
      reason: string;
    }
  | {
      status: "unsupported";
      reason: string;
    }
  | {
      status: "error";
      reason: string;
    };

export type LivePolicyStatus =
  | "healthy"
  | "below-threshold"
  | "not-live-at-read-ledger"
  | "unknown";

export interface LivePolicyResult {
  status: LivePolicyStatus;
  remainingLedgers?: number;
  threshold?: number;
  checkedAtLedger?: number;
  liveUntilLedger?: number;
  reason?: string;
}

export type FindingCode =
  | "declared-critical-missing-from-keeper"
  | "declared-required-missing-from-keeper"
  | "observed-missing-from-keeper"
  | "observed-undeclared"
  | "declared-unobserved"
  | "inventory-only"
  | "ttl-below-threshold"
  | "live-entry-unavailable"
  | "event-history-partial"
  | "event-history-failed";

export type FindingSeverity = "error" | "warning" | "info" | "incomplete";

export interface Finding {
  code: FindingCode;
  severity: FindingSeverity;
  keyRef?: string;
  label?: string;
  message: string;
  evidence: string[];
  suggestedAction: string;
}

export type ObservationState =
  | "observed"
  | "not-observed-in-covered-range"
  | "observation-incomplete";

export interface KeyAuditResult {
  keyRef: string;
  identity: KeyIdentityInput;
  label?: string;
  declared: boolean;
  observation: ObservationState;
  keeperMembership: "present" | "absent";
  latestObservation?: KeyObservation;
  livePolicy: LivePolicyResult;
  findings: Finding[];
}

export interface ExitDecision {
  code: 0 | 1 | 2 | 3 | 4;
  reason: string;
}

export interface AuditReport {
  reportSchemaVersion: typeof REPORT_SCHEMA_VERSION;
  toolVersion: string;
  generatedAt: string;
  manifestVersion: string;
  inventoryVersion: string;
  networkPassphrase: string;
  contractId: string;
  source?: {
    rpcOrigin: string;
    protocolVersion: string;
    checkedAtLedger: number;
  };
  coverage: EventCoverage;
  keyResults: KeyAuditResult[];
  findings: Finding[];
  limitations: string[];
  exitDecision: ExitDecision;
}

export interface ValidationIssue {
  path: string;
  message: string;
}

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; issues: ValidationIssue[] };
