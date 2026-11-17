# Patient-Owned Medical Records — Implementation Plan

Status: proposed work; no medical-record functionality is implemented by this document.
Reviewed: 2026-11-17. Inputs: [plan.md](plan.md), [architecture.md](architecture.md), and the current checkout.
The filename `implenment.md` follows the requested spelling.

## 1. Review Findings and Implementation Decisions

The two source documents agree on the core design: a registry controls ownership and consent, a trusted local service holds encryption keys, and IPFS stores encrypted files. The design is suitable for the stated local teaching MVP. Its hardest implementation work is the service boundary: authentication, upload binding, persistent replay prevention, and authorization immediately before delivery.

| Finding | Implementation action | Acceptance evidence |
| --- | --- | --- |
| `scripts/test/Counter.js` is outside default Hardhat discovery | Set `paths.tests` to `./scripts/test`; retain existing tests | `npm test` discovers Counter and registry suites with a nonzero count |
| Plan section 6 lists fewer public configuration fields than architecture sections 9–11 require | Export one shared deployment manifest with the complete fields below; keep private data separate | Frontend and service load the same manifest; startup rejects mismatches |
| Authentication lifetime, upload limits, and pending retention are unspecified | Use the proposed local defaults below and document their configuration | Boundary and expiry tests |
| Upload finalization spans IPFS, a database, and a blockchain | Implement explicit pending/bound states, idempotent finalization, and safe cleanup | Cancelled registration, retry, copied CID, and crash/restart cases |
| A mined allowed receipt can become stale or be submitted concurrently | Persist atomic reservation; verify canonical receipt and current permission | Concurrent replay, restart replay, and revoke-before-delivery cases |
| Ganache can reuse addresses and chain IDs after reset | Bind service state to a deployment instance plus verified deployment transaction/block | Reset invalidates old sessions, bindings, and receipts |
| Ten working days includes substantial service and integration work | Keep the schedule provisional; reassess after the first complete file workflow | Milestone evidence, remaining defects, and revised estimate |

### Verified baseline

- Existing sources: `contracts/Counter.sol`, `contracts/hellosolidity.sol`, deployment scripts, and `scripts/test/Counter.js`.
- No registry contract, `frontend/`, `access-service/`, or `docs/` directory was present at review.
- `package.json` uses Hardhat 2, ethers 6, and CommonJS. Configuration uses Solidity 0.8.28, optimizer runs 200, and EVM target `paris`.
- Ganache is configured at `http://172.22.173.141:28282`, chain ID 1337. This review did not verify a running endpoint.
- `npm run compile`: succeeded, reporting `Nothing to compile`.
- `npx hardhat test scripts/test/Counter.js`: **2 passing**. This verifies only the Counter example; it establishes no medical-record acceptance.

## 2. Scope and Rules That Must Survive Implementation

Implement immutable patient-owned records, per-record doctor/hospital grants, provider administration, audited requests, encrypted storage, and receipt-gated delivery. Use synthetic files exclusively. Preserve the example contracts and existing deployment commands.

1. Record ownership is always `msg.sender`; only that owner changes grants.
2. Enrollment is separate from consent. Administrator status gives no implicit file access.
3. Owner access takes precedence over provider status. Disabled providers cannot use grants; reactivation restores grants that were not revoked.
4. Each completed `requestAccess` emits exactly one allowed/denied decision. Denial does not revert. Invalid mutations use custom errors.
5. Every supported file-open attempt, including an owner's, needs a fresh audited transaction.
6. The service holds keys and can see plaintext. This MVP does not provide patient-exclusive cryptographic custody.
7. Public chain data includes CIDs, hashes, wallet relationships, and events. Never put clinical plaintext or keys on chain.
8. Revocation applies at the service's final observed mined-state check. Previously delivered copies and delivery already in progress cannot be recalled.

Exclude payments, proxies, emergency override, ownership transfer, hospital staff delegation, and wallet recovery. Replacements are new records with fresh grants.

## 3. Proposed Code Layout and Tooling

Keep root Hardhat code in CommonJS, two-space JavaScript indentation, four-space Solidity indentation, SPDX headers, and compiler-compatible pragmas. Retain the direct `hardhat-ethers` import and deployment runner's natural Node exit behavior.

