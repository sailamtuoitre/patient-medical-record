# Patient-Owned Medical Records — Architecture

## 1. Status and Design Basis

This document defines the **proposed MVP architecture** from [plan.md](plan.md). It is an implementation specification, not evidence that the medical-record system is running.

| Area | Current checkout | Target architecture |
| --- | --- | --- |
| Contracts | `Counter.sol`, `hellosolidity.sol` examples | `MedicalRecordRegistry.sol` |
| Tooling | Hardhat 2, Solidity 0.8.28, ethers 6, CommonJS | Preserve this toolchain |
| Deployment | Example scripts; configured Ganache network | Registry deployment and public configuration export |
| Tests | Counter tests in `scripts/test/` | Registry, access-service, and Ganache integration tests |
| Application | No frontend or access service | HTML/JavaScript frontend, MetaMask, local Node.js service, local IPFS |

Use synthetic medical files only. The goal is a local teaching prototype with explicit security boundaries, reproducible tests, and measurable transaction costs.

## 2. System Overview

```mermaid
flowchart TB
    Patient[Patient] --> UI[HTML and JavaScript frontend]
    Provider[Doctor or hospital] --> UI
    Admin[Provider administrator] --> UI

    subgraph Browser[User browser]
        UI --> Wallet[MetaMask wallet]
    end

    subgraph Chain[Local Ganache blockchain]
        Registry[MedicalRecordRegistry]
        Events[State-change and access-request events]
        Registry --> Events
    end

    subgraph Local[Trusted local services]
        API[Node.js access service]
        Store[Persistent private service database]
        IPFS[Local IPFS encrypted objects]
        API --> Store
        API --> IPFS
    end

    Wallet -->|Signed transactions| Registry
    UI -->|Public metadata and event queries| Registry
    UI -->|Signed authentication and file operations| API
    API -->|Verify receipts and current permission| Registry
    Events -->|Audit timeline| UI
```

The contract is the authority for ownership, provider status, and consent. The service is responsible for enforcing those decisions when delivering decrypted files. IPFS stores encrypted bytes; it does not decide who may read a record.

## 3. Components and Responsibilities

| Component | Responsibilities | Must not contain |
| --- | --- | --- |
| Frontend | Wallet connection, transaction submission, file upload/download, consent controls, audit timeline | Custodial encryption keys, administrator private keys |
| MetaMask | Sign user transactions and authentication messages; display account/network | Application-owned copies of wallet secrets |
| Registry | Immutable record ownership, hash/CID registration, provider roles, grants, request decisions, events | Medical plaintext, names, diagnoses, encryption keys |
| Access service | Authenticate wallets, encrypt files, pin objects, bind uploads, validate request receipts, enforce current permission, decrypt/deliver | An independent permission system that overrides the contract |
| Private database | Encryption keys, pending uploads, authentication nonces, consumed requests, delivery outcomes | Publicly served files or committed secrets |
| IPFS | Persist pinned encrypted envelopes by CID | Unencrypted medical files |
| Deployment tooling | Deploy registry, verify bytecode, export ABI/address/chain/deployment block | Private keys in generated browser configuration |

For the MVP, encryption occurs in the authenticated local service. A patient uploads a synthetic file; the service generates its key and encrypted envelope. The service is therefore a trusted key custodian and can see plaintext. Patient ownership means control of the contract record and its grants; it does not imply patient-exclusive cryptographic custody in this design.

## 4. Actors and Permission Model

| Actor | Allowed actions |
| --- | --- |
| Patient / record owner | Create a record owned by their wallet; grant and revoke provider access; request their own files |
| Active doctor | Request a file; receive it only with a grant for that specific record |
| Active hospital | Same permission rules as a doctor; represented by one wallet in the demo |
| Provider administrator | Enroll doctors/hospitals and enable/disable them; no implicit file access |
| Outsider | Read public metadata; submit an access request that is logged as denied |

For an existing record, authorization is:

```text
allowed = requester == record.owner
       OR (provider is enrolled AND provider is active
           AND explicitGrant[recordId][requester])
```

Unknown records always produce `false`. Ownership takes precedence over provider status. Administrator status alone never authorizes medical-file delivery. Anyone may create a record; no patient identity registry is introduced.

A provider's kind is fixed at enrollment. Disabling a provider blocks delivery without deleting patient grants. Re-enabling restores still-existing grants; patients may revoke those grants even while the provider is disabled. The UI must explain this behavior.

There is no ownership transfer, hospital staff delegation, emergency override, or administrator bypass. The administrator is the immutable deployer for this MVP; losing that wallet prevents future provider administration. Patient-wallet recovery is also outside scope.

