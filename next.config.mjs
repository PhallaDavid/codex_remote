export default {
  distDir: ".next-pair",
  async rewrites() {
    return [
      "login",
      "pair",
      "projects",
      "history",
      "chat",
      "terminal",
      "changes",
      "approvals",
      "settings",
      "connections",
      "notifications",
      "chat/:project/:thread",
      "terminal/:project/:thread",
    ].map((path) => ({ source: "/" + path, destination: "/" }));
  },
  outputFileTracingRoot: process.cwd(),
  turbopack: { root: process.cwd() },
  devIndicators: false,
};
