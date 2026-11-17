# Patient-Owned Medical Records — Project Plan

## 1. Objective and Current Baseline

Build a local Ganache application where patients register their own records, grant and revoke access for doctors and hospitals, and inspect an event-based access audit trail. Store medical files off chain; store only their integrity hash and storage pointer as medical-content fields on chain, alongside the ownership and permission metadata necessary for access control.

**Status:** implementation plan, not completed functionality. The checkout currently contains Counter and HelloSolidity examples, deployment scripts, and Counter tests. It has no medical-record contract, web frontend, storage service, gas report, or project report.

Retain Solidity 0.8.28, Hardhat 2, ethers 6, CommonJS scripts, optimizer runs of 200, and EVM target `paris`. Use synthetic records exclusively. Assume one developer and approximately ten working days; adjust estimates after the first integration milestone.

## 2. Requirements and Acceptance Evidence

| Requirement | Planned implementation | Completion evidence |
| --- | --- | --- |
| Patient ownership | Immutable patient address per record; only that wallet manages grants | Ownership and cross-patient isolation tests |
| Off-chain records | Encrypted files in local IPFS; ciphertext hash and CID on chain | Upload, retrieval, and tampering demonstrations |
| Doctor/hospital access | Registered provider wallets plus patient-specific grants | Both provider types tested before grant, after grant, and after revoke |
| Auditing and state events | Events for record creation, roles, grants, revocations, and every mined access-request call | Receipt assertions and frontend audit timeline |
| Solidity/local deployment | Hardhat 2 deployment to persistent Ganache | Chain ID, contract address, deployed bytecode, and transaction receipt |
| Automated testing | Main behavior, isolation, event assertions, and at least three revert cases | Saved nonzero test count and complete test output |
| Web frontend | HTML/JavaScript with ethers 6 and MetaMask | Patient, doctor, and hospital workflows on Ganache |
| Gas analysis | Receipt-based measurements and one measured optimization | Raw receipts, comparison table, and explanation |
| Submission | Source, README, results, 4–6 page report, and 10-minute demo | Final checklist in Section 12 |

## 3. Architecture and Scope

Use one `MedicalRecordRegistry` contract, a small HTML/JavaScript frontend, local IPFS, and a local Node.js access service. The service is included because hiding a CID in the UI cannot enforce confidentiality or revocation.

```mermaid
flowchart LR
    P[Patient wallet] --> UI[HTML / JS frontend]
    D[Doctor / hospital wallet] --> UI
    UI --> MM[MetaMask]
    MM --> C[MedicalRecordRegistry on Ganache]
    UI --> S[Authenticated local access service]
    S --> C
    S --> I[Local IPFS: encrypted files]
    S --> K[Local secret store: encryption keys]
    C --> A[Events: audit timeline]
    A --> UI
```

**Trust boundary:** patient ownership and consent are enforced by the contract. The access service is a trusted encryption-key custodian that can decrypt records; this prototype does not provide patient-exclusive cryptographic custody. Keep its keys outside the repository and browser bundles. Document this tradeoff in the report.

