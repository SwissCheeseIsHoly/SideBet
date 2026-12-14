import type { Sport } from "./sports";

export function SportShot({
  sport,
  compact = false,
}: {
  sport: Sport;
  compact?: boolean;
}) {
  const base = `./sports/${sport.id}`;
  return (
    <img
      key={sport.id}
      className="sport-shot"
      width={1440}
      height={960}
      alt={compact ? "" : sport.alt}
      fetchPriority="high"
      srcSet={`${base}-sm.webp 800w, ${base}.webp 1440w`}
      sizes={
        compact
          ? "(max-width: 760px) 55vw, 400px"
          : "(max-width: 700px) 100vw, (max-width: 1440px) 57vw, 820px"
      }
      src={`${base}.webp`}
    />
  );
}
