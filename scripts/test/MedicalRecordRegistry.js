const assert = require("node:assert/strict");
const { ethers } = require("hardhat");

describe("MedicalRecordRegistry", function () {
  let registry, admin, patient, other, doctor, hospital, outsider;
  const hash = ethers.keccak256(ethers.toUtf8Bytes("synthetic encrypted envelope"));
  beforeEach(async function () {
    [admin, patient, other, doctor, hospital, outsider] = await ethers.getSigners();
    // Some local Ganache installations expose only five unlocked accounts.
    if (!outsider) {
      outsider = ethers.Wallet.createRandom().connect(ethers.provider);
      await (await admin.sendTransaction({ to: outsider.address, value: ethers.parseEther("1") })).wait();
    }
    registry = await ethers.deployContract("MedicalRecordRegistry");
    await registry.waitForDeployment();
  });
  async function mined(promise) { return (await promise).wait(); }
  function revertData(failure) {
    // In-process Hardhat returns bytes directly; its HTTP RPC wraps the bytes.
    const data = typeof failure.data === "string" ? failure.data : failure.data?.data;
    assert.equal(typeof data, "string", "Expected revert bytes from the provider");
    return data;
  }
  async function error(promise, name, args = []) {
    await assert.rejects(promise, (failure) => {
      const decoded = registry.interface.parseError(revertData(failure));
      assert.equal(decoded.name, name);
      assert.deepEqual(Array.from(decoded.args), args);
      return true;
    });
  }
  async function add(signer = patient, cid = "synthetic-cid") {
    return mined(registry.connect(signer).addRecord(hash, cid));
  }
  async function request(signer, id, reason, allowed) {
    const expectedId = await registry.nextRequestId();
    const receipt = await mined(registry.connect(signer).requestAccess(id));
    assert.equal(receipt.status, 1);
    const events = receipt.logs.map((log) => registry.interface.parseLog(log));
    assert.equal(events.length, 1);
    assert.equal(events[0].name, "AccessRequested");
    assert.deepEqual(Array.from(events[0].args), [expectedId, BigInt(id), signer.address, allowed, BigInt(reason)]);
    assert.equal(await registry.nextRequestId(), expectedId + 1n);
  }
  it("initializes immutable administration and emits its identity", async function () {
    assert.equal(await registry.administrator(), admin.address);
    const receipt = await registry.deploymentTransaction().wait();
    assert.equal(registry.interface.parseLog(receipt.logs[0]).args.administrator, admin.address);
    assert.equal(await registry.nextRecordId(), 1n);
    assert.equal(await registry.nextRequestId(), 1n);
  });
  it("validates provider administration with exact errors", async function () {
    await error(registry.connect(other).registerProvider.staticCall(doctor.address, 1), "NotAdministrator", [other.address]);
    await error(registry.registerProvider.staticCall(ethers.ZeroAddress, 1), "ZeroAddress");
    await error(registry.registerProvider.staticCall(doctor.address, 0), "InvalidProviderKind", [0n]);
    await error(registry.setProviderActive.staticCall(doctor.address, false), "UnknownProvider", [doctor.address]);
    await mined(registry.registerProvider(doctor.address, 1));
    assert.deepEqual(Array.from(await registry.getProvider(doctor.address)), [1n, true]);
    await error(registry.registerProvider.staticCall(doctor.address, 2), "ProviderAlreadyRegistered", [doctor.address]);
    await error(registry.setProviderActive.staticCall(doctor.address, true), "UnchangedProviderStatus", [doctor.address, true]);
    await error(registry.connect(other).setProviderActive.staticCall(doctor.address, false), "NotAdministrator", [other.address]);
    await mined(registry.setProviderActive(doctor.address, false));
    assert.deepEqual(Array.from(await registry.getProvider(doctor.address)), [1n, false]);
  });
  it("rejects out-of-range enum calldata through the Solidity decoder", async function () {
    const data = registry.interface.encodeFunctionData("registerProvider", [doctor.address, 3]);
    await assert.rejects(admin.call({ to: registry.target, data }), (failure) => {
      assert.equal(revertData(failure), "0x");
      return true;
    });
  });
  it("enforces hash and CID byte boundaries and preserves record metadata", async function () {
    await error(registry.addRecord.staticCall(ethers.ZeroHash, "cid"), "InvalidHash");
    for (const cid of ["", "x".repeat(129), "é".repeat(65)]) {
      await error(registry.addRecord.staticCall(hash, cid), "InvalidCIDLength", [BigInt(Buffer.byteLength(cid))]);
    }
    await add(patient, "x");
    await add(other, "é".repeat(64));
    assert.deepEqual(Array.from(await registry.getRecord(1)), [patient.address, hash, "x"]);
    assert.equal((await registry.getRecord(2)).owner, other.address);
    assert.equal(await registry.nextRecordId(), 3n);
    await error(registry.getRecord(0), "UnknownRecord", [0n]);
    await error(registry.hasExplicitGrant(99, doctor.address), "UnknownRecord", [99n]);
  });
  for (const kind of [1, 2]) {
    it(`audits full consent lifecycle for provider kind ${kind}`, async function () {
      const provider = kind === 1 ? doctor : hospital;
      await add();
      await request(provider, 1, 2, false);
      await mined(registry.registerProvider(provider.address, kind));
      await request(provider, 1, 4, false);
      await mined(registry.connect(patient).grantAccess(1, provider.address));
      await request(provider, 1, 5, true);
      await mined(registry.setProviderActive(provider.address, false));
      assert.equal(await registry.hasExplicitGrant(1, provider.address), true);
      await request(provider, 1, 3, false);
      await mined(registry.setProviderActive(provider.address, true));
      await request(provider, 1, 5, true);
      await mined(registry.setProviderActive(provider.address, false));
      await mined(registry.connect(patient).revokeAccess(1, provider.address));
      await mined(registry.setProviderActive(provider.address, true));
      await request(provider, 1, 4, false);
    });
  }
  it("isolates records and restricts mutations to owners", async function () {
    await add();
    await add(other);
    await mined(registry.registerProvider(doctor.address, 1));
    await error(registry.connect(other).grantAccess.staticCall(1, doctor.address), "NotRecordOwner", [1n, other.address]);
    await error(registry.connect(other).revokeAccess.staticCall(1, doctor.address), "NotRecordOwner", [1n, other.address]);
    await error(registry.connect(patient).grantAccess.staticCall(99, doctor.address), "UnknownRecord", [99n]);
    await error(registry.connect(patient).revokeAccess.staticCall(99, doctor.address), "UnknownRecord", [99n]);
    await error(registry.connect(patient).grantAccess.staticCall(1, outsider.address), "UnknownProvider", [outsider.address]);
    await error(registry.connect(patient).revokeAccess.staticCall(1, doctor.address), "GrantDoesNotExist", [1n, doctor.address]);
    await mined(registry.connect(patient).grantAccess(1, doctor.address));
    await error(registry.connect(patient).grantAccess.staticCall(1, doctor.address), "GrantAlreadyExists", [1n, doctor.address]);
    assert.equal(await registry.canAccess(2, doctor.address), false);
    await mined(registry.setProviderActive(doctor.address, false));
    await error(registry.connect(other).grantAccess.staticCall(2, doctor.address), "InactiveProvider", [doctor.address]);
  });
  it("prioritizes ownership, denies missing IDs and gives administrators no bypass", async function () {
    await add();
    await mined(registry.registerProvider(patient.address, 1));
    await mined(registry.setProviderActive(patient.address, false));
    await request(patient, 1, 1, true);
    await request(admin, 1, 2, false);
    await request(outsider, 0, 0, false);
    assert.equal(await registry.canAccess(0, ethers.ZeroAddress), false);
    assert.equal(await registry.canAccess(1, patient.address), true);
  });
});
