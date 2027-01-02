// The printed sale sign, portrait or landscape: colour on A5, black on white for the other sizes.
const FONT = "'Poppins', 'Montserrat', Arial, sans-serif";
export const SIGN_FONT = "https://fonts.googleapis.com/css2?family=Anton&family=Poppins:wght@500;700;900&display=swap";

// "Flat ₹299" -> Flat / ₹299, so the number can be printed large.
function split(text) {
  let m;
  if ((m = text.match(/^flat (.+?)( off)?$/i))) return ["Flat", m[1], m[2] ? "off" : ""];
  if ((m = text.match(/^(any \d+ for) (.+)$/i))) return [m[1], m[2], ""];
  if ((m = text.match(/^up to (.+) off$/i))) return ["Up to", m[1], "off"];
  if ((m = text.match(/^(.+) onwards$/i))) return ["", m[1], "onwards"];
  if ((m = text.match(/^(.+) to (.+)$/i))) return [`${m[1]} to`, m[2], ""];
  return ["", text, ""];
}

// A5 colour sign. Drawn as one SVG, so it scales exactly and needs no fit().
const RED = "#e8383d", YELLOW = "#ffc414";
const TALL_FONT = "'Anton', 'Oswald', Impact, sans-serif";

// Largest size up to "max" at which the text stays inside "width" (Anton letters are about half as wide as tall)
const sizeFor = (text, max, width) => Math.min(max, width / (Math.max(text.length, 1) * 0.52));

function ColourSign({ size, banner, headline, rackCode }) {
  const [top, main, bottom] = split(headline).map((t) => t.toUpperCase());
  const wide = size.w > size.h;
  // positions for upright and sideways paper; both viewBoxes have the A5 shape
  const p = wide
    ? { box: [0, -12, 567, 401], mid: 283.5, burst: [150, 190], ribbon: "0,28 567,-2 567,50 0,80", ribbonY: 40, tilt: -3, sale: [150, 245], circle: [415, 225, 135], pill: [150, 300] }
    : { box: [-11, 0, 400, 567.6], mid: 189, burst: [189, 185], ribbon: "-11,34 389,5 389,52 -11,81", ribbonY: 43, tilt: -4.1, sale: [189, 192], circle: [189, 341, 128], pill: [189, 499] };
  const [bx, by] = p.burst;
  const [cx, cy, r] = p.circle;
  const point = (deg) => `${bx + 900 * Math.cos((deg * Math.PI) / 180)},${by + 900 * Math.sin((deg * Math.PI) / 180)}`;
  // baselines inside the circle depend on which of the small words there are
  const y = top && bottom ? [-55, 40, 88] : top ? [-40, 62, 0] : bottom ? [0, 30, 82] : [0, 38, 0];
  const rackText = `Rack ${rackCode}`;
  const pillW = Math.max(170, rackText.length * 17 + 36);
  const word = { fill: "#fff", textAnchor: "middle", fontFamily: TALL_FONT };

  return (
    <svg className="sign-colour" xmlns="http://www.w3.org/2000/svg" viewBox={p.box.join(" ")} style={{ display: "block", width: `${size.w}mm`, height: `${size.h}mm`, background: RED, WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" }}>
      <rect x={p.box[0]} y={p.box[1]} width={p.box[2]} height={p.box[3]} fill={RED} />
      {Array.from({ length: 18 }, (_, i) => (
        <polygon key={i} points={`${bx},${by} ${point(i * 20)} ${point(i * 20 + 10)}`} fill="#fff" opacity="0.12" />
      ))}

      <polygon points={p.ribbon} fill={YELLOW} />
      {banner && (
        <text x={p.mid} y={p.ribbonY} transform={`rotate(${p.tilt} ${p.mid} ${p.ribbonY})`} dominantBaseline="central" {...word} fill={RED} fontSize={sizeFor(banner, 38, 350)}>
          {banner.toUpperCase()}
        </text>
      )}

      {[[4, "#000", 0.18], [0, "#fff", 1]].map(([shift, fill, opacity]) => (
        <text key={shift} x={p.sale[0] + shift} y={p.sale[1] + shift} {...word} fill={fill} opacity={opacity} fontSize="134" textLength="216" lengthAdjust="spacingAndGlyphs">SALE</text>
      ))}

      <circle cx={cx} cy={cy} r={r} fill={YELLOW} />
      {top && <text x={cx} y={cy + y[0]} {...word} fontSize={sizeFor(top, 42, r * 1.6)}>{top}</text>}
      <text x={cx} y={cy + y[1]} {...word} fontSize={sizeFor(main, top && bottom ? 96 : 112, r * 1.75)}>{main}</text>
      {bottom && <text x={cx} y={cy + y[2]} {...word} fontSize={sizeFor(bottom, 42, r * 1.5)}>{bottom}</text>}

      <rect x={p.pill[0] - pillW / 2} y={p.pill[1]} width={pillW} height="46" rx="10" fill="#fff" />
      <text x={p.pill[0]} y={p.pill[1] + 24} dominantBaseline="central" {...word} fill="#111" fontSize="32">{rackText}</text>
    </svg>
  );
}

const isA5 = (size) => Math.min(size.w, size.h) === 148 && Math.max(size.w, size.h) === 210;

export default function Sign(props) {
  return isA5(props.size) ? <ColourSign {...props} /> : <PlainSign {...props} />;
}

function PlainSign({ size, banner, headline, rackCode }) {
  const [top, main, bottom] = split(headline);
  const wide = size.w > size.h;
  const small = { fontSize: "1.7em", fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase" };
  return (
    <div className="sign" style={{ position: "relative", boxSizing: "border-box", width: `${size.w}mm`, height: `${size.h}mm`, overflow: "hidden", display: "flex", flexDirection: "column", justifyContent: "center", background: "#fff", color: "#000", fontFamily: FONT, textAlign: "center", lineHeight: 1.15 }}>
      {/* frame */}
      <div style={{ position: "absolute", left: "3mm", top: "3mm", right: "3mm", bottom: "3mm", border: "0.8mm solid #000" }} />
      <div className="sign-body" style={{ display: "flex", flexDirection: wide ? "row" : "column", alignItems: "center", justifyContent: "center", padding: "6mm" }}>
        <div style={{ flex: wide ? "1 1 0" : "none", alignSelf: wide ? "center" : "stretch", minWidth: 0 }}>
          {banner && <div style={{ fontSize: "1.15em", fontWeight: 700, letterSpacing: "0.05em", textTransform: "uppercase" }}>{banner}</div>}
          <div data-fit style={{ fontSize: wide ? "4.4em" : "5.6em", fontWeight: 900, lineHeight: 1.1 }}>SALE</div>
        </div>
        {/* divider: a line across in portrait, down the middle in landscape */}
        <div style={wide ? { alignSelf: "stretch", borderLeft: "0.6mm solid #000", margin: "0 4mm" } : { width: "70%", borderTop: "0.6mm solid #000", margin: "1.2em 0" }} />
        <div style={{ flex: wide ? "1.15 1 0" : "none", alignSelf: wide ? "center" : "stretch", minWidth: 0 }}>
          {top && <div style={small}>{top}</div>}
          <div data-fit style={{ fontSize: main.length > 7 ? "2.4em" : main.length > 4 ? "4.2em" : "5.6em", fontWeight: 900, whiteSpace: "nowrap" }}>{main}</div>
          {bottom && <div style={small}>{bottom}</div>}
        </div>
      </div>
      <div style={{ position: "absolute", right: "5mm", bottom: "4.5mm", fontSize: "0.65em", fontWeight: 500 }}>{rackCode}</div>
    </div>
  );
}
