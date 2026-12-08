import React from "react";
import { ScreenId, useHmi } from "../store/hmiStore";
import {
  IconBell,
  IconIO,
  IconLog,
  IconManual,
  IconOverview,
  IconPlay,
  IconRecipe,
  IconSettings,
  IconVision,
} from "./Icons";

const NAV_ITEMS: { id: ScreenId; label: string; icon: React.ReactNode }[] = [
  { id: "overview", label: "Overview", icon: <IconOverview size={20} /> },
  { id: "auto", label: "Auto", icon: <IconPlay size={20} /> },
  { id: "manual", label: "Manual", icon: <IconManual size={20} /> },
  { id: "vision", label: "Vision", icon: <IconVision size={20} /> },
  { id: "recipe", label: "Recipe", icon: <IconRecipe size={20} /> },
  { id: "io", label: "I/O", icon: <IconIO size={20} /> },
  { id: "alarms", label: "Alarms", icon: <IconBell size={20} /> },
  { id: "log", label: "Prod Log", icon: <IconLog size={20} /> },
  { id: "settings", label: "Settings", icon: <IconSettings size={20} /> },
];

export const NavRail: React.FC = () => {
  const { screen, setScreen, telemetry } = useHmi();
  const alarmCount = telemetry.alarms.length;

  return (
    <nav className="hmi-nav" aria-label="Primary Navigation">
      {NAV_ITEMS.map((item) => {
        const active = screen === item.id;
        return (
          <button
            key={item.id}
            className={`nav-btn ${active ? "active" : ""}`}
            onClick={() => setScreen(item.id)}
          >
            {item.icon}
            <span>
              {item.label}
              {item.id === "alarms" && alarmCount > 0 ? ` (${alarmCount})` : ""}
            </span>
          </button>
        );
      })}
    </nav>
  );
};
