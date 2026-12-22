# Synthetic fixtures

These files exercise the Phase 1 audit model. They are not live Stellar data,
and their short base64 values are structural stand-ins rather than verified
`ScVal` XDR. Phase 2 will add separately labeled captured testnet evidence.

The scenario contains:

- `Admin`, declared and present in the keeper inventory.
- `Config`, declared critical and intentionally missing from the inventory.
- `Dormant policy`, declared but unobserved.
- An observed key absent from the manifest.
- `Legacy`, present only in the keeper inventory.
