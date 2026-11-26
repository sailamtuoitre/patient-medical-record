const { randomBytes, randomUUID } = require("node:crypto");
const { getAddress, keccak256, verifyMessage } = require("ethers");
const { openDatabase } = require("./database");
const { seal, unseal, digest, envelopeOverhead } = require("./crypto");
const { createRegistry } = require("./receipts");
const { ServiceError, requireThat } = require("./errors");

const limit = 10 * 1024 * 1024;
const ageLimit = 120_000;
const uploadLifetime = 24 * 60 * 60 * 1000;
const uintMax = (1n << 256n) - 1n;

function uintId(value) {
  requireThat(typeof value === "string" && /^[1-9][0-9]{0,77}$/.test(value) &&
    BigInt(value) <= uintMax, 400, "invalid_id");
  return value;
}

async function createWorkflow({ manifest, provider, ipfs, dbPath, masterKey, origin, now = Date.now }) {
  const instance = manifest.deploymentInstance;
  requireThat(typeof instance === "string" && /^[a-z0-9-]{1,80}$/i.test(instance) &&
    Buffer.isBuffer(masterKey) && masterKey.length === 32, 500, "invalid_configuration");
  const registry = createRegistry(provider, manifest);
  await registry.verifyDeployment();
  const identity = JSON.stringify([manifest.chainId, getAddress(manifest.registryAddress),
    manifest.deploymentTransactionHash, manifest.deploymentBlockNumber,
    manifest.deploymentBlockHash, manifest.runtimeCodeHash, origin]);
  const db = openDatabase(dbPath, instance, identity);
  const run = (sql, ...args) => db.prepare(sql).run(instance, ...args);
  const get = (sql, ...args) => db.prepare(sql).get(instance, ...args);
  const all = (sql, ...args) => db.prepare(sql).all(instance, ...args);
  const domain = new URL(origin);
  const aad = (kind, id) => `care-ledger:${kind}:${instance}:${id}`;

  async function challenge(value) {
    let wallet;
    try { wallet = getAddress(value); } catch { throw new ServiceError(400, "invalid_wallet"); }
    await registry.verifyDeployment();
    const id = randomBytes(16).toString("hex");
    const issued = now();
    const expires = issued + 5 * 60_000;
    const message = [
      `${domain.origin} wants you to sign in with your Ethereum account:`, wallet, "",
      "Sign in to Care Ledger for synthetic file operations.", "",
      `URI: ${origin}`, "Version: 1", `Chain ID: ${manifest.chainId}`, `Nonce: ${id}`,
      `Issued At: ${new Date(issued).toISOString()}`, `Expiration Time: ${new Date(expires).toISOString()}`,
      "Resources:", `- ${origin}/registry/${manifest.registryAddress}/deployments/${instance}`,
    ].join("\n");
    run("INSERT INTO challenges VALUES (?, ?, ?, ?, ?)", id, wallet, message, expires);
    return { id, message, deploymentInstance: instance };
  }

  async function verify({ id, message, signature }) {
    requireThat(typeof id === "string" && typeof message === "string" &&
      typeof signature === "string", 400, "invalid_challenge");
    await registry.verifyDeployment();
    const row = get("SELECT * FROM challenges WHERE instance = ? AND id = ?", id);
    requireThat(row && row.expires > now() && row.message === message, 401, "invalid_challenge");
    let signer;
    try { signer = verifyMessage(message, signature); } catch { /* Invalid signature. */ }
    requireThat(signer === row.wallet, 401, "invalid_signature");
    const token = randomBytes(32).toString("hex");
    const expires = now() + 15 * 60_000;
    db.exec("BEGIN IMMEDIATE");
    try {
      const consumed = run("DELETE FROM challenges WHERE instance = ? AND id = ? AND expires > ?", id, now());
      requireThat(consumed.changes === 1, 401, "invalid_challenge");
      run("INSERT INTO sessions VALUES (?, ?, ?, ?)", digest(token), row.wallet, expires);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    return { token, expires, wallet: row.wallet, deploymentInstance: instance };
  }

  function session(token) {
    requireThat(typeof token === "string" && /^[a-f0-9]{64}$/.test(token), 401, "session_required");
    const row = get("SELECT wallet FROM sessions WHERE instance = ? AND digest = ? AND expires > ?", digest(token), now());
    requireThat(row, 401, "session_expired");
    return row.wallet;
  }

  async function upload(token, bytes) {
    const wallet = session(token);
    requireThat(bytes.length > 0 && bytes.length <= limit, 400, "invalid_file_size");
    await registry.verifyDeployment();
    const key = randomBytes(32);
    const id = randomUUID();
    // The envelope is content-verifiable on chain. The separately wrapped key is scoped to this upload.
    const envelope = seal(bytes, key, "care-ledger:file:v1");
    const hash = keccak256(envelope);
    const wrappedKey = seal(key, masterKey, aad("key", id));
    key.fill(0);
    const cid = await ipfs.add(envelope, true);
    session(token);
    run(`INSERT INTO uploads (instance, id, wallet, hash, cid, wrapped_key, expires, state)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'pinning')`, id, wallet, hash, cid, wrappedKey, now() + uploadLifetime);
    try {
      requireThat(await ipfs.add(envelope, false) === cid, 502, "ipfs_cid_mismatch");
      requireThat(run("UPDATE uploads SET state = 'pending' WHERE instance = ? AND id = ? AND state = 'pinning'",
        id).changes === 1, 409, "upload_unavailable");
    } catch (error) {
      run("UPDATE uploads SET state = 'cleanup' WHERE instance = ? AND id = ? AND state = 'pinning'", id);
      throw error;
    }
    return { uploadId: id, ciphertextHash: hash, cid };
  }

  async function uploads(token) {
    const wallet = session(token);
    await registry.verifyDeployment();
    return all(`SELECT id AS uploadId, hash AS ciphertextHash, cid, record_id AS recordId, state FROM uploads
      WHERE instance = ? AND wallet = ? AND (state = 'bound' OR (state = 'pending' AND expires > ?))`, wallet, now());
  }

  async function finalize(token, id, { recordId, transactionHash }) {
    const wallet = session(token);
    uintId(recordId);
    const row = get("SELECT * FROM uploads WHERE instance = ? AND id = ? AND wallet = ?", id, wallet);
    requireThat(row && (row.state === "bound" || (row.state === "pending" && row.expires > now())),
      404, "upload_unavailable");
    const receipt = await registry.event(transactionHash, wallet, "RecordAdded", "addRecord");
    const { args, blockHash } = receipt;
    requireThat(String(args.recordId) === recordId && args.owner === wallet &&
      args.ciphertextHash === row.hash && args.cid === row.cid, 403, "registration_mismatch");
    session(token);
    const result = db.prepare(`UPDATE uploads SET state = 'bound', record_id = ?, tx = ?, block_hash = ?
      WHERE instance = ? AND id = ?
      AND state = 'pending' AND expires > ? AND NOT EXISTS
        (SELECT 1 FROM uploads AS bound WHERE bound.instance = uploads.instance AND bound.record_id = ?)`)
      .run(recordId, transactionHash.toLowerCase(), blockHash, instance, id, now(), recordId);
    if (result.changes === 0) {
      const bound = get("SELECT * FROM uploads WHERE instance = ? AND id = ?", id);
      requireThat(bound?.record_id === recordId && bound.tx === transactionHash.toLowerCase() &&
        bound.block_hash === blockHash, 409, "binding_conflict");
    }
    return { recordId, state: "bound" };
  }

  async function accessEvent(wallet, recordId, requestId, tx) {
    const receipt = await registry.event(tx, wallet, "AccessRequested", "requestAccess");
    const { args } = receipt;
    requireThat(String(args.recordId) === recordId && String(args.requestId) === requestId &&
      args.requester === wallet && args.allowed, 403, "request_not_allowed");
    const age = now() - receipt.time;
    requireThat(age >= 0 && age <= ageLimit, 403, "request_expired");
    return receipt;
  }

  function finish(requestId, outcome) {
    db.prepare("UPDATE attempts SET outcome = ?, finished_at = ? WHERE instance = ? AND request_id = ? AND outcome = 'reserved'")
      .run(outcome, now(), instance, requestId);
  }

  async function deliver(token, recordId, { requestId, transactionHash }) {
    const wallet = session(token);
    uintId(recordId);
    uintId(requestId);
    const receipt = await accessEvent(wallet, recordId, requestId, transactionHash);
    const row = get("SELECT * FROM uploads WHERE instance = ? AND record_id = ? AND state = 'bound'", recordId);
    requireThat(row, 404, "record_not_bound");
    const metadata = await registry.record(recordId);
    requireThat(metadata.owner === row.wallet && metadata.ciphertextHash === row.hash &&
      metadata.cid === row.cid, 409, "binding_mismatch");
    requireThat(run(`INSERT INTO attempts VALUES (?, ?, ?, ?, ?, ?, ?, 'reserved', NULL)
      ON CONFLICT(instance, request_id) DO NOTHING`,
    requestId, wallet, recordId, transactionHash.toLowerCase(), receipt.blockHash, now()).changes === 1, 409, "request_consumed");
    let bytes;
    try {
      const envelope = await ipfs.cat(row.cid, limit + envelopeOverhead);
      requireThat(keccak256(envelope) === row.hash, 502, "ciphertext_integrity_failed");
      let key;
      try {
        key = unseal(row.wrapped_key, masterKey, aad("key", row.id));
        bytes = unseal(envelope, key, "care-ledger:file:v1");
      } catch {
        throw new ServiceError(502, "decryption_failed");
      } finally {
        key?.fill(0);
      }
      const final = await accessEvent(wallet, recordId, requestId, transactionHash);
      requireThat(final.blockHash === receipt.blockHash, 403, "invalid_receipt");
      requireThat(await registry.canAccess(recordId, wallet), 403, "permission_changed");
      requireThat(now() - final.time <= ageLimit, 403, "request_expired");
      session(token);
      return { bytes, finish: (outcome) => finish(requestId, outcome) };
    } catch (error) {
      bytes?.fill(0);
      finish(requestId, error instanceof ServiceError ? error.code : "internal_error");
      throw error;
    }
  }

  async function cleanup() {
    const time = now();
    run("DELETE FROM challenges WHERE instance = ? AND expires <= ?", time);
    run("DELETE FROM sessions WHERE instance = ? AND expires <= ?", time);
    // Claim expired uploads in SQLite before unpinning. Finalization can only bind pending rows.
    const expired = all(`UPDATE uploads SET state = 'cleanup' WHERE instance = ?
      AND (state = 'cleanup' OR (state IN ('pinning', 'pending') AND expires <= ?)) RETURNING id, cid`, time);
    for (const row of expired) {
      await ipfs.unpin(row.cid);
      run("DELETE FROM uploads WHERE instance = ? AND id = ? AND state = 'cleanup'", row.id);
    }
  }

  return { challenge, verify, session, upload, uploads, finalize, deliver, cleanup, close: () => db.close() };
}

module.exports = { createWorkflow, limit };
