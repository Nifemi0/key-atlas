import {
  Account, Contract, Networks, Operation, SorobanDataBuilder, StrKey, TransactionBuilder,
} from "@stellar/stellar-sdk/base";
import type { rpc } from "@stellar/stellar-sdk";
import {
  ContractDataDurability, ContractDataEntry, ContractExecutable, ExtensionPoint, LedgerEntryData,
  ScContractInstance, ScMapEntry, ScVal,
} from "@stellar/stellar-sdk/xdr";
import { expect, it, vi } from "vitest";
import { describeKey, footprintKeys, scanContract } from "./scan.js";
import { buildContractDataLedgerKey } from "./xdr.js";

const contractId = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM";
const contract = new Contract(contractId);
const accountId = StrKey.encodeEd25519PublicKey(Buffer.alloc(32));
const otherContract = StrKey.encodeContract(Buffer.alloc(32, 1));
const options = { contractId, network: "testnet" } as const;
const identity = {
  contractId, networkPassphrase: Networks.TESTNET,
  keyScValXdr: ScVal.scvSymbol("Policy").toXdr("base64"),
} as const;
const persistent = buildContractDataLedgerKey({ ...identity, durability: "persistent" });
const temporary = buildContractDataLedgerKey({ ...identity, durability: "temporary" });

function fixtureTransaction(key = persistent) {
  const data = new SorobanDataBuilder()
    .setReadOnly([key, contract.getFootprint()])
    .setReadWrite([key, temporary, buildContractDataLedgerKey({
      ...identity, contractId: otherContract, durability: "persistent",
    })]).build();
  return new TransactionBuilder(new Account(accountId, "0"), {
    fee: "100", networkPassphrase: Networks.TESTNET,
  }).addOperation(contract.call("example")).setSorobanData(data).setTimeout(0).build();
}

function emptyPage(cursor = "end") {
  return { cursor, events: [], oldestLedger: 190, latestLedger: 200 };
}

function mockRpc() {
  return {
    getNetwork: vi.fn(async () => ({ passphrase: Networks.TESTNET, protocolVersion: "30" })),
    getHealth: vi.fn(async () => ({ status: "healthy", oldestLedger: 190, latestLedger: 200, ledgerRetentionWindow: 11 })),
    getLedgerEntries: vi.fn(async (..._keys: Parameters<rpc.Server["getLedgerEntries"]>): ReturnType<rpc.Server["getLedgerEntries"]> => ({ entries: [], latestLedger: 201 })),
    getEvents: vi.fn(async (_request: rpc.Api.GetEventsRequest): Promise<rpc.Api.GetEventsResponse> => emptyPage()),
    getTransaction: vi.fn(),
  };
}

function instanceEntry() {
  return {
    key: contract.getFootprint(),
    val: LedgerEntryData.contractData(new ContractDataEntry({
      ext: ExtensionPoint.v0(),
      contract: contract.address().toScAddress(),
      key: ScVal.scvLedgerKeyContractInstance(),
      durability: ContractDataDurability.persistent,
      val: ScVal.scvContractInstance(new ScContractInstance({
        executable: ContractExecutable.contractExecutableStellarAsset(), storage: null,
      })),
    })),
    lastModifiedLedgerSeq: 400,
    liveUntilLedgerSeq: 900,
  };
}

it.each([
  ["testnet", "mainnet", Networks.PUBLIC],
  ["mainnet", "testnet", Networks.TESTNET],
] as const)("finds a live instance on %s's alternate network", async (network, otherNetwork, passphrase) => {
  const client = mockRpc();
  const other = mockRpc();
  if (network === "mainnet") client.getNetwork.mockResolvedValue({ passphrase: Networks.PUBLIC, protocolVersion: "30" });
  other.getNetwork.mockResolvedValue({ passphrase, protocolVersion: "30" });
  other.getLedgerEntries.mockResolvedValue({ entries: [instanceEntry()], latestLedger: 410 });
  const report = await scanContract({ ...options, network }, client, other);
  expect(other.getLedgerEntries).toHaveBeenCalledWith(contract.getFootprint());
  expect(report.alternateNetwork).toEqual({ network: otherNetwork, checkedAtLedger: 410 });
  expect(report.coverage.ledgersScanned).toBe(0);
  expect(client.getEvents).not.toHaveBeenCalled();
});

