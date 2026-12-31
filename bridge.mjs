import { connect } from "./rpc.mjs";
import { db, projects, token } from "./store.mjs";
import { realpathSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { hostname } from "node:os";
import { relative } from "node:path";
import { z } from "zod";
const run = promisify(execFile);
function matchesRoot(actual, expected) {
  if (typeof actual !== "string") return false;
  if (process.platform === "win32")
    actual = actual.replace(/^\\\\\?\\(?=[A-Za-z]:)/, "");
  return relative(actual, expected) === "" && actual.length > 0;
}
export const input = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("refresh") }),
  z.strictObject({ op: z.literal("connections") }),
  z.strictObject({ op: z.literal("codexLogin") }),
  z.strictObject({
    op: z.literal("mcpLogin"),
    name: z.string().min(1).max(128),
  }),
  ...["list", "create", "git"].map((op) =>
    z.strictObject({
      op: z.literal(op),
      project: z.int().nonnegative(),
      cursor: z.string().max(4096).optional(),
    }),
  ),
  z.strictObject({
    op: z.literal("open"),
    project: z.int().nonnegative(),
    thread: z.uuid(),
  }),
  z.strictObject({
    op: z.literal("ask"),
    thread: z.uuid(),
    text: z.string().trim().min(1).max(24000),
  }),
  z.strictObject({
    op: z.literal("steer"),
    thread: z.uuid(),
    turn: z.string().min(1).max(128),
    text: z.string().trim().min(1).max(24000),
  }),
  z.strictObject({ op: z.literal("stop"), thread: z.uuid() }),
  z.strictObject({
    op: z.literal("decide"),
    key: z.string().length(64),
    decision: z.enum(["accept", "decline", "cancel"]),
  }),
]);
function root(i) {
  const p = projects[i];
  if (!p || realpathSync.native(p) !== p) throw Error("Invalid project");
  return p;
}
export async function git(i) {
  const cwd = root(i);
  const cmd = async (...args) =>
    (
      await run(
        "git",
        [
          "--no-pager",
          "-c",
          "core.fsmonitor=false",
          "-c",
          "color.ui=false",
          ...args,
        ],
        { cwd, windowsHide: true, timeout: 12000, maxBuffer: 1500000 },
      )
    ).stdout;
  try {
    if (
      realpathSync.native(
        (await cmd("rev-parse", "--show-toplevel")).trim(),
      ) !== cwd
    )
      throw Error();
    const diff = [
      "diff",
      "--no-ext-diff",
      "--no-textconv",
      "--ignore-submodules=all",
    ];
    return (
      [
        await cmd("status", "--short", "--ignore-submodules=all", "--", "."),
        await cmd(...diff, "--", "."),
        await cmd(...diff, "--cached", "--", "."),
      ]
        .join("\n")
        .trimEnd() || "Working tree clean"
    );
  } catch {
    return "Git unavailable. Select a repository root and check diff size (1.5 MB limit).";
  }
}
export function bridge(broadcast, factory = connect) {
  const terminals = new Set();
  const rooms = new Map(),
    requests = new Map(),
    notes = [],
    opening = new Map();
  let rpc,
    online = false;
  const state = () => ({
    type: "state",
    online,
    computer: hostname(),
    projects,
    terminals: [...terminals].map((pc) => ({
      project: pc.project,
      id: pc.id,
      status: pc.status,
    })),
    live: [...rooms.values()]
      .filter((r) => r.pc || r.turn || r.busy)
      .map((r) => ({
        thread: r.id,
        project: r.project,
        pc: !!r.pc,
        running: !!r.turn,
        title:
          r.items.find((i) => i.type === "userMessage")?.text.slice(0, 90) ||
          "New conversation",
      })),
    notes,
    approvals: [...requests.values()].map((r) => r.view),
  });
  function update() {
    broadcast(state());
  }
  function note(text, room) {
    notes.unshift({
      text,
      at: Date.now(),
      thread: room?.id,
      project: room?.project,
    });
    notes.splice(50);
    update();
  }
  function decide(key, decision, session = "system") {
    const r = requests.get(key);
    if (!r) throw Error("Request already resolved");
    const expired = Date.now() >= r.view.expires;
    if (!expired && decision === "accept" && r.view.grantRoot)
      throw Error("Session grants are disabled");
    const action = expired ? "expired" : decision;
    db.prepare("insert into audit values(?,?,?,?,?)").run(
      Date.now(),
      r.view.thread,
      r.item,
      action,
      session.slice(0, 12),
    );
    requests.delete(key);
    clearTimeout(r.timer);
    if (["accept", "decline", "cancel", "expired"].includes(action))
      r.send({ id: r.id, result: { decision: expired ? "cancel" : action } });
    update();
  }
  function flush(room) {
    if (room.timer) return;
    room.timer = setTimeout(() => {
      room.timer = null;
      if (rooms.get(room.id) === room) broadcast(snapshot(room));
    }, 60);
  }
  function snapshot(r) {
    return {
      type: "room",
      thread: r.id,
      project: r.project,
      items: r.items,
      turn: r.turn,
      busy: r.busy,
    };
  }
  function put(r, item) {
    const { id, type } = item;
    let text;
    if (type === "agentMessage") text = item.text;
    if (type === "userMessage")
      text = item.content
        ?.map((x) => x.text)
        .filter(Boolean)
        .join("\n");
    if (type === "commandExecution")
      text =
        "$ " +
        item.command +
        "\n" +
        (item.aggregatedOutput ?? "") +
        (item.exitCode != null ? "\nExit " + item.exitCode : "");
    if (type === "fileChange")
      text = item.changes.map((x) => x.path + "\n" + x.diff).join("\n");
    if (text == null) return;
    const old = r.items.find((x) => x.id === id);
    if (
      old &&
      type === "commandExecution" &&
      !item.aggregatedOutput &&
      old.text.includes("\n") &&
      item.exitCode != null
    )
      old.text = (old.text + "\nExit " + item.exitCode).slice(-60000);
    else if (old) old.text = text.slice(-60000);
    else r.items.push({ id, type, text: text.slice(-60000) });
    while (
      r.items.length > 150 ||
      r.items.reduce((n, x) => n + x.text.length, 0) > 500000
    )
      r.items.shift();
  }
  function event({ method, id, params: p }, send, pc) {
    const r = rooms.get(p?.threadId);
    if (pc !== r?.pc) {
      if (!pc && id != null)
        send({ id, error: { code: -32601, message: "Different session" } });
      return;
    }
    if (id != null) {
      if (
        !r ||
        ![
          "item/commandExecution/requestApproval",
          "item/fileChange/requestApproval",
        ].includes(method)
      ) {
        if (!pc)
          send({ id, error: { code: -32601, message: "Unsupported request" } });
        return;
      }
      const key = token(),
        expires = Date.now() + 300000;
      const view = {
        key,
        expires,
        thread: r.id,
        project: r.project,
        command: p.command,
        grantRoot: p.grantRoot,
        cwd: p.cwd,
        reason: p.reason,
        network: p.networkApprovalContext?.host,
        files: method.includes("fileChange")
          ? r.items.find((x) => x.id === p.itemId)?.text
          : undefined,
        kind: method.includes("fileChange") ? "File change" : "Command",
      };
      requests.set(key, {
        pc,
        view,
        id,
        item: p.itemId,
        send,
        timer: setTimeout(() => decide(key, "expired"), 300000),
      });
      update();
      return;
    }
    if (method === "serverRequest/resolved")
      for (const [k, v] of requests)
        if (v.pc === pc && v.id === p.requestId) decide(k, "resolved");
    if (!r) return;
    if (method === "turn/started") {
      r.turn = p.turn.id;
      update();
    }
    if (method === "turn/completed") {
      r.finished = p.turn.id;
      r.turn = null;
      for (const [k, v] of requests)
        if (v.view.thread === r.id) decide(k, "resolved");
      note("Turn " + p.turn.status, r);
    }
    if (method === "item/started" || method === "item/completed")
      put(r, p.item);
    if (method === "item/completed" && p.item.type === "userMessage") update();
    if (
      [
        "item/agentMessage/delta",
        "item/commandExecution/outputDelta",
        "item/fileChange/outputDelta",
      ].includes(method)
    ) {
      let item = r.items.find((x) => x.id === p.itemId);
      if (!item) {
        item = { id: p.itemId, type: method.split("/")[1], text: "" };
        r.items.push(item);
      }
      item.text = (item.text + p.delta).slice(-60000);
    }
    flush(r);
  }
  function start() {
    function closed() {
      online = false;
      for (const [k, v] of requests) if (!v.pc) decide(k, "disconnected");
      for (const [id, r] of rooms) if (!r.pc) rooms.delete(id);
      update();
      setTimeout(start, 5000).unref();
    }
    try {
      rpc = factory(event, closed);
      rpc.ready
        .then(() => {
          online = true;
          update();
        })
        .catch(() => rpc.close());
    } catch {
      closed();
    }
  }
  start();
  async function handle(m, session, send, local = false) {
    const { project, thread, op } = input.parse(m);
    if (op === "refresh") return send(state());
    if (op === "git")
      return send({ type: "git", project, text: await git(project) });
    if (!online) throw Error("Codex offline");
    if (op === "connections" || op === "mcpLogin" || op === "codexLogin") {
      const { account } = await rpc.call("account/read", {
        refreshToken: false,
      });
      const { data } = await rpc.call("mcpServerStatus/list", {
        detail: "toolsAndAuthOnly",
        limit: 100,
      });
      if (op === "connections")
        return send({
          type: "connections",
          account: account?.type ?? null,
          local,
          servers: data.map(({ name, authStatus }) => ({ name, authStatus })),
        });
      if (!local) throw Error("Open the local dashboard on your PC to sign in");
      let url;
      if (op === "codexLogin") {
        if (account) throw Error("Codex is already signed in");
        url = (await rpc.call("account/login/start", { type: "chatgpt" }))
          .authUrl;
      } else {
        if (
          !data.some((s) => s.name === m.name && s.authStatus === "notLoggedIn")
        )
          throw Error("OAuth unavailable");
        url = (await rpc.call("mcpServer/oauth/login", { name: m.name }))
          .authorizationUrl;
      }
      if (!url || new URL(url).protocol !== "https:")
        throw Error("Invalid authorization URL");
      return send({ type: "oauth", url });
    }
    if (op === "decide") return decide(m.key, m.decision, session);
    if (op === "list") {
      const cwd = root(project);
      const { data, nextCursor } = await rpc.call("thread/list", {
        cwd,
        modelProviders: [],
        limit: 40,
        cursor: m.cursor,
        sortKey: "updated_at",
      });
      return send({
        type: "list",
        project,
        more: !!m.cursor,
        nextCursor,
        data: data
          .filter((t) => matchesRoot(t.cwd, cwd))
          .map((t) => ({
            id: t.id,
            title: t.name || t.preview?.slice(0, 130) || "New conversation",
            updated: t.updatedAt,
          })),
      });
    }
    if (op === "create" || op === "open") {
      const cwd = root(project);
      if (thread && opening.has(thread)) await opening.get(thread);
      async function load() {
        if (thread) {
          const check = await rpc.call("thread/read", {
            threadId: thread,
            includeTurns: false,
          });
          if (!matchesRoot(check.thread.cwd, cwd))
            throw Error("Project mismatch");
        }
        const { thread: t } = await rpc.call(
          thread ? "thread/resume" : "thread/start",
          thread ? { threadId: thread } : { cwd },
        );
        if (!matchesRoot(t.cwd, cwd)) throw Error("Project mismatch");
        const r = { id: t.id, project, items: [], turn: null };
        for (const turn of t.turns) {
          for (const item of turn.items) put(r, item);
          if (turn.status === "inProgress") r.turn = turn.id;
        }
        if (rooms.has(t.id)) return rooms.get(t.id);
        rooms.set(t.id, r);
        return r;
      }
      let room = rooms.get(thread);
      if (!room) {
        const promise = load();
        if (thread) opening.set(thread, promise);
        try {
          room = await promise;
        } finally {
          opening.delete(thread);
        }
      }
      if (room.project !== project) throw Error("Project mismatch");
      return send({ ...snapshot(room), selected: true });
    }
    const r = rooms.get(thread);
    if (!r) throw Error("Reopen this conversation");
    root(r.project);
    const target = r.pc?.rpc ?? rpc;
    if (op === "steer") {
      if (!r.turn || m.turn !== r.turn)
        throw Error("Turn ended. Send a new prompt.");
      return target.call("turn/steer", {
        threadId: thread,
        expectedTurnId: r.turn,
        input: [{ type: "text", text: m.text, text_elements: [] }],
      });
    }
    if (op === "stop" && r.turn)
      return target.call("turn/interrupt", {
        threadId: thread,
        turnId: r.turn,
      });
    if (op !== "ask" || r.turn || r.busy) throw Error("Turn unavailable");
    r.busy = true;
    flush(r);
    try {
      const { turn } = await target.call("turn/start", {
        threadId: thread,
        input: [{ type: "text", text: m.text, text_elements: [] }],
      });
      if (turn.id !== r.finished) r.turn = turn.id;
    } finally {
      r.busy = false;
      flush(r);
    }
  }
  function desktop(socket, project) {
    const cwd = root(project),
      handled = new Set();
    const pc = {
      project,
      id: token().slice(0, 12),
      status: "waiting",
      socket,
      cwd,
      attach(t) {
        if (!matchesRoot(t.cwd, cwd)) {
          pc.status = "outside";
          update();
          return;
        }
        if (!z.uuid().safeParse(t.id).success) {
          pc.status = "unsupported";
          update();
          return;
        }
        const old = rooms.get(t.id);
        if (
          old?.pc === pc &&
          (old.turn || old.busy || (old.items.length && !t.turns?.length))
        )
          return;
        if (old && ((old.pc && old.pc !== pc) || old.turn || old.busy)) {
          pc.status = "busy";
          update();
          return;
        }
        pc.status = "attached";
        const r = { id: t.id, project, pc, turn: null, items: [] };
        for (const turn of t.turns ?? []) {
          for (const item of turn.items) put(r, item);
          if (turn.status === "inProgress") r.turn = turn.id;
        }
        rooms.set(t.id, r);
        update();
        flush(r);
      },
      answer(msg) {
        if (handled.has(msg.id)) return true;
        for (const [k, v] of requests)
          if (v.pc === pc && v.id === msg.id) {
            const action = msg.result?.decision;
            decide(
              k,
              "pc-" + (typeof action === "string" ? action : "other"),
              "local",
            );
            return handled.has(msg.id);
          }
        return false;
      },
    };
    pc.rpc = factory(
      (msg, send) => {
        if (msg.method === "thread/started" && msg.params?.thread)
          pc.attach(msg.params.thread);
        event(
          msg,
          (res) => {
            handled.add(res.id);
            send(res);
          },
          pc,
        );
      },
      () => {
        terminals.delete(pc);
        for (const [k, v] of requests)
          if (v.pc === pc) decide(k, "disconnected");
        for (const [id, r] of rooms)
          if (r.pc === pc) {
            rooms.delete(id);
            broadcast({ type: "detached", thread: id });
          }
        update();
        socket.close();
      },
      pc,
    );
    terminals.add(pc);
    update();
  }
  return { state, handle, desktop };
}
