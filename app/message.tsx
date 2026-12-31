import { memo, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy, Terminal, FileDiff } from "lucide-react";
export function Brand({ size = 36 }: { size?: number }) {
  return (
    <img
      className="mark"
      src="/icon-192.png"
      width={size}
      height={size}
      alt=""
    />
  );
}
function CopyText({ text }: { text: string }) {
  const [label, set] = useState("Copy");
  return (
    <button
      type="button"
      className="copy"
      aria-label={label}
      title={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          set("Copied");
        } catch {
          set("Select text to copy");
        }
        setTimeout(() => set("Copy"), 1800);
      }}
    >
      {label === "Copied" ? <Check size={15} /> : <Copy size={15} />}
      {label !== "Copy" && label}
    </button>
  );
}
export const Message = memo(function Message({
  text,
  type,
  terminal,
}: {
  text: string;
  type: string;
  terminal: boolean;
}) {
  const user = type === "userMessage";
  if (type === "commandExecution" || type === "fileChange") {
    const file = type === "fileChange";
    return (
      <article className="output">
        <details open={terminal}>
          <summary>
            {file ? <FileDiff size={17} /> : <Terminal size={17} />}
            <span>
              {file ? "File changes" : text.split("\n")[0] || "Command output"}
            </span>
          </summary>
          <pre>{text}</pre>
        </details>
      </article>
    );
  }
  return (
    <article className={user ? "mine" : "answer"}>
      {user ? (
        <div>{text}</div>
      ) : (
        <>
          <div className="author">
            <Brand size={28} />
            <strong>Codex</strong>
          </div>
          <div className="markdown">
            <Markdown
              remarkPlugins={[remarkGfm]}
              skipHtml
              components={{
                img: ({ alt }) => <span>{alt}</span>,
                a: ({ href, children }) =>
                  href && /^https?:\/\//i.test(href) ? (
                    <a href={href} target="_blank" rel="noopener noreferrer">
                      {children}
                    </a>
                  ) : (
                    <span>{children}</span>
                  ),
                pre: ({ children, node }) => {
                  const code = node?.children[0];
                  const value =
                    code?.type === "element" ? code.children[0] : null;
                  const lang =
                    code?.type === "element"
                      ? String(code.properties?.className || "").replace(
                          "language-",
                          "",
                        )
                      : "";
                  return (
                    <div className="snippet">
                      <div>
                        {lang || "Code"}
                        <CopyText
                          text={value?.type === "text" ? value.value : ""}
                        />
                      </div>
                      <pre>{children}</pre>
                    </div>
                  );
                },
              }}
            >
              {text}
            </Markdown>
          </div>
        </>
      )}
      {text && <CopyText text={text} />}
    </article>
  );
});
