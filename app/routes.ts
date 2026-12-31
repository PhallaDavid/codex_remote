const pages = [
  "Home",
  "Projects",
  "History",
  "Chat",
  "Terminal",
  "Changes",
  "Approvals",
  "Settings",
  "Connections",
  "Notifications",
  "Login",
  "Pair",
];
export function routePath(page: string, project = 0, thread = "") {
  const base = page === "Home" ? "/" : "/" + page.toLowerCase();
  if ((page === "Chat" || page === "Terminal") && thread)
    return base + "/" + project + "/" + thread;
  return project ? base + "?project=" + project : base;
}
export function readRoute() {
  const [path, p, thread] = location.pathname.split("/").slice(1);
  const page = pages.find((x) => x.toLowerCase() === path) || "Home";
  const project = Number(
    p ?? new URLSearchParams(location.search).get("project"),
  );
  const valid = Number.isSafeInteger(project) && project >= 0 ? project : 0;
  if (page === "Chat" || page === "Terminal") {
    if (
      !thread ||
      !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(thread)
    )
      return { page: "History", project: valid, thread: "" };
    return { page, project: valid, thread };
  }
  return { page, project: valid, thread: "" };
}
export function navigate(path: string, replace = false) {
  if (location.pathname + location.search !== path)
    window.history[replace ? "replaceState" : "pushState"](null, "", path);
}
