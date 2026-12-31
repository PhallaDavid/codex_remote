import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { createInterface } from "node:readline";
import { projects, configure, token } from "./store.mjs";
if (!projects.length) {
  const scratch = join(homedir(), "Codex Remote Workspace");
  if (existsSync(scratch))
    throw Error("Run setup.ps1 to authorize your existing workspace");
  mkdirSync(scratch);
  configure(token(), [scratch]);
  console.log("Pairing only. Created a dedicated workspace at", scratch);
}
const port = Number(process.env.PORT || 3000);
const server = spawn(process.execPath, ["server.mjs"], {
  env: { ...process.env, PORT: String(port), REMOTE_ORIGIN: "" },
  windowsHide: true,
  stdio: ["inherit", "inherit", "inherit", "ipc"],
});
server.once("message", () => {
  const tunnel = spawn(
    "cloudflared",
    ["tunnel", "--url", "http://127.0.0.1:" + port, "--no-autoupdate"],
    { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] },
  );
  let started = false;
  const timeout = setTimeout(() => {
    if (!started) {
      console.error("Tunnel unavailable");
      tunnel.kill();
    }
  }, 45000);
  server.on("exit", () => tunnel.kill());
  createInterface({ input: tunnel.stderr }).on("line", (line) => {
    const url = line.match(
      /https:\/\/[a-z0-9-]+\.trycloudflare\.com(?=\s|$)/,
    )?.[0];
    if (started || !url) return;
    started = true;
    clearTimeout(timeout);
    server.send(url);
    const home = process.env.REMOTE_HOME || join(homedir(), ".codex-remote");
    writeFileSync(join(home, "origin"), url);
    console.log("Open", url, "and run npm run connect to pair.");
  });
  tunnel.on("exit", () => {
    clearTimeout(timeout);
    server?.kill();
  });
  process.on("SIGINT", () => {
    server?.kill();
    tunnel.kill();
  });
});
