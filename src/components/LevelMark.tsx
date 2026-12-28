export function LevelMark({ level, size = 22 }: { level: number; size?: number }) {
  return (
    <span className={"lmark m" + level} style={{ width: size, height: size, fontSize: Math.round(size * 0.46) }} aria-hidden="true">
      <span className="lmark__no">{level}</span>
    </span>
  );
}
