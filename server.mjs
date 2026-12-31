import { listenDesktop } from "./desktop.mjs";
import { handoff } from "./handoff.mjs";
import next from "next";
import { createServer } from "node:http";
import WebSocket, { WebSocketServer } from "ws";
import { login, valid, hash, db, projects } from "./store.mjs";
import { bridge, input } from "./bridge.mjs";
import { z } from "zod";
const dev = process.argv.includes("--dev");
const port = Number(process.env.PORT || 3000),
  hostname = "127.0.0.1";
const origins = [`http://localhost:${port}`, `http://127.0.0.1:${port}`];
if (process.env.REMOTE_ORIGIN) {
  if (
    dev ||
    !/^https:\/\/(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(process.env.REMOTE_ORIGIN)
  )
    throw Error("Use an exact production HTTPS hostname");
  origins.push(process.env.REMOTE_ORIGIN);
}
if (!dev && process.send)
  process.once("message", (origin) => {
    if (
      typeof origin === "string" &&
      /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(origin)
    )
      origins.push(origin);
  });
const hostOk = (req) =>
  origins.some((o) => new URL(o).host === req.headers.host);
const allowed = (req) =>
  hostOk(req) &&
  origins.includes(req.headers.origin) &&
  new URL(req.headers.origin).host === req.headers.host;
const session = (req) =>
  hash(
    req.headers.cookie?.match(/(?:^|; )remote=([a-f0-9]{64})(?:;|$)/)?.[1] ||
      "",
  );
const app = next({ dev, hostname, port });
await app.prepare();
const handle = app.getRequestHandler();
const attempts = [];
const auth = z.union([
  z.strictObject({ password: z.string().max(512) }),
  z.strictObject({ code: z.string().length(16) }),
]);
const server = createServer(async (req, res) => {
  function end(code) {
    res.writeHead(code);
    res.end();
  }
  if (!hostOk(req)) return end(403);
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  if (!req.url.startsWith("/auth/")) return handle(req, res);
  res.setHeader("Cache-Control", "no-store");
  if (req.url === "/auth/session" && req.method === "GET")
    return end(valid(session(req)) ? 204 : 401);
  if (req.method !== "POST" || !allowed(req)) return end(403);
  function cookie(key) {
    res.setHeader(
      "Set-Cookie",
      `remote=${key}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${key ? 86400 : 0}${req.headers.origin.startsWith("https:") ? "; Secure" : ""}`,
    );
  }
  if (req.url === "/auth/logout") {
    db.prepare("delete from sessions where hash=?").run(session(req));
    cookie("");
    return end(204);
  }
  if (req.url !== "/auth/login") return end(404);
  while (attempts[0] < Date.now() - 60000) attempts.shift();
  if (attempts.length >= 10) return end(429);
  attempts.push(Date.now());
  try {
    let body = "";
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 4096) return end(413);
    }
    const data = auth.parse(JSON.parse(body));
    if (req.headers.origin.endsWith(".trycloudflare.com") && !data.code)
      return end(403);
    const key = login(data);
    if (!key) return end(401);
    cookie(key);
    end(204);
  } catch {
    end(400);
  }
});
const wss = new WebSocketServer({ noServer: true, maxPayload: 100000 });
function deliver(ws, msg) {
  if (ws.readyState !== 1) return;
  if (!valid(ws.user)) return ws.close(4001);
  if (ws.bufferedAmount > 3000000) return ws.terminate();
  ws.send(JSON.stringify(msg));
}
const uiOnly = process.env.REMOTE_UI_ONLY === "1" && port !== 31880;
const api = uiOnly
  ? null
  : bridge((msg) => {
      for (const ws of wss.clients) ws.publish?.(msg);
    });
server.on("upgrade", (req, socket, head) => {
  if (!allowed(req)) return socket.destroy();
  if (dev && req.url.startsWith("/_next/"))
    return app.getUpgradeHandler()(req, socket, head);
  const user = session(req);
  if (req.url !== "/live" || !valid(user)) return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.user = user;
    ws.alive = true;
    ws.on("error", () => ws.terminate());
    ws.on("pong", () => (ws.alive = true));
    const output = (msg) => deliver(ws, msg);
    if (!api) {
      // During an interface upgrade leave the existing PC terminals on their original server.
      const local = req.headers.origin.startsWith("http://");
      const upstream = new WebSocket("ws://127.0.0.1:31880/live", {
        origin: "http://127.0.0.1:31880",
        handshakeTimeout: 5000,
        maxPayload: 10000000,
        headers: {
          cookie: req.headers.cookie.match(
            /(?:^|; )(remote=[a-f0-9]{64})(?:;|$)/,
          )[1],
        },
      });
      ws.once("close", () => upstream.terminate());
      upstream.on("error", () => upstream.terminate());
      upstream.once("close", () => ws.close(1012));
      upstream.on("message", (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (!local && msg.type === "oauth") return;
          if (msg.type === "connections") msg.local = local;
          output(msg);
        } catch {
          ws.close(1011);
        }
      });
      ws.on("message", (raw, binary) => {
        if (binary || !valid(user) || upstream.readyState !== 1)
          return ws.close(1008);
        try {
          const msg = input.parse(JSON.parse(raw.toString()));
          if (!local && ["codexLogin", "mcpLogin"].includes(msg.op))
            throw Error();
          upstream.send(JSON.stringify(msg));
        } catch {
          output({ type: "error", text: "Invalid or unavailable request" });
        }
      });
      return;
    }
    const legacy =
      port !== 3000 && process.env.REMOTE_HANDOFF === "1"
        ? handoff(
            ws,
            req.headers.cookie.match(/(?:^|; )(remote=[a-f0-9]{64})(?:;|$)/)[1],
            output,
          )
        : null;
    const send = (ws.publish = legacy?.publish ?? output);
    send(api.state());
    let pending = 0;
    ws.on("message", async (raw, binary) => {
      if (binary || !valid(user) || pending >= 5) return ws.close(1008);
      pending++;
      try {
        const msg = JSON.parse(raw.toString());
        if (legacy?.route(msg)) return;
        await api.handle(
          msg,
          user,
          send,
          req.headers.origin.startsWith("http://"),
        );
      } catch (e) {
        send({
          type: "error",
          text:
            e instanceof z.ZodError || e.code
              ? "Invalid or unavailable request"
              : e.message,
        });
      } finally {
        pending--;
      }
    });
  });
});
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive || !valid(ws.user)) {
      ws.terminate();
      continue;
    }
    ws.alive = false;
    ws.ping();
  }
}, 15000).unref();
server.listen(port, hostname, () => {
  if (api) listenDesktop(api);
  process.send?.("ready");
  console.log(
    origins,
    projects.length ? "Ready" : "Run setup.ps1 to configure login and projects",
  );
});
