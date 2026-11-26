const { requireThat, ServiceError } = require("./errors");

// Bound both incoming file bodies and remote responses before concatenating them.
async function readBytes(stream, limit, code = "body_too_large") {
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    requireThat(size <= limit, 413, code);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

function createIpfs(origin) {
  async function request(command, query = {}, body) {
    const url = new URL(`/api/v0/${command}`, origin);
    url.search = new URLSearchParams(query);
    return fetch(url, { method: "POST", body, redirect: "error", signal: AbortSignal.timeout(15_000) });
  }

  async function safely(operation) {
    try {
      return await operation();
    } catch {
      throw new ServiceError(502, "ipfs_unavailable");
    }
  }

  return {
    add(bytes, onlyHash) {
      return safely(async () => {
        const form = new FormData();
        form.set("file", new Blob([bytes]), "record.enc");
        const response = await request("add", { "cid-version": "1", "only-hash": String(onlyHash), pin: String(!onlyHash) }, form);
        if (!response.ok) throw new Error("IPFS add failed");
        const { Hash } = JSON.parse(await readBytes(response.body, 4096));
        // Kubo returns a default base32 CIDv1 for a UnixFS or raw block using SHA-256.
        if (!/^baf(?:ybei|krei)[a-z2-7]{52}$/.test(Hash)) throw new Error("Unexpected Kubo CID.");
        return Hash;
      });
    },
    cat(cid, limit) {
      return safely(async () => {
        const response = await request("cat", { arg: cid, length: String(limit + 1) });
        if (!response.ok) throw new Error("IPFS cat failed");
        return readBytes(response.body, limit);
      });
    },
    unpin(cid) {
      return safely(async () => {
        const response = await request("pin/rm", { arg: cid });
        const result = await readBytes(response.body, 4096);
        if (!response.ok && !/not pinned/i.test(JSON.parse(result).Message ?? "")) throw new Error("IPFS unpin failed");
      });
    },
  };
}

module.exports = { createIpfs, readBytes };
