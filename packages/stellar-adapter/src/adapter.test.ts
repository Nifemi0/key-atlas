import { Contract } from "@stellar/stellar-sdk/base";
import { rpc } from "@stellar/stellar-sdk";
import { ScMapEntry, ScVal } from "@stellar/stellar-sdk/xdr";
import { describe, expect, it, vi } from "vitest";
import { canonicalKeyRef, type KeyIdentityInput } from "@soroban-key-auditor/audit-core";
import { decodeStorageKeyEvent } from "./events.js";
import {
  ingestCompatibleEvents,
  readKnownLedgerEntries,
  validateNetworkAndContract,
  EventHistoryExpiredError,
  type RpcLike,
} from "./rpc.js";
import {
  buildContractDataLedgerKey,
  canonicalScValXdr,
  validateStellarIdentity,
} from "./xdr.js";

const contractId = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM";
const networkPassphrase = "Test SDF Network ; September 2015";

function enumValue(name: string): ScVal {
  return ScVal.scvVec([ScVal.scvSymbol(name)]);
}

describe("retention preflight", () => {
  it("rejects an aged-out start before reading the contract or requesting events", async () => {
    const server: RpcLike = {
      ...unusedRpc(),
      getHealth: async () => ({ status: "healthy", oldestLedger: 50, latestLedger: 200, ledgerRetentionWindow: 151 }),
      getLedgerEntries: vi.fn(),
      getEvents: vi.fn(),
    };
    const result = validateNetworkAndContract(server, "https://rpc.example", networkPassphrase, contractId, 49);
    await expect(result).rejects.toBeInstanceOf(EventHistoryExpiredError);
    await expect(result).rejects.toMatchObject({ requestedStart: 49, oldestLedger: 50 });
    expect(server.getLedgerEntries).not.toHaveBeenCalled();
    expect(server.getEvents).not.toHaveBeenCalled();
  });

  it("keeps an RPC failure distinct from expired event history", async () => {
    const failure = new Error("RPC request timed out");
    const server: RpcLike = {
      ...unusedRpc(),
      getHealth: async () => { throw failure; },
      getLedgerEntries: vi.fn(),
      getEvents: vi.fn(),
    };
    await expect(validateNetworkAndContract(server, "https://rpc.example", networkPassphrase, contractId, 49))
      .rejects.toBe(failure);
    expect(server.getLedgerEntries).not.toHaveBeenCalled();
  });
});

function compatibleEvent(id: string, ledger: number): rpc.Api.EventResponse {
  return {
    id,
    type: "contract",
    ledger,
    ledgerClosedAt: "2026-12-20T00:00:00Z",
    transactionIndex: 1,
    operationIndex: 0,
    txHash: id.padEnd(64, "0").slice(0, 64),
    contractId: new Contract(contractId),
    topic: [
      ScVal.scvSymbol("storage_key_v1"),
      ScVal.scvU32(1),
      ScVal.scvSymbol("upsert"),
    ],
    value: ScVal.scvMap([
      new ScMapEntry({
        key: ScVal.scvSymbol("durability"),
        val: enumValue("Persistent"),
      }),
      new ScMapEntry({
        key: ScVal.scvSymbol("key"),
        val: enumValue("Config"),
      }),
    ]),
  };
}

function unusedRpc(): Omit<RpcLike, "getEvents" | "getLedgerEntries"> {
  return {
    getNetwork: async () => ({ passphrase: networkPassphrase, protocolVersion: "30" }),
    getHealth: async () => ({ status: "healthy", latestLedger: 200, oldestLedger: 1, ledgerRetentionWindow: 200 }),
    getLatestLedger: async () => ({
      id: "0".repeat(64),
      sequence: 200,
      protocolVersion: "30",
      closeTime: "0",
      headerXdr: undefined as never,
      metadataXdr: undefined as never,
    }),
  };
}