## 5. Contract and Data Model

### Contract structure

```mermaid
classDiagram
    class MedicalRecordRegistry {
        address administrator
        uint256 nextRecordId
        uint256 nextRequestId
        registerProvider(address, kind)
        setProviderActive(address, bool)
        addRecord(bytes32, string)
        grantAccess(uint256, address)
        revokeAccess(uint256, address)
        canAccess(uint256, address) bool
        getRecord(uint256) Record
        requestAccess(uint256)
    }
    class Record {
        address owner
        bytes32 ciphertextHash
        string cid
    }
    class Provider {
        ProviderKind kind
        bool active
    }
    MedicalRecordRegistry "1" --> "many" Record : records by ID
    MedicalRecordRegistry "1" --> "many" Provider : providers by address
```

Proposed storage:

```solidity
// Schema sketch only; the contract is not implemented yet.
enum ProviderKind { None, Doctor, Hospital }

struct Record {
    address owner;
    bytes32 ciphertextHash;
    string cid;
}

struct Provider {
    ProviderKind kind;
    bool active;
}

mapping(uint256 => Record) private records;
mapping(address => Provider) private providers;
mapping(uint256 => mapping(address => bool)) private explicitGrants;
```

Start record/request IDs at one. A zero owner marks a missing record. Contract getters expose metadata as needed; `private` mappings are an implementation boundary, not a confidentiality guarantee.

Records are immutable: changing a document creates a new record ID and fresh grants. Old records, CIDs, and permissions remain; replacement does not revoke earlier grants. Medical-content fields on chain are limited to `ciphertextHash` and `cid`; ownership, roles, counters, and permissions support the control plane.

Use a maximum CID length of 128 bytes as an MVP input bound, enforced alongside nonempty CID and nonzero hash checks. The service parses valid CIDs before binding an upload; the contract's length check alone does not prove CID validity or file availability.

### Encryption envelope

Define one binary format, shared by upload, retrieval, and tests:

```text
version: 1 byte | IV: 12 bytes | authentication tag: 16 bytes | ciphertext: remaining bytes
```

Use AES-256-GCM with a freshly generated random 32-byte key and IV for each upload. The stored hash is `keccak256(exactEnvelopeBytes)`. IPFS CID generation is separate from this integrity hash; do not substitute a CID string or a plaintext hash for it.

Keys stay in the private service database, preferably protected at rest with a separate local wrapping secret. Keep that secret outside the repository and browser bundle. Authentication tags, IVs, and ciphertext may be public; encryption keys may not.

## 6. Contract Interface and Audit Semantics

| Operation | Required checks | Event |
| --- | --- | --- |
| Constructor | Set administrator to deployer | `RegistryInitialized` |
| `registerProvider` | Administrator; nonzero wallet; valid kind; not already enrolled | `ProviderRegistered` |
| `setProviderActive` | Administrator; known provider; changed status | `ProviderStatusChanged` |
| `addRecord` | Valid hash and bounded pointer; owner is `msg.sender` | `RecordAdded` |
| `grantAccess` | Existing record; owner; active provider; no existing grant | `AccessGranted` |
| `revokeAccess` | Existing record; owner; grant exists | `AccessRevoked` |
| `canAccess` | Evaluate permission; return false for missing record | None: view call |
| `getRecord` | Existing record; public metadata only | None: view call |
| `requestAccess` | Evaluate decision, increment request counter, emit outcome | `AccessRequested` |

Use nonpayable functions and explicit custom errors for invalid mutations. No Ether transfers, external contract calls, or loops over all patients/providers are required.

Proposed access event:

```solidity
event AccessRequested(
    uint256 indexed requestId,
    uint256 indexed recordId,
    address indexed requester,
    bool allowed,
    AccessReason reason
);
```

Evaluate reasons in this order: `UnknownRecord`, `OwnerAllowed`, `UnregisteredProvider`, `DisabledProvider`, `MissingGrant`, `GrantedProvider`. Use a documented enum with these meanings. Exactly one decision event is emitted per successfully mined `requestAccess` call, including denial.

**Authorization denial is not a transaction revert.** Denied requests finish successfully with `allowed=false`, preserving the event. A revert would discard the log. Invalid grant/revoke/enrollment mutations still revert. The frontend and service must inspect the event's decision rather than treating receipt success as approval.

Audit events prove request submission and the authorization decision at that block. They do not prove successful delivery or human reading. Service delivery logs record that separate outcome. Rejected wallet prompts, dropped/reverted transactions, direct chain reads, and independently fetched ciphertext are outside the contract-event audit guarantee.

## 7. Record Creation Flow

