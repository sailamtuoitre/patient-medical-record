const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { ethers, network } = require("hardhat");
const { createWorkflow } = require("../../access-service/src/workflow");
const { createHttpServer } = require("../../access-service/src/server");
const { createIpfs } = require("../../access-service/src/ipfs");

const origin = "http://127.0.0.1:5173";
const fixture = fs.readFileSync(path.join(__dirname, "../../fixtures/synthetic/record.txt"));

function memoryIpfs() {
  const objects = new Map();
  return {
    async add(bytes, onlyHash) {
      const cid = ethers.keccak256(bytes);
      if (!onlyHash) objects.set(cid, Buffer.from(bytes));
      return cid;
    },
    async cat(cid) {
      assert.ok(objects.has(cid));
      return Buffer.from(objects.get(cid));
    },
    async unpin(cid) { objects.delete(cid); },
  };
}

describe("Medical file workflow over HTTP", function () {
  this.timeout(60_000);
  let directory, services, config, service, registry, manifest, clientIpfs, clock, admin, patient, doctor, hospital;
  let readHook, latestRequestTime;

  async function start() {
    const workflow = await createWorkflow(config);
    const server = createHttpServer(workflow, origin);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const instance = { server, workflow, base: `http://127.0.0.1:${server.address().port}` };
    services.push(instance);
    return instance;
  }

  async function shut(instance) {
    await new Promise((resolve) => instance.server.close(resolve));
    instance.workflow.close();
    services.splice(services.indexOf(instance), 1);
  }

  async function call(route, props = {}) {
    const { data, token, from = origin, endpoint = service } = props;
    const headers = { Origin: from };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (data && !(data instanceof FormData)) headers["Content-Type"] = "application/json";
    return fetch(endpoint.base + route, {
      method: data === undefined ? "GET" : "POST",
      headers,
      body: data === undefined || data instanceof FormData ? data : JSON.stringify(data),
    });
  }

  async function accept(response, status = 200) {
    const data = await response.json();
    assert.equal(response.status, status, JSON.stringify(data));
    return data;
  }

  async function deny(response, status, code) {
    assert.deepEqual(await accept(response, status), { error: code });
  }

  async function challenge(wallet) {
    return accept(await call("/auth/challenge", { data: { wallet: wallet.address } }));
  }

  async function signed(wallet, issued) {
    return { id: issued.id, message: issued.message, signature: await wallet.signMessage(issued.message) };
  }

  async function login(wallet) {
    const data = await signed(wallet, await challenge(wallet));
    return (await accept(await call("/auth/verify", { data }))).token;
  }

  async function upload(token, bytes = fixture) {
    const body = new FormData();
    body.set("file", new Blob([bytes]), "synthetic.txt");
    return accept(await call("/uploads", { token, data: body }), 201);
  }

  async function register(row, signer = patient.signer) {
    const receipt = await (await registry.connect(signer).addRecord(row.ciphertextHash, row.cid)).wait();
    const event = registry.interface.parseLog(receipt.logs[0]);
    return { transactionHash: receipt.hash, recordId: String(event.args.recordId) };
  }

  function finalize(token, row, data) {
    return call(`/uploads/${row.uploadId}/finalize`, { token, data });
  }

  async function request(wallet, id, allowed) {
    const receipt = await (await registry.connect(wallet.signer).requestAccess(id)).wait();
    const event = registry.interface.parseLog(receipt.logs[0]);
    assert.equal(event.args.allowed, allowed);
    latestRequestTime = (await ethers.provider.getBlock(receipt.blockNumber)).timestamp * 1000;
    return { transactionHash: receipt.hash, requestId: String(event.args.requestId) };
  }

  function deliver(token, id, data, endpoint) {
    return call(`/records/${id}/deliver`, { token, data, endpoint });
  }

  async function setupFile() {
    const token = await login(patient);
    const row = await upload(token);
    const data = await register(row);
    await accept(await finalize(token, row, data));
    return { token, row, data, id: data.recordId };
  }

  before(async function () {
    [admin] = await ethers.getSigners();
    [patient, doctor, hospital] = Array.from({ length: 3 }, () => {
      const wallet = ethers.Wallet.createRandom();
      return { address: wallet.address, signMessage: (message) => wallet.signMessage(message),
        signer: new ethers.NonceManager(wallet.connect(ethers.provider)) };
    });
    for (const account of [patient, doctor, hospital]) {
      await (await admin.sendTransaction({ to: account.address, value: ethers.parseEther("1") })).wait();
    }
  });

  beforeEach(async function () {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), "care-ledger-test-"));
    services = [];
    // Hardhat's fast automining can advance one second per block ahead of wall time.
    latestRequestTime = 0;
    clock = () => Math.max(Date.now(), latestRequestTime);
    readHook = undefined;
    const factory = await ethers.getContractFactory("MedicalRecordRegistry");
    registry = await factory.deploy();
    const receipt = await registry.deploymentTransaction().wait();
    const address = await registry.getAddress();
    manifest = { deploymentInstance: randomUUID(), chainId: String((await ethers.provider.getNetwork()).chainId),
      registryAddress: address, abi: registry.interface.fragments.map((entry) => JSON.parse(entry.format("json"))),
      deploymentTransactionHash: receipt.hash, deploymentBlockNumber: String(receipt.blockNumber),
      deploymentBlockHash: receipt.blockHash, runtimeCodeHash: ethers.keccak256(await ethers.provider.getCode(address)) };
    clientIpfs = process.env.MEDICAL_TEST_IPFS_URL ? createIpfs(process.env.MEDICAL_TEST_IPFS_URL) : memoryIpfs();
    config = {
      manifest, origin, provider: network.provider, dbPath: path.join(directory, "test.sqlite"),
      masterKey: Buffer.alloc(32, 7), now: () => clock(),
      ipfs: { ...clientIpfs, async cat(cid, limit) {
        const bytes = await clientIpfs.cat(cid, limit);
        return readHook ? readHook(bytes) : bytes;
      } },
    };
    service = await start();
  });

  afterEach(async function () {
    for (const instance of [...(services ?? [])]) await shut(instance);
    if (!directory) return;
    for (const file of fs.readdirSync(directory)) fs.unlinkSync(path.join(directory, file));
    fs.rmdirSync(directory);
  });

  it("rejects wrong origins, forged challenges, replays and expired sessions", async function () {
    await deny(await call("/auth/challenge", { from: "http://localhost:5173", data: { wallet: patient.address } }), 403, "origin_denied");
    const issued = await challenge(patient);
    await deny(await call("/auth/verify", { data: await signed(doctor, issued) }), 401, "invalid_signature");
    const data = await signed(patient, issued);
    await deny(await call("/auth/verify", { data: { ...data, message: data.message + " " } }), 401, "invalid_challenge");
    const second = await start();
    const results = await Promise.all([
      call("/auth/verify", { data }), call("/auth/verify", { data, endpoint: second }),
    ]);
    assert.deepEqual(results.map((entry) => entry.status).sort(), [200, 401]);
    const session = await results.find((entry) => entry.ok).json();
    const expiring = await signed(doctor, await challenge(doctor));
    clock = () => session.expires + 1;
    await deny(await call("/uploads", { token: session.token }), 401, "session_expired");
    await deny(await call("/auth/verify", { data: expiring }), 401, "invalid_challenge");
  });

  it("requires the uploader's registration before a pending upload can be delivered, then binds idempotently", async function () {
    const owner = await login(patient);
    const outsider = await login(doctor);
    const row = await upload(owner);
    const encrypted = await clientIpfs.cat(row.cid, 4096);
    assert.equal(ethers.keccak256(encrypted), row.ciphertextHash);
    assert.equal(Buffer.from(encrypted).includes(fixture), false);
    const fakeRegistration = await register(row, doctor.signer);
    await deny(await finalize(outsider, row, fakeRegistration), 404, "upload_unavailable");
    await deny(await finalize(owner, row, fakeRegistration), 403, "invalid_receipt");
    const realRegistration = await register(row);
    const id = realRegistration.recordId;
    await deny(await deliver(owner, id, await request(patient, id, true)), 404, "record_not_bound");
    assert.deepEqual(await accept(await finalize(owner, row, realRegistration)), { recordId: id, state: "bound" });
    await accept(await finalize(owner, row, realRegistration));
    const duplicate = await register(row);
    await deny(await finalize(owner, row, duplicate), 409, "binding_conflict");
    assert.equal((await accept(await call("/uploads", { token: owner })))[0].state, "bound");
  });

  for (const [kind, role] of [[1, "doctor"], [2, "hospital"]]) {
    it(`delivers byte-identical data to an authorized ${role} and denies after revocation`, async function () {
      const wallet = kind === 1 ? doctor : hospital;
      const { token, id } = await setupFile();
      const owner = await deliver(token, id, await request(patient, id, true));
      assert.equal(owner.status, 200);
      assert.deepEqual(Buffer.from(await owner.arrayBuffer()), fixture);
      await (await registry.registerProvider(wallet.address, kind)).wait();
      const recipient = await login(wallet);
      await deny(await deliver(recipient, id, await request(wallet, id, false)), 403, "request_not_allowed");
      await (await registry.connect(patient.signer).grantAccess(id, wallet.address)).wait();
      const receipt = await request(wallet, id, true);
      await deny(await deliver(token, id, receipt), 403, "invalid_receipt");
      await deny(await deliver(recipient, String(Number(id) + 1), receipt), 403, "request_not_allowed");
      const result = await deliver(recipient, id, receipt);
      assert.equal(result.status, 200);
      assert.equal(result.headers.get("content-disposition"), `attachment; filename="record-${id}.bin"`);
      assert.equal(result.headers.get("cache-control"), "no-store");
      assert.deepEqual(Buffer.from(await result.arrayBuffer()), fixture);
      await (await registry.connect(patient.signer).revokeAccess(id, wallet.address)).wait();
      await deny(await deliver(recipient, id, await request(wallet, id, false)), 403, "request_not_allowed");
    });
  }

  it("reserves a request across concurrent database connections and keeps it spent after restart", async function () {
    const { token, id } = await setupFile();
    const second = await start();
    const receipt = await request(patient, id, true);
    const results = await Promise.all([deliver(token, id, receipt), deliver(token, id, receipt, second)]);
    assert.deepEqual(results.map((response) => response.status).sort(), [200, 409]);
    assert.deepEqual(Buffer.from(await results.find((response) => response.ok).arrayBuffer()), fixture);
    await deny(results.find((response) => !response.ok), 409, "request_consumed");
    await shut(second);
    await shut(service);
    service = await start();
    await deny(await deliver(token, id, receipt), 409, "request_consumed");
    const response = await deliver(token, id, await request(patient, id, true));
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), fixture);
  });

  it("returns no file after a provider is disabled during retrieval, and consumes that request", async function () {
    const { id } = await setupFile();
    await (await registry.registerProvider(doctor.address, 1)).wait();
    await (await registry.connect(patient.signer).grantAccess(id, doctor.address)).wait();
    const token = await login(doctor);
    const receipt = await request(doctor, id, true);
    readHook = async (bytes) => {
      await (await registry.setProviderActive(doctor.address, false)).wait();
      return bytes;
    };
    await deny(await deliver(token, id, receipt), 403, "permission_changed");
    await deny(await deliver(token, id, receipt), 409, "request_consumed");
  });

  it("rejects modified ciphertext and stale receipts", async function () {
    const { token, id } = await setupFile();
    const receipt = await request(patient, id, true);
    readHook = (bytes) => { bytes[0] ^= 1; return bytes; };
    await deny(await deliver(token, id, receipt), 502, "ciphertext_integrity_failed");
    await deny(await deliver(token, id, receipt), 409, "request_consumed");
    const stale = await request(patient, id, true);
    const later = clock() + 121_000;
    clock = () => later;
    await deny(await deliver(token, id, stale), 403, "request_expired");
  });

  it("rejects oversized files, removes expired pending uploads, and retains finalized data", async function () {
    const { token, row: bound } = await setupFile();
    const pending = await upload(token, Buffer.from("Pending synthetic data"));
    const body = new FormData();
    body.set("file", new Blob([Buffer.alloc(10 * 1024 * 1024 + 9000)]), "oversized.bin");
    await deny(await call("/uploads", { token, data: body }), 413, "body_too_large");
    const later = Date.now() + 25 * 60 * 60 * 1000;
    clock = () => later;
    await service.workflow.cleanup();
    const renewed = await login(patient);
    assert.deepEqual((await accept(await call("/uploads", { token: renewed }))).map((row) => row.cid), [bound.cid]);
    await deny(await finalize(renewed, pending, { recordId: "1" }), 404, "upload_unavailable");
  });

  it("rejects a stale canonical deployment and isolates a replacement instance", async function () {
    const { token } = await setupFile();
    await assert.rejects(createWorkflow({ ...config, manifest: { ...manifest, deploymentBlockHash: ethers.ZeroHash } }),
      /deployment_mismatch/);
    const replacement = await createWorkflow({ ...config, manifest: { ...manifest, deploymentInstance: randomUUID() } });
    try {
      assert.throws(() => replacement.session(token), /session_expired/);
    } finally {
      replacement.close();
    }
  });
});
