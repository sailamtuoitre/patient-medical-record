// Avoid Hardhat CLI's forced process.exit(), which can trigger a libuv
// shutdown assertion on Windows. Keep errors visible and exit naturally.
async function run() {
  const args = process.argv.slice(2);
  if (args.length > 1) {
    throw new Error("Usage: node scripts/run-deploy.js [network]");
  }
  if (args[0]) {
    process.env.HARDHAT_NETWORK = args[0];
  }

  const hre = require("hardhat");
  await hre.run("compile");
  await require("./deploy")();
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
