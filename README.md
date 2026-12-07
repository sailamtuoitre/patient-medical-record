# Patient Medical Record

The development environment uses Hardhat 2, JavaScript CommonJS, and ethers 6. The Solidity compiler is set to version 0.8.28 in `hardhat.config.js`.

Care Ledger uses `MedicalRecordRegistry` to manage access to individual records. The local service verifies wallet signatures, encrypts files, pins the encrypted files to IPFS, and rechecks permissions before delivery. Use the synthetic data in `fixtures/synthetic/`.

<a id="chạy-mvp"></a>

## Run the MVP

You need Node.js 24, Docker Compose, and MetaMask. Run the following PowerShell commands from the repository root.

**Terminal 1** · Install dependencies, start Ganache and Kubo, deploy the registry, and run the access service

```powershell
npm ci
npm --prefix frontend ci
docker compose up -d
$env:MEDICAL_GANACHE_URL = 'http://127.0.0.1:7545'
npm run deploy:medical:ganache
$env:MEDICAL_RPC_URL = $env:MEDICAL_GANACHE_URL
npm run service
```

**Terminal 2** · Start the frontend

```powershell
npm run frontend
```

Open [Care Ledger](http://127.0.0.1:5173/) and add the local network in MetaMask with RPC URL `http://127.0.0.1:7545`, chain ID `1337`, and currency symbol `ETH`. Use `docker compose logs ganache` to find the demo accounts and import them into a dedicated demo browser profile. As defined in `fixtures/synthetic/roles.json`, account #0 is the administrator, #1 is the patient, #3 is the doctor, and #4 is the hospital.

1. Connect the administrator wallet and enroll the doctor or hospital wallet in **Providers**.
2. Connect the patient wallet. In **My records**, upload `fixtures/synthetic/record.txt`, sign the sign-in message, and confirm the transaction. Note the record ID next to **File ready**.
3. Connect the doctor wallet, enter the record ID in **Request access**, and submit a request before the patient grants access. The result is **DENIED**.
4. Switch back to the patient wallet and grant access using the record ID and the doctor's wallet address. Switch to the doctor wallet, submit a fresh request, sign in to the service, and check the downloaded `record-<ID>.bin` file.
5. Revoke access with the patient wallet and request the file again with the doctor wallet. Review the three decisions in **Audit trail**. You can repeat the workflow with the hospital wallet.

If a file was uploaded but its transaction has not been linked, select **Refresh file status**, then **Resume registration**. The frontend looks for the wallet's registration transaction before prompting you to send a new one. Unlinked uploads expire after 24 hours. Download receipts are valid for 120 seconds and can be used once.

### Local data and restarts

- Ganache uses port `7545`. Kubo runs offline and exposes its API on loopback at port `5001`. The frontend uses port `5173` and the access service uses port `3001`.
- The service stores its SQLite database and key-wrapping secret in `%LOCALAPPDATA%\CareLedger\service`. Set `MEDICAL_SERVICE_DATA` to change that location. Keep both files together for recovery. Other settings include `MEDICAL_IPFS_URL`, `MEDICAL_MANIFEST`, `MEDICAL_SERVICE_PORT`, and `MEDICAL_FRONTEND_ORIGIN`. If you change the service port or frontend origin, configure the corresponding settings and set `VITE_MEDICAL_SERVICE_URL` to the service URL before starting the frontend.
- Restarting the service preserves sessions, file bindings, and request usage status. If Ganache loses its state, redeploy the registry to generate a new manifest, then restart the access service and frontend. Records belong to their original deployment and must be registered again. To use a local Hardhat node, deploy with `node scripts/run-deploy-medical-record.js localhost`, set `MEDICAL_RPC_URL` to `http://127.0.0.1:8545`, and select chain ID `31337` in MetaMask.
- Hashes, CIDs, wallet addresses, and access events are visible on the blockchain. The service holds the keys and decrypts files in memory. Revocation takes effect at the final permission check before delivery. Previously downloaded copies remain with their recipients.

### Tests and gas measurements

```powershell
npm test
npm run build:frontend
$env:MEDICAL_GANACHE_URL = 'http://127.0.0.1:7545'
$env:MEDICAL_TEST_IPFS_URL = 'http://127.0.0.1:5001'
npx --no-install hardhat test --network ganache
npm run measure:gas -- ganache results/gas-ganache.json
```

`npm test` uses Hardhat and simulated IPFS storage. The Ganache command above uses a real Kubo node when `MEDICAL_TEST_IPFS_URL` is set. To test the frontend with an EIP-1193 test wallet, install Python Playwright and Chromium, then run `python scripts/integration/browser-smoke.py` while the application is running.

See the [demo script](docs/demo-script.md), [implementation report](docs/report.pdf), and [verification evidence](results/mvp-verification.txt). To regenerate the PDF from `docs/report.md`, run `python scripts/render-report.py` with Playwright, Chromium, and `markdown-it-py` installed.

## Commands for the learning contracts

```powershell
npm ci
npm run compile
npm test
npm run deploy
```

The first compilation requires an internet connection to download the Solidity compiler. `npm run deploy` uses an ephemeral Hardhat network. Its state is discarded when the command exits.

## Local network

Start the node in the first terminal.

```powershell
npm run node
```

Leave the node running and open a second terminal in the repository root.

```powershell
npm run deploy:local
```

The RPC URL is `http://127.0.0.1:8545`, and the chain ID is `31337`. State persists while the node is running and is lost when it restarts. Use the accounts printed by Hardhat for local development only.

## Ganache

If you run a separate Ganache instance, set `MEDICAL_GANACHE_URL` to its RPC URL. The classroom default in `hardhat.config.js` is `http://172.22.173.141:28282` with chain ID `1337`. The chain ID must match the value returned by Ganache's `eth_chainId`. The network ID may differ.

Deploy the contract with the following command.

```powershell
npm run deploy:ganache
```

Hardhat uses accounts that Ganache has already unlocked over RPC, so the configuration needs no private keys. The `deploy`, `deploy:local`, and `deploy:ganache` commands use `scripts/run-deploy.js` to compile and deploy through the Hardhat API. The runner lets Node exit naturally to avoid the `UV_HANDLE_CLOSING` error on Windows. Compilation and deployment errors still return a nonzero exit code.

The project uses Solidity `0.8.28` and targets the `paris` EVM for Ganache compatibility. It loads `@nomicfoundation/hardhat-ethers` directly. The installed `@nomicfoundation/hardhat-toolbox@7.0.0` prints a warning and exits when loaded, so the configuration omits its `require` call.

## Dependencies

A previous `npm audit fix` run left warnings unresolved under the current Hardhat 2 configuration. The audit recorded 22 warnings after the ethers plugin was installed, including 11 low, 4 moderate, and 7 high. The count includes warnings involving transitive dependencies and other packages affected through the dependency chain.

Some suggested fixes require a major upgrade to Hardhat 3. Run `npm audit` to see the current results, since advisory data can change. Use `npm audit fix --force` only after preparing the configuration and plugins for a Hardhat 3 migration.

See the [Hardhat configuration guide](https://v2.hardhat.org/hardhat-runner/docs/config) and [hardhat-ethers plugin documentation](https://v2.hardhat.org/hardhat-runner/plugins/nomicfoundation-hardhat-ethers).
