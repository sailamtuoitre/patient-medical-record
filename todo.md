# Implementation tracking

Evidence date: 2026-11-26. Specification: [implementation plan](docs/implenment.md). Test and deployment evidence: [MVP verification](results/mvp-verification.txt).

| Task | Status and evidence | Remaining work / owner |
| --- | --- | --- |
| IMP-01 | Verified discovery, synthetic fixtures, private-data exclusions and service/frontend entry points. Clean installation from the two lockfiles succeeded. | Developer applies the same fixture rules during a live demo. |
| IMP-02 | Registry deployed and eight contract tests passed on Hardhat and Ganache. | Reviewer can inspect the custom error and permission coverage. |
| IMP-03 | Verified Ganache chain 1337, registry receipt, deployment block and runtime code hash. Both applications consumed the manifest. | Redeploy and restart both apps after a chain reset. |
| IMP-04 | SQLite schema and EOA sign-in. Tested wrong origin, forged, altered, expired and reused challenges, plus session expiry and deployment mismatch. | Operator retains the local SQLite file and wrapping key. |
| IMP-05 | Per-file AES-GCM, Kubo pinning, canonical upload binding and cleanup. Verified with Kubo 0.34.1 and synthetic files. | Operator backs up the Kubo volume with the service data. |
| IMP-06 | Receipt-gated delivery, atomic replay reservation, current consent check and delivery outcomes. Verified doctor and hospital downloads, byte equality, corruption, expiry, concurrent/restarted replay and provider disablement during retrieval. | Additional outage and reset rehearsals can extend the verification matrix. |
| IMP-07 | Four views with wallet connection, file upload/resume, request/download, provider enrollment and audit. Chromium smoke test with EIP-1193 backed by Ganache passed in 26.8 seconds. | Operator verifies the window prompts using the actual MetaMask extension. |
| IMP-08 | 19 tests passed with live Ganache/Kubo. [Gas receipts](results/gas-ganache.json) cover 12 matched scenarios. | A destructive reset drill on an isolated demo node remains open. |
| IMP-09 | [Runbook](README.md), [report source](docs/report.md), [PDF](docs/report.pdf) and [demo script](docs/demo-script.md) delivered. | Operator uses the runbook to rehearse wallet switching and download comparison. |
| IMP-10 | Fresh-directory install, compilation, build and 19 tests passed. Automated browser sequence timed on Ganache/Kubo. | Operator completes the human-timed ten-minute MetaMask demo. |

Run the application on loopback with synthetic files. The database and encryption key stay in the local service data directory.