```text
contracts/MedicalRecordRegistry.sol
scripts/deploy-medical-record.js
scripts/run-deploy-medical-record.js
scripts/measure-gas.js
scripts/test/MedicalRecordRegistry.js
scripts/integration/medical-record-ganache.js
benchmarks/                         # isolated event-plus-storage baseline project
access-service/
  package.json                     # Node.js/CommonJS; separate lockfile
  src/config.js
  src/server.js
  src/auth.js
  src/database.js
  src/crypto.js
  src/ipfs.js
  src/receipts.js
  src/uploads.js
  src/delivery.js
  test/
frontend/
  package.json                     # Vite, plain HTML/JS, ethers 6
  index.html
  src/                             # wallet, auth, records, providers, audit
  public/deployment.json           # generated public deployment manifest
fixtures/synthetic/
results/                           # sanitized evidence only
docs/report.md
docs/demo-script.md
```

Proposed service stack: Express, an ERC-4361 authentication library, ethers 6, Node's crypto module, and a transactional SQLite driver. Pin versions and commit lockfiles during implementation after checking compatibility with the installed Node runtime. Use the existing Mocha/strict-assert style for service tests. Do not upgrade Hardhat's major version.

Keep the service database, wrapping secret, session tokens, and temporary plaintext outside the repository. Extend ignore rules before adding local service-data paths, SQLite journal/WAL files, or generated browser build output. Publish only sanitized evidence; deployment manifests are public metadata.

### Proposed local defaults

| Setting | Default / rule |
| --- | --- |
| Service / frontend | `127.0.0.1:3001` / `127.0.0.1:5173`; exact frontend-origin allowlist |
| Upload size | Maximum 10 MiB of file bytes; enforce while streaming, before full buffering |
| File handling | Synthetic binary/text fixtures; downloads use attachment disposition and `nosniff`; no active-content rendering |
| Challenge lifetime | 5 minutes, single-use, generated from cryptographically random bytes |
| Session lifetime | 15 minutes, bound to wallet and deployment; opaque bearer token kept in browser memory |
| Access receipt lifetime | At most 120 seconds from its canonical block timestamp; reject negative age and expired requests |
| Pending upload retention | 24 hours; cleanup never deletes finalized keys or still-referenced pins |
| Contract CID bound | 1–128 bytes; service separately parses CID validity |
| Chain confirmation policy | One mined canonical receipt for local Ganache; revalidate before delivery |

These defaults are implementation choices, not existing configuration. Record actual Node, Ganache, IPFS, dependency versions, and endpoint settings in README when tested.

## 4. Dependency Order and Work Packages

All tasks are initially **planned**. Developer owns implementation and evidence; a teammate/instructor reviews milestones where available. Completing this document does not complete any task below.

| ID | Target days | Work and files | Depends on | Exit criterion |
| --- | --- | --- | --- | --- |
| IMP-01 | 1 | Correct test discovery; prepare synthetic fixtures, role-wallet labels, ignore rules, package boundaries | None | Existing tests discovered; private-data paths excluded; fixture contents are invented |
| IMP-02 | 2–3 | Implement registry and contract suite | IMP-01 | Contract/event/error matrix in section 5 passes |
| IMP-03 | 3 | Registry deployment runner and shared manifest export | IMP-02 | Ganache deployment receipt, bytecode, manifest, and chain identity verified |
| IMP-04 | 4 | Service database migrations, challenge/session auth, startup identity validation | IMP-03 | Auth scope/expiry/reuse and reset rejection tests pass |
| IMP-05 | 4–5 | AES-GCM envelope, IPFS upload, upload binding and cleanup | IMP-04 | Upload/finalize/restart/tamper/copy tests pass |
| IMP-06 | 5–6 | Receipt validation, atomic reservation, final permission check, delivery logs | IMP-05 | Replay/concurrency/revocation/failure tests pass; first complete file workflow works |
| IMP-07 | 6–7 | Wallet integration, patient/provider/admin/audit views | IMP-06 | Patient, doctor, and hospital workflows complete through MetaMask |
| IMP-08 | 8 | Ganache integration, adversarial cases, gas benchmark and saved evidence | IMP-07 | Section 8 matrix passes; raw gas comparison saved |
| IMP-09 | 9 | README, report source and 4–6 page export, demo script | IMP-08 | Fresh setup instructions verified; report rendered and inspected |
| IMP-10 | 10 | Clean setup rehearsal and timed demo | IMP-09 | Ten-minute demo completes; final checklist has actual evidence |

Days may overlap because there is one developer. Reassess the estimate after IMP-06. Reduce visual polish and optional audit filters first if the schedule slips; preserve encryption, replay protection, consent checks, and evidence.

At each milestone, record task ID, files changed, commands/results/date, limitations, next action, and owner. Leave incomplete tasks open. Use focused reviewable changes; merging or publishing is separate work.

## 5. Registry Implementation Contract

