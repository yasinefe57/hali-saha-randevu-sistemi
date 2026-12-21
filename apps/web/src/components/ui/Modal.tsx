"use client";

import React, { useEffect } from "react";
import { CloseIcon } from "./Icons";

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  size?: "sm" | "md" | "lg";
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export function Modal({
  open,
  onClose,
  title,
  description,
  size = "md",
  footer,
  children,
}: ModalProps) {
  useEffect(() => {
    if (!open) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const sizeClass = size === "sm" ? "ui-modal-sm" : size === "lg" ? "ui-modal-lg" : "";

  return (
    <div
      className="ui-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title ?? "Pencere"}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className={`ui-modal-dialog ${sizeClass}`}>
        {title || description ? (
          <div className="ui-modal-header">
            <div>
              {title ? <h3 className="ui-modal-title">{title}</h3> : null}
              {description ? <p className="ui-modal-desc">{description}</p> : null}
            </div>
            <button
              type="button"
              className="icon-btn"
              onClick={onClose}
              aria-label="Kapat"
              style={{ width: 34, height: 34 }}
            >
              <CloseIcon size={16} />
            </button>
          </div>
        ) : null}
        <div className="ui-modal-body">{children}</div>
        {footer ? <div className="ui-modal-footer">{footer}</div> : null}
      </div>
    </div>
  );
}
