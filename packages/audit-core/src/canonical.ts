import type { KeyIdentityInput } from "./domain.js";

const CONTRACT_ID_PATTERN = /^C[A-Z2-7]{55}$/;

function toBase64Url(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replace(/\+/gu, "-")
    .replace(/\//gu, "_")
    .replace(/=+$/u, "");
}

export function normalizeBase64(value: string): string {
  const compact = value.replace(/\s+/g, "");
  if (compact.length === 0 || compact.length % 4 === 1) {
    throw new Error("keyScValXdr must be non-empty base64");
  }

  const padded = `${compact}${"=".repeat((4 - (compact.length % 4)) % 4)}`;
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(padded)) {
    throw new Error("keyScValXdr contains invalid base64 characters or padding");
  }

  let decoded: string;
  try {
    decoded = atob(padded);
  } catch {
    throw new Error("keyScValXdr contains invalid base64 characters or padding");
  }
  if (decoded.length === 0) {
    throw new Error("keyScValXdr must decode to at least one byte");
  }

  return btoa(decoded);
}

export function normalizeIdentity(input: KeyIdentityInput): KeyIdentityInput {
  const networkPassphrase = input.networkPassphrase.trim();
  const contractId = input.contractId.trim().toUpperCase();

  if (networkPassphrase.length === 0) {
    throw new Error("networkPassphrase must not be empty");
  }
  if (!CONTRACT_ID_PATTERN.test(contractId)) {
    throw new Error("contractId must be a 56-character Stellar contract StrKey");
  }
  if (input.durability !== "persistent" && input.durability !== "temporary") {
    throw new Error("durability must be persistent or temporary");
  }

  return {
    networkPassphrase,
    contractId,
    durability: input.durability,
    keyScValXdr: normalizeBase64(input.keyScValXdr),
  };
}

export function canonicalKeyRef(input: KeyIdentityInput): string {
  const normalized = normalizeIdentity(input);
  const tuple = JSON.stringify([
    "soroban-contract-data-key",
    1,
    normalized.networkPassphrase,
    normalized.contractId,
    normalized.durability,
    normalized.keyScValXdr,
  ]);
  return `skey1_${toBase64Url(tuple)}`;
}
