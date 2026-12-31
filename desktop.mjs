import { WebSocketServer } from "ws";
import { db, hash, token, projects, refreshProjects } from "./store.mjs";
db.exec(
  "create table if not exists tickets(digest text primary key, cwd text, expires integer)",
);
export function listenDesktop(api) {
  const listener = new WebSocketServer({
    host: "127.0.0.1",
    port: 0,
    verifyClient: ({ req }) => {
      if (req.headers.origin || req.socket.remoteAddress !== "127.0.0.1")
        return false;
      const key = req.headers.authorization?.match(
        /^Bearer ([0-9a-f]{64})$/,
      )?.[1];
      if (!key) return false;
      const ticket = db
        .prepare(
          "delete from tickets where digest=? and expires>? returning cwd",
        )
        .get(hash(key), Date.now());
      if (!ticket) return false;
      refreshProjects();
      req.project = projects.indexOf(ticket.cwd);
      return req.project >= 0;
    },
  });
  listener.on("listening", () =>
    db
      .prepare("insert or replace into settings values('desktop',?)")
      .run(String(listener.address().port)),
  );
  listener.on("connection", (ws, req) => {
    ws.on("error", () => ws.terminate());
    try {
      api.desktop(ws, req.project);
    } catch {
      ws.terminate();
    }
  });
  return listener;
}
export function ticket(project) {
  const port = Number(
    db.prepare("select value from settings where key='desktop'").get()?.value,
  );
  if (!port || !projects[project])
    throw Error(
      "Start npm run cloud or npm start first and choose a configured project.",
    );
  const key = token();
  db.prepare("delete from tickets where expires<=?").run(Date.now());
  db.prepare("insert into tickets values(?,?,?)").run(
    hash(key),
    projects[project],
    Date.now() + 60000,
  );
  return { key, cwd: projects[project], url: "ws://127.0.0.1:" + port };
}
