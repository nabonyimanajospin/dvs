"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, X } from "lucide-react";
import { documentIdFromScan } from "@/lib/scanned-id";

type QrScannerProps = {
  /** Called once with the document ID found in the QR code. */
  onDetected: (documentId: string) => void;
};

const FRAME_DELAY_MS = 120; // about 8 looks a second: quick for a person, gentle on the battery
const MAX_FRAME_WIDTH = 640;

function cameraMessage(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Camera access was blocked. Allow the camera for this site, or type the document ID instead.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return "No camera was found on this device. Type the document ID instead.";
  }
  if (name === "NotReadableError") {
    return "The camera is being used by another app. Close it and try again, or type the document ID.";
  }
  return "The camera could not be started. Type the document ID instead.";
}

/** Reads a DDVS QR code with the phone's camera. Works in any modern browser (no special API needed). */
export default function QrScanner({ onDetected }: QrScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runningRef = useRef(false);
  const [state, setState] = useState<"idle" | "starting" | "scanning">("idle");
  const [message, setMessage] = useState("");
  const [cameraUsable, setCameraUsable] = useState(true);
  const [unrecognised, setUnrecognised] = useState(false);

  const stop = useCallback(() => {
    runningRef.current = false;
    if (timerRef.current) clearTimeout(timerRef.current);
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setState("idle");
  }, []);

  useEffect(() => {
    // Camera access needs a secure page (https, or localhost) and a browser that offers it.
    setCameraUsable(Boolean(window.isSecureContext && navigator.mediaDevices?.getUserMedia));
    return stop; // always release the camera when leaving the page
  }, [stop]);

  async function start() {
    setMessage("");
    setUnrecognised(false);
    setState("starting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) {
        stop();
        return;
      }
      video.srcObject = stream;
      await video.play();
      runningRef.current = true;
      setState("scanning");
      const { default: jsQR } = await import("jsqr"); // loaded only when someone scans

      const look = () => {
        if (!runningRef.current) return;
        const canvas = canvasRef.current;
        if (video.readyState >= 2 && video.videoWidth > 0 && canvas) {
          const scale = Math.min(1, MAX_FRAME_WIDTH / video.videoWidth);
          canvas.width = Math.round(video.videoWidth * scale);
          canvas.height = Math.round(video.videoHeight * scale);
          const context = canvas.getContext("2d", { willReadFrequently: true });
          if (context) {
            context.drawImage(video, 0, 0, canvas.width, canvas.height);
            const frame = context.getImageData(0, 0, canvas.width, canvas.height);
            const code = jsQR(frame.data, frame.width, frame.height, { inversionAttempts: "dontInvert" });
            if (code?.data) {
              const id = documentIdFromScan(code.data);
              if (id) {
                stop();
                onDetected(id);
                return;
              }
              setUnrecognised(true); // a QR code, but not one of ours
            }
          }
        }
        timerRef.current = setTimeout(look, FRAME_DELAY_MS);
      };
      look();
    } catch (error) {
      stop();
      setMessage(cameraMessage(error));
    }
  }

  if (!cameraUsable) {
    return (
      <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
        Camera scanning is not available here (it needs a secure https page). Scan the QR code with your phone&apos;s
        normal camera app instead, or type the document ID below.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {state === "idle" ? (
        <button type="button" className="btn btn-primary w-full gap-2 py-3 text-base" onClick={() => void start()}>
          <Camera className="h-5 w-5" aria-hidden="true" />
          Scan the QR code with your camera
        </button>
      ) : (
        <div className="space-y-2">
          <div className="relative overflow-hidden rounded-xl bg-slate-900">
            <video ref={videoRef} playsInline muted className="aspect-[4/3] w-full object-cover" aria-label="Camera view" />
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden="true">
              <div className="h-1/2 w-1/2 rounded-xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(15,23,42,0.45)]" />
            </div>
          </div>
          <p role="status" aria-live="polite" className="text-center text-sm text-slate-600">
            {state === "starting" ? "Starting the camera…" : "Point the camera at the QR code on the certificate."}
          </p>
          {unrecognised && (
            <p role="alert" className="text-center text-xs text-amber-800">
              That QR code is not a DDVS certificate. Try the code stamped on the document.
            </p>
          )}
          <button type="button" className="btn btn-outline mx-auto gap-2 text-sm" onClick={stop}>
            <X className="h-4 w-4" aria-hidden="true" />
            Cancel
          </button>
        </div>
      )}
      <canvas ref={canvasRef} className="hidden" aria-hidden="true" />
      {state === "idle" && message && (
        <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-800">
          {message}
        </p>
      )}
    </div>
  );
}
