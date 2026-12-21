import { useEffect, useState } from "react";
import Mascot from "../components/Mascot";
import RiveMascot, { RIVE_ACTS, RIVE_MOODS, type RiveAct, type RiveMood } from "../components/RiveMascot";

const SIZES = [48, 96, 160];

export default function MascotLab() {
  const [mood, setMood] = useState<RiveMood>("MoodIdle");
  const [act, setAct] = useState<RiveAct | undefined>();
  const [n, setN] = useState(0);
  const [size, setSize] = useState(160);
  useEffect(() => { document.getElementById("boot-splash")?.remove(); }, []);
  const pick = (a: RiveAct) => { setMood("MoodIdle"); setAct(a); setN((x) => x + 1); };
  const row = { display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 } as const;
  const btn = (on: boolean) => "btn sm" + (on ? "" : " secondary");

  return (
    <div className="pad" style={{ overflowY: "auto", height: "100%" }}>
      <h1 className="h1">Mascot lab</h1>
      <div style={{ display: "grid", placeItems: "center", height: 260, margin: "12px 0", background: "#fff", borderRadius: 16 }}>
        <RiveMascot key={size} mood={mood} act={act} actKey={n} size={size} late={Infinity} fallback={<Mascot size={size} />} />
      </div>
      <div style={row}>
        {SIZES.map((s) => <button key={s} className={btn(s === size)} onClick={() => setSize(s)}>{s}px</button>)}
      </div>
      <b style={{ display: "block", marginTop: 16 }}>Moods</b>
      <div style={row}>
        {RIVE_MOODS.map((m) => (
          <button key={m} className={btn(!act && m === mood)} onClick={() => { setAct(undefined); setMood(m); }}>{m}</button>
        ))}
      </div>
      <b style={{ display: "block", marginTop: 16 }}>Reactions</b>
      <div style={row}>
        {RIVE_ACTS.map((a) => <button key={a} className={btn(a === act)} onClick={() => pick(a)}>{a}</button>)}
      </div>
    </div>
  );
}
