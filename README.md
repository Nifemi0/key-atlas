# Key Atlas

Key Atlas is for Soroban developers and keeper operators who maintain contract storage. Run it when you change a contract or keeper inventory, or in CI, to check whether expected keys have retention coverage and to inspect their remaining time to live.

[Open the hosted Testnet demo](https://nifemi0.github.io/key-atlas/)

[Watch the recorded audit and download its JSON report](https://nifemi0.github.io/key-atlas/demo/)

## How to run

Requirements: Node.js 22 or newer and npm. Run from the repository root:

```sh
npm ci && npm run demo
```

Open the URL printed by Vite. **Scan any contract** accepts a Testnet or Mainnet contract ID and reports instance storage and keys found through recent event-emitting transactions. For the seeded Testnet example, choose **Advanced audit**, then **Run storage audit**. Use **Restore demo inputs** if you previously edited the configuration.

1. Inspect **Config**, which is declared critical and deliberately omitted from the keeper inventory.
2. Inspect the **observed key** emitted by the demo contract for `Balance(admin)`, which is outside the manifest.
3. Inspect **Dormant policy**, which is declared and has no confirmed live ledger entry in the seeded run.
4. Compare those findings with **Admin**, for which the captured run recorded a known TTL. Use **Export JSON report** to save the evidence.

Choose **View recorded audit** to load the same four findings and their original TTL evidence from the [captured report](evidence/testnet/audit-report.json), even after the seeded ledger range ages out. The console shows the capture ledger for recorded results. See the [fixture notes](fixtures/testnet/README.md) for the seed setup.

## Stellar deployment

- Network: Stellar Testnet
- Contract: [CCM3MFCDKXAV67YEWH3BAD3EDXCLT74ZPLWY6SQFZIBD6XGVA6BIL3A3](https://lab.stellar.org/r/testnet/contract/CCM3MFCDKXAV67YEWH3BAD3EDXCLT74ZPLWY6SQFZIBD6XGVA6BIL3A3)
- Seeded audit start: ledger 6,479,158
- [Deployment transaction hashes and seed transactions](evidence/testnet/deployment.json)

## CLI, tests, and web deployment

```sh
npm run build
npm test
npm run typecheck
```

The static site builds into `apps/web/dist`. Build from the repository root so npm resolves the shared workspace packages. See the [CLI guide](docs/CLI.md) for the equivalent audit command, JSON output, and CI exit codes. The seeded CLI report can exit 3 because it contains incomplete evidence.

## What's finished and what isn't

- The read-only web console and CLI compare expected keys with a supplied keeper inventory and check live TTLs for known keys. The console also opens the recorded Testnet audit and exports JSON.
- The browser and CLI scanner read live instance storage and bounded transaction footprints. It can miss keys when transactions did not emit events, when RPC history is unavailable, or when the scan reaches its limits. See the [three captured Mainnet scans](evidence/scans/README.md).
- Finding undeclared keys in a manifest audit requires a contract or adapter to emit the supported versioned key events in the selected ledger range. The manifest audit cannot enumerate all storage, and missing events cannot establish whether a key exists.
- Keeper inventory membership describes intended coverage. The audit does not verify renewals. Unavailable entries, incomplete history, and RPC failures remain explicit.

## Architecture

The React console and CLI share the TypeScript audit engine. `packages/audit-core` handles validation, typed key identity, reconciliation, policy evaluation, and reports. `packages/stellar-adapter` handles RPC, event pagination, and known-key TTL reads. `contracts/demo` emits versioned key events, while `fixtures` separates synthetic inputs from the live Testnet setup.

See the [testing record](docs/submission/TESTING-STATUS.md) and [license](LICENSE).
