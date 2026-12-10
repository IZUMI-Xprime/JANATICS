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
  { id: "overview", label: "Home", icon: <IconOverview size={20} /> },
  { id: "auto", label: "Run", icon: <IconPlay size={20} /> },
  { id: "manual", label: "Move axes", icon: <IconManual size={20} /> },
  { id: "vision", label: "Camera", icon: <IconVision size={20} /> },
  { id: "recipe_io", label: "Programs", icon: <IconIO size={20} /> },
  { id: "log", label: "History", icon: <IconLog size={20} /> },
  { id: "alarms", label: "Alerts", icon: <IconBell size={20} /> },
  { id: "settings", label: "Setup", icon: <IconSettings size={20} /> },
];

export const FriendlyNav: React.FC = memo(() => {
  const { screen, setScreen, telemetry } = useHmi();
  const activeCount = (telemetry.alarms || []).length;

  return (
    <nav className="hmi-nav" aria-label="Main menu">
      {NAV_ITEMS.map((item) => (
        <button
          key={item.id}
          className={`nav-tab ${screen === item.id ? "active" : ""}`}
          onClick={() => setScreen(item.id)}
          title={item.label}
        >
          {item.icon}
          <span>{item.label}</span>
          {item.id === "alarms" && activeCount > 0 && (
            <span className="nav-dot-badge mono">{activeCount}</span>
          )}
        </button>
      ))}
    </nav>
  );
});
