const { createCipheriv, createDecipheriv, createHash, randomBytes } = require("node:crypto");

const envelopeOverhead = 29;

function seal(bytes, key, aad) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad));
  const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return Buffer.concat([Buffer.from([1]), iv, cipher.getAuthTag(), ciphertext]);
}

function unseal(input, key, aad) {
  const bytes = Buffer.from(input);
  if (bytes.length <= envelopeOverhead || bytes[0] !== 1) throw new Error("Invalid envelope.");
  const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(1, 13));
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(bytes.subarray(13, envelopeOverhead));
  return Buffer.concat([decipher.update(bytes.subarray(envelopeOverhead)), decipher.final()]);
}

const digest = (token) => createHash("sha256").update(token).digest("hex");
module.exports = { seal, unseal, digest, envelopeOverhead };
