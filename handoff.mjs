// Keep already-running PC terminals on the previous loopback server during an upgrade.
// The new server still owns authentication, new terminals, account actions and project selection.
import WebSocket from "ws";
import { input } from "./bridge.mjs";
import { projects, valid } from "./store.mjs";
export function handoff(client, cookie, send) {
  const origin = "http://127.0.0.1:3000";
  const previous = new WebSocket("ws://127.0.0.1:3000/live", {
    origin,
    headers: { cookie },
    handshakeTimeout: 4000,
    maxPayload: 4000000,
  });
  let current, older;
  const known = new Set();
  function update() {
    if (!current) return;
    const extra = older?.live ?? [];
    send({
      ...current,
      live: [...extra, ...current.live.filter((r) => !known.has(r.thread))],
      approvals: [...(older?.approvals ?? []), ...current.approvals],
      notes: [...(older?.notes ?? []), ...current.notes]
        .sort((a, b) => b.at - a.at)
        .slice(0, 50),
    });
  }
  client.once("close", () => previous.terminate());
  previous.on("error", () => previous.terminate());
  previous.on("close", () => {
    older = null;
    known.clear();
    update();
  });
  previous.on("message", (raw) => {
    if (!valid(client.user)) return previous.terminate();
    try {
      const m = JSON.parse(raw.toString());
      if (m.type === "state") {
        if (!m.projects.every((path, i) => path === projects[i]))
          return previous.terminate();
        older = m;
        known.clear();
        for (const r of m.live) known.add(r.thread);
        update();
      } else if (
        (m.type === "room" && known.has(m.thread)) ||
        m.type === "error" ||
        m.type === "detached"
      )
        send(m);
    } catch {
      previous.terminate();
    }
  });
  return {
    publish(m) {
      if (m.type === "state") {
        current = m;
        update();
      } else send(m);
    },
    route(m) {
      if (previous.readyState !== 1 || !older) return false;
      if (!(
        (["open", "stop", "ask", "steer"].includes(m.op) &&
          known.has(m.thread)) ||
        (m.op === "decide" && older.approvals.some((a) => a.key === m.key))
      ))
        return false;
      previous.send(JSON.stringify(input.parse(m)));
      return true;
    },
  };
}