Use the schema and interface in [architecture.md](architecture.md), sections 5–6. Start record and request IDs at 1; reserve record ID 0 as unknown. Use immutable deployer administration, private record/provider/grant mappings, and public read helpers for administrator, provider status, and explicit grants. Public getters expose metadata only.

| Area | Required implementation and tests |
| --- | --- |
| Provider enrollment | `None=0`, `Doctor=1`, `Hospital=2`; administrator-only enrollment; reject zero wallet, None/invalid kind, and duplicate enrollment; kind remains fixed |
| Provider lifecycle | Known-provider and changed-status checks; disabling leaves grant bits intact; owner may revoke while provider is disabled |
| Record registration | Owner from sender, nonzero hash, nonempty CID up to 128 bytes; immutable content; reject unknown IDs in metadata/mutation functions |
| Consent | Existing record, owner-only grant/revoke, active enrolled recipient for grant; reject duplicate grant and absent-grant revoke |
| Effective access | Unknown record false; owner true; otherwise enrolled AND active AND explicit grant |
| Request decision | Evaluate UnknownRecord, OwnerAllowed, UnregisteredProvider, DisabledProvider, MissingGrant, GrantedProvider in that order; emit unique request ID and exact reason |
| Events | RegistryInitialized, ProviderRegistered, ProviderStatusChanged, RecordAdded, AccessGranted, AccessRevoked, AccessRequested; indexed request/record/requester fields as specified |
| Invalid mutation | Named custom errors with arguments; assert decoded error identity/arguments instead of matching any rejection |

Freeze the exact ABI, enum values, event payloads, and custom errors before IMP-03; derive frontend/service use from that ABI. Enum decoder rejection for out-of-range calldata may use Solidity's decoder behavior; test it separately from the named error for `None`.

Retain only counters and current state on chain. No growing access-history array, external contract calls, or Ether transfers. Tests use separate administrator, two patients, doctor, hospital, and outsider wallets; await receipts and compare Solidity integers as bigint.

## 6. Deployment Identity and Service State

### Shared public deployment manifest

Export `deploymentInstance` (fresh random identifier), `chainId`, `registryAddress`, `abi`, `deploymentTransactionHash`, `deploymentBlockNumber`, `deploymentBlockHash`, and `runtimeCodeHash`. Serialize large integers as decimal strings. Both applications load the same manifest; the service obtains its RPC URL from server configuration.

Before accepting file operations, verify the configured chain, deployment receipt, canonical deployment block hash, and deployed runtime bytecode. Repeat identity checks for receipt-sensitive operations and fail closed on mismatch. A same-ID/same-address replacement chain must not inherit old keys, sessions, or requests. A reset requires redeployment, a new manifest/instance, and a new service namespace; ordinary service restart preserves the existing database.

### Transactional persistence

| Entity | Minimum fields / constraints |
| --- | --- |
| Deployments | Instance, chain, registry, deployment evidence; active scope validated at startup |
| Challenges | Nonce, wallet, domain/URI, chain/registry/instance, expiry, consumed flag; atomic single use |
| Sessions | Token hash, wallet, deployment scope, expiry; never store raw bearer tokens in logs |
| Uploads | Random ID, uploader, hash, CID, wrapped key, state, creation time, optional record ID and receipt evidence |
| Record bindings | Unique `(instance, recordId)` and unique upload binding; exact uploader/hash/CID verification |
| Request attempts | Unique `(instance, chainId, registryAddress, requestId)`, transaction/block hashes, wallet, record ID, reserved time, outcome |
| Delivery outcomes | Attempt identity, success/failure code, timestamp; no plaintext or encryption keys |

Database migrations are versioned. Enable transactional uniqueness and test separate concurrent database connections, not only sequential calls. Protect per-upload keys at rest with authenticated wrapping under a separate local secret; back up that secret with the database for restart recovery.

### Upload lifecycle

Authenticate, stream/limit the upload, generate a new random 32-byte key and 12-byte IV, and encrypt with AES-256-GCM. Store exactly:

```text
version (1 byte, value 1) | IV (12 bytes) | tag (16 bytes) | ciphertext
```

Hash the exact envelope bytes with `keccak256`, pin those bytes, and persist a pending upload before returning `{uploadId, ciphertextHash, cid}`. Document recovery for failures between pinning and persistence; clean up orphan pins without removing shared references.

The patient submits `addRecord`; finalization accepts `{transactionHash, recordId}` and independently verifies successful canonical registry receipt, transaction sender, RecordAdded owner, hash, CID, and uploader identity. Persist `pending -> bound` transactionally. Repeating the identical binding succeeds idempotently; conflicts and claims by another wallet fail. Never deliver a pending upload or a record with no bound key. Cleanup and finalization must serialize their state transitions.

