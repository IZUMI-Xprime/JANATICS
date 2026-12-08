import React, { useEffect, useState } from "react";
import { useHmi } from "../store/hmiStore";
import { IconBell, IconLock } from "./Icons";

function ledClass(status: string): string {
  if (status === "READY") return "ok";
  if (status === "CONNECTING") return "warn";
  return "alarm";
}

export const TopBar: React.FC = () => {
  const { telemetry, wsConnected, setScreen, role, requestEngineerUnlock, lockOperator } = useHmi();
  const [clock, setClock] = useState(() => new Date().toLocaleTimeString([], { hour12: false }));

  useEffect(() => {
    const id = window.setInterval(() => {
      setClock(new Date().toLocaleTimeString([], { hour12: false }));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const { machine, controllers, inputs, alarms } = telemetry;
  const estopActive = Boolean(inputs.estop);
  const unackedCount = alarms.filter((a) => !a.ack).length;

  return (
    <header className="hmi-topbar">
      {/* Machine Title & Mode */}
      <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <span style={{ fontWeight: 800, fontSize: "1.05rem", whiteSpace: "nowrap" }}>
            {machine.name}
          </span>
          <span style={{ fontSize: "0.82rem", color: "var(--text-1)" }}>
            {machine.sim_mode ? "SIMULATION" : "REAL CELL"} • Recipe: {machine.recipe}
          </span>
        </div>
        {!wsConnected && <span className="tag tag-alarm">WS OFFLINE</span>}
      </div>

      {/* Prominent Colour-Coded State Banner */}
      <div className={`state-banner state-${machine.state}`}>
        {machine.state === "CYCLE_PAUSE" && machine.pause_remaining !== null
          ? `PAUSE ${machine.pause_remaining.toFixed(1)}s`
          : machine.state.replace("_", " ")}
      </div>

      {/* Cycle Counter */}
      <div className="led-pill mono" style={{ padding: "6px 14px" }}>
        <span style={{ color: "var(--text-1)" }}>CYCLE</span>
        <span style={{ fontSize: "1.1rem", fontWeight: 800 }}>
          {machine.cycle}/{machine.cycle_total}
        </span>
      </div>

      {/* Controller Connection LEDs */}
      <div className="led-row">
        <div className="led-pill">
          <span className={`led-dot ${ledClass(controllers.marlin)}`} />
          <span>Marlin</span>
        </div>
        <div className="led-pill">
          <span className={`led-dot ${ledClass(controllers.grbl)}`} />
          <span>GRBL</span>
        </div>
        <div className="led-pill">
          <span className={`led-dot ${ledClass(controllers.camera)}`} />
          <span>Cam</span>
        </div>
      </div>

      {/* E-Stop + Alarm Bell + Access Role + Clock */}
      <div className="led-row">
        <div
          className={`tag ${estopActive ? "tag-alarm" : "tag-ok"}`}
          style={{ minHeight: "42px", padding: "4px 10px" }}
        >
          E-STOP: {estopActive ? "ACTIVE" : "OK"}
        </div>

        <button
          onClick={() => setScreen("alarms")}
          className={alarms.length > 0 ? "btn-alarm" : ""}
          style={{ minHeight: "44px", padding: "6px 12px" }}
          aria-label="Open Alarms"
        >
          <IconBell size={18} />
          <span className="mono">{alarms.length}</span>
          {unackedCount > 0 && <span style={{ fontSize: "0.8rem" }}>({unackedCount}!)</span>}
        </button>

        <button
          onClick={() => (role === "ENGINEER" ? lockOperator() : requestEngineerUnlock())}
          className={role === "ENGINEER" ? "btn-info" : ""}
          style={{ minHeight: "44px", padding: "6px 10px", fontSize: "0.88rem" }}
        >
          <IconLock size={16} />
          <span>{role === "ENGINEER" ? "ENG" : "OP"}</span>
        </button>

        <span className="mono" style={{ fontSize: "1rem", fontWeight: 700, color: "var(--text-1)" }}>
          {clock}
        </span>
      </div>
    </header>
  );
};