**Privacy boundary:** blockchain storage, CIDs, wallet relationships, and events are observable. Encrypt files before storing them in IPFS; never store names, diagnoses, plaintext records, or encryption keys on chain. Solidity `private` visibility does not make stored values confidential. See [Solidity visibility](https://docs.soliditylang.org/en/v0.8.28/contracts.html#visibility-and-getters) and [IPFS privacy](https://docs.ipfs.tech/concepts/privacy-and-encryption/).

**Audit boundary:** events prove submitted requests and authorization decisions, not that someone actually read a file. Reads of public chain data or independently downloaded ciphertext cannot be forced to emit events. Each supported file-open operation must submit a fresh access transaction; the service refuses delivery without its receipt. Wallet rejection, dropped transactions, and out-of-gas failures cannot produce durable contract events.

**Revocation boundary:** after revocation is mined, the service must deny subsequent delivery attempts. Previously delivered plaintext, screenshots, or copied keys cannot be withdrawn. Avoid claiming production healthcare compliance or complete audit coverage of external activity.

Keep the MVP focused: immutable records, per-record grants, individual provider wallets, no payments, proxies, emergency override, ownership transfer, or hospital staff delegation. A hospital is represented by one demo wallet. A replacement document is a new record ID with fresh grants; old records and permissions remain until explicitly revoked.

## 4. Smart Contract Design

### Actors and stored state

- **Patient:** any nonzero wallet creating a record; ownership is always `msg.sender` and cannot be supplied for another patient.
- **Provider administrator:** deployer, responsible only for enrolling and disabling provider wallets; it has no implicit patient-record access.
- **Doctor/hospital:** administrator-enrolled wallet with a provider kind and active flag. Provider kind is immutable after enrollment. Re-enabling a provider restores any grants that patients have not revoked; state this behavior in the UI.
- **Record:** sequential ID, owner address, `bytes32 ciphertextHash`, and bounded CID string. No clinical metadata, stored access-history arrays, or timestamps unless a demonstrated requirement needs them.
- **Permissions:** mapping from record ID and provider address to an explicit grant. Effective access is patient ownership, or an active provider with a grant. Provider enrollment alone never grants access.

### Proposed interface and events

| Function | Authorization and behavior | Event |
| --- | --- | --- |
| `registerProvider(address, kind)` | Administrator only; reject zero address, invalid kind, or duplicate enrollment | `ProviderRegistered` |
| `setProviderActive(address, bool)` | Administrator only; reject unknown provider or unchanged status | `ProviderStatusChanged` |
| `addRecord(bytes32, string)` | Caller owns new immutable record; reject zero hash or empty/oversized pointer | `RecordAdded` |
| `grantAccess(recordId, provider)` | Record owner only; provider must be active; reject duplicate grants | `AccessGranted` |
| `revokeAccess(recordId, provider)` | Record owner only; reject absent grant; allow revocation while provider is disabled | `AccessRevoked` |
| `canAccess(recordId, requester)` | View-only authorization helper; unknown records return false | None; this is not an audited file request |
| `getRecord(recordId)` | Return public record metadata; reject unknown ID | None; chain metadata is inherently observable |
| `requestAccess(recordId)` | Transaction from requester; calculate decision and assign a unique request ID | `AccessRequested` with requester, record ID, allowed flag, and reason code |

Use indexed fields for requester/record ID where useful. Event payloads must identify affected accounts and records without including clinical data. Use explicit custom errors for invalid mutations; tests assert the actual error, not any generic failure.

**Denied requests must remain auditable.** `requestAccess` emits `allowed=false` for missing permission, disabled/unregistered providers, or unknown record IDs and completes successfully. Do not emit and then revert: reverting discards the log. Other unauthorized state-changing operations revert normally. The frontend must read the decision event; transaction success alone does not mean access was approved. See [Solidity error handling](https://docs.soliditylang.org/en/v0.8.28/control-structures.html#error-handling-assert-require-revert-and-exceptions).

Avoid external contract calls, Ether transfers, and unbounded iteration. Patient ownership remains effective even if that wallet also has a disabled provider role.

## 5. Off-Chain Storage and Access Workflow

### Record creation

1. Authenticate the patient using a wallet-signed, expiring, single-use challenge. Bind it to the service origin, wallet, chain ID, and deployed contract. Use a reviewed authentication library/message format based on [ERC-4361](https://eips.ethereum.org/EIPS/eip-4361).
2. Encrypt a synthetic file using AES-256-GCM with a fresh per-record key and IV. Define one versioned envelope containing IV, authentication tag, and ciphertext, with consistent byte encoding.
3. Pin the encrypted envelope in local IPFS. Calculate `keccak256` of the exact envelope bytes; this hash is distinct from the CID's internal hashing scheme.
4. The patient submits `addRecord(hash, cid)` through MetaMask. The service binds the stored key to the authenticated uploader and the matching confirmed record receipt; it must reject another wallet attempting to claim the same upload.
5. Show the record ID, CID, transaction hash, and confirmation. Clean up uncommitted uploads according to a documented local retention policy.

### Request and delivery

1. The provider selects a record and sends `requestAccess(recordId)` through MetaMask, including when access is expected to be denied.
2. Display the event decision. A denied request remains visible in the audit timeline and cannot authorize delivery.
3. For an allowed request, send its transaction hash/request ID to the service using authenticated wallet credentials.
4. The service independently verifies chain ID, contract address, successful mined receipt, matching event, requester identity, record ID, and a maximum request age of two minutes. Atomically consume request IDs once; a second delivery requires a new transaction.
5. Immediately before serving, recheck current on-chain permission and provider status. A receipt created before revocation cannot override current denial. Fail closed if RPC or receipt verification fails.
6. Fetch the encrypted envelope, compare its hash against the contract, authenticate/decrypt it, and return the file with caching disabled. Do not expose persistent download URLs or encryption keys. Record delivery success/failure off chain, linked to the request ID.

Persist local key and consumed-request state across service restarts. Bind records to chain ID and contract address, and document the reset procedure after a Ganache reset. Use strict upload-size limits, safe binary responses, and loopback-only service/IPFS administration endpoints. Revocation and delivery ordering follow the latest mined state observed at the service's final authorization check; already-started delivery is outside the recall guarantee.

## 6. Frontend Plan

Use HTML/JavaScript and ethers 6, with a small development server and bundled dependencies. Keep root Hardhat scripts in CommonJS; browser modules may use their own build configuration.

- **Connection bar:** connected wallet, Ganache chain ID, registry address, wrong-network message, and account/network change handling.
- **Patient view:** create encrypted records, list owned record IDs, grant/revoke providers, and inspect grants and audit history.
- **Provider view:** enter a shared record ID, submit an audited request, show allowed/denied status, and open a file only through the service. Support both doctor and hospital wallets.
- **Administrator view:** enroll providers and toggle active status; explain that this does not grant medical-record access.
- **Audit view:** filter events by record/requester and show decision, transaction hash, and block timestamp. Label these as requests, not proof of reading.
- **Transaction feedback:** wallet rejection, pending/mined states, permission errors, service failure, and integrity failure. Reset sensitive UI state when accounts change.

Publish only chain ID, deployed address, deployment block, and ABI into frontend configuration. Use event queries from the deployment block rather than adding growing record/history arrays on chain. Treat IDs, timestamps, and bigint values consistently when rendering or exporting JSON.

## 7. Repository Changes and Planned Commands

```text
contracts/MedicalRecordRegistry.sol
scripts/deploy-medical-record.js
scripts/run-deploy-medical-record.js
scripts/measure-gas.js
scripts/test/MedicalRecordRegistry.js
frontend/                         # HTML, browser JS, ABI/config
access-service/                   # authentication, encryption, IPFS, delivery
fixtures/synthetic/               # invented medical files only
results/                         # test logs, deployment evidence, gas measurements
docs/report.md                   # report source; export PDF at delivery
docs/demo-script.md
plan.md
```

Preserve the example contracts and existing deployment commands. Add a dedicated medical-record runner using the current natural-exit Windows pattern. Set `paths.tests` to `./scripts/test` in Hardhat configuration so `npm test` discovers both existing and new tests; currently the default discovery misses Counter tests. This configuration is supported by [Hardhat 2](https://v2.hardhat.org/hardhat-runner/docs/config#path-configuration).

Existing commands: `npm ci`, `npm run compile`, and `npx hardhat test scripts/test/Counter.js`. After implementation, provide and verify these new or corrected commands:

```powershell
npm test                         # all contract tests, nonzero count
npm run test:ganache              # dedicated integration suite on Ganache
npm run deploy:medical:ganache    # deploy registry and export public configuration
npm run service                  # start authenticated local access service
npm run frontend                 # start frontend development server
npm run test:service             # authentication/storage/delivery integration tests
npm run gas:ganache              # save main-function gas measurements
```

Define how frontend/service dependencies are installed in README. Commands above are implementation targets, not scripts available today. Confirm Ganache's actual RPC URL before deployment: the checkout currently configures `http://172.22.173.141:28282`, chain ID `1337`; this does not prove a live listener. MetaMask must use the same reachable Ganache RPC and chain ID. Hardhat's temporary chain `31337` is not the final demo environment.

## 8. Automated Test Plan

Retain Mocha, `node:assert/strict`, and ethers. Deploy isolated fixtures and use separate administrator, two patients, doctor, hospital, and outsider wallets. Await transaction receipts and assert events, state, and exact revert reasons/custom errors. Do not count a zero-test run as passing evidence.

| Area | Required cases |
| --- | --- |
| Registration | Hash/CID match; immutable ownership; distinct records; no clinical data in storage/events |
| Authorization | Doctor and hospital denied initially, allowed after grant, denied after revoke; patient retains access |
| Isolation | Patient B cannot modify Patient A's grants; a grant for record A does not authorize record B |
| Provider lifecycle | Enrollment alone gives no access; disabling overrides grants; owner can revoke while disabled; reactivation follows documented semantics |
| Audit | Allowed and denied requests each emit one decision; requester/record/reason/request ID are correct; unknown-ID requests are logged as denied |
| Service | Forged signatures, expired/reused challenges, wrong chain/contract/record/requester, denied receipts, reused request IDs, restart replay, and revocation between request and delivery are rejected |
| Integrity | Modified ciphertext/hash, invalid authentication tag, missing IPFS object, and RPC outage fail closed |
| UI integration | Wallet rejection, account/network changes, patient grant/revoke, doctor/hospital requests, and integrity error display |

**Explicit revert cases (minimum three; implement all below):**

1. Non-administrator enrolls or disables a provider.
2. Non-owner grants or revokes access.
3. Record creation uses zero hash, empty CID, or oversized CID.
4. Owner grants to an unknown/disabled provider or zero address.
5. Duplicate grant, absent-grant revocation, or mutation of an unknown record.

Denied `requestAccess` cases are additional behavioral tests, not substitutes for these revert tests. Run contract tests on Hardhat for fast feedback and dedicated end-to-end/service integration on Ganache. Save actual commands, environment versions, nonzero counts, and output in `results/`; no fabricated results or assumed coverage percentage.

## 9. Gas Measurement and Optimization

Measure deployment, provider enrollment/status change, record creation, grant, revoke, and allowed/denied access requests on Ganache. Use fresh deployments and repeatable account/record setup. Record `receipt.gasUsed`, effective gas price, transaction fee (`gasUsed × gasPrice`), transaction hash, compiler settings, network hardfork, and scenario inputs. Read-only `eth_call` operations incur no transaction fee; do not list them as paid access transactions.

**Planned optimization:** retain access history in events instead of a growing storage array. Create a benchmark-only baseline that both emits the same event and stores a history entry. Compare it with the final event-only design under identical compiler settings and fixtures. Report the measured gas difference and percentage, deployed size, and the tradeoff that on-chain contracts cannot query an event history. Keep the baseline outside production deployment artifacts.

Include first-write versus repeat-state scenarios separately and use the same CID length for record-creation comparisons. Report local gas units and local ETH fees, without treating Ganache values as fiat or mainnet pricing. Keep values marked `TBD` until measured. Revocation refunds and actual receipt gas must not be confused with pre-execution estimates.

| Operation | Baseline gas | Final gas | Difference | Evidence |
| --- | --- | --- | --- | --- |
| Allowed access request | TBD | TBD | TBD | Receipt pair |
| Denied access request | TBD | TBD | TBD | Receipt pair |
| Other main functions | N/A | TBD | N/A | Individual receipts |

## 10. Implementation Milestones

All tasks below are planned and unchecked. The developer owns implementation; a teammate or instructor may review the design and final evidence where available.

| Days | Work | Exit criterion |
| --- | --- | --- |
| 1 | Confirm boundaries; configure test discovery; prepare synthetic fixtures and role accounts | Existing tests discovered; contract interface and trust assumptions documented |
| 2–3 | Implement registry, events, permissions, and unit tests | Main paths and all listed revert cases pass with event assertions |
| 4–5 | Implement authentication, encryption, local IPFS, receipt-gated delivery | Integrity, replay, and revocation integration cases pass |
| 6–7 | Build frontend; deploy to Ganache; export ABI/config | Patient, doctor, and hospital complete the full workflow through MetaMask |
| 8 | Run security cases and gas comparison; capture evidence | Reproducible test outputs, raw receipts, and measured optimization |
| 9 | Update README; write and export report; draft demo script | Fresh setup instructions work; rendered report has 4–6 pages |
| 10 | Rehearse demo, verify clean setup, fix remaining issues | Timed 10-minute Ganache demonstration and complete submission checklist |

If time becomes tight, simplify styling and optional audit filters. Preserve encryption, consent enforcement, denied-request audit behavior, failure tests, and required evidence.

## 11. Report and Live Demonstration

### Report: target five pages

1. **Problem and architecture:** requirements, scope, actors, and contract/component diagram.
2. **Contract design:** storage schema, functions, ownership, roles, and event definitions.
3. **Security:** public metadata, trusted key custodian, authentication/replay defense, audit limitations, and revocation boundaries.
4. **Validation:** positive/revert/integration results and representative UI or event evidence.
5. **Gas and conclusions:** measured main-function table, optimization comparison, tradeoffs, limitations, and references.

Export a PDF and verify the rendered page count is between four and six; adjust layout without dropping security or validation evidence. Keep the report source, measured data, and PDF together in the submission.

### Ten-minute demo script

| Time | Demonstration |
| --- | --- |
| 0:00–1:00 | Explain the architecture; show Ganache, MetaMask chain ID, and deployed registry |
| 1:00–2:00 | Show doctor/hospital enrollment and explain the administrator's limited role |
| 2:00–3:30 | Patient uploads a synthetic record; inspect on-chain hash/CID and ownership |
| 3:30–4:30 | Doctor requests before consent; show denial event and no delivery |
| 4:30–6:00 | Patient grants doctor; doctor submits fresh request and opens verified file |
| 6:00–7:00 | Patient grants hospital; hospital requests and opens the same record |
| 7:00–8:00 | Patient revokes doctor; fresh doctor request is denied while hospital remains authorized |
| 8:00–9:00 | Show audit timeline, cross-patient mutation failure, and tampered-file denial |
| 9:00–10:00 | Present actual test results, gas comparison, and revocation/privacy limitations |

Preload funded demo wallets, start Ganache/IPFS/service/frontend, and prepare one intact and one tampered synthetic fixture. Rehearse account switching. Keep saved receipts/screenshots as backup evidence, clearly distinguished from the live run. Never demonstrate with real patient data or real funded wallet keys.

## 12. Final Delivery Checklist

- [ ] Source repository contains contracts, frontend, service, deployment scripts, tests, synthetic fixtures, and lockfiles; exclude secrets and generated build directories.
- [ ] README documents prerequisites, exact tested runtime versions, dependency setup, Ganache RPC/chain ID, local IPFS, MetaMask accounts, deployment, launch, test commands, and reset/redeployment procedure.
- [ ] Medical-record contract is deployed on Ganache with saved address, bytecode verification, deployment block, and receipt; frontend/service point to that deployment.
- [ ] Automated results include main paths, at least three real revert cases, doctor/hospital flows, audit events, integrity checks, replay rejection, and post-revocation denial.
- [ ] Gas evidence covers main functions and a measured baseline-versus-final optimization with reproducible settings.
- [ ] Report source and verified 4–6 page PDF include design, diagram, security considerations, tests, gas analysis, and references.
- [ ] A timed 10-minute live demo completes on Ganache using only synthetic data.
- [ ] Every completion claim links to an actual file, receipt, test log, or demonstration; remaining limitations are explicit.
