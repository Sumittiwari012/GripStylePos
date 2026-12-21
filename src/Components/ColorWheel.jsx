import React, { useState } from 'react';

// hue 0-360, saturation and brightness 0-1
const toHex = ({ h, s, v }) => '#' + [5, 3, 1].map((n) => {
  const k = (n + h / 60) % 6;
  return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))).toString(16).padStart(2, '0');
}).join('');

const toHsv = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const v = Math.max(r, g, b);
  const d = v - Math.min(r, g, b);
  let h = 0;
  if (d) h = v === r ? (g - b) / d : v === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: v ? d / v : 0, v };
};

export default function ColorWheel({ value, onChange }) {
  const [last, setLast] = useState(() => toHsv(value));
  // Keep the marker where it was dragged; re-read only if the colour changed elsewhere (swatch, reset)
  const hsv = toHex(last) === value.toLowerCase() ? last : toHsv(value);

  const update = (next) => {
    setLast(next);
    onChange(toHex(next));
  };

  const pick = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    const radius = box.width / 2;
    const x = e.clientX - box.left - radius;
    const y = e.clientY - box.top - radius;
    update({
      h: (Math.atan2(x, -y) * 180 / Math.PI + 360) % 360,
      s: Math.min(1, Math.hypot(x, y) / radius),
      v: hsv.v || 1
    });
  };

  const onKeyDown = (e) => {
    const step = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, 0.05], ArrowDown: [0, -0.05] }[e.key];
    if (!step) return;
    e.preventDefault();
    update({ h: (hsv.h + step[0] + 360) % 360, s: Math.max(0, Math.min(1, hsv.s + step[1])), v: hsv.v });
  };

  const angle = hsv.h * Math.PI / 180;

  return (
    <div className="pos-wheel-box">
      <div
        className="pos-wheel"
        tabIndex={0}
        role="group"
        aria-label="Colour wheel. Left and right change the colour, up and down change its strength."
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); pick(e); }}
        onPointerMove={(e) => { if (e.buttons & 1) pick(e); }}
        onKeyDown={onKeyDown}
      >
        <span style={{ left: `${50 + 50 * hsv.s * Math.sin(angle)}%`, top: `${50 - 50 * hsv.s * Math.cos(angle)}%`, background: value }} />
      </div>
      <input
        type="range" min="30" max="100" aria-label="Brightness"
        value={Math.round(hsv.v * 100)}
        onChange={(e) => update({ ...hsv, v: Number(e.target.value) / 100 })}
      />
    </div>
  );
}
