# Codex Remote

A single-owner mobile console for Codex on Windows. All signed-in devices share the same projects, conversations and authority. Use it with trusted devices and trusted repositories only.

## Install on Windows

Use PowerShell as the Windows user who runs Codex. Install Git for Windows and Node.js 22.23+ (tested with 22.23.1) or Node 24 LTS with npm. Check `node -v`, `npm.cmd -v` and `git --version`. The built-in node:sqlite driver may print an experimental warning on Node 22.

From this folder run

```powershell
.\setup.ps1
.\start.ps1
```

If local PowerShell policy blocks scripts, review the scripts first and use an execution policy permitted by your administrator. Setup checks for the npm Codex CLI, installs it if missing, checks login, runs npm ci and the production build, then asks for existing trusted project roots separated by semicolons and a new Remote password (14–512 characters, use a unique random password). Use actual repository roots for Changes. You can supply directories directly with `.\setup.ps1 -Projects @('C:\work\web','D:\work\api')`. For a standalone binary set `$env:CODEX_EXE` to its absolute codex.exe path before both setup and startup.

Open [Codex Remote](http://127.0.0.1:3000) on the PC and sign in. Keep the console running and the machine awake. Ctrl+C stops the service. There is no default password. Stop the server and rerun setup to reset the password or replace the project list. This invalidates existing sessions and pairing codes. Restart after configuration changes.

## Remote access

1. Install Tailscale on the PC and phone. Sign into the same tailnet and restrict access to your own devices through tailnet access rules. Enable HTTPS certificates when prompted. See [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve).
2. In another PowerShell window run `tailscale serve --bg http://127.0.0.1:3000`. Check `tailscale serve status`. Keep this a private Serve endpoint. Do not enable Funnel, forward ports or expose the CLI.
3. Stop the local server and start production with the exact HTTPS origin printed by Serve, for example `.\start.ps1 -Origin 'https://desktop.example-tailnet.ts.net'`. Use the default HTTPS port. The reverse proxy must preserve Host, Origin and WebSocket upgrades. The backend continues listening on IPv4 loopback.
4. Open that HTTPS URL on the phone with Tailscale connected. Use your Remote password or run `npm.cmd run pair` in another local terminal. Tap **Pair a device instead** and enter the single-use code while the pairing terminal is open. Generating another code replaces the previous one. Treat the code as a password.
5. To withdraw access, disable the corresponding Serve mapping with `tailscale serve --https=443 off` if this is the only service on that endpoint. Check status first on shared machines. Remove REMOTE_ORIGIN from the shell when returning to local-only use.

On iPhone use Safari's Share menu and **Add to Home Screen**. On Android use Chrome's **Install app** or **Add to Home screen**. Open the installed app before pairing because browser and standalone sessions may be separate. The service worker provides an offline retry page. Commands require a live connection and prompts are never automatically replayed.

## Working with Codex

- **Home** shows the PC and App Server state. **Projects** switches the active root. **History** loads conversations for that exact directory in pages of 40. Open one or choose **New chat**. Codex may only persist new threads after the first prompt.
- Send with the arrow. Desktop Enter sends and Shift+Enter inserts a line. Use the square to interrupt. **Terminal** shows Codex command output and exit codes. It has no independent shell input.
- **Approvals** displays outstanding command and file requests. Review the command, directory, reason and available file context. Approve once sends `accept`, Reject sends `decline`, Cancel sends `cancel`. Requests expire after five minutes and are cancelled. Unsupported requests fail closed. Session-wide write grants cannot be accepted here. Check `npm.cmd run audit` locally for the latest 100 decisions (Unix milliseconds, thread, item, action, truncated session digest).
- **Changes** reads Git status, unstaged and staged patches. Refresh to update. Untracked files appear by name only. Submodules are excluded. Output is bounded at 1.5 MB per Git command. The current conversation window retains up to 150 items with long text clipped. Codex manages persisted history.
- **Notifications** shows the latest 50 turn outcomes since server startup. Alerts work in the open app. There is no background push service. **Settings** signs out this browser. Closing a page does not interrupt Codex. Reconnecting restores live state where available. Check history before retrying a prompt after connection loss.

## Architecture and security boundaries

Next.js App Router, React, TypeScript, Tailwind, shadcn/ui and Lucide run behind a custom Node HTTP server. The browser talks to /auth and authenticated /live WebSockets. The [official Codex App Server](https://developers.openai.com/codex/app-server/) runs as a local child over newline-delimited JSON-RPC on stdio. The bridge initializes, lists, starts, reads and resumes threads, starts and interrupts turns and consumes item and turn events. It uses your local Codex login and passes no sandbox or approval overrides. To inspect the installed schema run `codex.cmd app-server generate-json-schema --out .schema`.

- The server checks host, exact browser origin, session, frame size and strict operation schemas. Passwords are salted with scrypt. Pairing and session tokens are stored as digests. Cookies are HttpOnly, SameSite Strict and Secure on HTTPS. Sessions expire after 24 hours. Login is limited to ten attempts per minute across devices.
- SQLite lives at `%USERPROFILE%\.codex-remote\remote.sqlite` by default. Protect this directory with your Windows account permissions. REMOTE_HOME can select a separate private data directory. Keep it outside all projects. The frontend receives neither the Codex authentication files nor the App Server account API.
- Project IDs resolve to canonical allowlisted roots on the PC. The bridge checks the thread directory and uses fixed Git arguments without a shell. This constrains the web app's direct access. Codex itself retains your configured permissions, including any broader filesystem, network, MCP or unsandboxed access. Configure a suitably restricted Windows account and Codex sandbox before remote use. A project allowlist cannot contain an unrestricted agent. Codex may run actions without prompting where its policy already permits them.
- Treat prompts, terminal output, diffs and model replies as sensitive. They can include secrets present in a project or printed by a tool. Keep credentials out of those sources. Do not authorize untrusted projects, the server's own source folder or a whole user profile. Avoid editing the same live thread from another client.

## Commands and testing

Use npm.cmd in PowerShell when npm.ps1 is blocked. After setup, use `npm run dev` locally for development. Use `npm run build` then `npm start` for production. Rebuild after source changes or switching from dev. PORT defaults to 3000. Set REMOTE_ORIGIN only in production. Never proxy the development server.

| Command | Coverage |
| --- | --- |
| npm test | Isolated SQLite auth, pairing, expiry, project checks, fixture streaming, decisions, replay, audit and interruption |
| npm run test:live | Real CLI and model, temporary working directory, read-only PowerShell output and assistant streaming |
| npm run test:browser | Production build required. Chrome or Playwright Chromium, port 31873, temporary database and Git repo, actual chat, interrupt, restart, resume, socket checks, pairing and screenshots |

Live tests use your existing login, consume model usage and create local Codex history. If Chrome is missing run `npx playwright install chromium`. Browser screenshots are saved under test-results. Approval tests inject protocol events only in tests. Production always uses the installed CLI.

## Troubleshooting

- **Waiting for Codex** — check `codex.cmd --version` and `codex.cmd login status` as the same user. Run `codex.cmd login` if needed. Check npm's global bin directory on PATH. Use CODEX_EXE for a native installation.
- **Sign-in failed** — check the selected data directory, exact origin and code expiry. Wait a minute after repeated attempts. Rerun setup if the password is lost.
- **Reconnecting** — check PC sleep settings, Tailscale connectivity, Serve status, and the exact HTTPS host. The client retries with a delay up to eight seconds. Reopen History after a server restart if the conversation was still empty.
- **Git unavailable** — verify the selected folder matches `git rev-parse --show-toplevel`, check ownership and reduce large diffs. Avoid disabling Git's safety checks.
- **Build or startup errors** — confirm the Node version, stop other instances, run `npm.cmd ci` and rebuild. Use a free PORT if necessary and update the Serve target accordingly.

## Cloudflare and MCP

From the project directory on Windows with cloudflared installed, use the production build and run

```powershell
npm.cmd run cloud
```

This starts a local server on port 3000 and a temporary [Cloudflare Quick Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/). If no projects were configured, this creates a new Codex Remote Workspace under your user profile with pairing-only access. It refuses to claim an existing folder automatically. Only start the tunnel if you intend to make the login page reachable over the internet. The URL changes on restart. Keep the console open and press Ctrl+C to stop it.

In another PowerShell window in this directory run `npm.cmd run qr` for pairing only. Keep the terminal open until sign-in. Tap **Scan QR & access** and scan the QR on your own phone or type the code at the printed address. Never share the QR, URL fragment or code. Quick Tunnel sign-in requires a pairing code. To pair the local browser at http://127.0.0.1:3000 use Pair a device instead with a fresh code. Generating a new code replaces the previous one. Quick Tunnels are for testing. For long-term use, create a named Cloudflare Tunnel with a dedicated hostname protected by an owner-only Cloudflare Access policy. Route it to http://127.0.0.1:3000, then run .\start.ps1 -Origin 'https://codex.example.com' using your actual hostname. Keep application authentication enabled. Access policy enforcement belongs at Cloudflare.

**Connections** displays Codex and MCP authentication state. Pair your browser first. The Windows dashboard can start Codex ChatGPT sign-in when signed out and OAuth for registered MCP servers that report sign-in required. Complete the provider flow on that PC and refresh Connections. Signing in to an MCP server authorizes tools for Codex. It does not grant access to the dashboard.

For the [Cloudflare API MCP server](https://developers.cloudflare.com/agents/model-context-protocol/mcp-servers-for-cloudflare/), run `npm.cmd run mcp:cloudflare` on the PC. This adds cloudflare-api to the local Codex configuration if missing or starts login for an existing matching entry. Review permissions in the browser and grant only the required scopes. If the first run only registered the server, run the command again for login. Restart the app to reload changed MCP configuration. Use `codex.cmd mcp logout cloudflare-api` to sign out.


## Pair and chat in the current directory

With the server running, use **npm.cmd run connect** in the project folder. Check the displayed path. For an unlisted directory, type SHARE only if you want all paired devices to have ongoing access. Scan the QR and press Enter to open a new terminal in that directory. Open its card under Live sessions on your phone. Existing conversations keep their original working directories. For pairing alone use **npm.cmd run qr**. If already paired, **npm.cmd run pc** skips the QR.

In another repository, point npm at this installation from the target directory with the following PowerShell command. The launcher reads npm's INIT_CWD to keep the calling folder.

    npm.cmd --prefix "$HOME\Documents\codex-remote" run connect

The Codex Remote source directory contains the code controlling your server. Only share it with trusted devices. Edits there can affect future server runs. To reconnect after a disconnect use npm.cmd run pc -- 1 resume with the correct project number to generate a fresh ticket.

## Work on the PC and control the same session from your phone

1. Start one service for both devices. For a temporary HTTPS URL use npm.cmd run cloud. The PC dashboard is http://127.0.0.1:3000. Use npm.cmd run qr in a second terminal to pair your phone. Each device needs its own code. Stop running servers before rebuilding so their JavaScript chunks stay in sync.
2. From the Codex Remote folder in PowerShell run npm.cmd run pc. This launches a new shared Codex terminal in the folder where you ran the command. Use npm.cmd run pc -- 2 to select the second project, or npm.cmd run pc -- 1 resume for the saved conversation picker. Check the directory and answer Codex's folder trust prompt yourself on the PC. Leave the terminal open.
3. On your phone choose Home, then Live sessions and the PC terminal. If no thread exists yet, start a chat in the terminal. Both sides can send messages. During a turn the arrow sends steering input for that specific turn and the square interrupts it.
4. Open Approvals on either device. The first command or file decision wins. Remote decisions are single-use. The server cancels unanswered shared requests after five minutes. Other kinds of interactive requests stay on the PC.
5. Exit the terminal to end live sharing. An independent CLI, VS Code or desktop app session cannot be taken over while it is running. Finish or interrupt that task before resuming its saved thread through the shared launcher. Only threads matching the selected authorized project are shared.

The launcher connects the native terminal to a separate IPv4 loopback socket using a single-use bearer ticket valid for 60 seconds. The local adapter relays Codex App Server JSON-RPC over stdio. No native CLI endpoint is routed through Cloudflare. Keep the data directory private. The launcher uses the most recently started service for the same database.

npm.cmd run test:desktop exercises a separate temporary project using the real Codex App Server and a protocol client. It consumes model usage. The test requests a harmless command under a restrictive test policy and rejects it if prompted. The production launcher leaves Codex policies intact.

### Finding a missing session

Home shows live sessions first. For a waiting terminal, check the folder trust prompt on the PC and start a conversation. The refresh button reloads current state and history. The history filter includes all model providers.

Run npm.cmd run share from the PC in the Codex Remote folder to pick a project. Press Enter for your current folder, enter a project number or paste a full path. Type SHARE only for a folder you want to authorize permanently for every paired device. Use /resume in that terminal to continue saved work after the previous turn finishes.

For this live upgrade the new UI uses port 31880 with REMOTE_HANDOFF=1. Existing live thread operations are forwarded to the earlier server on 127.0.0.1:3000 with the paired session. Keep that server running until those terminals close. Use this mode only with a trusted prior instance on that port using the same account database. A fresh start needs only npm.cmd run cloud. Production builds use .next-sessions.

## Navigation and refresh

The dashboard is at /. Sign-in and pairing use /login and /pair. Use /projects, /history, /approvals, /changes, /settings, /connections and /notifications for individual views. Project-specific views may include a numeric project query. Conversations have links like /chat/0/<thread-id> and /terminal/0/<thread-id>. These links require a valid device session. Never share a pairing QR or code.

In-app navigation changes browser history without restarting the connection. A full reload replaces the WebSocket and restores the view from its URL. The reconnect message only appears after an unexpected close. Unsent drafts are held in memory. Markdown output supports copy buttons and external HTTP links. Motion respects the system reduced motion preference.

The current production output directory is .next-pair. To keep older sessions open while testing the new UI, the temporary UI-only service uses REMOTE_UI_ONLY=1 and an alternate PORT with the existing trusted local backend at 127.0.0.1:31880. Do not use this mode with any other backend. A clean start after closing the previous terminals uses npm run build and npm run cloud without those variables.
