// Exit naturally: preserve the Windows runner convention.
/**
 * Accept an optional network name (for example ganache), select it before loading Hardhat,
 * compile, then invoke the deployment function. No argument uses Hardhat's default network.
 */
async function run() {
  const args = process.argv.slice(2);
  if (args.length > 1) throw new Error("Usage: node scripts/run-deploy-medical-record.js [network]");
  if (args[0]) process.env.HARDHAT_NETWORK = args[0];
  const hre = require("hardhat");
  await hre.run("compile");
  await require("./deploy-medical-record")();
}
// Report failures with a nonzero exit code while letting Node finish its pending cleanup.
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
