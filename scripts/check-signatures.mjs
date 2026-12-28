// Verifies every update file against the public key in tauri.conf.json, the same way
// installed apps do. A mismatch would build fine, but no installed app could update.
// Usage: node scripts/check-signatures.mjs [file.sig ...]
import { createHash, createPublicKey, verify } from "node:crypto";
import { globSync, readFileSync } from "node:fs";

/** The second line of a minisign file: 2 bytes of algorithm, an 8-byte key id, then data. */
function decode(encoded) {
  const text = Buffer.from(encoded.trim(), "base64").toString("utf8");
  const bytes = Buffer.from(text.split("\n")[1], "base64");
  return { algorithm: bytes.toString("latin1", 0, 2), id: bytes.toString("hex", 2, 10), data: bytes.subarray(10) };
}

const config = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
const trusted = decode(config.plugins.updater.pubkey);
const ED25519_HEADER = Buffer.from("302a300506032b6570032100", "hex");
const publicKey = createPublicKey({
  key: Buffer.concat([ED25519_HEADER, trusted.data]), format: "der", type: "spki",
});

const named = process.argv.slice(2);
const files = named.length ? named : globSync("src-tauri/target/**/release/bundle/**/*.sig");
if (!files.length) {
  console.error("::error::No signatures were made. Check the TAURI_SIGNING_PRIVATE_KEY secret.");
  process.exit(1);
}
for (const file of files) {
  const signature = decode(readFileSync(file, "utf8"));
  if (signature.id !== trusted.id) {
    console.error(`::error::${file} was signed with a different key than the one in tauri.conf.json.`);
    process.exit(1);
  }
  const content = readFileSync(file.replace(/\.sig$/, ""));
  // "ED" signs a hash of the file, the older "Ed" signs the file itself.
  const message = signature.algorithm === "ED" ? createHash("blake2b512").update(content).digest() : content;
  if (!verify(null, message, publicKey, signature.data)) {
    console.error(`::error::The signature of ${file} is not valid for the public key in tauri.conf.json.`);
    process.exit(1);
  }
  console.log(`Verified: ${file}`);
}