it("keeps a failed alternate RPC distinct from a verified mismatch", async () => {
  const client = mockRpc();
  const other = mockRpc();
  other.getNetwork.mockRejectedValue(new Error("Offline"));
  const report = await scanContract(options, client, other);
  expect(report.alternateNetwork).toBeUndefined();
  expect(report.alternateNetworkCheckFailed).toBe(true);
  expect(client.getEvents).toHaveBeenCalledTimes(1);
});

it("does not probe the other network when the selected instance read failed", async () => {
  const client = mockRpc();
  const other = mockRpc();
  client.getLedgerEntries.mockRejectedValue(new Error("Offline"));
  const report = await scanContract(options, client, other);
  expect(report.instance.status).toBe("unknown");
  expect(other.getNetwork).not.toHaveBeenCalled();
});

it("walks retained chunks newest first and ignores cursor events beyond a chunk", async () => {
  const client = mockRpc();
  client.getHealth.mockResolvedValue({ status: "healthy", oldestLedger: 10, latestLedger: 20_010, ledgerRetentionWindow: 20_001 });
  const hash = "b".repeat(64);
  client.getEvents
    .mockResolvedValueOnce({ ...emptyPage("more"), events: [event("first", hash, 19_000)] })
    .mockResolvedValueOnce({ ...emptyPage("past"), events: [event("past", "c".repeat(64), 20_015)] });
  client.getTransaction.mockResolvedValue({ status: "SUCCESS", envelopeXdr: fixtureTransaction().toEnvelope(), ledger: 19_000 });
  const report = await scanContract({ ...options, lookback: "retained" }, client);
  expect(client.getEvents.mock.calls.map(([query]) => [query.startLedger, query.endLedger, query.cursor])).toEqual([
    [11_371, 20_011, undefined],
    [undefined, undefined, "more"],
    [2_731, 11_371, undefined],
    [10, 2_731, undefined],
  ]);
  expect(report.coverage).toMatchObject({ scannedFromLedger: 10, scannedThroughLedger: 20_010, ledgersScanned: 20_001, transactionsFound: 1 });
});

it("refreshes the retention boundary when the oldest chunk expires mid-scan", async () => {
  const client = mockRpc();
  client.getHealth.mockResolvedValueOnce({ status: "healthy", oldestLedger: 10, latestLedger: 10_000, ledgerRetentionWindow: 9_991 })
    .mockResolvedValueOnce({ status: "healthy", oldestLedger: 12, latestLedger: 10_002, ledgerRetentionWindow: 9_991 });
  client.getEvents.mockResolvedValueOnce(emptyPage())
    .mockRejectedValueOnce({ code: -32600, message: "startLedger must be within the ledger range: 12 - 10002" });
  const report = await scanContract({ ...options, lookback: "retained" }, client);
  expect(report.coverage).toMatchObject({ startLedger: 10, endLedger: 10_000, scannedFromLedger: 12, scannedThroughLedger: 10_000, ledgersScanned: 9_989 });
  expect(report.coverage.notes[0]).toContain("Oldest ledgers expired");
  expect(client.getEvents).toHaveBeenNthCalledWith(3, expect.objectContaining({ startLedger: 12, endLedger: 1_361 }));
});

it("keeps completed chunks visible after a later event query fails", async () => {
  const client = mockRpc();
  client.getHealth.mockResolvedValue({ status: "healthy", oldestLedger: 10, latestLedger: 20_010, ledgerRetentionWindow: 20_001 });
  client.getEvents.mockResolvedValueOnce(emptyPage()).mockRejectedValueOnce(new Error("RPC offline"));
  const report = await scanContract({ ...options, lookback: "retained" }, client);
  expect(report.coverage).toMatchObject({ scannedFromLedger: 11_371, scannedThroughLedger: 20_010, ledgersScanned: 8_640 });
  expect(report.coverage.notes[0]).toContain("RPC offline");
});

it("reports the message and code of a plain RPC error", async () => {
  const client = mockRpc();
  client.getEvents.mockRejectedValueOnce({ code: -32603, message: "Temporary server failure" });
  const report = await scanContract(options, client);
  expect(report.coverage.notes).toEqual(["Event history incomplete: Temporary server failure (code -32603)"]);
  expect(report.coverage.ledgersScanned).toBe(0);
});

