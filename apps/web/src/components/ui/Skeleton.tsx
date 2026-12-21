import React from "react";

export interface SkeletonProps {
  width?: string | number;
  height?: string | number;
  radius?: string;
  className?: string;
  style?: React.CSSProperties;
}

export function Skeleton({
  width = "100%",
  height = 16,
  radius,
  className = "",
  style,
}: SkeletonProps) {
  return (
    <span
      className={`ui-skeleton ${className}`}
      aria-hidden="true"
      style={{
        width,
        height,
        borderRadius: radius,
        ...style,
      }}
    />
  );
}

export function CardSkeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="ui-card" aria-hidden="true" style={{ display: "grid", gap: "0.75rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem" }}>
        <Skeleton width="52%" height={20} />
        <Skeleton width={76} height={24} radius="999px" />
      </div>
      {Array.from({ length: lines }).map((_, idx) => (
        <Skeleton key={idx} width={idx === lines - 1 ? "68%" : "100%"} height={13} />
      ))}
    </div>
  );
}

export function SlotGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div
      aria-hidden="true"
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
        gap: "0.75rem",
      }}
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="ui-card ui-card-pad-sm" style={{ display: "grid", gap: "0.5rem" }}>
          <Skeleton width="65%" height={18} />
          <Skeleton width="45%" height={14} />
          <Skeleton width="80%" height={28} radius="0.55rem" />
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({ rows = 4, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div className="ui-card" aria-hidden="true" style={{ display: "grid", gap: "0.85rem" }}>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${cols}, 1fr)`, gap: "0.75rem" }}>
        {Array.from({ length: cols }).map((_, idx) => (
          <Skeleton key={idx} height={14} width="70%" />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, rIdx) => (
        <div
          key={rIdx}
          style={{
            display: "grid",
            gridTemplateColumns: `repeat(${cols}, 1fr)`,
            gap: "0.75rem",
            paddingTop: "0.65rem",
            borderTop: "1px solid var(--border-subtle)",
          }}
        >
          {Array.from({ length: cols }).map((_, cIdx) => (
            <Skeleton key={cIdx} height={15} width={cIdx === 0 ? "85%" : "60%"} />
          ))}
        </div>
      ))}
    </div>
  );
}
