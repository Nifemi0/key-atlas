import { mkdir, writeFile } from "node:fs/promises";
import { rpc } from "@stellar/stellar-sdk";
import { ScVal } from "@stellar/stellar-sdk/xdr";

const rpcUrl = "https://soroban-testnet.stellar.org";
const server = new rpc.Server(rpcUrl, { timeout: 20_000 });
const [network, health, latest] = await Promise.all([
  server.getNetwork(),
  server.getHealth(),
  server.getLatestLedger(),
]);
const startLedger = Math.max(health.oldestLedger, latest.sequence - 5);
const events = await server.getEvents({
  startLedger,
  endLedger: latest.sequence + 1,
  filters: [
    {
      type: "contract",
      contractIds: ["CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM"],
      topics: [[ScVal.scvSymbol("storage_key_v1").toXdr("base64")]],
    },
  ],
  limit: 100,
});

const evidence = {
  evidenceType: "read-only-public-testnet-rpc-probe",
  capturedAt: new Date().toISOString(),
  rpcOrigin: new URL(rpcUrl).origin,
  network,
  health,
  latest: {
    sequence: latest.sequence,
    protocolVersion: latest.protocolVersion,
    closeTime: latest.closeTime,
  },
  sparseBoundedEventQuery: {
    requestedStartLedger: startLedger,
    requestedEndLedgerExclusive: latest.sequence + 1,
    returnedEvents: events.events.length,
    cursorPresent: events.cursor.length > 0,
    oldestLedger: events.oldestLedger,
    latestLedger: events.latestLedger,
  },
};

await mkdir("evidence/testnet", { recursive: true });
await writeFile(
  "evidence/testnet/rpc-probe.json",
  `${JSON.stringify(evidence, null, 2)}\n`,
  "utf8",
);
console.log(JSON.stringify(evidence, null, 2));
