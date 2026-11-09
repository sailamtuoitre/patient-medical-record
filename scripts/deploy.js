const { ethers, network } = require("hardhat");

async function main() {
  const counter = await ethers.deployContract("Counter");
  await counter.waitForDeployment();
  console.log(`Network: ${network.name}`);
  console.log(`Counter deployed to: ${await counter.getAddress()}`);
}

module.exports = main;

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
