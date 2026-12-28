import { Contract, StrKey } from "@stellar/stellar-sdk/base";
import { rpc } from "@stellar/stellar-sdk";
import { ScVal } from "@stellar/stellar-sdk/xdr";
import {
  canonicalKeyRef,
  type EventCoverage,
  type KeyIdentityInput,
  type KeyObservation,
  type LedgerRead,
} from "@soroban-key-auditor/audit-core";
import { decodeStorageKeyEvent, STORAGE_KEY_EVENT_TOPIC } from "./events.js";
import { buildContractDataLedgerKey, validateStellarIdentity } from "./xdr.js";

const DEFAULT_EVENT_LIMIT = 100;
const LEDGER_SCAN_CHUNK = 9_000;
const LEDGER_ENTRY_BATCH = 100;

export interface RpcLike {
  getNetwork(): Promise<rpc.Api.GetNetworkResponse>;
  getHealth(): Promise<rpc.Api.GetHealthResponse>;
  getLatestLedger(): Promise<rpc.Api.GetLatestLedgerResponse>;
  getLedgerEntries(
    ...keys: Parameters<rpc.Server["getLedgerEntries"]>
  ): ReturnType<rpc.Server["getLedgerEntries"]>;
  getEvents(
    request: rpc.Api.GetEventsRequest,
  ): Promise<rpc.Api.GetEventsResponse>;
}

export interface NetworkEvidence {
  rpcOrigin: string;
  protocolVersion: string;
  checkedAtLedger: number;
  oldestLedger: number;
  latestLedger: number;
  retentionWindow: number;
}

export interface EventIngestionResult {
  observations: KeyObservation[];
  coverage: EventCoverage;
}

