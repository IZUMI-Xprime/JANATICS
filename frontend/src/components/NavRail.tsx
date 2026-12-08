import React, { memo } from "react";
import { ScreenId, useHmi } from "../store/hmiStore";
import {
  IconBell,
  IconIO,
  IconLog,
  IconManual,
  IconOverview,
  IconPlay,
  IconSettings,
  IconVision,
} from "./Icons";

const NAV_ITEMS: { id: ScreenId; label: string; icon: React.ReactNode }[] = [
  { id: "overview", label: "Overview", icon: <IconOverview size={18} /> },
  { id: "auto", label: "Auto Run", icon: <IconPlay size={18} /> },
  { id: "manual", label: "Jog", icon: <IconManual size={18} /> },
  { id: "vision", label: "Vision", icon: <IconVision size={18} /> },
  { id: "recipe_io", label: "Programs & I/O", icon: <IconIO size={18} /> },
  { id: "log", label: "History", icon: <IconLog size={18} /> },
  { id: "alarms", label: "Alarms", icon: <IconBell size={18} /> },
  { id: "settings", label: "Settings", icon: <IconSettings size={18} /> },
];

export const NavRail: React.FC = memo(() => {
  const { screen, setScreen, telemetry } = useHmi();
  const activeCount = (telemetry.alarms || []).length;

  return (
    <nav className="hmi-nav" aria-label="Main Navigation">
      {NAV_ITEMS.map((item) => {
        const active = screen === item.id;
        return (
          <button
            key={item.id}
            className={`nav-tab ${active ? "active" : ""}`}
            onClick={() => setScreen(item.id)}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.id === "alarms" && activeCount > 0 && (
              <span className="nav-dot-badge mono">{activeCount}</span>
            )}
          </button>
        );
      })}
    </nav>
  );
});
