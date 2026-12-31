import { connect } from "../rpc.mjs";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const cwd = mkdtempSync(join(tmpdir(), "cr-stream-"));
let finish,
  assistant = 0,
  commands = 0,
  completed = 0;
const done = new Promise((resolve) => (finish = resolve));
const rpc = connect(
  ({ method, id, params }, send) => {
    if (id != null) {
      console.log("Request blocked:", method);
      send({
        id,
        error: { code: -32601, message: "No approvals in smoke test" },
      });
    }
    if (method === "item/agentMessage/delta") assistant++;
    if (method === "item/commandExecution/outputDelta") commands++;
    if (
      method === "item/completed" &&
      params.item.type === "commandExecution" &&
      params.item.aggregatedOutput?.includes("REMOTE_CHECK")
    )
      completed++;
    if (method === "turn/completed") finish(params.turn.status);
  },
  () => finish("disconnected"),
);
const timeout = setTimeout(() => finish("timeout"), 90000);
try {
  await rpc.ready;
  const { thread } = await rpc.call("thread/start", { cwd });
  await rpc.call("turn/start", {
    threadId: thread.id,
    input: [
      {
        type: "text",
        text: "Run just this read-only PowerShell command once: Write-Output 'REMOTE_CHECK'; Start-Sleep -Seconds 1; Write-Output 'DONE'. Do not request additional permissions. Then summarize the result in a single sentence.",
        text_elements: [],
      },
    ],
  });
  const status = await done;
  console.log({ status, assistant, commands, completed });
  assert.equal(status, "completed");
  assert.ok(assistant);
  assert.ok(commands || completed);
} finally {
  clearTimeout(timeout);
  rpc.close();
}
