# Key Atlas

Key Atlas helps Soroban developers and keeper operators catch storage keys that fall outside their intended retention coverage. It compares a versioned expected-key manifest, a separately supplied keeper inventory, and compatible contract events within a ledger range. For known keys, it checks remaining time to live where the Stellar RPC provides live ledger evidence.

[Open the hosted Testnet demo](https://nifemi0.github.io/key-atlas/)

[Watch the recorded audit and download its JSON report](https://nifemi0.github.io/key-atlas/demo/)

## Try the seeded Testnet audit

Requirements: Node.js 22 or newer and npm. Run from the repository root:

```sh
npm ci
npm run build
npm run dev --workspace @soroban-key-auditor/web
```

Open the URL printed by Vite, choose **Open audit console**, then **Run storage audit**. Use **Restore demo inputs** if you previously edited the configuration.

1. Inspect **Config**, which is declared critical and deliberately omitted from the keeper inventory.
2. Inspect the **observed key** emitted by the demo contract for `Balance(admin)`, which is outside the manifest.
3. Inspect **Dormant policy**, which is declared and has no confirmed live ledger entry in the seeded run.
4. Compare those findings with **Admin**, for which the captured run recorded a known TTL. Use **Export JSON report** to save the evidence.

The illustrated findings on the landing page describe the seeded example. The console uses live RPC responses, so TTL and available event history can change. If the original range has aged out, consult the [captured report](evidence/testnet/audit-report.json) and [fixture notes](fixtures/testnet/README.md).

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

## Architecture and audit scope

The React console and CLI share the TypeScript audit engine. `packages/audit-core` handles validation, typed key identity, reconciliation, policy evaluation, and reports. `packages/stellar-adapter` handles RPC, event pagination, and known-key TTL reads. `contracts/demo` emits versioned key events, while `fixtures` separates synthetic inputs from the live Testnet setup.

Events provide supplementary evidence for the selected range. An unobserved event cannot establish whether its key exists on-chain. Keeper membership describes the supplied inventory and cannot establish that a renewal happened. Unavailable entries, incomplete history, and RPC failures remain explicit. The audit is read-only.

See the [testing record](docs/submission/TESTING-STATUS.md) and [license](LICENSE).
