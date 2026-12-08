import React from "react";
import { IconLock } from "./Icons";

interface PanelProps {
  title: string;
  right?: React.ReactNode;
  locked?: boolean;
  className?: string;
  bodyClassName?: string;
  style?: React.CSSProperties;
  bodyStyle?: React.CSSProperties;
  children: React.ReactNode;
}

/**
 * Standard ISA-101 HMI Panel with 32px uppercase title bar,
 * optional lock indicator, and right-aligned action slot.
 */
export const Panel: React.FC<PanelProps> = ({
  title,
  right,
  locked = false,
  className = "",
  bodyClassName = "",
  style,
  bodyStyle,
  children,
}) => {
  return (
    <section className={`panel ${className}`} style={style}>
      <header className="panel-head">
        <div className="panel-title-wrap">
          <span className="panel-title">{title}</span>
          {locked && (
            <span
              title="Engineer unlock required to edit"
              style={{ display: "inline-flex", alignItems: "center", color: "var(--text-dim)" }}
            >
              <IconLock size={13} />
            </span>
          )}
        </div>
        {right && <div className="panel-actions">{right}</div>}
      </header>
      <div className={`panel-body ${bodyClassName}`} style={bodyStyle}>
        {children}
      </div>
    </section>
  );
};
