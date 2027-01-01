// A camera that stays on and reports every barcode or QR code it sees.
// npm i @zxing/browser @zxing/library
import { useEffect, useRef, useState } from "react";
import { BrowserMultiFormatReader } from "@zxing/browser";

const AWAY_MS = 1500; // a code must leave the picture this long before it counts again

export default function CameraScanner({ onScan }) {
  const video = useRef(null);
  const handler = useRef(onScan);
  handler.current = onScan; // always call the latest one
  const seen = useRef(new Map()); // code -> last time it was in the picture
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let controls;
    let closed = false;
    setFailed(false);

    new BrowserMultiFormatReader()
      .decodeFromConstraints({ video: { facingMode: "environment" } }, video.current, (result) => {
        if (!result || closed) return;
        const code = result.getText();
        const now = Date.now();
        const isNew = now - (seen.current.get(code) || 0) > AWAY_MS;
        seen.current.set(code, now);
        if (!isNew) return; // still holding the same label in front of the camera
        navigator.vibrate?.(80);
        handler.current(code);
      })
      .then((c) => (closed ? c.stop() : (controls = c)))
      .catch(() => !closed && setFailed(true));

    return () => {
      closed = true;
      controls?.stop();
    };
  }, [attempt]);

  return (
    <>
      <video ref={video} className="rk-camera" muted playsInline />
      {failed && (
        <div className="au-banner au-banner-warn">
          The camera could not start. Allow camera access, then try again.
          <button type="button" className="au-btn" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
        </div>
      )}
    </>
  );
}