```mermaid
sequenceDiagram
    actor P as Patient
    participant UI as Frontend and MetaMask
    participant S as Access service
    participant I as Local IPFS
    participant C as Registry
    P->>UI: Select synthetic file
    UI->>S: Authenticate and upload file
    S->>S: Generate key, encrypt, hash envelope
    S->>I: Pin encrypted envelope
    I-->>S: CID
    S-->>UI: Upload ID, ciphertext hash, CID
    UI->>C: addRecord(hash, CID), signed by patient
    C-->>UI: RecordAdded receipt
    UI->>S: Finalize upload with record receipt
    S->>C: Verify owner, hash, CID, contract, and chain
    S->>S: Bind record to uploader and stored key
    S-->>UI: Record ready for delivery
```

Maintain `pending -> bound` upload state. The binding transaction must belong to the authenticated uploader and reference the exact hash/CID returned for that upload. Copying another patient's public CID must not grant access to their stored key.

Never serve pending uploads. A contract record whose key is unbound is visible on chain but not delivery-ready. Finalization must be idempotent for the same binding and reject conflicting bindings. Remove abandoned pending uploads after a documented retention interval; do not delete keys belonging to finalized records during pending-upload cleanup.

## 8. Audited File Delivery and Revocation

```mermaid
sequenceDiagram
    actor R as Patient or provider
    participant UI as Frontend and MetaMask
    participant C as Registry
    participant S as Access service
    participant I as Local IPFS
    R->>UI: Open record
    UI->>C: requestAccess(recordId), signed transaction
    C-->>UI: AccessRequested decision receipt
    alt Request denied
        UI-->>R: Show denial and audit entry
    else Request allowed
        UI->>S: Authenticated delivery request with receipt ID
        S->>C: Verify receipt and request identity
        S->>S: Atomically reserve unused request ID
        S->>I: Fetch encrypted envelope
        S->>S: Verify hash and authenticated decryption
        S->>C: Final current-permission check
        alt Still authorized
            S-->>UI: File bytes with no-store headers
            UI-->>R: Display or download file
        else Revoked or provider disabled
            S-->>UI: Deny delivery
        end
    end
```

Every supported file-open operation requires a fresh access transaction, including the patient's own file requests. Each allowed receipt authorizes **at most one delivery attempt**, within two minutes of its block timestamp. If delivery fails after reservation, require a new request; do not reopen a consumed receipt.

Before serving, verify all of the following independently of the browser:

1. An unexpired authenticated session identifies the requesting wallet.
2. The receipt belongs to the configured chain and deployed registry, is mined successfully, and remains canonical.
3. The event has `allowed=true` and matches the wallet, record ID, and request ID. A different contract's lookalike event is insufficient.
4. The request is fresh and is atomically reserved once in persistent service state.
5. The uploaded key binding matches the requested contract record, and ciphertext integrity/decryption succeed.
6. A final on-chain `canAccess` check still allows that wallet immediately before delivery.

Revocation becomes effective after it is mined and observed at that final check. An earlier allowed receipt cannot override a later denial. Delivery already in progress and previously downloaded plaintext cannot be recalled. Disable browser caching with `Cache-Control: no-store`, clear application-held file buffers/object URLs on account changes, and explain that client-side copies remain beyond recall.

## 9. Access Service API and Persistence

The following routes are proposed, not currently implemented:

| Route | Purpose |
| --- | --- |
| `POST /auth/challenge` | Issue a short-lived wallet-bound nonce |
| `POST /auth/verify` | Verify the signed challenge; create an expiring session |
| `POST /uploads` | Authenticated patient upload; return pending upload ID/hash/CID |
| `POST /uploads/:id/finalize` | Bind a pending upload to a verified `RecordAdded` receipt |
| `POST /records/:recordId/deliver` | Validate an allowed access receipt and stream one authorized file |

Use an ERC-4361-based authentication library. Bind domain, URI, wallet, nonce, expiration, and chain ID; include the deployed registry in the authenticated scope. Sign-in proves wallet possession, not medical-record permission. Recheck contract permission for each delivery.

Use a local SQLite database or equivalent transactional store for pending/bound uploads, protected record keys, nonces, sessions, consumed requests, and delivery outcomes. Store large encrypted files in IPFS rather than the database.

Identify a request by `(deploymentInstance, chainId, registryAddress, requestId)` and enforce uniqueness transactionally. Keep the transaction hash and block hash as evidence. Persist this state across service restarts; concurrent requests must not deliver twice.

A Ganache reset can reuse addresses and chain IDs. Explicitly create a fresh deployment-instance identifier on redeployment and isolate service data by that instance. Validate exported deployment transaction/block hashes at startup. Stop delivery on any mismatch; never silently reuse old keys or receipts with a replacement chain.

