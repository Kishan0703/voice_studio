import styles from "./voice-mark.module.css";
import type { CSSProperties } from "react";

export function VoiceMark({
  compact = false,
}: {
  readonly compact?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className={`${styles["mark"]} ${
        compact ? styles["compact"] : styles["full"]
      }`}
    >
      {[8, 17, 12, 6].map((height, index) => (
        <i
          key={`${height}-${index}`}
          style={{
            "--bar-height": `${compact ? Math.max(5, height - 2) : height}px`,
            "--bar-delay": `${index * 55}ms`,
          } as CSSProperties}
        />
      ))}
    </span>
  );
}
