import { DatabaseSync } from "node:sqlite";
import { mkdirSync, realpathSync, statSync } from "node:fs";
import { join, parse, resolve } from "node:path";
import { homedir } from "node:os";
import {
  randomBytes,
  createHash,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
const home = process.env.REMOTE_HOME || join(homedir(), ".codex-remote");
mkdirSync(home, { recursive: true, mode: 0o700 });
export const db = new DatabaseSync(join(home, "remote.sqlite"));
db.exec(`pragma busy_timeout=5000;
create table if not exists settings(key text primary key,value text);
create table if not exists sessions(hash text primary key,expires integer);
create table if not exists audit(time integer,thread text,item text,action text,session text);
`);
export const hash = (s) => createHash("sha256").update(s).digest("hex");
export const token = () => randomBytes(32).toString("hex");
const get = (k) =>
  db.prepare("select value from settings where key=?").get(k)?.value;
const set = (k, v) =>
  db.prepare("insert or replace into settings values(?,?)").run(k, v);
export const projects = JSON.parse(get("projects") || "[]");
function validateProjects(dirs) {
  const paths = dirs.map((d) => realpathSync.native(resolve(d)));
  for (const p of paths)
    if (
      !statSync(p).isDirectory() ||
      parse(p).root === p ||
      realpathSync.native(home) === p ||
      p.startsWith(realpathSync.native(home) + parse(p).root.slice(-1)) ||
      realpathSync.native(home).startsWith(p + parse(p).root.slice(-1))
    )
      throw Error("Choose a specific project outside the data directory");
  return [...new Set(paths)];
}
export function addProject(dir) {
  if (!get("password")) throw Error("Run setup first");
  const [path] = validateProjects([dir]);
  if (!projects.includes(path)) {
    const changed = db
      .prepare("update settings set value=? where key='projects' and value=?")
      .run(JSON.stringify([...projects, path]), JSON.stringify(projects));
    if (!changed.changes)
      throw Error("Project list changed. Please try again.");
    projects.push(path);
  }
  return projects.indexOf(path);
}
export function refreshProjects() {
  const dirs = JSON.parse(get("projects") || "[]");
  if (
    dirs.length <= projects.length ||
    !projects.every((p, i) => p === dirs[i])
  )
    return false;
  projects.push(...dirs.slice(projects.length));
  return true;
}
export function configure(password, dirs) {
  if (password.trim().length < 14 || password.length > 512 || !dirs.length)
    throw Error("Use at least 14 characters and one directory");
  const paths = validateProjects(dirs);
  const salt = token();
  set("password", salt + ":" + scryptSync(password, salt, 64).toString("hex"));
  set("projects", JSON.stringify([...new Set(paths)]));
  db.exec("delete from sessions;delete from settings where key='pair'");
}
export function pair(lifetime = 300000) {
  const code = randomBytes(8).toString("hex");
  set("pair", hash(code) + ":" + (Date.now() + lifetime));
  return code;
}
export function openPairing() {
  const code = pair(10000);
  const digest = hash(code);
  const renew = db.prepare(
    "update settings set value=? where key='pair' and value=?",
  );
  function close() {
    clearInterval(timer);
    process.off("exit", close);
    db.prepare("delete from settings where key='pair' and value like ?").run(
      digest + ":%",
    );
  }
  const timer = setInterval(() => {
    const current = get("pair");
    if (
      !current?.startsWith(digest + ":") ||
      !renew.run(digest + ":" + (Date.now() + 10000), current).changes
    )
      close();
  }, 2000);
  process.once("exit", close);
  return { code, close };
}
export function login({ password, code }) {
  if (!get("password")) return;
  if (code) {
    const value = get("pair") || "";
    const [digest, expiry] = value.split(":");
    if (
      hash(code) !== digest ||
      Date.now() >= Number(expiry) ||
      !db
        .prepare("delete from settings where key='pair' and value=?")
        .run(value).changes
    )
      return;
  } else {
    const [salt, digest] = get("password").split(":");
    if (
      !password ||
      !timingSafeEqual(
        scryptSync(password, salt, 64),
        Buffer.from(digest, "hex"),
      )
    )
      return;
  }
  const key = token();
  db.prepare("delete from sessions where expires<=?").run(Date.now());
  db.prepare("insert into sessions values(?,?)").run(
    hash(key),
    Date.now() + 86400000,
  );
  return key;
}
export const valid = (id) =>
  !!db
    .prepare("select 1 from sessions where hash=? and expires>?")
    .get(id, Date.now());
if (process.argv[2] === "configure") {
  let input = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) input += chunk;
  configure(input.replace(/\r?\n$/, ""), process.argv.slice(3));
}
if (process.argv[2] === "pair")
  console.log(
    "Single-use pairing code. Keep this terminal open.",
    openPairing().code,
  );
if (process.argv[2] === "audit")
  console.table(
    db.prepare("select * from audit order by time desc limit 100").all(),
  );
