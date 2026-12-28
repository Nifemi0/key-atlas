import {
  runAudit,
  type AuditManifest,
  type AuditReport,
  type KeeperInventory,
  type KeyIdentityInput,
} from "@soroban-key-auditor/audit-core";
import {
  createRpcServer,
  ingestCompatibleEvents,
  readKnownLedgerEntries,
  validateNetworkAndContract,
  type RpcLike,
} from "./rpc.js";
import { validateStellarIdentity } from "./xdr.js";

export interface LiveAuditOptions {
  rpcUrl: string;
  manifest: AuditManifest;
  keeperInventory: KeeperInventory;
  startLedger: number;
  endLedgerExclusive?: number;
  toolVersion?: string;
  generatedAt?: string;
  allowHttp?: boolean;
  requireRetainedStart?: boolean;
  server?: RpcLike;
}

export async function runLiveAudit(options: LiveAuditOptions): Promise<AuditReport> {
  if (
    options.keeperInventory.contractId !== options.manifest.contractId ||
    options.keeperInventory.networkPassphrase !== options.manifest.networkPassphrase
  ) {
    throw new Error("Manifest and keeper inventory must target the same network and contract");
  }
  const allConfigured: KeyIdentityInput[] = [
    ...options.manifest.entries,
    ...options.keeperInventory.entries,
  ];
  allConfigured.forEach(validateStellarIdentity);

  const server =
    options.server ?? createRpcServer(options.rpcUrl, options.allowHttp ?? false);
  const network = await validateNetworkAndContract(
    server,
    options.rpcUrl,
    options.manifest.networkPassphrase,
    options.manifest.contractId,
    options.requireRetainedStart ? options.startLedger : undefined,
  );
  const endLedgerExclusive = options.endLedgerExclusive ?? network.latestLedger + 1;
  const eventResult = await ingestCompatibleEvents(
    server,
    options.manifest.contractId,
    options.manifest.networkPassphrase,
    options.startLedger,
    endLedgerExclusive,
    network,
  );
  const identities = [
    ...allConfigured,
    ...eventResult.observations,
  ];
  const ledgerReads = await readKnownLedgerEntries(server, identities);

  return runAudit({
    toolVersion: options.toolVersion ?? "0.1.0",
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    manifest: options.manifest,
    keeperInventory: options.keeperInventory,
    observations: eventResult.observations,
    coverage: eventResult.coverage,
    ledgerReads,
    source: {
      rpcOrigin: network.rpcOrigin,
      protocolVersion: network.protocolVersion,
      checkedAtLedger: network.checkedAtLedger,
    },
  });
}
