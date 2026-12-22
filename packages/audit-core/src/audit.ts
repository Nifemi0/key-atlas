import { canonicalKeyRef, normalizeIdentity } from "./canonical.js";
import {
  REPORT_SCHEMA_VERSION,
  type AuditManifest,
  type AuditReport,
  type EventCoverage,
  type ExitDecision,
  type Finding,
  type KeeperInventory,
  type KeyAuditResult,
  type KeyIdentityInput,
  type KeyObservation,
  type LedgerRead,
} from "./domain.js";
import { evaluateLivePolicy } from "./policy.js";

export interface AuditInput {
  toolVersion: string;
  generatedAt: string;
  manifest: AuditManifest;
  keeperInventory: KeeperInventory;
  observations: KeyObservation[];
  coverage: EventCoverage;
  ledgerReads?: ReadonlyMap<string, LedgerRead>;
  source?: AuditReport["source"];
}

function latestObservation(
  observations: KeyObservation[] | undefined,
): KeyObservation | undefined {
  return observations
    ?.slice()
    .sort((a, b) => b.ledger - a.ledger || b.pagingToken.localeCompare(a.pagingToken))[0];
}

function policyExit(findings: Finding[]): ExitDecision {
  if (findings.some((finding) => finding.severity === "incomplete")) {
    return {
      code: 3,
      reason: "The audit is incomplete because required evidence was unavailable.",
    };
  }
  if (findings.some((finding) => finding.severity === "error")) {
    return { code: 1, reason: "The completed audit found policy failures." };
  }
  return { code: 0, reason: "The completed audit found no policy failures." };
}

function indexObservations(
  observations: KeyObservation[],
  compatibleSchema: string,
): Map<string, KeyObservation[]> {
  const result = new Map<string, KeyObservation[]>();
  for (const observation of observations) {
    if (observation.eventSchema !== compatibleSchema) continue;
    const keyRef = canonicalKeyRef(observation);
    const current = result.get(keyRef) ?? [];
    current.push(observation);
    result.set(keyRef, current);
  }
  return result;
}

function identityFor(
  keyRef: string,
  manifest: Map<string, AuditManifest["entries"][number]>,
  keeper: Map<string, KeeperInventory["entries"][number]>,
  observations: Map<string, KeyObservation[]>,
): KeyIdentityInput {
  const candidate =
    manifest.get(keyRef) ?? keeper.get(keyRef) ?? observations.get(keyRef)?.[0];
  if (candidate === undefined) throw new Error(`No identity for ${keyRef}`);
  return normalizeIdentity(candidate);
}

