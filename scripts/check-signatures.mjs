// Confirms that every update file was signed with the key whose public half is in
// tauri.conf.json. A mismatch would build fine, but no installed app could update.
import { globSync, readFileSync } from "node:fs";

const config = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
/** Both minisign keys and signatures hold the key's 8-byte id after 2 bytes of header. */
const keyId = (encoded) => {
  const text = Buffer.from(encoded.trim(), "base64").toString("utf8");
  return Buffer.from(text.split("\n")[1], "base64").subarray(2, 10).toString("hex");
};

const expected = keyId(config.plugins.updater.pubkey);
// Checks the files named on the command line, or every update file that was built.
const named = process.argv.slice(2);
const files = named.length ? named : globSync("src-tauri/target/**/release/bundle/**/*.sig");
if (!files.length) {
  console.error("No signatures were made. Check the TAURI_SIGNING_PRIVATE_KEY secret.");
  process.exit(1);
}
for (const file of files) {
  if (keyId(readFileSync(file, "utf8")) !== expected) {
    console.error(`${file} was signed with a different key than the one in tauri.conf.json.`);
    process.exit(1);
  }
  console.log(`Signature matches: ${file}`);
}
