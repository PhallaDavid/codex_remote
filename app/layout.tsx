import "./globals.css";
import "./chat.css";
export const metadata = {
  title: "Codex Remote",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon-48.png", apple: "/icon-192.png" },
};
export const viewport = { themeColor: "#0c1014", viewportFit: "cover" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