it("retries a plain RPC rate-limit code", async () => {
  const client = mockRpc();
  const onProgress = vi.fn();
  client.getEvents.mockRejectedValueOnce({ code: 429, message: "Try again" });
  const report = await scanContract({ ...options, onProgress }, client);
  expect(client.getEvents).toHaveBeenCalledTimes(2);
  expect(onProgress).toHaveBeenCalledWith("RPC rate limit reached. Retrying…");
  expect(report.coverage).toMatchObject({ ledgersScanned: 11, notes: [] });
});

it.each([1, 2])("preserves recent keys in a longer window with transaction cap %i", async (transactionCap) => {
  async function run(lookback: number | "retained") {
    const client = mockRpc();
    client.getHealth.mockResolvedValue({ status: "healthy", oldestLedger: 10, latestLedger: 10_000, ledgerRetentionWindow: 9_991 });
    const newest = "a".repeat(64);
    const older = "b".repeat(64);
    client.getEvents.mockImplementation(async (request) => {
      if ("cursor" in request) return emptyPage();
      return { ...emptyPage(`page-${request.startLedger}`), events: [
        request.startLedger === 10 ? event("old", older, 11) : event("recent", newest, 9_998),
      ] };
    });
    const oldKey = buildContractDataLedgerKey({ ...identity, durability: "persistent", keyScValXdr: ScVal.scvSymbol("Older").toXdr("base64") });
    client.getTransaction.mockImplementation(async (hash: string) => ({
      status: "SUCCESS", envelopeXdr: fixtureTransaction(hash === newest ? persistent : oldKey).toEnvelope(),
    }));
    const report = await scanContract({ ...options, lookback, transactionCap }, client);
    return { report, hashes: client.getTransaction.mock.calls.map(([hash]) => hash) };
  }
  const short = await run(8_640);
  const long = await run("retained");
  expect(short.hashes).toEqual(["a".repeat(64)]);
  expect(long.hashes).toEqual(transactionCap === 1 ? ["a".repeat(64)] : ["a".repeat(64), "b".repeat(64)]);
  expect(long.report.keys).toEqual(expect.arrayContaining(short.report.keys));
});

it("shows fields and abbreviated addresses in a nested Soroban struct key", () => {
  const field = (name: string, val: ScVal) => new ScMapEntry({ key: ScVal.scvSymbol(name), val });
  const key = ScVal.scvVec([ScVal.scvSymbol("UserBalance"), ScVal.scvMap([
    field("user", ScVal.scvAddress(contract.address().toScAddress())),
    field("reserve", ScVal.scvMap([field("index", ScVal.scvU32(4))])),
  ])]);
  expect(describeKey(key)).toBe("UserBalance({ user: CAAAAA…D2KM, reserve: { index: 4 } })");
  expect(describeKey(key)).not.toContain(contractId);
});

function event(id: string, txHash: string, ledger: number): rpc.Api.EventResponse {
  return {
    id, txHash, ledger, type: "contract", contractId: contract,
    ledgerClosedAt: "2026-12-28T00:00:00Z",
    transactionIndex: 1, operationIndex: 0, topic: [], value: ScVal.scvVoid(),
  };
}

it("decodes both footprint lists, deduplicates by durability, and ignores other contracts and the instance marker", () => {
  expect(footprintKeys(fixtureTransaction().toXDR(), contract)).toEqual([persistent, temporary]);
});

it("decodes a fee-bump inner transaction", () => {
  const bumped = TransactionBuilder.buildFeeBumpTransaction(accountId, "300", fixtureTransaction(), Networks.TESTNET);
  expect(footprintKeys(bumped.toXDR(), contract)).toEqual([persistent, temporary]);
});

