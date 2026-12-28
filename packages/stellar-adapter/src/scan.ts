import { Address, Contract, Networks, scValToNative, StrKey } from "@stellar/stellar-sdk/base";
import { rpc } from "@stellar/stellar-sdk";
import { ScVal, TransactionEnvelope, type LedgerKey } from "@stellar/stellar-sdk/xdr";
import {
  SCAN_LIMITATION, scanTtl, sortScannedKeys, type ContractScanReport,
  type Durability, type ScanKey, type ScanLookback, type ScanNetwork,
} from "@soroban-key-auditor/audit-core";
import { createRpcServer, sanitizedRpcOrigin, type RpcLike } from "./rpc.js";
import { buildContractDataLedgerKey, parseScValXdr, StellarKeyError } from "./xdr.js";

export const SCAN_ENDPOINTS: Record<ScanNetwork, string> = {
  testnet: "https://soroban-testnet.stellar.org",
  mainnet: "https://soroban-rpc.mainnet.stellar.gateway.fm",
};
const PAGE_SIZE = 100;
const CURSOR_PAGE_CAP = 20;
const RANGE_CHUNK = 9_000;
const TRANSACTION_CONCURRENCY = 3;
const ENTRY_BATCH = 50;
const KEY_CAP = 500;

type ScanRpc = Pick<RpcLike, "getNetwork" | "getHealth" | "getLedgerEntries" | "getEvents"> &
  Pick<rpc.Server, "getTransaction">;

export interface ScanOptions {
  contractId: string;
  network: ScanNetwork;
  rpcUrl?: string;
  lookback?: ScanLookback;
  transactionCap?: number;
  extraKeys?: string;
  signal?: AbortSignal;
  onProgress?: (message: string) => void;
}

function cancellable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    signal.addEventListener("abort", stop, { once: true });
    if (signal.aborted) stop();
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });
}

function message(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export function describeKey(key: ScVal, depth = 0): string {
  if (depth >= 5) return "…";
  switch (key.type) {
    case "scvSymbol":
    case "scvString":
      return key.value.slice(0, 90) || "(empty string)";
    case "scvVec":
      if (key.value) {
        const [first, ...rest] = key.value;
        if (first?.type === "scvSymbol") {
          return rest.length ? `${first.value}(${rest.slice(0, 3).map((item) => describeKey(item, depth + 1)).join(", ")}${rest.length > 3 ? ", …" : ""})` : first.value;
        }
        return `[${key.value.slice(0, 4).map((item) => describeKey(item, depth + 1)).join(", ")}${key.value.length > 4 ? ", …" : ""}]`;
      }
      break;
    case "scvMap":
      if (key.value) {
        const entries = key.value.slice(0, 5).map((entry) =>
          `${describeKey(entry.key, depth + 1)}: ${describeKey(entry.val, depth + 1)}`);
        return `{ ${entries.join(", ")}${key.value.length > 5 ? ", …" : ""} }`;
      }
      break;
    case "scvAddress": {
      try {
        const address = Address.fromScAddress(key.value).toString();
        return `${address.slice(0, 6)}…${address.slice(-4)}`;
      } catch {
        return "Address";
      }
    }
    case "scvBool":
    case "scvU32":
    case "scvI32":
    case "scvU64":
    case "scvI64":
      return String(key.value);
    case "scvU128":
    case "scvI128":
    case "scvU256":
    case "scvI256":
      return String(scValToNative(key));
  }
  return `${key.type.slice(3)} (${key.toXdr("base64").slice(0, 24)}…)`;
}

export function footprintKeys(envelope: TransactionEnvelope | string, contract: Contract): LedgerKey[] {
  const decoded = typeof envelope === "string" ? TransactionEnvelope.fromXdr(envelope, "base64") : envelope;
  const tx = decoded.type === "envelopeTypeTxFeeBump" ? decoded.value.tx.innerTx.value.tx :
    decoded.type === "envelopeTypeTx" ? decoded.value.tx : undefined;
  if (tx?.ext.type !== "sorobanData") return [];
  const address = contract.address().toScAddress().toXdr("base64");
  const { readOnly, readWrite } = tx.ext.value.resources.footprint;
  const distinct = new Map<string, LedgerKey>();
  for (const key of [...readOnly, ...readWrite]) {
    if (key.type === "contractData" && key.value.contract.toXdr("base64") === address &&
        key.value.key.type !== "scvLedgerKeyContractInstance") {
      distinct.set(key.toXdr("base64"), key);
    }
  }
  return [...distinct.values()];
}

function extraLedgerKeys(extraKeys: string, contractId: string, networkPassphrase: string) {
  const lines = extraKeys.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length > 100) throw new StellarKeyError("Supply at most 100 extra keys.");
  return lines.map((line, index) => {
    const match = /^(persistent|temporary)\s+(\S+)$/.exec(line);
    if (!match) throw new StellarKeyError(`Extra key ${index + 1} needs a durability followed by an ScVal XDR or symbol:NAME.`);
    const durability = match[1] as Durability;
    const raw = match[2]!;
    const key = raw.startsWith("symbol:") ? ScVal.scvSymbol(raw.slice(7)) : parseScValXdr(raw);
    if (key.type === "scvLedgerKeyContractInstance") {
      throw new StellarKeyError("The contract instance is already queried separately.");
    }
    return buildContractDataLedgerKey({
      contractId, durability, networkPassphrase, keyScValXdr: key.toXdr("base64"),
    });
  });
}

