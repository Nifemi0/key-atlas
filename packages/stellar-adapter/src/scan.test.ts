import {
  Account, Contract, Networks, Operation, SorobanDataBuilder, StrKey, TransactionBuilder,
} from "@stellar/stellar-sdk/base";
import type { rpc } from "@stellar/stellar-sdk";
import { ScVal } from "@stellar/stellar-sdk/xdr";
import { expect, it, vi } from "vitest";
import { footprintKeys, scanContract } from "./scan.js";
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

function fixtureTransaction() {
  const data = new SorobanDataBuilder()
    .setReadOnly([persistent, contract.getFootprint()])
    .setReadWrite([persistent, temporary, buildContractDataLedgerKey({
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
    getLedgerEntries: vi.fn(async (..._keys: Parameters<rpc.Server["getLedgerEntries"]>) => ({ entries: [], latestLedger: 201 })),
    getEvents: vi.fn(async (_request: rpc.Api.GetEventsRequest): Promise<rpc.Api.GetEventsResponse> => emptyPage()),
    getTransaction: vi.fn(),
  };
}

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

it("stops at the transaction cap and records how much history was scanned", async () => {
  const client = mockRpc();
  client.getEvents.mockResolvedValueOnce({
    ...emptyPage("first"), events: [event("1", "a".repeat(64), 192), event("2", "b".repeat(64), 193)],
  });
  client.getTransaction.mockResolvedValue({ status: "NOT_FOUND" });
  const report = await scanContract({ ...options, transactionCap: 1 }, client);
  expect(client.getTransaction).toHaveBeenCalledTimes(1);
  expect(report.coverage).toMatchObject({ capHit: true, ledgersScanned: 3, transactionsFound: 2, transactionsDecoded: 0 });
  expect(report.coverage.notes).toHaveLength(2);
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
