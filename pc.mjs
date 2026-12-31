import { spawn } from "node:child_process";
import { codexCommand } from "./rpc.mjs";
import { projects } from "./store.mjs";
import { createInterface } from "node:readline/promises";
import { ticket } from "./desktop.mjs";
import { chooseProject } from "./project-choice.mjs";
async function main() {
  const mode = process.argv[2] || "current";
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  let index;
  try {
    index = await chooseProject(mode, rl);
    if (index === null) return;
    if (mode === "connect") {
      const pairing = await import("./link.mjs");
      const reply = await rl
        .question(
          "Scan the QR, then press Enter to start Codex here (Q to exit): ",
        )
        .finally(pairing.close);
      if (/^q$/i.test(reply.trim())) return;
    }
  } finally {
    rl.close();
  }
  const cwd = projects[index];
  const { key, url } = ticket(index);
  const args = [
    "--remote",
    url,
    "--remote-auth-token-env",
    "CODEX_PC_TICKET",
    "--cd",
    cwd,
  ];
  if (process.argv[3] === "resume") args.push("resume");
  const [exe, argv] = codexCommand(args);
  console.log("Sharing this Codex terminal with paired devices:", cwd);
  const cli = spawn(exe, argv, {
    cwd,
    stdio: "inherit",
    env: { ...process.env, CODEX_PC_TICKET: key },
  });
  cli.on("error", (e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
  cli.on("exit", (code) => (process.exitCode = code ?? 1));
}
main().catch((e) => {
  if (e.code === "ABORT_ERR") {
    console.log("Cancelled.");
    return;
  }
  console.error(e.message);
  process.exitCode = 1;
});
