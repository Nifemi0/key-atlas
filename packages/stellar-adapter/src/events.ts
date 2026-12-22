import { ScVal } from "@stellar/stellar-sdk/xdr";
import type { rpc } from "@stellar/stellar-sdk";
import type {
  Durability,
  KeyObservation,
} from "@soroban-key-auditor/audit-core";

export const STORAGE_KEY_EVENT_TOPIC = "storage_key_v1";
export const STORAGE_KEY_EVENT_SCHEMA = "storage-key/v1";

function expectSymbol(value: ScVal, field: string): string {
  if (value.type !== "scvSymbol") {
    throw new Error(`${field} must be an ScVal symbol`);
  }
  return value.value;
}

function mapField(value: ScVal, name: string): ScVal {
  if (value.type !== "scvMap" || value.value === null) {
    throw new Error("event value must be a non-null ScVal map");
  }
  const entry = value.value.find(
    (candidate) =>
      candidate.key.type === "scvSymbol" && candidate.key.value === name,
  );
  if (entry === undefined) throw new Error(`event value is missing ${name}`);
  return entry.val;
}

function decodeContractEnumName(value: ScVal, field: string): string {
  if (value.type !== "scvVec" || value.value === null || value.value.length < 1) {
    throw new Error(`${field} must be a contract enum ScVal vector`);
  }
  return expectSymbol(value.value[0]!, `${field}[0]`);
}

export function decodeStorageKeyEvent(
  event: rpc.Api.EventResponse,
  networkPassphrase: string,
): KeyObservation | undefined {
  if (event.type !== "contract" || event.contractId === undefined) return undefined;
  if (event.topic.length < 3) return undefined;
  if (expectSymbol(event.topic[0]!, "topic[0]") !== STORAGE_KEY_EVENT_TOPIC) {
    return undefined;
  }
  if (event.topic[1]?.type !== "scvU32" || event.topic[1].value !== 1) {
    throw new Error("storage key event has an unsupported version");
  }
  const actionName = expectSymbol(event.topic[2]!, "topic[2]");
  if (actionName !== "upsert" && actionName !== "delete") {
    throw new Error(`storage key event has unsupported action ${actionName}`);
  }

  const durabilityName = decodeContractEnumName(
    mapField(event.value, "durability"),
    "durability",
  );
  const durability: Durability =
    durabilityName === "Persistent"
      ? "persistent"
      : durabilityName === "Temporary"
        ? "temporary"
        : (() => {
            throw new Error(`unsupported storage durability ${durabilityName}`);
          })();
  const key = mapField(event.value, "key");

  return {
    networkPassphrase,
    contractId: event.contractId.toString(),
    durability,
    keyScValXdr: key.toXdr("base64"),
    eventSchema: STORAGE_KEY_EVENT_SCHEMA,
    action: actionName,
    ledger: event.ledger,
    pagingToken: event.id,
    transactionHash: event.txHash,
  };
}
