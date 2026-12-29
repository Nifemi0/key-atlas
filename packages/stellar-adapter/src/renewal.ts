import { encodeMuxedAccountToAddress, hash } from "@stellar/stellar-sdk/base";
import type { rpc } from "@stellar/stellar-sdk";
import {
  LedgerKey, LedgerKeyContractData, TransactionEnvelope,
  type LedgerEntryChange, type MuxedAccount,
} from "@stellar/stellar-sdk/xdr";
import type { ScanRenewal } from "@soroban-key-auditor/audit-core";

export function envelopeTransaction(envelope: TransactionEnvelope | string) {
  const decoded = typeof envelope === "string" ? TransactionEnvelope.fromXdr(envelope, "base64") : envelope;
  if (decoded.type === "envelopeTypeTxFeeBump") return decoded.value.tx.innerTx.value.tx;
  if (decoded.type === "envelopeTypeTx") return decoded.value.tx;
  return undefined;
}

function ttlHash(key: LedgerKey): string {
  return Array.from(hash(key.toXdr()), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function restoredDataHash(change: LedgerEntryChange): string | undefined {
  if (change.type !== "ledgerEntryRestored" || change.value.data.type !== "contractData") return;
  const { contract, durability, key } = change.value.data.value;
  return ttlHash(LedgerKey.contractData(new LedgerKeyContractData({ contract, durability, key })));
}

export function decodeRenewals(
  response: rpc.Api.GetTransactionResponse,
  keys: LedgerKey[],
  position: Pick<ScanRenewal, "ledger" | "applicationOrder" | "transactionHash" | "source">,
) {
  const renewals = new Map<string, ScanRenewal>();
  if (response.status !== "SUCCESS") return { metadataAvailable: false, renewals };
  const meta = response.resultMetaXdr;
  const tx = envelopeTransaction(response.envelopeXdr);
  if (!tx || (meta?.type !== "v3" && meta?.type !== "v4")) {
    return { metadataAvailable: false, renewals };
  }
  const byHash = new Map(keys.map((key) => [ttlHash(key), key]));
  const restoredData = new Set([
    ...meta.value.txChangesBefore, ...meta.value.operations.flatMap(({ changes }) => changes),
    ...meta.value.txChangesAfter,
  ].flatMap((change) => restoredDataHash(change) ?? []));

  function add(
    changes: LedgerEntryChange[], account: MuxedAccount, operationIndex: number | null, isRestore: boolean,
  ) {
    const before = new Map<string, number>();
    const restoredInBatch = new Set(changes.flatMap((change) => restoredDataHash(change) ?? []));
    for (const change of changes) {
      if (change.type === "ledgerEntryRemoved" || change.value.data.type !== "ttl") continue;
      const { keyHash, liveUntilLedgerSeq } = change.value.data.value;
      const lookup = keyHash.toXdr("hex");
      const key = byHash.get(lookup);
      if (!key) continue;
      if (change.type === "ledgerEntryState") {
        before.set(lookup, liveUntilLedgerSeq);
        continue;
      }

      const oldLiveUntilLedger = before.get(lookup) ?? null;
      if (oldLiveUntilLedger !== null && liveUntilLedgerSeq <= oldLiveUntilLedger) continue;
      // An expired persistent TTL followed by a live TTL is also restore
      // evidence for older metadata that represents restoration as an update.
      const expiredPersistent = key.type === "contractData" && key.value.durability.name === "persistent" &&
        oldLiveUntilLedger !== null && oldLiveUntilLedger < position.ledger && liveUntilLedgerSeq >= position.ledger;
      const restored = change.type === "ledgerEntryRestored" ||
        restoredInBatch.has(lookup) || (change.type === "ledgerEntryCreated" && restoredData.has(lookup)) ||
        isRestore || expiredPersistent;
      const kind = restored ? "restored" : change.type === "ledgerEntryCreated" ? "created" :
        oldLiveUntilLedger !== null ? "renewed" : undefined;
      if (!kind) continue;
      renewals.set(key.toXdr("base64"), {
        ...position, kind, oldLiveUntilLedger, newLiveUntilLedger: liveUntilLedgerSeq,
        sourceAccount: encodeMuxedAccountToAddress(account), operationIndex,
      });
    }
  }

  add(meta.value.txChangesBefore, tx.sourceAccount, null, false);
  for (const [index, operationMeta] of meta.value.operations.entries()) {
    const operation = tx.operations[index];
    add(operationMeta.changes, operation?.sourceAccount ?? tx.sourceAccount, index,
      operation?.body.type === "restoreFootprint");
  }
  add(meta.value.txChangesAfter, tx.sourceAccount, null, false);
  return { metadataAvailable: true, renewals };
}
