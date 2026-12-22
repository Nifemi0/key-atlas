import {
  KEEPER_SCHEMA_VERSION,
  MANIFEST_SCHEMA_VERSION,
  type AuditManifest,
  type KeeperInventory,
  type ValidationIssue,
  type ValidationResult,
} from "./domain.js";
import { canonicalKeyRef, normalizeIdentity } from "./canonical.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function validateCommonHeader(
  input: Record<string, unknown>,
  expectedSchema: string,
  versionField: string,
  issues: ValidationIssue[],
): void {
  if (input.schemaVersion !== expectedSchema) {
    issues.push({
      path: "schemaVersion",
      message: `must equal supported version ${expectedSchema}`,
    });
  }
  if (!text(input[versionField])) {
    issues.push({ path: versionField, message: "must be a non-empty string" });
  }
  if (!text(input.contractId)) {
    issues.push({ path: "contractId", message: "must be a non-empty string" });
  }
  if (!text(input.networkPassphrase)) {
    issues.push({
      path: "networkPassphrase",
      message: "must be a non-empty string",
    });
  }
  if (!Array.isArray(input.entries)) {
    issues.push({ path: "entries", message: "must be an array" });
  }
}

function validateEntryIdentity(
  entry: Record<string, unknown>,
  path: string,
  expectedContract: unknown,
  expectedNetwork: unknown,
  issues: ValidationIssue[],
): void {
  if (entry.contractId !== expectedContract) {
    issues.push({
      path: `${path}.contractId`,
      message: "must match the document contractId",
    });
  }
  if (entry.networkPassphrase !== expectedNetwork) {
    issues.push({
      path: `${path}.networkPassphrase`,
      message: "must match the document networkPassphrase",
    });
  }
  try {
    normalizeIdentity(entry as never);
  } catch (error) {
    issues.push({
      path,
      message: error instanceof Error ? error.message : "invalid key identity",
    });
  }
}

function addDuplicateIssues(
  entries: Record<string, unknown>[],
  issues: ValidationIssue[],
): void {
  const seen = new Map<string, number>();
  entries.forEach((entry, index) => {
    try {
      const keyRef = canonicalKeyRef(entry as never);
      const first = seen.get(keyRef);
      if (first !== undefined) {
        issues.push({
          path: `entries[${index}]`,
          message: `duplicates canonical key from entries[${first}]`,
        });
      } else {
        seen.set(keyRef, index);
      }
    } catch {
      // The identity-specific validation already reports the actionable error.
    }
  });
}

export function validateManifest(input: unknown): ValidationResult<AuditManifest> {
  if (!isRecord(input)) {
    return { ok: false, issues: [{ path: "$", message: "must be an object" }] };
  }

  const issues: ValidationIssue[] = [];
  validateCommonHeader(input, MANIFEST_SCHEMA_VERSION, "manifestVersion", issues);
  if (!text(input.compatibleEventSchema)) {
    issues.push({
      path: "compatibleEventSchema",
      message: "must be a non-empty versioned event schema name",
    });
  }

  const validEntries: Record<string, unknown>[] = [];
  if (Array.isArray(input.entries)) {
    input.entries.forEach((rawEntry, index) => {
      const path = `entries[${index}]`;
      if (!isRecord(rawEntry)) {
        issues.push({ path, message: "must be an object" });
        return;
      }
      validEntries.push(rawEntry);
      validateEntryIdentity(
        rawEntry,
        path,
        input.contractId,
        input.networkPassphrase,
        issues,
      );
      if (!text(rawEntry.label)) {
        issues.push({ path: `${path}.label`, message: "must be non-empty" });
      }
      if (
        rawEntry.criticality !== "critical" &&
        rawEntry.criticality !== "important" &&
        rawEntry.criticality !== "informational"
      ) {
        issues.push({
          path: `${path}.criticality`,
          message: "must be critical, important, or informational",
        });
      }
      if (typeof rawEntry.requiredInKeeper !== "boolean") {
        issues.push({
          path: `${path}.requiredInKeeper`,
          message: "must be a boolean",
        });
      }
      if (
        rawEntry.minRemainingLedgers !== undefined &&
        (!Number.isSafeInteger(rawEntry.minRemainingLedgers) ||
          (rawEntry.minRemainingLedgers as number) < 0)
      ) {
        issues.push({
          path: `${path}.minRemainingLedgers`,
          message: "must be a non-negative safe integer",
        });
      }
    });
  }
  addDuplicateIssues(validEntries, issues);

  return issues.length > 0
    ? { ok: false, issues }
    : { ok: true, value: input as unknown as AuditManifest };
}

export function validateKeeperInventory(
  input: unknown,
): ValidationResult<KeeperInventory> {
  if (!isRecord(input)) {
    return { ok: false, issues: [{ path: "$", message: "must be an object" }] };
  }

  const issues: ValidationIssue[] = [];
  validateCommonHeader(input, KEEPER_SCHEMA_VERSION, "inventoryVersion", issues);
  const validEntries: Record<string, unknown>[] = [];
  if (Array.isArray(input.entries)) {
    input.entries.forEach((rawEntry, index) => {
      const path = `entries[${index}]`;
      if (!isRecord(rawEntry)) {
        issues.push({ path, message: "must be an object" });
        return;
      }
      validEntries.push(rawEntry);
      validateEntryIdentity(
        rawEntry,
        path,
        input.contractId,
        input.networkPassphrase,
        issues,
      );
      if (rawEntry.label !== undefined && !text(rawEntry.label)) {
        issues.push({ path: `${path}.label`, message: "must be non-empty" });
      }
    });
  }
  addDuplicateIssues(validEntries, issues);

  return issues.length > 0
    ? { ok: false, issues }
    : { ok: true, value: input as unknown as KeeperInventory };
}
