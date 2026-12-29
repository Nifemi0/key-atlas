# Key Atlas

Key Atlas is for Soroban developers and keeper operators who maintain contract storage. Run it when you change a contract or keeper inventory, or in CI, to check whether expected keys have retention coverage and to inspect their remaining time to live.

[Open the hosted Testnet demo](https://nifemi0.github.io/key-atlas/)

[Watch the recorded audit and download its JSON report](https://nifemi0.github.io/key-atlas/demo/)

## How to run

Requirements: Node.js 22 or newer and npm. Run from the repository root:

```sh
npm ci && npm run demo
```

Open the URL printed by Vite. **Scan any contract** starts on Mainnet and also supports Testnet. Pick a contract example or enter an ID, then choose an event window. The report shows how many ledgers were fully scanned. Use **Copy scan link** to share a prefilled contract ID and network. For the seeded Testnet example, choose **Advanced audit**, then **Run storage audit**. Use **Restore demo inputs** if you previously edited the configuration.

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
- The browser and CLI scanner read live instance storage and bounded transaction footprints. They show the latest TTL creation, renewal, or restoration they can verify from successful transaction metadata. They can miss keys and TTL changes when transactions did not emit events, RPC history or metadata is unavailable, or the scan reaches its limits. Supply up to 20 transaction hashes to include known eventless extensions. See the [three captured Mainnet scans](evidence/scans/README.md).
- Finding undeclared keys in a manifest audit requires a contract or adapter to emit the supported versioned key events in the selected ledger range. The manifest audit cannot enumerate all storage, and missing events cannot establish whether a key exists.
- Keeper inventory membership describes intended coverage. The scanner attributes each matched TTL change to its operation or transaction source account. A user's normal transaction can extend TTL, so the source account alone cannot identify a keeper. A missing observation cannot establish that nobody extended the key.

## Architecture

The React console and CLI share the TypeScript audit engine. `packages/audit-core` handles validation, typed key identity, reconciliation, policy evaluation, and reports. `packages/stellar-adapter` handles RPC, event pagination, and known-key TTL reads. `contracts/demo` emits versioned key events, while `fixtures` separates synthetic inputs from the live Testnet setup.

See the [testing record](docs/submission/TESTING-STATUS.md) and [license](LICENSE).

## Dependency audit

The December 28, 2026 audit originally reported five affected packages.
After a same-major Axios override and the Vitest 3.2.7 patch, `npm audit --omit=dev`
reported zero advisories. The remaining three package findings are in the test
toolchain. The production browser build uses the Stellar SDK's fetch transport.

| Initially reported package | Where it is used | Status |
| --- | --- | --- |
| `axios` | Production install through the SDK. Absent from the served browser bundle. | The 1.23.0 override resolves both reported advisories. [GHSA-6746-99mh-37fc](https://github.com/advisories/GHSA-6746-99mh-37fc), [GHSA-26pv-57r2-4g6r](https://github.com/advisories/GHSA-26pv-57r2-4g6r) |
| `@stellar/stellar-sdk` | Production CLI and browser. | npm inherited the Axios findings through the SDK. The override cleared that inherited entry. |
| `vitest` | Tests only. | 3.2.7 clears the UI-server advisory. npm still reports the inherited mocker and worker issues. [GHSA-5xrq-8626-4rwp](https://github.com/advisories/GHSA-5xrq-8626-4rwp) |
| `@vitest/mocker` | Tests only. | Two advisories remain. Patched versions are on Vitest 4. [GHSA-82fw-gwwq-j7x9](https://github.com/advisories/GHSA-82fw-gwwq-j7x9), [GHSA-qxg6-89mg-rqv8](https://github.com/advisories/GHSA-qxg6-89mg-rqv8) |
| `tinypool` | Tests only. | Both advisories remain in Vitest 3's Tinypool 1.x dependency. The fixes require Tinypool 2. [GHSA-5gmw-xhrv-c9v3](https://github.com/advisories/GHSA-5gmw-xhrv-c9v3), [GHSA-85c8-ppgw-ccpr](https://github.com/advisories/GHSA-85c8-ppgw-ccpr) |