Reject malformed/oversized uploads, expired sessions, wrong-scope receipts, integrity failures, and RPC/IPFS errors. Return stable application errors without keys, raw file data, or stack traces. Bind local service administration to loopback, restrict browser origins, avoid logging plaintext, and never expose an unauthenticated download/key endpoint.

## 10. Frontend and Event Projection

Provide four simple views: patient records and consent, doctor/hospital requests, provider administration, and audit history. Show the connected account, chain ID, registry address, transaction status, and authorization decision. Enrollment and consent are separate actions.

Read `RecordAdded` events from the deployment block to list a patient's records; read grant/revoke events to identify recipients and confirm current state through getters. Query access events by indexed record ID/requester. Paginate block ranges as history grows. Event projections are rebuildable UI indexes, never the source of service authorization.

On MetaMask account/network changes, discard stale signers, sessions, loaded records, and file buffers. Block mutations/delivery on a chain mismatch. An expected denial must still submit `requestAccess` when the user chooses to request a file, rather than only displaying a local precheck result.

## 11. Deployment and Repository Boundaries

Retain Solidity 0.8.28, optimizer runs `200`, EVM target `paris`, Hardhat 2, and the direct `hardhat-ethers` plugin import. Retain the natural-exit Node deployment-runner pattern for Windows.

The checkout configures Ganache at `http://172.22.173.141:28282`, chain ID `1337`. Verify the actual listener before deployment; a configuration value is not runtime evidence. MetaMask, service, deployment scripts, and frontend must agree on the same chain and registry. Hardhat/local node chain `31337` is a separate development environment.

Proposed code ownership by directory:

```text
contracts/MedicalRecordRegistry.sol  # on-chain authorization and audit
scripts/deploy-medical-record.js    # deployment implementation
scripts/run-deploy-medical-record.js # Windows-compatible entry point
scripts/measure-gas.js              # receipt-based measurements
scripts/test/MedicalRecordRegistry.js
frontend/                          # browser UI and public deployment config
access-service/                    # auth, crypto, IPFS, policy, persistence
fixtures/synthetic/                # invented sample files
results/                           # sanitized tests, gas, deployment evidence
docs/                              # report and demo script
```

Export ABI, address, chain ID, deployment block/transaction, and deployment-instance identifier as public configuration. Keep keys, sessions, service databases, and local wrapping secrets outside source control. Before implementation, extend ignore rules for the private service-data path; `.env` exclusion alone does not exclude a database.

Startup order is Ganache, IPFS, registry deployment/configuration, service, and frontend. On restart without a chain reset, preserve the deployment and private database. On reset, redeploy and explicitly initialize a new service namespace before generating demonstration data.

## 12. Invariants, Validation, and Gas

| Architectural invariant | Required validation |
| --- | --- |
| Only an owner changes a record's grants | Non-owner grant/revoke reverts; cross-patient isolation |
| Enrollment is not consent | Active doctor/hospital denied before grant |
| Disabled provider cannot obtain files | Denied event and service refusal, even with an old grant |
| Revocation overrides old request approval | Revoke between request and delivery; final service check denies |
| Requests are auditable without storing growing history | Exactly one allowed/denied decision event per completed request |
| A receipt cannot be replayed | Wrong account/record/contract, expiry, concurrent reuse, and restart replay cases |
| Public pointers do not expose plaintext through the supported workflow | Encrypted IPFS fixture; no unauthenticated key/download API |
| Integrity failure never delivers bytes | Modified envelope/hash/tag and missing-object cases |
| Chain/service failures do not bypass policy | RPC outage, deployment mismatch, reset, and session expiry cases |

Implement at least three explicit revert tests: unauthorized provider administration, non-owner grant/revoke, and malformed record registration. Add duplicate-grant and missing-grant revocation tests. Denied access requests are successful audited transactions, so they do not count as revert cases.

Use the existing Mocha/strict-assert/ethers stack, correct Hardhat test discovery to `scripts/test/`, and save real nonzero test counts. Validate the integrated frontend/service workflow on Ganache, including patient, doctor, hospital, and outsider wallets. No runtime acceptance or gas savings are claimed by this document.

For gas analysis, store access history in events instead of an ever-growing storage array; retain only the request counter. Benchmark against an equivalent event-plus-storage baseline under identical settings. Measure deployment and all state-changing main functions using actual receipt gas/price. The tradeoff is off-chain event indexing; contracts do not query historical events directly. Detailed delivery schedule, report requirements, and demo acceptance remain in [plan.md](plan.md).