### Authenticated API targets

| Route | Input / result |
| --- | --- |
| `POST /auth/challenge` | Wallet and configured scope -> server-generated ERC-4361 message |
| `POST /auth/verify` | Challenge identifier, message, signature -> expiring session; consume nonce atomically |
| `POST /uploads` | Authenticated multipart synthetic file -> upload ID, ciphertext hash, CID |
| `POST /uploads/:id/finalize` | Registration transaction hash and record ID -> bound record status |
| `POST /records/:recordId/deliver` | Access transaction hash and request ID -> authorized file bytes or stable application error |

Verify signature, domain, URI, nonce, wallet, chain, expiry, and registry/instance scope using the authentication library. Reject a signed message whose fields differ from the issued challenge. Restrict CORS to the configured frontend origin, reject unsupported content types, redact sensitive logs, and never expose a key endpoint. Authentication alone does not authorize delivery.

## 7. Delivery Algorithm and Browser Workflow

The service implements this order; browser-provided authorization claims are never sufficient:

1. Validate session, deployment identity, record ID, and bound upload.
2. Fetch the mined transaction, receipt, and canonical block. Verify transaction destination/sender, successful status, event emitter, exact request/record/requester, and `allowed=true`.
3. Enforce the 120-second age bound against service time; use synchronized local clocks and reject future block timestamps.
4. Atomically insert a reserved attempt under the composite uniqueness constraint. A conflict rejects replay. Once reserved, failure or service crash still consumes the attempt.
5. Fetch the IPFS envelope under size/time limits, verify its hash against the contract, validate version/length, and authenticate/decrypt fully. Never stream unauthenticated plaintext to the client.
6. Immediately before writing response bytes, revalidate canonical request/deployment identity, session and request freshness, and call `canAccess` against latest mined state. Refuse on any failure, revocation, or provider disablement.
7. Return bytes with `Cache-Control: no-store`, safe attachment headers, and `X-Content-Type-Options: nosniff`. Persist the transport outcome; this is not proof a human read the file. A failed or interrupted attempt requires a new transaction.

Keep the documented race boundary: revocation mined after the final observed check cannot recall an already-started response. Do not silently reopen reserved requests to improve retry behavior.

Browser work follows service integration:

- Connection bar shows account, chain, and registry; rebuild signers and clear sessions, loaded records, buffers, and object URLs on account/network changes. Cancel stale asynchronous responses from the previous account.
- Patient view uploads, submits registration, retries finalization, lists owned records, and grants/revokes recipients. Show on-chain registration separately from delivery readiness.
- Doctor/hospital view takes a shared record ID, submits `requestAccess` even for an expected denial, reads its decision event, and calls delivery only after allowance. Owner file opens follow the same route.
- Administrator view enrolls providers and changes status, explaining grant restoration on reactivation.
- Audit view queries events from the deployment block with paginated ranges and indexed filters. Label request decisions separately from service delivery outcomes; no unauthenticated delivery-log feed.
- Show wallet rejection, pending transactions, denied events, service failures, and integrity errors distinctly. Transaction success alone never means file access was approved.

## 8. Validation and Evidence Matrix

| Evidence ID | Cases | Planned evidence |
| --- | --- | --- |
| VAL-01 | Registration metadata, ID sequence, immutable ownership, CID byte boundaries, no clinical fields | Registry test output and representative receipts |
| VAL-02 | Doctor and hospital deny -> grant -> allow -> revoke -> deny; administrator has no bypass | Contract tests plus Ganache/service integration |
| VAL-03 | Patient B cannot manage A's grants; grants do not cross records; owner with disabled provider role still allowed | Isolation tests with exact custom errors |
| VAL-04 | Disable, revoke while disabled, reactivate with/without retained grant | Contract state and decision-event assertions |
| VAL-05 | Exactly one decision event for each completed request, including unknown records; correct reason and unique ID | Decoded receipt assertions |
| VAL-06 | Non-admin mutation, non-owner mutation, malformed registration, invalid recipient, duplicate grant, absent revoke, unknown record mutation | All explicit revert families in plan section 8; at least three distinct cases |
| VAL-07 | Forged/expired/reused/wrong-scope challenges; session expiry; concurrent verification | Service auth tests |
| VAL-08 | Pending cannot deliver; copied CID cannot claim key; finalize retry/conflict; cleanup race; crash recovery | Upload and persistence tests |
| VAL-09 | Wrong account/record/chain/contract/event, denied/expired receipt, sequential/concurrent replay, restart replay | Receipt/delivery tests with persistent database |
| VAL-10 | Revoke or disable between request and delivery; RPC failure during final check | Deterministic integration barrier before final check; zero response file bytes |
| VAL-11 | Changed envelope/hash/tag/version, missing IPFS object, oversized object, RPC/IPFS outage | Service failure tests; no plaintext delivery |
| VAL-12 | Deployment mismatch, same-ID/address Ganache reset, ordinary restart | Old scope refused after reset; retained bindings and consumed attempts after restart |
| VAL-13 | MetaMask account/network switch, stale async response, rejection, finalization retry, expected denial transaction | Browser evidence and live Ganache rehearsal |
| VAL-14 | Deployment and main-function gas, equivalent baseline/final scenarios | Raw receipts, settings, comparison JSON/table |

