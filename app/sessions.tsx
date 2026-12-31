import {
  Laptop,
  ArrowUpRight,
  Radio,
  Terminal,
  RefreshCw,
  MonitorOff,
  CircleAlert,
} from "lucide-react";
export type TerminalState = { project: number; id: string; status: string };
type Session = {
  thread: string;
  project: number;
  title: string;
  running: boolean;
  pc: boolean;
};
const help: Record<string, string> = {
  waiting:
    "Check the folder trust prompt on your PC, then send a message in the shared terminal.",
  outside:
    "The open thread belongs to a different folder. Launch the correct project with npm run share on the PC.",
  busy: "This conversation is already open elsewhere. Finish the active turn before switching.",
  unsupported: "This version of Codex returned an unsupported conversation ID.",
};
export function Sessions({
  sessions,
  terminals,
  projects,
  open,
  refresh,
  connected,
}: {
  sessions: Session[];
  terminals: TerminalState[];
  projects: string[];
  open: (id: string, p: number) => void;
  refresh: () => void;
  connected: boolean;
}) {
  const waiting = terminals.filter((t) => t.status !== "attached");
  const label = (project: number) => projects[project]?.split(/[\\/]/).pop();
  return (
    <div className="sessions">
      <div className="sessionHeading">
        <h2>Live sessions</h2>
        <span>{sessions.length}</span>
        <button aria-label="Refresh sessions" onClick={refresh}>
          <RefreshCw size={17} />
        </button>
      </div>
      {sessions.map((s) => (
        <button
          key={s.thread}
          className="liveCard"
          onClick={() => open(s.thread, s.project)}
        >
          <div className="source">
            <Radio size={17} />
            {s.pc ? "PC terminal" : "Web session"}
            <span>
              {!connected ? "Offline" : s.running ? "Running" : "Ready"}
            </span>
          </div>
          <div className="liveTitle">{s.title}</div>
          <div className="footline">
            {label(s.project)}
            <ArrowUpRight size={18} />
          </div>
        </button>
      ))}
      {waiting.map((t) => (
        <div key={t.id} className="waiting">
          <div className="source">
            {t.status === "waiting" ? (
              <Laptop size={18} />
            ) : (
              <CircleAlert size={18} />
            )}
            PC terminal<span>{connected ? "Connected" : "Offline"}</span>
          </div>
          <h3>
            {t.status === "waiting"
              ? "Waiting for a conversation"
              : "Check your terminal"}
          </h3>
          <small>{label(t.project)}</small>
          <p>{help[t.status]}</p>
        </div>
      ))}
      {!sessions.length && !waiting.length && (
        <div className="idle">
          <div className="source">
            <MonitorOff size={17} />
            PC terminal<span>{connected ? "Not linked" : "Offline"}</span>
          </div>
          <h3>
            {connected
              ? "Share a terminal from your PC"
              : "Waiting for your computer"}
          </h3>
          {connected && (
            <>
              <p>
                In the Codex Remote folder, run this command and choose your
                project.
              </p>
              <div className="command">
                <Terminal size={18} />
                <code>npm run share</code>
              </div>
            </>
          )}
        </div>
      )}
      <details className="guide">
        <summary>Why isn’t my Codex session here?</summary>
        <p>
          Only terminals launched through Codex Remote share live prompts and
          approvals. The desktop app, VS Code and regular terminals run
          separately.
        </p>
        <p>
          To continue saved work, finish the turn on the PC first. Choose the
          same project in <code>npm run share</code> and use{" "}
          <code>/resume</code> in the shared terminal.
        </p>
      </details>
    </div>
  );
}
