import React from "react";

export type CardVariant = "glass" | "solid" | "bento" | "highlight";
export type CardPadding = "none" | "sm" | "md" | "lg";

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: CardVariant;
  padding?: CardPadding;
  hoverable?: boolean;
}

export function Card({
  variant = "glass",
  padding = "md",
  hoverable = false,
  className = "",
  children,
  ...rest
}: CardProps) {
  const classes = [
    "ui-card",
    variant === "solid" ? "ui-card-solid" : "",
    variant === "bento" ? "ui-card-bento" : "",
    variant === "highlight" ? "ui-card-bento ui-card-highlight" : "",
    padding !== "md" ? `ui-card-pad-${padding}` : "",
    hoverable ? "hover-lift" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={classes} {...rest}>
      {children}
    </div>
  );
}
