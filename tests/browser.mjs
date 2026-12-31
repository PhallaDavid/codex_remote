import { chromium } from "playwright";
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import WebSocket from "ws";
import { once } from "node:events";
const dir = mkdtempSync(join(tmpdir(), "cr-"));
process.env.REMOTE_HOME = join(dir, "db");
process.env.PORT = "31873";
delete process.env.REMOTE_ORIGIN;
const { configure, token, pair } = await import("../store.mjs");
const pw = token(),
  root = join(dir, "sample");
mkdirSync(root);
execFileSync("git", ["init", "-q"], { cwd: root });
writeFileSync(join(root, "hello.txt"), "test diff");
execFileSync("git", ["add", "hello.txt"], { cwd: root });
configure(pw, [root, dir + "/sample"]);
const launch = () =>
  spawn(process.execPath, ["server.mjs"], { stdio: "inherit" });
let server = launch();
const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
let browser, page;
try {
  browser = await chromium.launch({
    executablePath: existsSync(chrome) ? chrome : undefined,
  });
  const url = "http://127.0.0.1:31873";
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(url)).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 300));
  }
  page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const rejected = async (origin, cookie = "") => {
    const ws = new WebSocket(url.replace("http", "ws") + "/live", {
      origin,
      headers: { cookie },
    });
    await Promise.race([
      once(ws, "error"),
      once(ws, "open").then(() => assert.fail("Unauthorized upgrade")),
    ]);
  };
  await rejected(url);
  let connections = 0;
  page.on("websocket", () => connections++);
  await page.addInitScript(() => {
    window.WebSocket = class extends WebSocket {
      constructor(...args) {
        super(...args);
        window.active = this;
      }
    };
  });
  page.on("pageerror", (e) => console.log(e.message));
  page.on("websocket", (ws) =>
    ws.on("framereceived", ({ payload }) => {
      const m = JSON.parse(payload);
      if (m.type === "error") console.log(m.text);
    }),
  );
  page.setDefaultTimeout(15000);
  await page.goto(url);
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  await page.locator("input").waitFor();
  await page.screenshot({ path: "test-results/login.png" });
  await page.locator("input").fill(pw);
  await click("Sign in");
  await page.getByText(/Connected/).waitFor();
  await page.screenshot({ path: "test-results/home.png" });
  const { ticket } = await import("../desktop.mjs");
  const { refreshProjects } = await import("./../store.mjs");
  refreshProjects();
  const access = ticket(0);
  const terminal = new WebSocket(access.url, {
    headers: { Authorization: "Bearer " + access.key },
  });
  await once(terminal, "open");
  await page.getByText("Waiting for a conversation").waitFor();
  await page.screenshot({ path: "test-results/waiting.png" });
  const request = (id, method, params) =>
    terminal.send(JSON.stringify({ id, method, params }));
  terminal.on("message", (raw) => {
    const m = JSON.parse(raw);
    if (m.id === 1 && m.result) {
      terminal.send(JSON.stringify({ method: "initialized" }));
      request(2, "thread/start", { cwd: access.cwd });
    }
  });
  request(1, "initialize", {
    clientInfo: { name: "codex_cli_rs", version: "0.180.0" },
  });
  await page.locator(".liveCard").first().waitFor();
  await page.screenshot({ path: "test-results/live.png" });
  await page.locator(".liveCard").first().click();
  await page.locator("textarea").waitFor();
  terminal.close();
  await page.getByText("Share a terminal from your PC").waitFor();
  console.log("Shared terminal waiting, live chat and disconnect passed");
  await rejected(
    "https://example.org",
    "remote=" + (await page.context().cookies())[0].value,
  );
  await click("Projects");
  await page.locator(".row").first().click();
  await click("Changes");
  await page.getByText(/test diff/).waitFor();
  await click("History");
  await click("New chat");
  const prompt = page.locator("textarea");
  await prompt.waitFor();
  const chatUrl = page.url();
  assert.match(chatUrl, /\/chat\/0\/[0-9a-f-]+$/);
  await page.screenshot({ path: "test-results/empty-chat.png" });
  await click("Terminal");
  assert.match(page.url(), /\/terminal\/0\//);
  await page.reload();
  await page.getByText("No command output yet.").waitFor();
  await page.goBack();
  await prompt.waitFor();
  assert.equal(page.url(), chatUrl);
  await page.goForward();
  await page.getByText("No command output yet.").waitFor();
  await click("Chat");
  await page.reload();
  await prompt.waitFor();
  assert.equal(page.url(), chatUrl);
  console.log("Chat and terminal routes, reload, Back and Forward passed");
  console.log("login, project, Git, create passed");
  await page.evaluate(() => window.active.close());
  await page.getByText(/Reconnecting/).waitFor();
  await page.getByText(/Reconnecting/).waitFor({ state: "hidden" });
  assert.ok(connections >= 2);
  console.log("origin, session, reconnect passed");
  await prompt.fill("Reply with only the word ORCHID. Do not use tools.");
  await click("Send");
  await page
    .locator("article strong")
    .getByText("Codex", { exact: true })
    .first()
    .waitFor({ timeout: 100000 });
  await page
    .locator("article")
    .last()
    .getByText("ORCHID", { exact: true })
    .waitFor();
  await page.getByLabel("Send", { exact: true }).waitFor();
  console.log("real response passed");
  await page.screenshot({ path: "test-results/mobile-chat.png" });
  await prompt.fill("Count from one to 100 in words without tools.");
  await click("Send");
  await click("Interrupt");
  await page.getByText("Turn interrupted").first().waitFor();
  console.log("interrupt passed");
  await page.setViewportSize({ width: 1350, height: 850 });
  await page.screenshot({ path: "test-results/chat.png" });
  server.kill();
  await once(server, "exit");
  server = launch();
  await page.getByText(/Reconnecting/).waitFor({ state: "hidden" });
  await click("History");
  await page.locator("section .row").first().click();
  await page.locator("article").getByText("ORCHID", { exact: true }).waitFor();
  console.log("real resume passed");
  await click("Settings");
  await click("Sign out");
  await click("Pair a device instead");
  await page.locator("input").fill(pair());
  await click("Pair device");
  await page.getByText(/Connected/).waitFor();
  console.log("pair passed");
} catch (e) {
  console.log((await page?.locator("body").innerText())?.slice(-450));
  throw e;
} finally {
  await browser?.close();
  server.kill();
}