it("walks event pages without topics and reads a duplicate transaction and each data key once", async () => {
  const client = mockRpc();
  const hash = "a".repeat(64);
  client.getEvents
    .mockResolvedValueOnce({ ...emptyPage("first"), events: [event("1", hash, 191), event("2", hash, 191)] })
    .mockResolvedValueOnce({ ...emptyPage("second"), events: [event("3", hash, 191)] });
  client.getTransaction.mockResolvedValue({ status: "SUCCESS", envelopeXdr: fixtureTransaction().toEnvelope(), ledger: 191 });
  const report = await scanContract({ ...options, extraKeys: "persistent symbol:Policy" }, client);
  expect(client.getEvents).toHaveBeenNthCalledWith(1, expect.objectContaining({
    startLedger: 190, endLedger: 201, filters: [{ type: "contract", contractIds: [contractId] }],
  }));
  expect(client.getEvents).toHaveBeenNthCalledWith(2, expect.objectContaining({ cursor: "first" }));
  expect(client.getTransaction).toHaveBeenCalledTimes(1);
  expect(client.getLedgerEntries).toHaveBeenNthCalledWith(2, persistent, temporary);
  expect(report.coverage).toMatchObject({ ledgersScanned: 11, transactionsFound: 1, transactionsDecoded: 1, capHit: false });
  expect(report.keys).toHaveLength(2);
  for (const row of report.keys) {
    expect(row).toMatchObject({ status: "archived-or-not-found", lastSeen: { ledger: 191, transactionHash: hash } });
  }
});

it("reports an empty event window without claiming no keys exist", async () => {
  const client = mockRpc();
  const report = await scanContract(options, client);
  expect(client.getTransaction).not.toHaveBeenCalled();
  expect(report.coverage).toMatchObject({ ledgersScanned: 11, transactionsFound: 0, transactionsDecoded: 0, capHit: false });
  expect(report.instance.status).toBe("archived-or-not-found");
  expect(report.limitation).toContain("won't appear");
});

it("rejects an invalid ID before contacting the RPC", async () => {
  const client = mockRpc();
  await expect(scanContract({ ...options, contractId: "invalid" }, client)).rejects.toThrow("valid Stellar contract ID");
  expect(client.getNetwork).not.toHaveBeenCalled();
});

it("paginates past the transaction cap and selects the newest transaction even within a ledger", async () => {
  const client = mockRpc();
  client.getEvents.mockResolvedValueOnce({
    ...emptyPage("first"), events: [event("1", "a".repeat(64), 192), event("2", "b".repeat(64), 193)],
  }).mockResolvedValueOnce({
    ...emptyPage("second"), events: [{ ...event("3", "c".repeat(64), 193), transactionIndex: 2 }],
  });
  client.getTransaction.mockResolvedValue({ status: "NOT_FOUND" });
  const report = await scanContract({ ...options, transactionCap: 1 }, client);
  expect(client.getTransaction.mock.calls).toEqual([["c".repeat(64)]]);
  expect(report.coverage).toMatchObject({ capHit: true, ledgersScanned: 11, transactionsFound: 3, transactionsDecoded: 0 });
  expect(report.coverage.notes).toHaveLength(2);
});

it("narrows a dense chunk toward its newest ledgers before decoding", async () => {
  const client = mockRpc();
  const newest = "b".repeat(64);
  const olderPage = Array.from({ length: 200 }, (_, index) => event(String(index), "a".repeat(64), 190));
  client.getEvents.mockResolvedValueOnce({ ...emptyPage("dense"), events: olderPage })
    .mockResolvedValueOnce({ ...emptyPage("more"), events: [event("newest", newest, 200)] });
  client.getTransaction.mockResolvedValue({ status: "SUCCESS", envelopeXdr: fixtureTransaction().toEnvelope() });
  const report = await scanContract({ ...options, transactionCap: 1 }, client);
  expect(client.getEvents).toHaveBeenNthCalledWith(2, expect.objectContaining({ startLedger: 195, endLedger: 201 }));
  expect(client.getTransaction.mock.calls).toEqual([[newest]]);
  expect(report.coverage).toMatchObject({ capHit: true, scannedFromLedger: 195, scannedThroughLedger: 200, ledgersScanned: 6 });
});

it("returns immediately on cancel and makes no further requests", async () => {
  const client = mockRpc();
  const controller = new AbortController();
  client.getNetwork.mockImplementationOnce(() => {
    queueMicrotask(() => controller.abort());
    return new Promise(() => {});
  });
  await expect(scanContract({ ...options, signal: controller.signal }, client)).rejects.toMatchObject({ name: "AbortError" });
  expect(client.getHealth).not.toHaveBeenCalled();
});
