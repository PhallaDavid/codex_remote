import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import qr from "qrcode-terminal";
import { openPairing } from "./store.mjs";
const home = process.env.REMOTE_HOME || join(homedir(), ".codex-remote");
const origin =
  process.env.REMOTE_ORIGIN ||
  readFileSync(join(home, "origin"), "utf8").trim();
if (!/^https:\/\/[a-z0-9.-]+$/.test(origin))
  throw Error("Invalid HTTPS origin");
const { code, close } = openPairing();
export { close };
console.log("Scan on your own phone. Single use. Keep this window open.");
qr.generate(origin + "/#pair=" + code, { small: true });
console.log(origin, "Pairing code:", code);
