// Run directly with Node to let the process exit naturally on Windows.
process.env.HARDHAT_NETWORK ||= "ganache";

const { ethers, network, run } = require("hardhat");

async function main() {
  await run("compile");
  const initialMessage = process.argv[2] ?? "Hello Solidity!";
  const hello = await ethers.deployContract("HelloSolidity", [initialMessage]);
  await hello.waitForDeployment();

  console.log(`Network: ${network.name}`);
  console.log(`HelloSolidity deployed to: ${await hello.getAddress()}`);
  console.log(`Message: ${await hello.message()}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
