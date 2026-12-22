import type { AuditManifest, KeeperInventory } from "@soroban-key-auditor/audit-core";

export const DEMO_RPC = "https://soroban-testnet.stellar.org";
export const DEMO_START_LEDGER = 6_351_628;
const networkPassphrase = "Test SDF Network ; September 2015";
const contractId = "CCMN7BHHJFADDRGQF6OK4IEO32QKIUZFHVFTPPZJW4H6SXTWKNQTZ2X7";

export const demoManifest: AuditManifest = {
  schemaVersion: "1.0",
  manifestVersion: "testnet-demo-1",
  networkPassphrase,
  contractId,
  compatibleEventSchema: "storage-key/v1",
  entries: [
    {
      networkPassphrase, contractId, durability: "persistent",
      keyScValXdr: "AAAAEAAAAAEAAAABAAAADwAAAAVBZG1pbgAAAA==",
      label: "Admin", criticality: "critical", requiredInKeeper: true, minRemainingLedgers: 100,
    },
    {
      networkPassphrase, contractId, durability: "persistent",
      keyScValXdr: "AAAAEAAAAAEAAAABAAAADwAAAAZDb25maWcAAA==",
      label: "Config", criticality: "critical", requiredInKeeper: true, minRemainingLedgers: 100,
    },
    {
      networkPassphrase, contractId, durability: "persistent",
      keyScValXdr: "AAAAEAAAAAEAAAABAAAADwAAAA1Eb3JtYW50UG9saWN5AAAA",
      label: "Dormant policy", criticality: "important", requiredInKeeper: false, minRemainingLedgers: 100,
    },
  ],
};

export const demoKeeper: KeeperInventory = {
  schemaVersion: "1.0",
  inventoryVersion: "testnet-demo-keeper-1",
  networkPassphrase,
  contractId,
  entries: [
    {
      networkPassphrase, contractId, durability: "persistent",
      keyScValXdr: "AAAAEAAAAAEAAAABAAAADwAAAAVBZG1pbgAAAA==",
      label: "Admin",
    },
  ],
};

export const demoManifestText = JSON.stringify(demoManifest, null, 2);
export const demoKeeperText = JSON.stringify(demoKeeper, null, 2);
