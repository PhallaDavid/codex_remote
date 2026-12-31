import { useEffect, useRef, useState } from "react";
import { ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";

export function PairScanner() {
  const [active, setActive] = useState(false);
  const [error, setError] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const view = video.current;
    if (!active || !view) return;
    let closed = false;
    let camera: MediaStream | undefined;
    let timer: number;
    const stop = () => {
      closed = true;
      window.clearTimeout(timer);
      camera?.getTracks().forEach((track) => track.stop());
      view.srcObject = null;
    };
    const cancel = () => {
      stop();
      setActive(false);
    };
    window.addEventListener("pagehide", cancel);
    async function start(element: HTMLVideoElement) {
      camera = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
      });
      if (closed) return stop();
      element.srcObject = camera;
      await element.play();
      const { default: decode } = await import("jsqr");
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      function scan() {
        if (closed) return;
        const w = element.videoWidth,
          h = element.videoHeight;
        if (w && h && element.readyState >= 2) {
          const size = Math.min(w, h);
          const n = Math.min(size, 720);
          if (canvas.width !== n) canvas.width = canvas.height = n;
          ctx.drawImage(
            element,
            (w - size) / 2,
            (h - size) / 2,
            size,
            size,
            0,
            0,
            n,
            n,
          );
          const result = decode(ctx.getImageData(0, 0, n, n).data, n, n);
          if (result) {
            const prefix = location.origin + "/#pair=";
            const code = result.data.slice(prefix.length);
            const form = element.closest("form");
            const input = form?.querySelector<HTMLInputElement>(
              'input[name="value"]',
            );
            cancel();
            if (
              !result.data.startsWith(prefix) ||
              !/^[a-f0-9]{16}$/.test(code) ||
              !input ||
              !form
            ) {
              setError("Scan a pairing QR code for this site.");
              return;
            }
            input.value = code;
            form.requestSubmit();
            return;
          }
        }
        timer = window.setTimeout(scan, 160);
      }
      scan();
    }
    start(view).catch(() => {
      if (closed) return;
      cancel();
      setError(
        "Camera unavailable. Allow camera access or enter the code below.",
      );
    });
    return () => {
      window.removeEventListener("pagehide", cancel);
      stop();
    };
  }, [active]);
  return (
    <div className="mb-5">
      {active && (
        <video
          ref={video}
          muted
          playsInline
          className="mb-3 aspect-square w-full rounded-xl bg-black object-cover"
          aria-label="Center the pairing QR code in the camera"
        />
      )}
      <Button
        type="button"
        className="w-full h-12"
        onClick={() => {
          setError("");
          setActive(!active);
        }}
      >
        <ScanLine /> {active ? "Cancel scan" : "Scan QR & access"}
      </Button>
      {error && (
        <div role="alert" className="mt-2 text-sm text-red-300">
          {error}
        </div>
      )}
    </div>
  );
}
