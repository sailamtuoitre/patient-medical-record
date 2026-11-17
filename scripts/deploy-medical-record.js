const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

/**
 * Deploy on Hardhat's selected network, verify the receipt/block/code and administrator,
 * then return and save public deployment metadata for future application consumers.
 * Each deployment gets a fresh instance ID so reused chain IDs/addresses can be distinguished.
 * Errors propagate to the runner; the manifest contains no wallet or encryption secrets.
 */
module.exports = async function deployMedicalRecord() {
  const { ethers, artifacts } = require("hardhat");
  const registry = await ethers.deployContract("MedicalRecordRegistry");
  await registry.waitForDeployment();
  const receipt = await registry.deploymentTransaction().wait();
  const address = await registry.getAddress();
  const block = await ethers.provider.getBlock(receipt.blockNumber);
  const code = await ethers.provider.getCode(address);
  if (receipt.status !== 1 || !block || block.hash !== receipt.blockHash || code === "0x") {
    throw new Error("Deployment verification failed");
  }
  const artifact = await artifacts.readArtifact("MedicalRecordRegistry");
  if (await registry.administrator() !== registry.runner.address) throw new Error("Administrator mismatch");
  const manifest = {
    deploymentInstance: randomUUID(),
    chainId: (await ethers.provider.getNetwork()).chainId.toString(),
    registryAddress: address,
    abi: artifact.abi,
    deploymentTransactionHash: receipt.hash,
    deploymentBlockNumber: receipt.blockNumber.toString(),
    deploymentBlockHash: block.hash,
    runtimeCodeHash: ethers.keccak256(code)
  };
  // One public source of truth; the frontend copies this when its package is built.
  const target = path.resolve(__dirname, "../deployment.json");
  // Create the temporary file exclusively, then rename: avoid publishing partially written JSON.
  // A leftover .tmp makes the operation fail rather than silently overwriting another attempt.
  await fs.writeFile(`${target}.tmp`, `${JSON.stringify(manifest, null, 2)}\n`, { flag: "wx" });
  await fs.rename(`${target}.tmp`, target);
  console.log(JSON.stringify({ manifest: target, ...manifest, abi: undefined }, null, 2));
  return manifest;
};
