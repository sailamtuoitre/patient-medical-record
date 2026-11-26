# Care Ledger frontend

The Vite app uses MetaMask and ethers for record uploads, provider enrollment, consent, file requests and audit history. See the [local MVP runbook](../README.md#chạy-mvp) for Ganache, Kubo, service startup and demonstration steps.

Run `npm run frontend` from the repository root. It copies the shared deployment manifest before starting Vite. Restart the frontend and the service after redeploying. Build the static bundle with `npm run build:frontend`.

The wallet signs a file-service message on demand. Changing wallet or network cancels in-flight browser file requests and clears the browser session. Resume an interrupted registration using **Refresh file status** and **Resume registration**. Every file request produces a blockchain decision, and the service checks current permission again before sending an authorized file.
