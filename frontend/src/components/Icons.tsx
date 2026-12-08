import React from "react";

interface IconProps {
  size?: number;
  className?: string;
}

const baseProps = (size: number) => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "square" as const,
  strokeLinejoin: "miter" as const,
});

export const IconOverview: React.FC<IconProps> = ({ size = 18 }) => (
  <svg {...baseProps(size)}>
    <rect x="3" y="3" width="8" height="8" />
    <rect x="13" y="3" width="8" height="8" />
    <rect x="3" y="13" width="8" height="8" />
    <rect x="13" y="13" width="8" height="8" />
  </svg>
);

export const IconPlay: React.FC<IconProps> = ({ size = 18 }) => (
  <svg {...baseProps(size)}>
    <polygon points="6 4 20 12 6 20 6 4" />
  </svg>
);

export const IconPause: React.FC<IconProps> = ({ size = 18 }) => (
  <svg {...baseProps(size)}>
    <rect x="6" y="4" width="4" height="16" />
    <rect x="14" y="4" width="4" height="16" />
  </svg>
);

export const IconStop: React.FC<IconProps> = ({ size = 18 }) => (
  <svg {...baseProps(size)}>
    <rect x="5" y="5" width="14" height="14" />
  </svg>
);

export const IconReset: React.FC<IconProps> = ({ size = 18 }) => (
  <svg {...baseProps(size)}>
    <polyline points="1 4 1 10 7 10" />
    <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
  </svg>
);

export const IconManual: React.FC<IconProps> = ({ size = 18 }) => (
  <svg {...baseProps(size)}>
    <path d="M12 2v20M2 12h20" />
    <polyline points="9 5 12 2 15 5" />
    <polyline points="9 19 12 22 15 19" />
  </svg>
);

export const IconVision: React.FC<IconProps> = ({ size = 18 }) => (
  <svg {...baseProps(size)}>
    <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

export const IconIO: React.FC<IconProps> = ({ size = 18 }) => (
  <svg {...baseProps(size)}>
    <rect x="4" y="4" width="16" height="16" />
    <line x1="9" y1="9" x2="15" y2="9" />
    <line x1="9" y1="15" x2="15" y2="15" />
    <line x1="2" y1="9" x2="4" y2="9" />
    <line x1="20" y1="9" x2="22" y2="9" />
  </svg>
);

export const IconBell: React.FC<IconProps> = ({ size = 18 }) => (
  <svg {...baseProps(size)}>
    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
    <path d="M13.73 21a2 2 0 0 1-3.46 0" />
  </svg>
);

export const IconSettings: React.FC<IconProps> = ({ size = 18 }) => (
  <svg {...baseProps(size)}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);

export const IconLog: React.FC<IconProps> = ({ size = 18 }) => (
  <svg {...baseProps(size)}>
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <polyline points="14 2 14 8 20 8" />
    <line x1="8" y1="13" x2="16" y2="13" />
    <line x1="8" y1="17" x2="16" y2="17" />
  </svg>
);

export const IconLock: React.FC<IconProps> = ({ size = 16 }) => (
  <svg {...baseProps(size)}>
    <rect x="5" y="11" width="14" height="10" />
    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </svg>
);

export const IconHome: React.FC<IconProps> = ({ size = 18 }) => (
  <svg {...baseProps(size)}>
    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    <polyline points="9 22 9 12 15 12 15 22" />
  </svg>
);

export const IconArrowLeft: React.FC<IconProps> = ({ size = 16 }) => (
  <svg {...baseProps(size)}>
    <line x1="19" y1="12" x2="5" y2="12" />
    <polyline points="12 19 5 12 12 5" />
  </svg>
);

export const IconArrowRight: React.FC<IconProps> = ({ size = 16 }) => (
  <svg {...baseProps(size)}>
    <line x1="5" y1="12" x2="19" y2="12" />
    <polyline points="12 5 19 12 12 19" />
  </svg>
);
