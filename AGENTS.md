# Repository Guidelines

## Project Structure & Module Organization

This repository is a Solidity learning scaffold using Hardhat 2, ethers 6, and JavaScript CommonJS. Patient-record business logic is not implemented yet.

- `contracts/`: Solidity sources, including `Counter.sol` and `hellosolidity.sol` (`HelloSolidity`).
- `scripts/`: deployment scripts and the Windows-compatible `run-deploy.js` runner.
- `scripts/test/Counter.js`: current contract tests.
- `hardhat.config.js`: compiler, optimizer, EVM target, and network settings.
- `artifacts/` and `cache/`: generated output; do not edit or commit. No frontend or assets exist.

## Build, Test, and Development Commands

- `npm ci`: install locked dependencies.
- `npm run compile`: compile with Solidity 0.8.28, optimizer enabled, and EVM target `paris`.
- `npm test`: invoke Hardhat's default test discovery; currently discovers zero tests because tests reside under `scripts/test/`.
- `npx hardhat test scripts/test/Counter.js`: explicitly run the existing suite.
- `npm run node`: start a local RPC node at `127.0.0.1:8545`.
- `npm run deploy:local`: deploy Counter while that node runs in another terminal.
- `npm run deploy`: deploy Counter to an ephemeral Hardhat network.
- `npm run deploy:ganache`: deploy Counter to configured Ganache.
- `npm run deploy:hello -- "Hello!"`: deploy HelloSolidity, defaulting to Ganache.
- `npm run clean`: remove build artifacts and cache.

## Coding Style & Naming Conventions

Match existing style: two-space JavaScript indentation, four-space Solidity indentation, double-quoted JavaScript strings, and semicolons. Use CommonJS `require`/`module.exports`, PascalCase contract names, and camelCase functions and variables. Prefer matching contract filenames for new sources. Preserve SPDX headers and compiler-compatible pragmas. No formatter or linter is configured.

## Testing Guidelines

Tests use Mocha, Node's strict assertions, and ethers. Name files after contracts, such as `Counter.js`, with descriptive `describe`/`it` cases. Verify state changes and emitted events; await transaction receipts and compare integer values as bigint. Add regression cases for changed behavior. No coverage threshold is configured. Run compilation and the explicit suite before submitting changes.

## Commit & Pull Request Guidelines

Git metadata is unavailable, so historical conventions cannot be established. Use imperative subjects, such as `Add message update tests`. PRs should describe changes, link issues, and report validation commands and results. Include network details for deployment changes.

## Security & Configuration Tips

Keep private keys and real patient data out of source control. Confirm Ganache's RPC URL and chain ID before deployment. Preserve Hardhat 2 and the direct `hardhat-ethers` plugin import; dependency-major upgrades require deliberate migration. Retain the deployment runner's natural Node exit behavior for Windows compatibility.
