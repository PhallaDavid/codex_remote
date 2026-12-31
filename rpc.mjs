import { spawn, execFileSync } from "node:child_process";
import { createInterface } from "node:readline";
import { dirname, join } from "node:path";
import { existsSync } from "node:fs";
export function codexCommand(args) {
  let exe = "codex",
    argv = [...args];
  if (process.platform === "win32") {
    const cli =
      process.env.CODEX_EXE ||
      execFileSync("where.exe", ["codex.cmd"], { encoding: "utf8" }).split(
        /\r?\n/,
      )[0];
    const js = join(dirname(cli), "node_modules/@openai/codex/bin/codex.js");
    if (cli.endsWith(".cmd") && existsSync(js)) {
      exe = process.execPath;
      argv.unshift(js);
    } else exe = cli;
  }
  return [exe, argv];
}
export function connect(event, closed, pc) {
  const [exe, args] = codexCommand(["app-server"]);
  const child = spawn(exe, args, {
    cwd: pc?.cwd,
    windowsHide: true,
    stdio: ["pipe", "pipe", "ignore"],
  });
  const pending = new Map();
  let seq = 0,
    dead = false;
  function end() {
    if (dead) return;
    dead = true;
    for (const p of pending.values()) p.reject(Error("Codex disconnected"));
    pending.clear();
    closed();
  }
  child.on("error", end).on("exit", end);
  child.stdin.on("error", end);
  function send(msg) {
    if (!dead) child.stdin.write(JSON.stringify(msg) + "\n");
  }
  const forwarded = new Map();
  const toPC = (msg) => {
    if (pc?.socket.readyState === 1) pc.socket.send(JSON.stringify(msg));
  };
  if (pc) {
    pc.socket.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.method && msg.id != null) {
          const id = ++seq;
          forwarded.set(id, { id: msg.id, method: msg.method });
          msg.id = id;
        } else if (!msg.method && pc.answer(msg)) return;
        send(msg);
      } catch {
        pc.socket.terminate();
      }
    });
    pc.socket.once("close", () => {
      child.stdin.end();
      end();
    });
  }
  function call(method, params) {
    return new Promise((resolve, reject) => {
      if (dead) return reject(Error("Codex offline"));
      const id = ++seq;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(Error(method + " timed out"));
        child.kill();
      }, 90000);
      pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      send({ id, method, params });
    });
  }
  createInterface({ input: child.stdout }).on("line", (line) => {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (pc) {
      if (msg.method) {
        toPC(msg);
        event(msg, (reply) => {
          send(reply);
          toPC({
            method: "serverRequest/resolved",
            params: { requestId: reply.id, threadId: msg.params.threadId },
          });
        });
        return;
      }
      const req = forwarded.get(msg.id);
      if (req) {
        forwarded.delete(msg.id);
        if (
          ["thread/start", "thread/resume", "thread/fork"].includes(
            req.method,
          ) &&
          msg.result?.thread
        )
          pc.attach(msg.result.thread);
        toPC({ ...msg, id: req.id });
        return;
      }
    }
    if (msg.method) return event(msg, send);
    const p = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error)
      p?.reject(Error("Codex rejected " + (msg.error.code ?? "request")));
    else p?.resolve(msg.result);
  });
  return {
    call,
    close: () => child.kill(),
    ready: pc
      ? Promise.resolve()
      : call("initialize", {
          clientInfo: { name: "codex_remote", version: "1.0.0" },
        }).then(() => send({ method: "initialized" })),
  };
}
