import { isAbsolute } from "node:path";
import { realpathSync, statSync } from "node:fs";
import { projects, addProject } from "./store.mjs";

export function launchFolder(env = process.env) {
  return realpathSync.native(
    (env.npm_lifecycle_event && env.INIT_CWD) || process.cwd(),
  );
}

export async function chooseProject(mode, rl, current = launchFolder()) {
  const pick = mode === "choose";
  if (pick) projects.forEach((p, i) => console.log(i + 1, p));
  if (pick || mode === "current" || mode === "connect")
    console.log("Current folder:", current);
  while (true) {
    const raw = pick
      ? (
          await rl.question(
            "Enter = current folder, or type a number, full path or Q to quit: ",
          )
        ).trim()
      : mode;
    if (/^q$/i.test(raw)) return null;
    if (/^\d+$/.test(raw)) {
      const index = Number(raw) - 1;
      if (projects[index]) return index;
      if (!pick) throw Error("Choose an existing project number.");
      console.log("Choose a number shown above.");
      continue;
    }
    const path = !raw || !pick ? current : raw.replace(/^"|"$/g, "");
    if (!isAbsolute(path)) {
      console.log("Paste the full folder path.");
      continue;
    }
    try {
      const folder = realpathSync.native(path);
      if (!statSync(folder).isDirectory())
        throw Error("Select a folder, not a file.");
      const index = projects.indexOf(folder);
      if (index >= 0) return index;
      console.log(
        "All paired devices will have ongoing access to Codex and its conversations in:",
        folder,
      );
      const reply = await rl.question(
        "Type SHARE to authorize this folder or press Enter to cancel: ",
      );
      if (reply.trim() !== "SHARE") return null;
      return addProject(folder);
    } catch (e) {
      if (e.code === "ABORT_ERR" || !pick) throw e;
      console.log(
        e.code
          ? "Cannot open that folder. Check the path and permissions."
          : e.message,
      );
    }
  }
}
