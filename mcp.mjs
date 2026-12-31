import { spawnSync, execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
const windows = process.platform === "win32";
const cli = process.env.CODEX_EXE || (windows ? process.execPath : "codex");
const prefix =
  windows && !process.env.CODEX_EXE
    ? [
        join(
          dirname(
            execFileSync("where.exe", ["codex.cmd"], {
              encoding: "utf8",
            }).split(/\r?\n/)[0],
          ),
          "node_modules/@openai/codex/bin/codex.js",
        ),
      ]
    : [];
const name = "cloudflare-api",
  url = "https://mcp.cloudflare.com/mcp";
const existing = JSON.parse(
  execFileSync(cli, [...prefix, "mcp", "list", "--json"], { encoding: "utf8" }),
).find((x) => x.name === name);
if (existing && existing.transport?.url !== url)
  throw Error(
    "Cloudflare server name already in use. Inspect your Codex configuration.",
  );
const args = existing ? ["login", name] : ["add", name, "--url", url];
const result = spawnSync(cli, [...prefix, "mcp", ...args], {
  stdio: "inherit",
});
process.exitCode = result.status ?? 1;
