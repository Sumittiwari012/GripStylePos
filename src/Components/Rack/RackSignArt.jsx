// The printed sale sign: black on plain white, portrait or landscape.
const FONT = "'Poppins', 'Montserrat', Arial, sans-serif";
export const SIGN_FONT = "https://fonts.googleapis.com/css2?family=Poppins:wght@500;700;900&display=swap";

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
