"use client";
import { Sessions, type TerminalState } from "./sessions";
import { navigate, readRoute, routePath } from "./routes";
import { Message, Brand } from "./message";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { PairScanner } from "./pair-scanner";
import {
  Terminal,
  Bell,
  Settings,
  Folder,
  House,
  MessagesSquare,
  ShieldCheck,
  ChevronRight,
  Plus,
  ArrowUp,
  Square,
  Monitor,
  Link2,
  MessageSquare,
  GitCompare,
  RefreshCw,
  Eye,
  EyeOff,
  Check,
  LogOut,
  Cable,
  Search,
  Cloud,
  Laptop,
  Fingerprint,
  ArrowLeft,
  ArrowRight,
  LockKeyhole,
} from "lucide-react";
type Entry = { id: string; title: string; updated: number };
type Room = {
  thread: string;
  project: number;
  turn?: string;
  busy: boolean;
  items: { id: string; type: string; text: string }[];
};
type State = {
  terminals: TerminalState[];
  live: {
    project: number;
    thread: string;
    title: string;
    running: boolean;
    pc: boolean;
  }[];
  online: boolean;
  computer: string;
  projects: string[];
  notes: { text: string; at: number; thread: string; project: number }[];
  approvals: {
    key: string;
    expires: number;
    kind: string;
    command?: string;
    cwd?: string;
    reason?: string;
    network?: string;
    grantRoot?: string;
    files?: string;
    project: number;
    thread: string;
  }[];
};
const name = (path: string) => path?.split(/[\\/]/).pop();
const nav = [
  ["Home", House],
  ["History", MessagesSquare],
  ["Projects", Folder],
  ["Approvals", ShieldCheck],
] as const;
export default function Page() {
  const [quick, setQuick] = useState(false),
    [query, search] = useState(""),
    [oauth, setOAuth] = useState("");
  const [connections, setConnections] = useState<{
    local: boolean;
    account: string | null;
    servers: { name: string; authStatus: string }[];
  }>();
  const [auth, setAuth] = useState<boolean | null>(null),
    [pair, setPair] = useState(false),
    [visible, reveal] = useState(false);
  const [state, setState] = useState<State>(),
    [online, connect] = useState(false),
    [view, setView] = useState("Home"),
    [dropped, setDropped] = useState(false),
    [error, warn] = useState("");
  const [project, choose] = useState(0),
    [list, history] = useState<Entry[]>([]),
    [cursor, next] = useState(""),
    [room, chat] = useState<Room>(),
    [diff, show] = useState(""),
    [prompt, edit] = useState("");
  const socket = useRef<WebSocket | null>(null),
    current = useRef(""),
    index = useRef(0),
    bottom = useRef<HTMLDivElement>(null);
  const ready = online && state?.online;
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const resize = () =>
      document.documentElement.style.setProperty(
        "--keyboard",
        Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) +
          "px",
      );
    resize();
    viewport.addEventListener("resize", resize);
    viewport.addEventListener("scroll", resize);
    return () => {
      viewport.removeEventListener("resize", resize);
      viewport.removeEventListener("scroll", resize);
    };
  }, []);
  const screen = useRef("Home"),
    follow = useRef(true),
    pending = useRef("");
  function go(page: string, replace = false) {
    screen.current = page;
    setView(page);
    navigate(routePath(page, index.current, current.current), replace);
    follow.current = true;
  }
  function restore() {
    const dest = readRoute();
    const page = ["Login", "Pair"].includes(dest.page) ? "Home" : dest.page;
    if (index.current !== dest.project) {
      history([]);
      next("");
      current.current = "";
      chat(undefined);
    }
    index.current = dest.project;
    choose(dest.project);
    if (dest.thread && current.current !== dest.thread) {
      current.current = dest.thread;
      chat(undefined);
      edit("");
    }
    pending.current = "";
    go(page, true);
    if (socket.current?.readyState === 1) {
      send({ op: "list", project: index.current });
      if (dest.thread)
        send({ op: "open", thread: dest.thread, project: index.current });
      if (page === "Changes") send({ op: "git", project: index.current });
    }
  }
  useEffect(() => {
    document.title =
      view === "Home" ? "Codex Remote" : view + " · Codex Remote";
  }, [view]);
  function refreshSessions() {
    if (socket.current?.readyState !== 1) {
      location.reload();
      return;
    }
    send({ op: "refresh" });
    send({ op: "list", project: index.current });
  }
  function send(msg: object) {
    if (socket.current?.readyState !== 1) {
      warn("Waiting for connection");
      return false;
    }
    socket.current.send(JSON.stringify(msg));
    return true;
  }
  useEffect(() => {
    navigator.serviceWorker?.register("/sw.js").catch(() => {});
    const quick = location.hostname.endsWith(".trycloudflare.com");
    setQuick(quick);
    setPair(quick || location.pathname === "/pair");
    const code = location.hash.match(/^#pair=([a-f0-9]{16})$/)?.[1];
    if (code) {
      window.history.replaceState(null, "", "/");
      fetch("/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code }),
      })
        .then((res) => {
          setAuth(res.ok);
          if (!res.ok)
            warn("Pairing failed. Generate a fresh code on your PC.");
        })
        .catch(() => setAuth(false));
      return;
    }
    fetch("/auth/session", { cache: "no-store" })
      .then((r) => setAuth(r.ok))
      .catch(() => setAuth(false));
  }, []);
  useEffect(() => {
    if (auth !== false) return;
    const login = () => {
      const p = quick || location.pathname === "/pair";
      setPair(p);
      if (["/", "/pair", "/login"].includes(location.pathname))
        navigate(p ? "/pair" : "/login", true);
    };
    login();
    window.addEventListener("popstate", login);
    return () => window.removeEventListener("popstate", login);
  }, [auth, quick]);
  useEffect(() => {
    if (!auth) return;
    restore();
    window.addEventListener("popstate", restore);
    let done = false,
      timer: ReturnType<typeof setTimeout>,
      retry = 500,
      last = false;
    function retryLater() {
      if (!done) {
        timer = setTimeout(start, retry);
        retry = Math.min(8000, retry * 2);
      }
    }
    async function start() {
      try {
        if (done) return;
        if (retry > 500) {
          const res = await fetch("/auth/session", { cache: "no-store" });
          if (done) return;
          if (res.status === 401) {
            location.replace("/login");
            return;
          }
        }
        const ws = new WebSocket(
          location.origin.replace(/^http/, "ws") + "/live",
        );
        socket.current = ws;
        ws.onclose = () => {
          if (!done) {
            connect(false);
            setDropped(true);
            last = false;
            retryLater();
          }
        };
        ws.onmessage = (e) => {
          if (done) return;
          const m = JSON.parse(e.data);
          if (m.type === "connections") setConnections(m);
          if (m.type === "oauth") setOAuth(m.url);
          if (m.type === "state") {
            connect(true);
            setDropped(false);
            retry = 500;
            setState(m);
            if (m.online && !last) {
              if (index.current >= m.projects.length && index.current !== 0) {
                current.current = "";
                index.current = 0;
                choose(0);
                go("Projects", true);
              }
              if (screen.current === "Changes")
                send({ op: "git", project: index.current });
              send({ op: "connections" });
              send({ op: "list", project: index.current });
              if (current.current)
                send({
                  op: "open",
                  project: index.current,
                  thread: current.current,
                });
            }
            last = m.online;
          }
          if (m.type === "list" && m.project === index.current) {
            history((old) => (m.more ? [...old, ...m.data] : m.data));
            next(m.nextCursor);
          }
          if (m.type === "git" && m.project === index.current) show(m.text);
          if (m.type === "room" && m.project === index.current) {
            if (m.selected && pending.current === "create") {
              pending.current = "";
              current.current = m.thread;
              go("Chat");
              edit("");
            }
            if (current.current === m.thread) {
              chat(m);
              pending.current = "";
            }
          }
          if (m.type === "detached" && current.current === m.thread) {
            current.current = "";
            chat(undefined);
            go("Home");
            warn("PC terminal closed. Reopen saved chats from History.");
          }
          if (m.type === "error") {
            warn(m.text);
            pending.current = "";
          }
        };
      } catch {
        retryLater();
      }
    }
    const visible = () => {
      if (
        document.visibilityState === "visible" &&
        socket.current?.readyState === 1
      )
        send({ op: "refresh" });
    };
    document.addEventListener("visibilitychange", visible);
    start();
    return () => {
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("popstate", restore);
      done = true;
      clearTimeout(timer);
      socket.current?.close();
    };
  }, [auth]);
  useEffect(() => {
    if (follow.current && (view === "Chat" || view === "Terminal"))
      window.scrollTo({ top: document.documentElement.scrollHeight });
  }, [room, view]);
  useEffect(() => {
    function onScroll() {
      follow.current =
        document.documentElement.scrollHeight -
          window.innerHeight -
          window.scrollY <
        110;
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    if (error) {
      const t = setTimeout(() => warn(""), 6000);
      return () => clearTimeout(t);
    }
  }, [error]);
  function select(i: number, page: string) {
    search("");
    if (index.current !== i) {
      history([]);
      next("");
      chat(undefined);
      current.current = "";
      edit("");
      choose(i);
      index.current = i;
    }
    go(page);
    if (ready) send({ op: "list", project: i });
  }
  function open(thread: string, i = project) {
    if (index.current !== i) {
      index.current = i;
      choose(i);
      history([]);
      next("");
      send({ op: "list", project: i });
    }
    current.current = thread;
    pending.current = thread;
    edit("");
    chat(undefined);
    go("Chat");
    send({ op: "open", thread, project: i });
  }
  function create() {
    pending.current = "create";
    send({ op: "create", project });
  }
  function changes() {
    go("Changes");
    show("Reading Git…");
    send({ op: "git", project });
  }
  const alert = error && (
    <button className="toast" role="alert" onClick={() => warn("")}>
      {error}
    </button>
  );
  if (auth === null || (auth && !state && !dropped))
    return (
      <main className="boot" role="status">
        <Brand size={58} />
        Opening workspace…
      </main>
    );
  if (!auth)
    return (
      <main className="login">
        <form
          key={String(pair)}
          onSubmit={async (e) => {
            e.preventDefault();
            const value = new FormData(e.currentTarget).get("value");
            try {
              const res = await fetch("/auth/login", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify(
                  pair ? { code: value } : { password: value },
                ),
              });
              if (res.ok) {
                warn("");
                setAuth(true);
              } else
                warn(
                  res.status === 429
                    ? "Wait a minute before retrying."
                    : pair
                      ? "Invalid or expired code"
                      : "Sign-in failed. Check your password.",
                );
            } catch {
              warn("Cannot reach your computer");
            }
          }}
        >
          <div className="logo">
            <Brand size={70} />
          </div>
          <h1>
            Codex <span>Remote</span>
          </h1>
          <p>
            {pair
              ? quick
                ? "Scan the QR from npm run qr, or enter the code below."
                : "Run npm run pair on your computer."
              : "Your Codex, on your machine."}
          </p>
          {pair && <PairScanner />}
          <label htmlFor="value">
            {pair ? "One-time pairing code" : "Password"}
          </label>
          <div className="field">
            {pair ? <Fingerprint size={19} /> : <LockKeyhole size={18} />}
            <input
              id="value"
              name="value"
              required
              autoComplete={pair ? "one-time-code" : "current-password"}
              autoCapitalize="none"
              spellCheck={false}
              type={pair || visible ? "text" : "password"}
              placeholder={pair ? "Enter code" : "Enter your password"}
            />
            {!pair && (
              <button
                type="button"
                aria-label="Show password"
                aria-pressed={visible}
                onClick={() => reveal(!visible)}
              >
                {visible ? <EyeOff size={19} /> : <Eye size={19} />}
              </button>
            )}
          </div>
          <Button className="w-full h-12 text-base">
            {pair ? "Pair device" : "Sign in"} <ArrowRight />
          </Button>
          {quick ? (
            <div className="trust">
              <Fingerprint size={17} /> Single use · Keep the PC pairing window open
            </div>
          ) : (
            <Button
              type="button"
              variant="secondary"
              className="w-full mt-4"
              onClick={() => {
                navigate(pair ? "/login" : "/pair");
                setPair(!pair);
                reveal(false);
                warn("");
              }}
            >
              {pair ? <ArrowLeft /> : <Link2 />}
              {pair ? "Back to sign in" : "Pair a device instead"}
            </Button>
          )}
        </form>
        {alert}
      </main>
    );
  const paths = state?.projects || [],
    count = state?.approvals.length || 0,
    home = view === "Home",
    running = room?.turn || room?.busy;
  const projects = (
    <>
      <h2>Projects</h2>
      <section>
        {paths.map((path, i) => (
          <button
            className="row"
            key={path}
            onClick={() => select(i, "History")}
          >
            <Folder />
            <span>
              {name(path)}
              <small>{path}</small>
            </span>
            {i === project ? <Check className="mint" /> : <ChevronRight />}
          </button>
        ))}
        {state && !paths.length && <p>Run setup.ps1 to authorize a project.</p>}
      </section>
    </>
  );
  const conversations = (
    <>
      <h2>
        {home ? "Recent conversations" : name(paths[project])}
        {home ? (
          <Button variant="link" onClick={() => select(project, "History")}>
            View all
          </Button>
        ) : (
          <Button disabled={!ready} onClick={create}>
            <Plus />
            New chat
          </Button>
        )}
      </h2>
      {!home && (
        <div className="field filter">
          <Search size={18} />
          <input
            aria-label="Search conversations"
            placeholder="Search loaded conversations"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </div>
      )}
      <section>
        {(home
          ? list.slice(0, 4)
          : list.filter((t) =>
              t.title.toLowerCase().includes(query.toLowerCase()),
            )
        ).map((t) => (
          <button className="row" key={t.id} onClick={() => open(t.id)}>
            <MessageSquare />
            <span>
              {t.title}
              <small>{new Date(t.updated * 1000).toLocaleString()}</small>
            </span>
            <ChevronRight />
          </button>
        ))}
        {!list.length && <p>No conversations in {name(paths[project])} yet.</p>}
        {!!list.length &&
          !home &&
          !list.some((t) =>
            t.title.toLowerCase().includes(query.toLowerCase()),
          ) && <p>No matching conversations.</p>}
      </section>
      {!home && cursor && (
        <Button
          variant="link"
          onClick={() => send({ op: "list", project, cursor })}
        >
          Load more
        </Button>
      )}
    </>
  );
  return (
    <>
      <header>
        <div>
          <button className="brand" onClick={() => select(project, "Home")}>
            <Brand />
            Codex Remote
          </button>
          <button
            aria-label="Notifications"
            onClick={() => go("Notifications")}
          >
            <Bell />
            {!!state?.notes.length && <i />}
          </button>
          <button aria-label="Settings" onClick={() => go("Settings")}>
            <Settings />
          </button>
        </div>
      </header>
      <main
        key={view}
        className={
          ["Chat", "Terminal"].includes(view)
            ? "conversation surface"
            : "surface"
        }
      >
        {!ready && (
          <p role="status">
            {online
              ? "Waiting for Codex…"
              : dropped
                ? "Reconnecting to computer…"
                : "Opening workspace…"}
          </p>
        )}
        {count > 0 && view !== "Approvals" && (
          <button className="row status" onClick={() => go("Approvals")}>
            <ShieldCheck />
            <span>
              {count} awaiting approval
              <small>Review before Codex continues</small>
            </span>
            <ChevronRight />
          </button>
        )}
        {home && (
          <>
            <button
              className="row status machine"
              onClick={() => go("Settings")}
            >
              <Monitor />
              <span>
                {state?.computer || "Computer"}
                <small>
                  <b className={ready ? "mint" : ""}>●</b>{" "}
                  {ready ? "Connected · Codex online" : "Connecting"}
                  {connections?.account === "chatgpt" ? " · ChatGPT" : ""}
                </small>
              </span>
              <ChevronRight />
            </button>
            <Sessions
              sessions={state?.live ?? []}
              terminals={state?.terminals ?? []}
              projects={paths}
              open={open}
              refresh={refreshSessions}
              connected={!!ready}
            />
            <div className="shortcuts">
              <button disabled={!ready} onClick={create}>
                <Plus />
                New chat
              </button>
              <button onClick={changes}>
                <GitCompare />
                Changes
              </button>
              <button
                onClick={() => {
                  go("Connections");
                  send({ op: "connections" });
                }}
              >
                <Cable />
                Connections
              </button>
            </div>
            {projects}
          </>
        )}
        {view === "Projects" && projects}
        {(home || view === "History") && (
          <>
            {conversations}
            {!home && (
              <div className="actions">
                <Button variant="secondary" onClick={changes}>
                  <GitCompare />
                  Changes
                </Button>
              </div>
            )}
          </>
        )}
        {(view === "Settings" || view === "Connections") && (
          <>
            <h2>{view}</h2>
            {view === "Settings" && (
              <Button
                variant="secondary"
                className="mb-4"
                onClick={() => go("Connections")}
              >
                <Cable />
                Manage connections
              </Button>
            )}
            {view === "Connections" && (
              <>
                <section>
                  <div className="row">
                    <Cable />
                    <span>
                      Connections
                      <small>
                        {connections?.local
                          ? "Manage sign-in on this computer"
                          : "Use the PC for new sign-ins"}
                      </small>
                    </span>
                    <Button
                      variant="secondary"
                      aria-label="Refresh connections"
                      onClick={() => {
                        setOAuth("");
                        send({ op: "connections" });
                      }}
                    >
                      <RefreshCw />
                    </Button>
                  </div>
                  <div className="row">
                    <Laptop />
                    <span>
                      Codex
                      <small>
                        {connections
                          ? connections.account === "chatgpt"
                            ? "Signed in with ChatGPT"
                            : connections.account
                              ? "Connected"
                              : "Signed out"
                          : "Checking account…"}
                      </small>
                    </span>
                    {connections?.local && !connections.account && (
                      <Button onClick={() => send({ op: "codexLogin" })}>
                        Sign in
                      </Button>
                    )}
                  </div>
                  {connections?.servers.map((s) => (
                    <div className="row" key={s.name}>
                      <Cable />
                      <span>
                        {s.name}
                        <small>
                          MCP ·{" "}
                          {s.authStatus === "notLoggedIn"
                            ? "Sign-in required"
                            : s.authStatus === "unsupported"
                              ? "OAuth unavailable"
                              : "Authenticated"}
                        </small>
                      </span>
                      {connections.local && s.authStatus === "notLoggedIn" && (
                        <Button
                          onClick={() => send({ op: "mcpLogin", name: s.name })}
                        >
                          Sign in
                        </Button>
                      )}
                    </div>
                  ))}
                  {oauth && (
                    <p>
                      <a
                        className="mint"
                        target="_blank"
                        rel="noreferrer"
                        href={oauth}
                      >
                        Continue in browser ↗
                      </a>
                      <small>Refresh connections after signing in.</small>
                    </p>
                  )}
                  {!connections?.servers.some(
                    (s) => s.name === "cloudflare-api",
                  ) && (
                    <div className="row">
                      <Cloud />
                      <span>
                        Cloudflare MCP
                        <small>On your PC, run npm run mcp:cloudflare</small>
                      </span>
                    </div>
                  )}
                </section>
              </>
            )}
            {view === "Settings" && (
              <>
                <section>
                  <p>
                    {state?.computer} · {ready ? "Connected" : "Offline"}
                  </p>
                  <p>
                    Active project<small>{paths[project]}</small>
                  </p>
                  <p>
                    Pair another device
                    <small>
                      Run {quick ? "npm run qr" : "npm run pair"} on your PC.
                      Keep the pairing window open until you sign in.
                    </small>
                  </p>
                  <p>Session duration · 24 hours</p>
                </section>
                <Button
                  variant="secondary"
                  className="mt-5"
                  onClick={async () => {
                    if ((await fetch("/auth/logout", { method: "POST" })).ok)
                      location.replace("/login");
                  }}
                >
                  <LogOut />
                  Sign out
                </Button>
              </>
            )}
          </>
        )}
        {view === "Notifications" && (
          <>
            <h2>Notifications</h2>
            <section>
              {state?.notes.map((n, i) => (
                <button
                  className="row"
                  key={i}
                  onClick={() => open(n.thread, n.project)}
                >
                  <Bell />
                  <span>
                    {n.text}
                    <small>
                      {name(paths[n.project])} ·{" "}
                      {new Date(n.at).toLocaleString()}
                    </small>
                  </span>
                  <ChevronRight />
                </button>
              ))}
              {!state?.notes.length && <p>No task updates yet.</p>}
            </section>
          </>
        )}
        {view === "Approvals" && (
          <>
            <h2>Approvals</h2>
            {!count && (
              <section>
                <p>No requests pending.</p>
              </section>
            )}
            {state?.approvals.map((a) => (
              <section key={a.key}>
                <p>
                  {a.kind} · {name(paths[a.project])}
                  <Button
                    variant="link"
                    onClick={() => open(a.thread, a.project)}
                  >
                    View chat
                  </Button>
                  <small>
                    Expires at {new Date(a.expires).toLocaleTimeString()}
                  </small>
                </p>
                <pre>
                  {[
                    a.cwd,
                    a.reason,
                    a.command,
                    a.network,
                    a.files,
                    a.grantRoot &&
                      "Session write access requested for " +
                        a.grantRoot +
                        ". Only single-use approvals are supported.",
                  ]
                    .filter(Boolean)
                    .join("\n") || "Review the conversation for context."}
                </pre>
                <div className="actions">
                  {["accept", "decline", "cancel"].map((decision, i) => (
                    <Button
                      disabled={
                        !ready || (!!a.grantRoot && decision === "accept")
                      }
                      variant={i ? "secondary" : "default"}
                      key={decision}
                      onClick={() =>
                        send({ op: "decide", key: a.key, decision })
                      }
                    >
                      {["Approve once", "Reject", "Cancel"][i]}
                    </Button>
                  ))}
                </div>
              </section>
            ))}
          </>
        )}
        {view === "Changes" && (
          <>
            <h2>
              Changes · {name(paths[project])}
              <Button variant="ghost" aria-label="Refresh" onClick={changes}>
                <RefreshCw />
              </Button>
            </h2>
            <section>
              <pre>
                {diff.split("\n").map((s, i) => (
                  <div
                    key={i}
                    className={
                      s.startsWith("+")
                        ? "mint"
                        : s.startsWith("-")
                          ? "removed"
                          : ""
                    }
                  >
                    {s || " "}
                  </div>
                ))}
              </pre>
            </section>
          </>
        )}
        {!room && ["Chat", "Terminal"].includes(view) && (
          <section>
            <p role="status">{error || "Opening conversation…"}</p>
            <Button variant="link" onClick={() => go("History")}>
              Back to history
            </Button>
          </section>
        )}
        {room && ["Chat", "Terminal"].includes(view) && (
          <>
            <div className="chatbar">
              <button
                aria-label="Back to history"
                onClick={() => select(project, "History")}
              >
                <ArrowLeft size={19} />
              </button>
              <div>
                <h2>{name(paths[project])}</h2>
                <small>
                  {!ready
                    ? "Offline"
                    : running
                      ? "Working"
                      : view === "Terminal"
                        ? "Command output"
                        : "Conversation"}
                </small>
              </div>
              <button
                className="tab"
                onClick={() => go(view === "Chat" ? "Terminal" : "Chat")}
              >
                {view === "Chat" ? (
                  <Terminal size={17} />
                ) : (
                  <MessagesSquare size={17} />
                )}
                {view === "Chat" ? "Terminal" : "Chat"}
              </button>
              <button aria-label="Changes" onClick={changes}>
                <GitCompare size={19} />
              </button>
            </div>
            {!room.items.length && view === "Chat" && (
              <div className="starter">
                <Brand size={56} />
                <h2>What should we work on?</h2>
                <p>Codex is ready in {name(paths[project])}.</p>
                {[
                  "Explain this project",
                  "Review my changes",
                  "Find and run the tests",
                ].map((t) => (
                  <button
                    key={t}
                    onClick={() => {
                      edit(t);
                      document.querySelector("textarea")?.focus();
                    }}
                  >
                    {t}
                    <ArrowUp size={15} />
                  </button>
                ))}
              </div>
            )}
            {view === "Terminal" &&
              !room.items.some((x) => x.type === "commandExecution") && (
                <p>No command output yet.</p>
              )}
            {room.items
              .filter((x) => view === "Chat" || x.type === "commandExecution")
              .map((x) => (
                <Message
                  key={x.id}
                  text={x.text}
                  type={x.type}
                  terminal={view === "Terminal"}
                />
              ))}
            {running && (
              <div className="thinking" role="status">
                <span /> <span /> <span /> Working
              </div>
            )}
            <div ref={bottom} className="anchor" />
            <form
              className="composer"
              onSubmit={(e) => {
                e.preventDefault();
                if (
                  (!running || room.turn) &&
                  ready &&
                  prompt.trim() &&
                  send(
                    room.turn
                      ? {
                          op: "steer",
                          thread: room.thread,
                          turn: room.turn,
                          text: prompt,
                        }
                      : { op: "ask", thread: room.thread, text: prompt },
                  )
                )
                  edit("");
              }}
            >
              <textarea
                aria-label="Prompt"
                value={prompt}
                maxLength={24000}
                onChange={(e) => edit(e.target.value)}
                placeholder={running ? "Guide this turn…" : "Message Codex"}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing &&
                    matchMedia("(pointer:fine)").matches
                  ) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              {running && prompt.trim() && (
                <Button aria-label="Steer" disabled={!ready || !room.turn}>
                  <ArrowUp />
                </Button>
              )}
              {running ? (
                <Button
                  key="stop"
                  type="button"
                  aria-label="Interrupt"
                  disabled={!ready || !room.turn}
                  onClick={() => send({ op: "stop", thread: room.thread })}
                >
                  <Square />
                </Button>
              ) : (
                <Button
                  key="send"
                  aria-label="Send"
                  disabled={!ready || !prompt.trim()}
                >
                  <ArrowUp />
                </Button>
              )}
            </form>
          </>
        )}
        {room && !["Chat", "Terminal"].includes(view) && (
          <Button
            className="mt-5"
            variant="secondary"
            onClick={() => go("Chat")}
          >
            <MessagesSquare />
            Return to chat
          </Button>
        )}
      </main>
      <nav>
        {nav.map(([title, Icon]) => (
          <button
            key={title}
            className={
              view === title ||
              (title === "History" && ["Chat", "Terminal"].includes(view))
                ? "mint"
                : ""
            }
            aria-current={view === title ? "page" : undefined}
            onClick={() => select(project, title)}
          >
            <Icon size={21} />
            {title}
            {title === "Approvals" && count > 0 && <i>{count}</i>}
          </button>
        ))}
      </nav>
      {state?.notes[0] && Date.now() - state.notes[0].at < 5000 && (
        <button
          key={state.notes[0].at}
          className="toast notice"
          onClick={() => go("Notifications")}
        >
          {state.notes[0].text}
        </button>
      )}
      {alert}
    </>
  );
}
