import { Contract, StrKey } from "@stellar/stellar-sdk/base";
import {
  ContractDataDurability,
  LedgerKey,
  LedgerKeyContractData,
  ScVal,
} from "@stellar/stellar-sdk/xdr";
import type { KeyIdentityInput } from "@soroban-key-auditor/audit-core";

export class StellarKeyError extends Error {
  constructor(message: string, public readonly path?: string) {
    super(message);
    this.name = "StellarKeyError";
  }
}

export function parseScValXdr(value: string): ScVal {
  try {
    return ScVal.fromXdr(value.replace(/\s+/g, ""), "base64");
  } catch (cause) {
    throw new StellarKeyError(
      `keyScValXdr is not a valid base64-encoded ScVal: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
  }
}

export function validateStellarIdentity(input: KeyIdentityInput): void {
  if (!StrKey.isValidContract(input.contractId)) {
    throw new StellarKeyError("contractId has an invalid Stellar StrKey checksum");
  }
  if (input.networkPassphrase.trim().length === 0) {
    throw new StellarKeyError("networkPassphrase must not be empty");
  }
  if (input.durability !== "persistent" && input.durability !== "temporary") {
    throw new StellarKeyError("durability must be persistent or temporary");
  }
  parseScValXdr(input.keyScValXdr);
}

export function buildContractDataLedgerKey(input: KeyIdentityInput): LedgerKey {
  validateStellarIdentity(input);
  const contract = new Contract(input.contractId);
  return LedgerKey.contractData(
    new LedgerKeyContractData({
      contract: contract.address().toScAddress(),
      key: parseScValXdr(input.keyScValXdr),
      durability:
        input.durability === "persistent"
          ? ContractDataDurability.persistent
          : ContractDataDurability.temporary,
    }),
  );
}

export function canonicalScValXdr(value: string): string {
  return parseScValXdr(value).toXdr("base64");
}