Use isolated test fixtures for fast Hardhat tests and dedicated Ganache deployments for integration. Mock failures to exercise precise boundaries, then verify the full intact workflow against real local IPFS and Ganache. Record test scope accurately; a passing Counter suite or mocked service suite does not establish end-to-end acceptance.

Save sanitized outputs under `results/` with command, date, runtime versions, deployment instance, actual test count, failures/skips, and relevant transaction hashes. Use `.txt` for committed test logs because the current ignore rules exclude `*.log`. Never invent coverage, screenshots, fees, or passing counts.

## 9. Command Contract and Operational Runbook

Available today:

```powershell
npm ci
npm run compile
npx hardhat test scripts/test/Counter.js
```

Implement the following root scripts; these commands are targets and are unavailable until their work packages land:

| Command | Intended behavior |
| --- | --- |
| `npm test` | All suites under `scripts/test/`, including Counter |
| `npm run deploy:medical:ganache` | Natural-exit registry runner; verify deployment and export manifest |
| `npm run service` | Start service using its private configuration and validated manifest |
| `npm run frontend` | Start frontend dev server with public manifest |
| `npm run test:service` | Service auth, persistence, storage, and delivery tests |
| `npm run test:ganache` | Dedicated integration entry point; explicit target Ganache config |
| `npm run gas:ganache` | Deterministic receipt-based gas measurements and baseline comparison |

Install dependencies with `npm ci` at the root and `npm --prefix access-service ci` / `npm --prefix frontend ci` after their lockfiles exist. Root service/frontend scripts delegate to those packages. Integration scripts stay outside contract test discovery to avoid accidentally requiring Ganache for `npm test`.

Startup: verify Ganache URL and chain ID -> start local IPFS -> deploy registry/export manifest -> start service -> start frontend -> configure MetaMask with that exact network and funded demo wallets. Do not substitute Hardhat chain 31337 for final Ganache acceptance on 1337.

Ordinary restart: retain deployment manifest, keys/wrapping secret, and database; startup verifies identity. Chain reset: stop file operations, redeploy, create fresh instance/database namespace, clear browser sessions, and create new synthetic records. Preserve old private state only as isolated local data; never merge it into the new instance.

## 10. Gas Analysis and Final Delivery Gate

Create an isolated benchmark project under `benchmarks/` so its event-plus-storage baseline is excluded from production registry artifacts/deployment. Emit the same access event and apply equivalent policy in both versions; the baseline additionally stores history. Compare under identical compiler, optimizer, hardfork, accounts, CID lengths, and state setup.

Measure deployment, enrollment, status changes, registration, grant, revoke, and allowed/denied requests. Save `gasUsed`, effective transaction gas price, `gasUsed × gasPrice`, hashes, and environment settings. Separate first-write and repeat-state cases. Compute savings as `(baselineGas - finalGas) / baselineGas × 100`; report actual results even if no improvement is measured. View calls have no transaction fee. Local ETH fees are not fiat/mainnet estimates.

The implementation is ready for submission only when:

- [ ] IMP-01 through IMP-10 have evidence or explicitly documented unresolved work.
- [ ] Contract tests are discovered automatically; required contract, service, and real Ganache workflows pass with saved nonzero counts.
- [ ] Doctor/hospital consent, revocation, replay rejection, tamper failure, and reset behavior have actual evidence.
- [ ] README reproduces dependency setup, startup, MetaMask configuration, deployment, tests, and reset recovery from a clean checkout.
- [ ] Sanitized deployment evidence and raw gas receipts support the reported measurements.
- [ ] Report source and inspected 4–6 page PDF explain custodial keys, observable metadata, audit limits, and revocation limits.
- [ ] Ten-minute demo follows plan section 11 using synthetic data and the verified Ganache deployment.
- [ ] No private keys, encryption secrets, service databases, real patient data, `artifacts/`, or `cache/` are committed.

Until these gates are met, describe the project as an implementation in progress. This plan creates no runtime, scientific, or production healthcare acceptance claim.
