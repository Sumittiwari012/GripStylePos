// The printed sale sign: sunburst, banner, "SALE" and one offer circle.
const RED = "#e8383d", YELLOW = "#ffc414";
const DISPLAY = "'Anton', Impact, 'Arial Narrow Bold', sans-serif";
export const SIGN_FONT = "https://fonts.googleapis.com/css2?family=Anton&display=swap";

const point = (deg) => `${50 + 200 * Math.cos((deg * Math.PI) / 180)},${45 + 200 * Math.sin((deg * Math.PI) / 180)}`;
const RAYS = Array.from({ length: 18 }, (_, i) => `M50,45 L${point(i * 20)} L${point(i * 20 + 10)} Z`).join(" ");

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

export default function Sign({ size, banner, headline, rackCode }) {
  const [top, main, bottom] = split(headline);
  return (
    <div className="sign" style={{ position: "relative", width: `${size.w}mm`, height: `${size.h}mm`, overflow: "hidden", background: RED, color: "#fff", fontFamily: "Arial, sans-serif", textAlign: "center", lineHeight: 1.1, WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" }}>
      <svg viewBox="0 0 100 140" preserveAspectRatio="xMidYMid slice" style={{ position: "absolute", left: 0, top: 0, width: "100%", height: "100%" }}>
        <path d={RAYS} fill="#fff" opacity="0.13" />
      </svg>
      <div className="sign-body" style={{ position: "relative", padding: "1.2em 0.8em" }}>
        {banner && (
          <div style={{ background: YELLOW, color: RED, fontFamily: DISPLAY, fontSize: "2em", textTransform: "uppercase", padding: "0.15em 0.2em", margin: "0 -0.6em", transform: "rotate(-4deg)" }}>{banner}</div>
        )}
        <div style={{ fontFamily: DISPLAY, fontSize: "7.5em", lineHeight: 1.2, textShadow: "0.03em 0.05em 0 rgba(0,0,0,.2)" }}>SALE</div>
        <div style={{ width: "15.5em", height: "15.5em", margin: "0 auto", borderRadius: "50%", background: YELLOW, display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "center", fontFamily: DISPLAY, textTransform: "uppercase" }}>
          {top && <div style={{ fontSize: "2.2em" }}>{top}</div>}
          <div style={{ fontSize: main.length > 7 ? "2.6em" : main.length > 4 ? "4.4em" : "6em", maxWidth: "95%", overflowWrap: "anywhere" }}>{main}</div>
          {bottom && <div style={{ fontSize: "2.2em" }}>{bottom}</div>}
        </div>
        <div style={{ fontSize: "0.9em", fontWeight: 700, marginTop: "1.2em" }}>On selected products</div>
        <div style={{ display: "inline-block", marginTop: "0.5em", background: "#fff", color: "#000", borderRadius: "0.3em", padding: "0.15em 0.7em", fontFamily: DISPLAY, fontSize: "2em", overflowWrap: "anywhere" }}>Rack {rackCode}</div>
      </div>
    </div>
  );
}
