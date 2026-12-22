import { describe, expect, it } from "vitest";
import { runAudit } from "./audit.js";
import { canonicalKeyRef, normalizeBase64 } from "./canonical.js";
import {
  KEEPER_SCHEMA_VERSION,
  MANIFEST_SCHEMA_VERSION,
  type AuditManifest,
  type KeeperInventory,
  type KeyIdentityInput,
  type KeyObservation,
  type LedgerRead,
} from "./domain.js";
import { evaluateLivePolicy } from "./policy.js";
import { validateKeeperInventory, validateManifest } from "./validation.js";

const networkPassphrase = "Test SDF Network ; September 2015";
const contractId = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM";

function key(keyScValXdr: string, durability: "persistent" | "temporary" = "persistent"): KeyIdentityInput {
  return { networkPassphrase, contractId, durability, keyScValXdr };
}

const admin = key("AQIDBA==");
const config = key("BQYHCA==");
const dormant = key("CQoLDA==");
const balance = key("DQ4PEA==");
const legacy = key("ERITFA==");

function fixture(): {
  manifest: AuditManifest;
  keeperInventory: KeeperInventory;
  observations: KeyObservation[];
  ledgerReads: Map<string, LedgerRead>;
} {
  const manifest: AuditManifest = {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    manifestVersion: "demo-1",
    networkPassphrase,
    contractId,
    compatibleEventSchema: "storage-key/v1",
    entries: [
      { ...admin, label: "Admin", criticality: "critical", requiredInKeeper: true, minRemainingLedgers: 50 },
      { ...config, label: "Config", criticality: "critical", requiredInKeeper: true, minRemainingLedgers: 50 },
      { ...dormant, label: "Dormant policy", criticality: "important", requiredInKeeper: false },
    ],
  };
  const keeperInventory: KeeperInventory = {
    schemaVersion: KEEPER_SCHEMA_VERSION,
    inventoryVersion: "keeper-1",
    networkPassphrase,
    contractId,
    entries: [{ ...admin, label: "Admin" }, { ...legacy, label: "Legacy" }],
  };
  const observations: KeyObservation[] = [
    { ...admin, eventSchema: "storage-key/v1", action: "upsert", ledger: 100, pagingToken: "100-1", transactionHash: "a".repeat(64) },
    { ...config, eventSchema: "storage-key/v1", action: "upsert", ledger: 101, pagingToken: "101-1", transactionHash: "b".repeat(64) },
    { ...balance, eventSchema: "storage-key/v1", action: "upsert", ledger: 102, pagingToken: "102-1", transactionHash: "c".repeat(64) },
  ];
  const ledgerReads = new Map<string, LedgerRead>([
    [canonicalKeyRef(admin), { status: "available", checkedAtLedger: 110, liveUntilLedger: 1000 }],
    [canonicalKeyRef(config), { status: "available", checkedAtLedger: 110, liveUntilLedger: 130 }],
    [canonicalKeyRef(dormant), { status: "unavailable", checkedAtLedger: 110, reason: "not returned by RPC" }],
    [canonicalKeyRef(balance), { status: "available", checkedAtLedger: 110, liveUntilLedger: 1000 }],
    [canonicalKeyRef(legacy), { status: "available", checkedAtLedger: 110, liveUntilLedger: 1000 }],
  ]);
  return { manifest, keeperInventory, observations, ledgerReads };
}

describe("canonical key identity", () => {
  it("normalizes base64 padding and preserves durability", () => {
    expect(normalizeBase64("AQIDBA")).toBe("AQIDBA==");
    expect(canonicalKeyRef(key("AQIDBA"))).toBe(canonicalKeyRef(key("AQIDBA==")));
    expect(canonicalKeyRef(key("AQIDBA==", "persistent"))).not.toBe(
      canonicalKeyRef(key("AQIDBA==", "temporary")),
    );
  });
});

describe("validation", () => {
  it("accepts the seeded documents", () => {
    const { manifest, keeperInventory } = fixture();
    expect(validateManifest(manifest)).toEqual({ ok: true, value: manifest });
    expect(validateKeeperInventory(keeperInventory)).toEqual({ ok: true, value: keeperInventory });
  });

  it("returns actionable paths for duplicates and invalid policy", () => {
    const { manifest } = fixture();
    const invalid = {
      ...manifest,
      entries: [manifest.entries[0], { ...manifest.entries[0], minRemainingLedgers: -1 }],
    };
    const result = validateManifest(invalid);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.map((issue) => issue.path)).toContain("entries[1]");
      expect(result.issues.map((issue) => issue.path)).toContain("entries[1].minRemainingLedgers");
    }
  });
});

describe("live policy", () => {
  it("treats equality with the read ledger as zero remaining", () => {
    expect(
      evaluateLivePolicy(
        { status: "available", checkedAtLedger: 200, liveUntilLedger: 200 },
        10,
      ),
    ).toMatchObject({ status: "below-threshold", remainingLedgers: 0 });
  });

  it("never treats unavailable evidence as healthy", () => {
    expect(
      evaluateLivePolicy(
        { status: "unavailable", checkedAtLedger: 200, reason: "missing" },
        10,
      ).status,
    ).toBe("unknown");
  });
});

describe("reconciliation", () => {
  it("produces each seeded drift classification and a failing exit", () => {
    const input = fixture();
    const report = runAudit({
      toolVersion: "0.1.0",
      generatedAt: "2026-12-20T00:00:00.000Z",
      ...input,
      coverage: {
        status: "complete",
        requestedStartLedger: 90,
        requestedEndLedgerExclusive: 111,
        effectiveStartLedger: 90,
        effectiveEndLedgerExclusive: 111,
        oldestAvailableLedger: 1,
        latestAvailableLedger: 110,
        gaps: [],
      },
    });
    const codes = new Set(report.findings.map((finding) => finding.code));
    expect(codes).toEqual(
      new Set([
        "declared-critical-missing-from-keeper",
        "observed-missing-from-keeper",
        "observed-undeclared",
        "declared-unobserved",
        "inventory-only",
        "ttl-below-threshold",
        "live-entry-unavailable",
      ]),
    );
    expect(report.exitDecision.code).toBe(3);
    expect(report.keyResults).toHaveLength(5);
  });

  it("marks missing observations as incomplete when coverage is partial", () => {
    const input = fixture();
    const report = runAudit({
      toolVersion: "0.1.0",
      generatedAt: "2026-12-20T00:00:00.000Z",
      ...input,
      coverage: {
        status: "partial",
        requestedStartLedger: 1,
        requestedEndLedgerExclusive: 111,
        effectiveStartLedger: 50,
        effectiveEndLedgerExclusive: 111,
        oldestAvailableLedger: 50,
        latestAvailableLedger: 110,
        gaps: ["Ledgers 1-49 are outside RPC retention."],
      },
    });
    const dormantResult = report.keyResults.find((item) => item.label === "Dormant policy");
    expect(dormantResult?.observation).toBe("observation-incomplete");
    expect(report.findings.some((finding) => finding.code === "event-history-partial")).toBe(true);
    expect(report.exitDecision.code).toBe(3);
  });
});
