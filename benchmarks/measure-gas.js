const assert = require("node:assert/strict");
const fs = require("node:fs");
const { dirname } = require("node:path");

async function main() {
  const [networkName = "hardhat", outputPath] = process.argv.slice(2);
  process.env.HARDHAT_NETWORK = networkName;
  const hre = require("hardhat");
  const tasks = require("hardhat/builtin-tasks/task-names");
  await hre.run("compile");
  const { ethers, artifacts, network } = hre;
  const client = await network.provider.send("web3_clientVersion", []);
  const name = "MedicalRecordRegistry";
  const sourceName = `contracts/${name}.sol`;
  const build = await artifacts.getBuildInfo(`${sourceName}:${name}`);
  const input = structuredClone(build.input);
  const source = input.sources[sourceName].content;
  const anchor = "emit AccessRequested(nextRequestId++, recordId, msg.sender, allowed, reason);";
  assert.equal(source.split(anchor).length, 2, "Update the benchmark anchor if requestAccess changes.");
  input.sources[sourceName].content = source.replace(anchor,
    `uint256 requestId = nextRequestId++;
        emit AccessRequested(requestId, recordId, msg.sender, allowed, reason);
        requestHistory[requestId] = StoredDecision(recordId, msg.sender, allowed, reason);`)
    .replace(/}\s*$/, `    struct StoredDecision {
        uint256 recordId;
        address requester;
        bool allowed;
        AccessReason reason;
    }
    mapping(uint256 => StoredDecision) public requestHistory;
}`);
  const compiler = await hre.run(tasks.TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD,
    { solcVersion: build.solcVersion, quiet: true });
  const output = await hre.run(compiler.isSolcJs ? tasks.TASK_COMPILE_SOLIDITY_RUN_SOLCJS : tasks.TASK_COMPILE_SOLIDITY_RUN_SOLC,
    compiler.isSolcJs ? { input, solcJsPath: compiler.compilerPath } :
      { input, solcPath: compiler.compilerPath, solcVersion: build.solcVersion });
  const baseline = output.contracts?.[sourceName]?.[name];
  assert.ok(baseline, output.errors?.map((error) => error.formattedMessage).join("\n"));
  const [admin, patient, doctor] = await ethers.getSigners();
  const baselineFactory = new ethers.ContractFactory(baseline.abi, `0x${baseline.evm.bytecode.object}`, admin);
  const finalFactory = await ethers.getContractFactory(name, admin);
  const cid = "bafybeib32tuqzs2wrc52rdtfsza7t3wzff32mkixtb4o3f2tsrbl3vldia";
  const hash = ethers.keccak256(ethers.toUtf8Bytes("Synthetic benchmark bytes"));

  async function measure(factory, withHistory) {
    const measurements = {};
    async function save(label, tx) {
      const receipt = await tx.wait();
      assert.equal(receipt.status, 1);
      measurements[label] = { tx: receipt.hash, gasUsed: String(receipt.gasUsed),
        gasPriceWei: String(receipt.gasPrice), costWei: String(receipt.gasUsed * receipt.gasPrice) };
      return receipt;
    }
    const contract = await factory.deploy();
    await save("deploy", contract.deploymentTransaction());
    const owner = contract.connect(patient);
    const requester = contract.connect(doctor);
    await save("registerProvider", await contract.registerProvider(doctor.address, 1));
    await save("addRecordFirst", await owner.addRecord(hash, cid));
    await save("addRecordRepeat", await owner.addRecord(hash, cid));
    for (const [label, allowed] of [["DeniedFirst", false], ["AllowedFirst", true], ["AllowedRepeat", true], ["DeniedAfterRevoke", false]]) {
      if (label === "AllowedFirst") await save("grantAccess", await owner.grantAccess(1, doctor.address));
      if (label === "DeniedAfterRevoke") await save("revokeAccess", await owner.revokeAccess(1, doctor.address));
      const receipt = await save(`request${label}`, await requester.requestAccess(1));
      const event = contract.interface.parseLog(receipt.logs[0]);
      assert.equal(event.name, "AccessRequested");
      assert.equal(event.args.allowed, allowed);
      assert.equal(event.args.requester, doctor.address);
      assert.equal(event.args.recordId, 1n);
      if (withHistory) {
        assert.deepEqual(Array.from(await contract.requestHistory(event.args.requestId)),
          [1n, doctor.address, allowed, event.args.reason]);
      }
    }
    await save("disableProvider", await contract.setProviderActive(doctor.address, false));
    await save("enableProvider", await contract.setProviderActive(doctor.address, true));
    return measurements;
  }

  const eventAndStorage = await measure(baselineFactory, true);
  const eventOnly = await measure(finalFactory, false);
  const comparison = Object.fromEntries(Object.keys(eventOnly).map((label) => {
    const baselineGas = Number(eventAndStorage[label].gasUsed);
    const finalGas = Number(eventOnly[label].gasUsed);
    return [label, { baselineGas, finalGas, savingsPercent: Number(((baselineGas - finalGas) * 100 / baselineGas).toFixed(2)) }];
  }));
  const result = { measuredAt: new Date().toISOString(), network: network.name,
    chainId: String((await ethers.provider.getNetwork()).chainId),
    client,
    compiler: build.solcLongVersion, optimizer: build.input.settings.optimizer,
    evmVersion: build.input.settings.evmVersion, cidBytes: Buffer.byteLength(cid),
    eventAndStorage, eventOnly, comparison };
  if (outputPath) {
    fs.mkdirSync(dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, JSON.stringify(result, null, 2) + "\n");
  }
  console.table(comparison);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
