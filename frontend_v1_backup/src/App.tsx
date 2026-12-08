import React from "react";
import { ActionStrip } from "./components/ActionStrip";
import { NavRail } from "./components/NavRail";
import { PinModal } from "./components/PinModal";
import { TopBar } from "./components/TopBar";
import { AlarmsScreen } from "./screens/AlarmsScreen";
import { AutoScreen } from "./screens/AutoScreen";
import { IoDiagnosticsScreen } from "./screens/IoDiagnosticsScreen";
import { ManualScreen } from "./screens/ManualScreen";
import { OverviewScreen } from "./screens/OverviewScreen";
import { ProductionLogScreen } from "./screens/ProductionLogScreen";
import { RecipeScreen } from "./screens/RecipeScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { VisionScreen } from "./screens/VisionScreen";
import { HmiProvider, useHmi } from "./store/hmiStore";

const ScreenHost: React.FC = () => {
  const { screen, bannerFeedback, clearFeedback } = useHmi();
  const isRunScreen = screen === "overview" || screen === "auto";

  return (
    <div className="hmi-shell">
      <TopBar />
      <NavRail />

      <main className={`hmi-stage ${isRunScreen ? "" : "scrollable"}`}>
        {bannerFeedback && (
          <div
            className="inline-reason"
            style={{
              marginBottom: "8px",
              borderColor:
                bannerFeedback.level === "alarm"
                  ? "var(--alarm)"
                  : bannerFeedback.level === "ok"
                  ? "var(--ok)"
                  : "var(--warn)",
              background:
                bannerFeedback.level === "alarm"
                  ? "var(--alarm-bg)"
                  : bannerFeedback.level === "ok"
                  ? "var(--ok-bg)"
                  : "var(--warn-bg)",
            }}
          >
            <span>{bannerFeedback.text}</span>
            <button onClick={clearFeedback} style={{ minHeight: "36px", padding: "4px 10px" }}>
              Dismiss
            </button>
          </div>
        )}

        <div style={{ flex: 1, minHeight: 0 }}>
          {screen === "overview" && <OverviewScreen />}
          {screen === "auto" && <AutoScreen />}
          {screen === "manual" && <ManualScreen />}
          {screen === "vision" && <VisionScreen />}
          {screen === "recipe" && <RecipeScreen />}
          {screen === "io" && <IoDiagnosticsScreen />}
          {screen === "alarms" && <AlarmsScreen />}
          {screen === "log" && <ProductionLogScreen />}
          {screen === "settings" && <SettingsScreen />}
        </div>
      </main>

      <ActionStrip />
      <PinModal />
    </div>
  );
};

export const App: React.FC = () => (
  <HmiProvider>
    <ScreenHost />
  </HmiProvider>
);

export default App;