export function runAudit(input: AuditInput): AuditReport {
  const manifestByKey = new Map(
    input.manifest.entries.map((entry) => [canonicalKeyRef(entry), entry] as const),
  );
  const keeperByKey = new Map(
    input.keeperInventory.entries.map(
      (entry) => [canonicalKeyRef(entry), entry] as const,
    ),
  );
  const observationsByKey = indexObservations(
    input.observations,
    input.manifest.compatibleEventSchema,
  );
  const allKeyRefs = new Set([
    ...manifestByKey.keys(),
    ...keeperByKey.keys(),
    ...observationsByKey.keys(),
  ]);

  const globalFindings: Finding[] = [];
  if (input.coverage.status === "partial") {
    globalFindings.push({
      code: "event-history-partial",
      severity: "incomplete",
      message: "Event history covers only part of the requested ledger range.",
      evidence: input.coverage.gaps,
      suggestedAction: "Use an RPC or indexer retaining the missing ledgers, or narrow the range.",
    });
  } else if (input.coverage.status === "failed") {
    globalFindings.push({
      code: "event-history-failed",
      severity: "incomplete",
      message: "Compatible event evidence could not be acquired.",
      evidence: input.coverage.gaps,
      suggestedAction: "Resolve the RPC or checkpoint failure and run the audit again.",
    });
  }

  const keyResults: KeyAuditResult[] = [];
  for (const keyRef of [...allKeyRefs].sort()) {
    const declared = manifestByKey.get(keyRef);
    const keeper = keeperByKey.get(keyRef);
    const observations = observationsByKey.get(keyRef);
    const latest = latestObservation(observations);
    const findings: Finding[] = [];
    const label = declared?.label ?? keeper?.label;
    const evidence = [keyRef];

    if (declared?.requiredInKeeper && keeper === undefined) {
      findings.push({
        code:
          declared.criticality === "critical"
            ? "declared-critical-missing-from-keeper"
            : "declared-required-missing-from-keeper",
        severity: "error",
        keyRef,
        ...(label === undefined ? {} : { label }),
        message: `Declared ${declared.criticality} key is absent from the keeper inventory.`,
        evidence,
        suggestedAction: "Review the key and add it to the versioned keeper inventory.",
      });
    }
    if (latest !== undefined && keeper === undefined) {
      findings.push({
        code: "observed-missing-from-keeper",
        severity: "warning",
        keyRef,
        ...(label === undefined ? {} : { label }),
        message: "A compatible key event was observed, but the key is absent from the keeper inventory.",
        evidence: [...evidence, `ledger:${latest.ledger}`, `tx:${latest.transactionHash}`],
        suggestedAction: "Decide whether this key needs retention coverage and update policy explicitly.",
      });
    }
    if (latest !== undefined && declared === undefined) {
      findings.push({
        code: "observed-undeclared",
        severity: "warning",
        keyRef,
        message: "A compatible key event was observed for a key absent from the manifest.",
        evidence: [...evidence, `ledger:${latest.ledger}`, `tx:${latest.transactionHash}`],
        suggestedAction: "Declare the key or document why it is intentionally outside the manifest.",
      });
    }
    if (declared !== undefined && latest === undefined) {
      findings.push({
        code: "declared-unobserved",
        severity: "info",
        keyRef,
        label: declared.label,
        message:
          input.coverage.status === "complete"
            ? "No compatible event for this declared key was observed in the covered range; this does not prove the on-chain key is absent."
            : "Observation evidence is incomplete; no conclusion about this declared key can be drawn from missing events.",
        evidence: [...evidence, `coverage:${input.coverage.status}`],
        suggestedAction: "Check instrumentation and the selected ledger range before drawing conclusions.",
      });
    }
    if (keeper !== undefined && declared === undefined && latest === undefined) {
      findings.push({
        code: "inventory-only",
        severity: "warning",
        keyRef,
        ...(label === undefined ? {} : { label }),
        message: "The keeper inventory contains a key with no declaration or compatible event evidence.",
        evidence,
        suggestedAction: "Confirm whether this is a stale entry or add its declaration and evidence source.",
      });
    }

    const livePolicy = evaluateLivePolicy(
      input.ledgerReads?.get(keyRef),
      declared?.minRemainingLedgers,
    );
    if (livePolicy.status === "below-threshold") {
      findings.push({
        code: "ttl-below-threshold",
        severity: "error",
        keyRef,
        ...(label === undefined ? {} : { label }),
        message: `The entry has ${livePolicy.remainingLedgers} ledgers remaining, at or below its configured threshold.`,
        evidence: [
          `checkedAt:${livePolicy.checkedAtLedger}`,
          `liveUntil:${livePolicy.liveUntilLedger}`,
          `threshold:${livePolicy.threshold}`,
        ],
        suggestedAction: "Investigate the keeper configuration and renew through the team's established process.",
      });
    } else if (livePolicy.status === "unknown" || livePolicy.status === "not-live-at-read-ledger") {
      findings.push({
        code: "live-entry-unavailable",
        severity: "incomplete",
        keyRef,
        ...(label === undefined ? {} : { label }),
        message: "Live ledger state is unavailable or cannot be classified safely.",
        evidence: [livePolicy.reason ?? livePolicy.status],
        suggestedAction: "Verify the key, durability, network, entry state, and RPC response.",
      });
    }

    keyResults.push({
      keyRef,
      identity: identityFor(
        keyRef,
        manifestByKey,
        keeperByKey,
        observationsByKey,
      ),
      ...(label === undefined ? {} : { label }),
      declared: declared !== undefined,
      observation:
        latest !== undefined
          ? "observed"
          : input.coverage.status === "complete"
            ? "not-observed-in-covered-range"
            : "observation-incomplete",
      keeperMembership: keeper === undefined ? "absent" : "present",
      ...(latest === undefined ? {} : { latestObservation: latest }),
      livePolicy,
      findings,
    });
  }

  const findings = [
    ...globalFindings,
    ...keyResults.flatMap((result) => result.findings),
  ];
  return {
    reportSchemaVersion: REPORT_SCHEMA_VERSION,
    toolVersion: input.toolVersion,
    generatedAt: input.generatedAt,
    manifestVersion: input.manifest.manifestVersion,
    inventoryVersion: input.keeperInventory.inventoryVersion,
    networkPassphrase: input.manifest.networkPassphrase,
    contractId: input.manifest.contractId,
    ...(input.source === undefined ? {} : { source: input.source }),
    coverage: input.coverage,
    keyResults,
    findings,
    limitations: [
      "Events are supplementary evidence from compatible instrumentation, not an exhaustive record of all storage writes.",
      "Keeper inventory membership does not prove that a keeper ran or renewed an entry.",
      "A missing live entry response cannot by itself distinguish deletion, archival, expiry, a wrong key, or a wrong durability.",
    ],
    exitDecision: policyExit(findings),
  };
}
