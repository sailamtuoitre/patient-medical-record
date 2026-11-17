# Implementation tracking

Evidence date: 2026-11-17. Owner: developer. Specification: `docs/implenment.md`.

| Task | Status and evidence | Limitation / next action |
| --- | --- | --- |
| IMP-01 | In progress: configured `scripts/test` discovery, synthetic fixture and wallet-index labels, database/build/secret exclusions | Separate service/frontend packages will land with their implementations |
| IMP-02 | Implemented: registry and eight registry tests; `npm run compile` compiled one Solidity file; `npm test`: 10 passing including two Counter tests | Local Hardhat evidence only; review ABI before building consumers |
| IMP-03 | In progress: deployment implementation, natural-exit runner, `deploy:medical:ganache` command, verified-receipt manifest generation | Configured Ganache endpoint timed out; no successful deployment claimed; browser manifest consumption remains open |
| IMP-04 | Planned | Authentication, SQLite migrations, deployment identity validation |
| IMP-05 | Planned | Encryption, IPFS, transactional upload binding and cleanup |
| IMP-06 | Planned | Persistent receipt reservation, final authorization and delivery |
| IMP-07 | Planned | MetaMask frontend and four views |
| IMP-08 | Planned | Live Ganache/IPFS integration, adversarial tests, gas baseline |
| IMP-09 | Planned | Reproducible README, report and inspected PDF, demo script |
| IMP-10 | Planned | Clean setup rehearsal and timed demo |

## Changed files

- `hardhat.config.js`, `.gitignore`: test discovery and private-data exclusions.
- `fixtures/synthetic/`: invented example bytes and signer-index labels, no keys.
- `contracts/MedicalRecordRegistry.sol`: immutable ownership, enrollment, grants, audited decisions.
- `scripts/test/MedicalRecordRegistry.js`: exact error checks, ID and byte boundaries, doctor/hospital lifecycle, isolation and owner precedence.
- `scripts/deploy-medical-record.js`, `scripts/run-deploy-medical-record.js`, `package.json`: deployment verification and public manifest output.

Deployment command: `npm run deploy:medical:ganache`. The generated root `deployment.json` is public metadata, not a service or frontend implementation. Verify the actual Ganache listener before retrying. This project remains an implementation in progress; no file delivery, encryption, replay protection, browser workflow or healthcare acceptance is established by these tests.

Existing root `plan.md` deletion and untracked documentation were preserved.
