import React from "react";
import { useHmi } from "../store/hmiStore";
import { DigitalTwin } from "../twin/DigitalTwin";

const SUBSYSTEMS = [
  { id: "dispenser", label: "Dispenser", detailKey: "dispenser_arm" },
  { id: "transfer", label: "Transfer", detailKey: "transfer_x" },
  { id: "inner_shift", label: "Inner Shift", detailKey: "valve_inner_shift" },
  { id: "ball_feed", label: "Ball Feed", detailKey: "servo_ball_gate" },
  { id: "distancer", label: "Distancer", detailKey: "ball_distancer" },
  { id: "gripper", label: "Gripper", detailKey: "gripper_x" },
  { id: "press", label: "Press", detailKey: "valve_press" },
  { id: "vision", label: "Vision", detailKey: "inspection_led" },
  { id: "diverter", label: "Diverter", detailKey: "valve_diverter" },
];

export const OverviewScreen: React.FC = () => {
  const { telemetry } = useHmi();
  const { machine, axes, outputs, counts, vision } = telemetry;

  const yieldPct = counts.total > 0 ? ((counts.accept / counts.total) * 100).toFixed(1) : "0.0";

  const formatSubDetail = (key: string) => {
    if (key in axes) {
      const a = axes[key];
      return `${a.pos.toFixed(1)} (${a.state.toUpperCase()})`;
    }
    if (key in outputs) {
      const v = outputs[key];
      if (typeof v === "boolean") return v ? "ENERGIZED" : "OFF";
      return `${v}°`;
    }
    return "READY";
  };

  return (
    <div className="overview-grid">
      {/* Left 60%: Digital Twin */}
      <DigitalTwin />

      {/* Right 40%: Subsystem Tile Grid + Active Step & Mini Counters */}
      <div className="overview-right">
        <div className="panel" style={{ display: "flex", flexDirection: "column", minHeight: 0 }}>
          <div className="panel-header">
            <span>Subsystems</span>
            <span className="tag tag-idle">{machine.mode}</span>
          </div>
          <div className="subsystem-grid" style={{ overflow: "hidden" }}>
            {SUBSYSTEMS.map((sub, idx) => {
              const active = machine.subsystem === sub.id;
              return (
                <div
                  key={sub.id}
                  className={`sub-tile ${active ? "active" : ""}`}
                  style={idx === SUBSYSTEMS.length - 1 ? { gridColumn: "1 / -1" } : undefined}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ fontWeight: 700, fontSize: "0.92rem" }}>{sub.label}</span>
                    <span className={`led-dot ${active ? "info" : "ok"}`} />
                  </div>
                  <span className="mono" style={{ fontSize: "0.82rem", color: "var(--text-1)" }}>
                    {formatSubDetail(sub.detailKey)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Active Step + Mini Counters */}
        <div className="panel" style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ color: "var(--text-1)", fontWeight: 700, fontSize: "0.85rem" }}>
              ACTIVE STEP {machine.step_id ? `#${machine.step_id}` : ""}
            </span>
            <span className="mono" style={{ color: "var(--info)", fontSize: "0.9rem" }}>
              {machine.step_elapsed_s.toFixed(1)}s
            </span>
          </div>
          <div style={{ fontWeight: 700, fontSize: "1.02rem", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {machine.step_name || (machine.state === "IDLE" ? "Ready — Press START" : machine.state)}
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(4, 1fr)",
              gap: "6px",
              paddingTop: "6px",
              borderTop: "2px solid var(--border)",
            }}
          >
            <div>
              <div style={{ fontSize: "0.75rem", color: "var(--text-1)" }}>TOTAL</div>
              <div className="mono" style={{ fontSize: "1.2rem", fontWeight: 800 }}>
                {counts.total}
              </div>
            </div>
            <div>
              <div style={{ fontSize: "0.75rem", color: "var(--ok)" }}>ACCEPT</div>
              <div className="mono" style={{ fontSize: "1.2rem", fontWeight: 800, color: "var(--ok)" }}>
                {counts.accept}
              </div>
            </div>
            <div>
              <div style={{ fontSize: "0.75rem", color: "var(--alarm)" }}>REJECT</div>
              <div className="mono" style={{ fontSize: "1.2rem", fontWeight: 800, color: "var(--alarm)" }}>
                {counts.reject}
              </div>
            </div>
            <div>
              <div style={{ fontSize: "0.75rem", color: "var(--text-1)" }}>YIELD / VIS</div>
              <div className="mono" style={{ fontSize: "1.05rem", fontWeight: 800 }}>
                {yieldPct}%{" "}
                {vision.last_verdict && (
                  <span style={{ color: vision.last_verdict === "PASS" ? "var(--ok)" : "var(--alarm)" }}>
                    {vision.last_verdict}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
