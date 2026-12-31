import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
const dir = mkdtempSync(join(tmpdir(), "cr-unit-"));
process.env.REMOTE_HOME = join(dir, "config");
const dirs = ["one", "two"].map((n) => join(dir, n));
dirs.forEach((d) => mkdirSync(d));
const password = "temporary test password";
assert.equal(
  spawnSync(process.execPath, ["store.mjs", "configure", ...dirs], {
    input: password,
  }).status,
  0,
);
const { db, projects, hash, valid, login, pair } = await import("../store.mjs");
const { bridge } = await import("../bridge.mjs");
test("closing the pairing window revokes only its own code", async () => {
  const { openPairing } = await import("../store.mjs");
  const first = openPairing();
  const second = openPairing();
  first.close();
  assert.equal(login({code:first.code}), undefined);
  assert.ok(login({code:second.code}));
  second.close();
  const third = openPairing();
  third.close();
  assert.equal(login({code:third.code}), undefined);
});
test("auth, one-use pairing and session expiry", () => {
  assert.equal(login({ password: "no" }), undefined);
  assert.ok(valid(hash(login({ password }))));
  const code = pair();
  const id = hash(login({ code }));
  assert.ok(valid(id));
  assert.equal(login({ code }), undefined);
  db.exec("update sessions set expires=0");
  assert.ok(!valid(id));
});
test("project boundary, stream, interrupt and approvals", async () => {
  const thread = "01948e32-7831-704a-959e-e56b3328ffee";
  let emit, room;
  const calls = [],
    replies = [];
  const api = bridge(
    (m) => {
      if (m.type === "room") room = m;
    },
    (event) => {
      emit = event;
      return {
        ready: Promise.resolve(),
        call: async (method, params) => {
          calls.push({ method, params });
          return {
            thread: { cwd: projects[1], id: thread, turns: [] },
            turn: { id: "t" },
          };
        },
      };
    },
  );
  await Promise.resolve();
  const send = (m) => api.handle(m, "test-session", () => {});
  await assert.rejects(send({ op: "create", project: 2 }));
  await assert.rejects(send({ op: "git", project: "../" }));
  await assert.rejects(send({ op: "open", project: 0, thread }));
  await send({ op: "open", project: 1, thread });
  assert.equal(calls.at(-1).method, "thread/resume");
  await send({ op: "ask", thread, text: "hello" });
  assert.deepEqual(Object.keys(calls.at(-1).params), ["threadId", "input"]);
  const params = { threadId: thread, turnId: "t", itemId: "it" };
  emit({
    method: "item/agentMessage/delta",
    params: { ...params, delta: "hello" },
  });
  emit({
    method: "item/commandExecution/outputDelta",
    params: { ...params, itemId: "exec", delta: "line" },
  });
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(
    room.items.map((x) => x.text),
    ["hello", "line"],
  );
  for (const kind of ["commandExecution", "fileChange"]) {
    for (const decision of ["accept", "decline", "cancel", "expired"]) {
      const id = replies.length;
      emit({ id, method: "item/" + kind + "/requestApproval", params }, (x) =>
        replies.push(x),
      );
      assert.equal(replies.length, id);
      const view = api.state().approvals[0];
      if (decision === "expired") view.expires = 0;
      const msg = {
        op: "decide",
        key: view.key,
        decision: decision === "expired" ? "accept" : decision,
      };
      await send(msg);
      await assert.rejects(send(msg));
      assert.deepEqual(replies.at(-1), {
        id,
        result: { decision: decision === "expired" ? "cancel" : decision },
      });
    }
  }
  assert.equal(db.prepare("select count(*) n from audit").get().n, 8);
  await assert.rejects(
    send({ op: "steer", thread, turn: "old", text: "update" }),
  );
  await send({ op: "steer", thread, turn: "t", text: "update" });
  assert.equal(calls.at(-1).method, "turn/steer");
  assert.equal(calls.at(-1).params.expectedTurnId, "t");
  await send({ op: "stop", thread });
  assert.deepEqual(calls.at(-1), {
    method: "turn/interrupt",
    params: { threadId: thread, turnId: "t" },
  });
});

test("connect uses the caller's folder and requires permission for new roots", async () => {
  const { chooseProject, launchFolder } = await import("../project-choice.mjs");
  const current = launchFolder({
    npm_lifecycle_event: "connect",
    INIT_CWD: dirs[1],
  });
  assert.equal(current, projects[1]);
  const reply = (value) => ({ question: async () => value });
  assert.equal(await chooseProject("connect", reply(""), current), 1);
  assert.equal(await chooseProject("choose", reply(""), current), 1);
  assert.equal(await chooseProject("choose", reply("1"), current), 0);
  const extra = join(dir, "third project");
  mkdirSync(extra);
  assert.equal(await chooseProject("connect", reply(""), extra), null);
  assert.equal(projects.length, 2);
  assert.equal(await chooseProject("connect", reply("SHARE"), extra), 2);
  assert.equal(await chooseProject("current", reply(""), extra), 2);
});