describe("Stellar XDR identity", () => {
  it("builds distinct ledger keys for different durability", () => {
    const keyScValXdr = ScVal.scvSymbol("Config").toXdr("base64");
    const persistent: KeyIdentityInput = {
      contractId,
      networkPassphrase,
      durability: "persistent",
      keyScValXdr,
    };
    const temporary = { ...persistent, durability: "temporary" as const };
    expect(buildContractDataLedgerKey(persistent).toXdr("base64")).not.toBe(
      buildContractDataLedgerKey(temporary).toXdr("base64"),
    );
    expect(canonicalScValXdr(keyScValXdr)).toBe(keyScValXdr);
  });

  it("rejects a contract-shaped string with an invalid checksum", () => {
    expect(() =>
      validateStellarIdentity({
        contractId: `C${"A".repeat(55)}`,
        networkPassphrase,
        durability: "persistent",
        keyScValXdr: ScVal.scvSymbol("Config").toXdr("base64"),
      }),
    ).toThrow(/checksum/);
  });
});

describe("compatible event decoder", () => {
  it("preserves the typed key ScVal XDR", () => {
    const event = compatibleEvent("event-1", 100);
    const decoded = decodeStorageKeyEvent(event, networkPassphrase);
    expect(decoded).toMatchObject({
      contractId,
      durability: "persistent",
      action: "upsert",
      ledger: 100,
      pagingToken: "event-1",
    });
    expect(decoded?.keyScValXdr).toBe(enumValue("Config").toXdr("base64"));
  });
});

describe("event ingestion", () => {
  it("continues through a non-empty page until an empty bounded page", async () => {
    const requests: rpc.Api.GetEventsRequest[] = [];
    const server: RpcLike = {
      ...unusedRpc(),
      getLedgerEntries: async () => ({ entries: [], latestLedger: 200 }),
      getEvents: async (request) => {
        requests.push(request);
        return requests.length === 1
          ? {
              events: [compatibleEvent("event-1", 100)],
              cursor: "cursor-1",
              oldestLedger: 1,
              latestLedger: 200,
              oldestLedgerCloseTime: "0",
              latestLedgerCloseTime: "0",
            }
          : {
              events: [],
              cursor: "cursor-2",
              oldestLedger: 1,
              latestLedger: 200,
              oldestLedgerCloseTime: "0",
              latestLedgerCloseTime: "0",
            };
      },
    };
    const result = await ingestCompatibleEvents(
      server,
      contractId,
      networkPassphrase,
      90,
      111,
      { oldestLedger: 1, latestLedger: 200 },
    );
    expect(result.coverage.status).toBe("complete");
    expect(result.coverage.checkpoint).toBe("cursor-2");
    expect(result.observations).toHaveLength(1);
    expect(requests).toHaveLength(2);
    expect(requests[0]?.filters?.[0]).toMatchObject({
      topics: [[expect.any(String), "*", "*"]],
    });
    expect("cursor" in requests[1]!).toBe(true);
  });

  it("marks a request older than retention as partial", async () => {
    const server: RpcLike = {
      ...unusedRpc(),
      getLedgerEntries: async () => ({ entries: [], latestLedger: 200 }),
      getEvents: async () => ({
        events: [],
        cursor: "done",
        oldestLedger: 50,
        latestLedger: 200,
        oldestLedgerCloseTime: "0",
        latestLedgerCloseTime: "0",
      }),
    };
    const result = await ingestCompatibleEvents(
      server,
      contractId,
      networkPassphrase,
      1,
      100,
      { oldestLedger: 50, latestLedger: 200 },
    );
    expect(result.coverage.status).toBe("partial");
    expect(result.coverage.gaps[0]).toMatch(/outside RPC retention/);
  });
});

describe("ledger entry reads", () => {
  it("maps omitted entries to an explicit unavailable result", async () => {
    const identity: KeyIdentityInput = {
      contractId,
      networkPassphrase,
      durability: "persistent",
      keyScValXdr: ScVal.scvSymbol("Missing").toXdr("base64"),
    };
    const server: RpcLike = {
      ...unusedRpc(),
      getEvents: async () => {
        throw new Error("not used");
      },
      getLedgerEntries: async () => ({ entries: [], latestLedger: 200 }),
    };
    const result = await readKnownLedgerEntries(server, [identity]);
    expect(result.get(canonicalKeyRef(identity))).toMatchObject({
      status: "unavailable",
      checkedAtLedger: 200,
    });
  });
});
