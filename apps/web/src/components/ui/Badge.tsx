import React from "react";

export type BadgeVariant = "emerald" | "amber" | "danger" | "sky" | "neutral";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  dot?: boolean;
}

export function Badge({
  variant = "emerald",
  dot = false,
  className = "",
  children,
  ...rest
}: BadgeProps) {
  const classes = ["ui-badge", `ui-badge-${variant}`, className].filter(Boolean).join(" ");

  return (
    <span className={classes} {...rest}>
      {dot ? <span className="ui-badge-dot" aria-hidden="true" /> : null}
      {children}
    </span>
  );
}