export class EventHistoryExpiredError extends Error {
  constructor(public readonly requestedStart: number, public readonly oldestLedger: number) {
    super(`This RPC no longer keeps events as far back as ledger ${requestedStart.toLocaleString()}. Its oldest available ledger is ${oldestLedger.toLocaleString()}.`);
    this.name = "EventHistoryExpiredError";
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function sanitizedRpcOrigin(rpcUrl: string): string {
  const url = new URL(rpcUrl);
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("RPC endpoint must use HTTPS or explicitly allowed local HTTP");
  }
  return url.origin;
}

export function createRpcServer(rpcUrl: string, allowHttp = false): rpc.Server {
  const url = new URL(rpcUrl);
  if (url.protocol !== "https:" && !(allowHttp && url.protocol === "http:")) {
    throw new Error("RPC endpoint must use HTTPS; HTTP is allowed only when explicitly enabled");
  }
  return new rpc.Server(rpcUrl, { allowHttp, timeout: 20_000 });
}

export async function validateNetworkAndContract(
  server: RpcLike,
  rpcUrl: string,
  networkPassphrase: string,
  contractId: string,
  requiredStartLedger?: number,
): Promise<NetworkEvidence> {
  if (!StrKey.isValidContract(contractId)) {
    throw new Error("Contract ID has an invalid Stellar StrKey checksum");
  }
  const [network, health, latest] = await Promise.all([
    server.getNetwork(),
    server.getHealth(),
    server.getLatestLedger(),
  ]);
  if (network.passphrase !== networkPassphrase) {
    throw new Error(
      `RPC network mismatch: expected ${JSON.stringify(networkPassphrase)}, received ${JSON.stringify(network.passphrase)}`,
    );
  }
  if (requiredStartLedger !== undefined && requiredStartLedger < health.oldestLedger) {
    throw new EventHistoryExpiredError(requiredStartLedger, health.oldestLedger);
  }
  const response = await server.getLedgerEntries(new Contract(contractId).getFootprint());
  if (response.entries.length === 0) {
    throw new Error("Contract instance was not returned by this RPC at the latest ledger");
  }
  return {
    rpcOrigin: sanitizedRpcOrigin(rpcUrl),
    protocolVersion: String(latest.protocolVersion),
    checkedAtLedger: response.latestLedger,
    oldestLedger: health.oldestLedger,
    latestLedger: health.latestLedger,
    retentionWindow: health.ledgerRetentionWindow,
  };
}

export async function ingestCompatibleEvents(
  server: RpcLike,
  contractId: string,
  networkPassphrase: string,
  requestedStartLedger: number,
  requestedEndLedgerExclusive: number,
  health: Pick<NetworkEvidence, "oldestLedger" | "latestLedger">,
): Promise<EventIngestionResult> {
  if (!Number.isSafeInteger(requestedStartLedger) || requestedStartLedger < 1) {
    throw new Error("start ledger must be a positive safe integer");
  }
  if (
    !Number.isSafeInteger(requestedEndLedgerExclusive) ||
    requestedEndLedgerExclusive <= requestedStartLedger
  ) {
    throw new Error("end ledger must be a safe integer greater than start ledger");
  }

  const gaps: string[] = [];
  const effectiveStart = Math.max(requestedStartLedger, health.oldestLedger);
  const effectiveEnd = Math.min(
    requestedEndLedgerExclusive,
    health.latestLedger + 1,
  );
  if (effectiveStart > requestedStartLedger) {
    gaps.push(
      `Ledgers ${requestedStartLedger}-${effectiveStart - 1} are outside RPC retention.`,
    );
  }
  if (effectiveEnd < requestedEndLedgerExclusive) {
    gaps.push(
      `Ledgers ${effectiveEnd}-${requestedEndLedgerExclusive - 1} were not closed at audit time.`,
    );
  }
  if (effectiveStart >= effectiveEnd) {
    return {
      observations: [],
      coverage: {
        status: "failed",
        requestedStartLedger,
        requestedEndLedgerExclusive,
        oldestAvailableLedger: health.oldestLedger,
        latestAvailableLedger: health.latestLedger,
        gaps: gaps.length > 0 ? gaps : ["No auditable ledger range remains."],
      },
    };
  }

  const topic = ScVal.scvSymbol(STORAGE_KEY_EVENT_TOPIC).toXdr("base64");
  const observations = new Map<string, KeyObservation>();
  let checkpoint: string | undefined;
  let failed = false;

  for (let start = effectiveStart; start < effectiveEnd; start += LEDGER_SCAN_CHUNK) {
    const end = Math.min(start + LEDGER_SCAN_CHUNK, effectiveEnd);
    let cursor: string | undefined;
    const seenCursors = new Set<string>();
    try {
      for (;;) {
        const response = await server.getEvents(
          cursor === undefined
            ? {
                startLedger: start,
                endLedger: end,
                filters: [
                  {
                    type: "contract",
                    contractIds: [contractId],
                    topics: [[topic, "*", "*"]],
                  },
                ],
                limit: DEFAULT_EVENT_LIMIT,
              }
            : {
                cursor,
                filters: [
                  {
                    type: "contract",
                    contractIds: [contractId],
                    topics: [[topic, "*", "*"]],
                  },
                ],
                limit: DEFAULT_EVENT_LIMIT,
              },
        );
        checkpoint = response.cursor;
        for (const event of response.events) {
          const observation = decodeStorageKeyEvent(event, networkPassphrase);
          if (observation !== undefined) observations.set(event.id, observation);
        }
        if (response.events.length === 0) break;
        if (seenCursors.has(response.cursor) || response.cursor === cursor) {
          throw new Error("RPC returned a repeated event cursor");
        }
        seenCursors.add(response.cursor);
        cursor = response.cursor;
      }
    } catch (error) {
      failed = true;
      gaps.push(`Event query failed for [${start}, ${end}): ${errorMessage(error)}`);
      break;
    }
  }

  const status = failed
    ? observations.size > 0
      ? "partial"
      : "failed"
    : gaps.length > 0
      ? "partial"
      : "complete";
  return {
    observations: [...observations.values()].sort(
      (a, b) => a.ledger - b.ledger || a.pagingToken.localeCompare(b.pagingToken),
    ),
    coverage: {
      status,
      requestedStartLedger,
      requestedEndLedgerExclusive,
      effectiveStartLedger: effectiveStart,
      effectiveEndLedgerExclusive: effectiveEnd,
      oldestAvailableLedger: health.oldestLedger,
      latestAvailableLedger: health.latestLedger,
      ...(checkpoint === undefined ? {} : { checkpoint }),
      gaps,
    },
  };
}

export async function readKnownLedgerEntries(
  server: RpcLike,
  identities: KeyIdentityInput[],
): Promise<Map<string, LedgerRead>> {
  const unique = new Map<string, KeyIdentityInput>();
  for (const identity of identities) {
    validateStellarIdentity(identity);
    unique.set(canonicalKeyRef(identity), identity);
  }
  const pairs = [...unique.entries()];
  const results = new Map<string, LedgerRead>();

  for (let offset = 0; offset < pairs.length; offset += LEDGER_ENTRY_BATCH) {
    const batch = pairs.slice(offset, offset + LEDGER_ENTRY_BATCH);
    const requestedByXdr = new Map(
      batch.map(([keyRef, identity]) => {
        const ledgerKey = buildContractDataLedgerKey(identity);
        return [ledgerKey.toXdr("base64"), { keyRef, ledgerKey }] as const;
      }),
    );
    try {
      const response = await server.getLedgerEntries(
        ...[...requestedByXdr.values()].map((item) => item.ledgerKey),
      );
      const returned = new Set<string>();
      for (const entry of response.entries) {
        const xdr = entry.key.toXdr("base64");
        const requested = requestedByXdr.get(xdr);
        if (requested === undefined) continue;
        returned.add(xdr);
        if (entry.liveUntilLedgerSeq === undefined) {
          results.set(requested.keyRef, {
            status: "unavailable",
            checkedAtLedger: response.latestLedger,
            reason: "RPC returned the entry without liveUntilLedgerSeq.",
          });
        } else {
          results.set(requested.keyRef, {
            status: "available",
            checkedAtLedger: response.latestLedger,
            liveUntilLedger: entry.liveUntilLedgerSeq,
            ...(entry.lastModifiedLedgerSeq === undefined
              ? {}
              : { lastModifiedLedger: entry.lastModifiedLedgerSeq }),
          });
        }
      }
      for (const [xdr, requested] of requestedByXdr) {
        if (!returned.has(xdr)) {
          results.set(requested.keyRef, {
            status: "unavailable",
            checkedAtLedger: response.latestLedger,
            reason:
              "RPC did not return the requested entry; this does not distinguish deletion, archival, expiry, wrong durability, or a wrong key.",
          });
        }
      }
    } catch (error) {
      for (const [keyRef] of batch) {
        results.set(keyRef, { status: "error", reason: errorMessage(error) });
      }
    }
  }
  return results;
}