function entryTtl(entry: { liveUntilLedgerSeq?: number } | undefined, checkedAtLedger: number): ContractScanReport["instance"] {
  if (!entry) return { status: "archived-or-not-found", checkedAtLedger, reason: "This RPC did not return a live entry." };
  if (entry.liveUntilLedgerSeq === undefined) {
    return { status: "unknown", checkedAtLedger, reason: "RPC returned no TTL for this entry." };
  }
  return scanTtl(checkedAtLedger, entry.liveUntilLedgerSeq);
}

const PASSPHRASES: Record<ScanNetwork, string> = { mainnet: Networks.PUBLIC, testnet: Networks.TESTNET };

type InstanceRpc = Pick<ScanRpc, "getNetwork" | "getLedgerEntries">;

export async function scanContract(
  options: ScanOptions, client?: ScanRpc, alternateClient?: InstanceRpc,
): Promise<ContractScanReport> {
  const { contractId, network, signal, onProgress } = options;
  if (!StrKey.isValidContract(contractId)) throw new StellarKeyError("Enter a valid Stellar contract ID beginning with C.");
  if (network !== "testnet" && network !== "mainnet") throw new StellarKeyError("Choose Testnet or Mainnet.");
  const lookback = options.lookback ?? 2_000;
  const transactionCap = options.transactionCap ?? 30;
  if (lookback !== "retained" && (!Number.isSafeInteger(lookback) || lookback < 1)) {
    throw new StellarKeyError("Lookback must be a positive integer or retained.");
  }
  if (!Number.isInteger(transactionCap) || transactionCap < 1 || transactionCap > 100) {
    throw new StellarKeyError("Transaction cap must be an integer from 1 to 100.");
  }
  const rpcUrl = options.rpcUrl ?? SCAN_ENDPOINTS[network];
  const networkPassphrase = PASSPHRASES[network];
  const extras = extraLedgerKeys(options.extraKeys ?? "", contractId, networkPassphrase);
  const server = client ?? createRpcServer(rpcUrl);
  const contract = new Contract(contractId);
  const instanceKey = contract.getFootprint();
  let retryAfter = 0;
  async function request<T>(send: () => Promise<T>): Promise<T> {
    for (let attempt = 0;; attempt++) {
      signal?.throwIfAborted();
      const delay = retryAfter - Date.now();
      if (delay > 0) await cancellable(new Promise((resolve) => setTimeout(resolve, delay)), signal);
      signal?.throwIfAborted();
      try {
        return await cancellable(send(), signal);
      } catch (error) {
        signal?.throwIfAborted();
        if (!/\b429\b|too many requests|rate.limit/i.test(message(error)) || attempt >= 2) throw error;
        retryAfter = Math.max(retryAfter, Date.now() + 600 * 2 ** attempt);
      }
    }
  }

  onProgress?.("Checking the network and available history…");
  const chain = await request(() => server.getNetwork());
  if (chain.passphrase !== networkPassphrase) throw new Error(`This endpoint does not serve Stellar ${network === "mainnet" ? "Mainnet" : "Testnet"}.`);
  const health = await request(() => server.getHealth());
  const endLedger = health.latestLedger;
  const startLedger = lookback === "retained" ? health.oldestLedger : Math.max(health.oldestLedger, endLedger - lookback + 1);
  const notes: string[] = [];
  let eventsWithoutHash = 0;
  let instance: ContractScanReport["instance"];
  const keys: ScanKey[] = [];
  const instanceXdr = instanceKey.toXdr("base64");
  try {
    const result = await request(() => server.getLedgerEntries(instanceKey));
    const entry = result.entries.find((row) => row.key.toXdr("base64") === instanceXdr);
    instance = entryTtl(entry, result.latestLedger);
    if (entry?.val.type === "contractData" && entry.val.value.val.type === "scvContractInstance") {
      for (const { key } of entry.val.value.val.value.storage ?? []) {
        keys.push({ name: describeKey(key), keyScValXdr: key.toXdr("base64"), durability: "instance", source: "instance", ...instance });
      }
    } else if (entry) {
      instance = { status: "unknown", checkedAtLedger: result.latestLedger, reason: "RPC response did not contain a decodable contract instance." };
    }
  } catch (error) {
    signal?.throwIfAborted();
    instance = { status: "unknown", reason: `Instance read failed: ${message(error)}` };
  }

  let alternateNetwork: ContractScanReport["alternateNetwork"];
  let alternateNetworkCheckFailed = false;
  if (instance.status === "archived-or-not-found" && (!client || alternateClient)) {
    const otherNetwork = network === "mainnet" ? "testnet" : "mainnet";
    onProgress?.(`Checking for this contract on ${otherNetwork === "mainnet" ? "Mainnet" : "Testnet"}…`);
    try {
      const other = alternateClient ?? createRpcServer(SCAN_ENDPOINTS[otherNetwork]);
      const otherChain = await request(() => other.getNetwork());
      if (otherChain.passphrase !== PASSPHRASES[otherNetwork]) throw new Error("Unexpected network passphrase");
      const result = await request(() => other.getLedgerEntries(instanceKey));
      if (result.entries.some((entry) => entry.key.toXdr("base64") === instanceXdr &&
          entry.val.type === "contractData" && entry.val.value.val.type === "scvContractInstance")) {
        alternateNetwork = { network: otherNetwork, checkedAtLedger: result.latestLedger };
      }
    } catch {
      signal?.throwIfAborted();
      alternateNetworkCheckFailed = true;
    }
  }

  const transactions = new Map<string, number>();
  const filters: rpc.Api.EventFilter[] = [{ type: "contract", contractIds: [contractId] }];
  let scannedFromLedger = startLedger;
  let scannedThroughLedger = startLedger - 1;
  let capHit = false;
  let cursorPages = 0;
  let refreshedRetention = false;
  try {
    for (let chunkStart = startLedger; !alternateNetwork && chunkStart <= endLedger && !capHit;) {
      const chunkEnd = Math.min(chunkStart + RANGE_CHUNK, endLedger + 1);
      let cursor: string | undefined;
      const seenCursors = new Set<string>();
      for (;;) {
        onProgress?.(`Scanning ledgers ${chunkStart.toLocaleString()}–${(chunkEnd - 1).toLocaleString()} · ${transactions.size} transactions found`);
        let response;
        try {
          response = await request(() => server.getEvents(cursor
            ? { cursor, filters, limit: PAGE_SIZE }
            : { startLedger: chunkStart, endLedger: chunkEnd, filters, limit: PAGE_SIZE }));
        } catch (error) {
          // The RPC can evict a ledger between the initial health check and first query.
          if (cursor || chunkStart !== startLedger || refreshedRetention) throw error;
          const latestHealth = await request(() => server.getHealth());
          if (latestHealth.oldestLedger <= chunkStart || latestHealth.oldestLedger > endLedger) throw error;
          refreshedRetention = true;
          chunkStart = latestHealth.oldestLedger;
          scannedFromLedger = chunkStart;
          scannedThroughLedger = chunkStart - 1;
          notes.push("The oldest ledgers expired during setup. The scan starts at the updated RPC retention boundary.");
          break;
        }
        const inRange = response.events.filter((event) => event.ledger >= chunkStart && event.ledger < chunkEnd);
        const lastEvent = inRange.at(-1);
        if (lastEvent) scannedThroughLedger = Math.max(scannedThroughLedger, lastEvent.ledger - 1);
        for (const event of inRange) {
          if (event.txHash) transactions.set(event.txHash, event.ledger);
          else eventsWithoutHash++;
        }
        if (transactions.size > transactionCap) {
          capHit = true;
          notes.push("Transaction cap reached. Some discovered transactions were left undecoded, and later events may be unscanned.");
          break;
        }
        if (!response.events.length || response.events.some((event) => event.ledger >= chunkEnd)) {
          scannedThroughLedger = chunkEnd - 1;
          chunkStart = chunkEnd;
          break;
        }
        if (cursorPages >= CURSOR_PAGE_CAP) {
          capHit = true;
          notes.push("Event pagination cap reached before the full window could be scanned.");
          break;
        }
        if (!response.cursor || seenCursors.has(response.cursor)) throw new Error("RPC did not advance its event cursor.");
        seenCursors.add(response.cursor);
        cursor = response.cursor;
        cursorPages++;
      }
    }
  } catch (error) {
    signal?.throwIfAborted();
    notes.push(`Event history incomplete: ${message(error)}`);
  }
  if (eventsWithoutHash) notes.push(`${eventsWithoutHash} events had no transaction hash.`);

  const targets = new Map<string, { key: LedgerKey; lastSeen?: ScanKey["lastSeen"] }>();
  if (!alternateNetwork) for (const key of extras) targets.set(key.toXdr("base64"), { key });
  const selected = [...transactions].slice(0, transactionCap);
  let transactionsDecoded = 0;
  let keyCapHit = false;
  let finished = 0;
  for (let offset = 0; offset < selected.length; offset += TRANSACTION_CONCURRENCY) {
    const group = await Promise.all(selected.slice(offset, offset + TRANSACTION_CONCURRENCY).map(async ([hash, ledger]) => {
      try {
        const tx = await request(() => server.getTransaction(hash));
        if (tx.status === "NOT_FOUND") throw new Error("Transaction is outside this RPC's accessible history.");
        return { hash, ledger: tx.ledger ?? ledger, keys: footprintKeys(tx.envelopeXdr, contract) };
      } catch (error) {
        signal?.throwIfAborted();
        notes.push(`Transaction ${hash} could not be decoded: ${message(error)}`);
        return undefined;
      } finally {
        onProgress?.(`Decoding transactions · ${++finished}/${selected.length}`);
      }
    }));
    for (const item of group) {
      if (!item) continue;
      transactionsDecoded++;
      for (const key of item.keys) {
        const ref = key.toXdr("base64");
        const prior = targets.get(ref);
        if (!prior && targets.size >= KEY_CAP) {
          capHit = true;
          keyCapHit = true;
          continue;
        }
        if (!prior?.lastSeen || item.ledger >= prior.lastSeen.ledger) {
          targets.set(ref, { key, lastSeen: { ledger: item.ledger, transactionHash: item.hash } });
        }
      }
    }
  }
  if (keyCapHit) notes.push(`At most ${KEY_CAP} individually addressable keys are checked.`);

  const rows = [...targets.values()];
  for (let offset = 0; offset < rows.length; offset += ENTRY_BATCH) {
    const batch = rows.slice(offset, offset + ENTRY_BATCH);
    onProgress?.(`Reading entry TTLs · ${offset}/${rows.length} keys`);
    const pending: ScanKey[] = batch.flatMap(({ key, lastSeen }) => key.type === "contractData" ? [{
      name: describeKey(key.value.key),
      keyScValXdr: key.value.key.toXdr("base64"),
      durability: key.value.durability.name,
      source: lastSeen ? "footprint" : "supplied",
      status: "unknown",
      ...(lastSeen ? { lastSeen } : {}),
    }] : []);
    try {
      const result = await request(() => server.getLedgerEntries(...batch.map(({ key }) => key)));
      const byXdr = new Map(result.entries.map((entry) => [entry.key.toXdr("base64"), entry]));
      for (const [index, row] of pending.entries()) {
        keys.push({ ...row, ...entryTtl(byXdr.get(batch[index]!.key.toXdr("base64")), result.latestLedger) });
      }
    } catch (error) {
      signal?.throwIfAborted();
      keys.push(...pending.map((row) => ({ ...row, reason: `TTL read failed: ${message(error)}` })));
    }
  }
  if (keys.some((key) => key.status === "unknown")) notes.push("Some key TTLs could not be verified.");
  return {
    scanSchemaVersion: "1.0", generatedAt: new Date().toISOString(),
    contractId, network, networkPassphrase, rpcOrigin: sanitizedRpcOrigin(rpcUrl), instance,
    ...(alternateNetwork ? { alternateNetwork } : {}),
    ...(alternateNetworkCheckFailed ? { alternateNetworkCheckFailed } : {}),
    coverage: {
      startLedger, endLedger, scannedThroughLedger,
      ...(scannedThroughLedger >= scannedFromLedger ? { scannedFromLedger } : {}),
      ledgersScanned: scannedThroughLedger - scannedFromLedger + 1,
      transactionsFound: transactions.size, transactionsDecoded, transactionCap, capHit, notes,
    },
    keys: keys.sort(sortScannedKeys),
    limitation: SCAN_LIMITATION,
  };
}
