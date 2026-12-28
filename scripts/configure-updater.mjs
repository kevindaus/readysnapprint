// Usage: npm run configure-updater -- <owner>/<repo> <path to the .key.pub file>
import { readFileSync, writeFileSync } from "node:fs";

const [repo, keyPath] = process.argv.slice(2);
if (!/^[\w.-]+\/[\w.-]+$/.test(repo ?? "") || !keyPath) {
  console.error("Usage: npm run configure-updater -- <owner>/<repo> <path to the .key.pub file>");
  process.exit(1);
}
const pubkey = readFileSync(keyPath, "utf8").trim();
if (!Buffer.from(pubkey, "base64").toString("utf8").includes("minisign public key")) {
  console.error(`${keyPath} is not a public key. Use the file that ends in .pub, never the private key.`);
  process.exit(1);
}
const path = "src-tauri/tauri.conf.json";
const config = JSON.parse(readFileSync(path, "utf8"));
config.plugins.updater.endpoints = [`https://github.com/${repo}/releases/latest/download/latest.json`];
config.plugins.updater.pubkey = pubkey;
writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
console.log(`Updates will come from https://github.com/${repo}.`);
