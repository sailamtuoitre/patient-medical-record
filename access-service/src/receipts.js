const { Contract, getAddress, isHexString, keccak256, toQuantity } = require("ethers");
const { ServiceError, requireThat } = require("./errors");

function createRegistry(provider, manifest) {
  const address = getAddress(manifest.registryAddress);
  const contract = new Contract(address, manifest.abi, provider);
  const matches = (left, right) => typeof left === "string" && left.toLowerCase() === right.toLowerCase();

  async function rpc(method, params) {
    try {
      return await provider.send(method, params);
    } catch {
      throw new ServiceError(503, "chain_unavailable");
    }
  }

  async function verifyDeployment() {
    const height = toQuantity(BigInt(manifest.deploymentBlockNumber));
    const [id, receipt, block, code] = await Promise.all([
      rpc("eth_chainId", []),
      rpc("eth_getTransactionReceipt", [manifest.deploymentTransactionHash]),
      rpc("eth_getBlockByNumber", [height, false]),
      rpc("eth_getCode", [address, "latest"]),
    ]);
    requireThat(BigInt(id) === BigInt(manifest.chainId) && receipt?.status === "0x1" &&
      matches(receipt.contractAddress, address) && matches(receipt.blockHash, manifest.deploymentBlockHash) &&
      matches(block?.hash, manifest.deploymentBlockHash) && code !== "0x" &&
      matches(keccak256(code), manifest.runtimeCodeHash), 503, "deployment_mismatch");
  }

  async function event(txHash, wallet, name, method) {
    requireThat(isHexString(txHash, 32), 400, "invalid_transaction_hash");
    await verifyDeployment();
    const [receipt, tx] = await Promise.all([
      rpc("eth_getTransactionReceipt", [txHash]),
      rpc("eth_getTransactionByHash", [txHash]),
    ]);
    requireThat(receipt?.status === "0x1" && matches(receipt.to, address) &&
      matches(receipt.from, wallet) && matches(tx?.to, address) && matches(tx?.from, wallet) &&
      matches(tx?.blockHash, receipt.blockHash) && tx.input?.startsWith(contract.interface.getFunction(method).selector),
    403, "invalid_receipt");
    const block = await rpc("eth_getBlockByNumber", [receipt.blockNumber, false]);
    requireThat(matches(block?.hash, receipt.blockHash) &&
      BigInt(receipt.blockNumber) >= BigInt(manifest.deploymentBlockNumber), 403, "invalid_receipt");
    const topic = contract.interface.getEvent(name).topicHash;
    const logs = receipt.logs.filter((log) => matches(log.address, address) && matches(log.topics[0], topic));
    requireThat(logs.length === 1, 403, "invalid_receipt");
    return { args: contract.interface.parseLog(logs[0]).args, blockHash: block.hash, time: Number(BigInt(block.timestamp)) * 1000 };
  }

  async function read(method, args) {
    const data = contract.interface.encodeFunctionData(method, args);
    const result = await rpc("eth_call", [{ to: address, data }, "latest"]);
    return contract.interface.decodeFunctionResult(method, result);
  }

  return {
    verifyDeployment,
    event,
    async record(id) { return (await read("getRecord", [id]))[0]; },
    async canAccess(id, wallet) { return (await read("canAccess", [id, wallet]))[0]; },
  };
}

module.exports = { createRegistry };
