"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Live barcode reading from the phone's back camera. Uses ZXing (pure JS,
 * loaded only when the camera starts) rather than the browser's own
 * BarcodeDetector, which iPhone Safari doesn't have. Reads the codes on
 * bottles (UPC-A/E, EAN-13/8) and calls onCode once.
 */
export function BarcodeCamera({ onCode, onUnavailable }: { onCode: (code: string) => void; onUnavailable: (why: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const done = useRef(false);
  // Latest callbacks without restarting the camera when the parent re-renders.
  const handlers = useRef({ onCode, onUnavailable });
  useEffect(() => {
    handlers.current = { onCode, onUnavailable };
  });

  useEffect(() => {
    let stop: (() => void) | null = null;
    let cancelled = false;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        handlers.current.onUnavailable("This browser can't use the camera here. Type the barcode number instead.");
        return;
      }
      try {
        const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
          import("@zxing/browser"),
          import("@zxing/library"),
        ]);
        if (cancelled || !videoRef.current) return;
        const hints = new Map<unknown, unknown>([
          [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.UPC_A, BarcodeFormat.EAN_13, BarcodeFormat.UPC_E, BarcodeFormat.EAN_8]],
          [DecodeHintType.TRY_HARDER, true],
        ]);
        const reader = new BrowserMultiFormatReader(hints as Map<never, never>, { delayBetweenScanAttempts: 150 });
        const controls = await reader.decodeFromConstraints(
          { audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } },
          videoRef.current,
          (result, _err, ctl) => {
            if (!result || done.current) return;
            done.current = true;
            ctl.stop();
            navigator.vibrate?.(60);
            handlers.current.onCode(result.getText());
          }
        );
        if (cancelled) controls.stop();
        else {
          stop = () => controls.stop();
          setReady(true);
        }
      } catch (err) {
        if (cancelled) return;
        const name = (err as { name?: string })?.name;
        handlers.current.onUnavailable(
          name === "NotAllowedError"
            ? "Camera access is off for this site. Allow it in your browser settings, or type the barcode number."
            : name === "NotFoundError" || name === "OverconstrainedError"
              ? "No camera found. Type the barcode number instead."
              : "Couldn't start the camera. Type the barcode number instead."
        );
      }
    })();
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  return (
    <div className="relative overflow-hidden rounded-2xl bg-black">
      <video ref={videoRef} muted playsInline autoPlay aria-label="Camera view" className="aspect-[4/3] w-full object-cover" />
      {/* Aim guide */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-8 top-1/2 h-24 -translate-y-1/2 rounded-xl border-2 border-white/80" />
      <p aria-live="polite" className="absolute inset-x-0 bottom-0 bg-black/60 px-3 py-2 text-center text-sm text-white">
        {ready ? "Point at the barcode on the bottle." : "Starting the camera…"}
      </p>
    </div>
  );
}
