import React from "react";
import { Panel } from "../components/Panel";
import { useHmi } from "../store/hmiStore";
import { DigitalTwin } from "../twin/DigitalTwin";
import { axisUnit, yieldColorToken } from "../utils/format";

const ACTUATOR_LIST = [
  { key: "valve_inner_shift", label: "Inner Shift", subsystem: "inner_shift", onTxt: "Extended", offTxt: "Retracted" },
  { key: "servo_ball_gate", label: "7-Ball Gate", subsystem: "ball_feed", onTxt: "Open", offTxt: "Closed" },
  { key: "gripper_jaw", label: "Spacer Jaw", subsystem: "gripper", onTxt: "Clamped", offTxt: "Open" },
  { key: "valve_press", label: "Press", subsystem: "press", onTxt: "Down", offTxt: "Up" },
  { key: "inspection_led", label: "Bed Light", subsystem: "vision", onTxt: "On", offTxt: "Off" },
  { key: "valve_diverter", label: "Diverter", subsystem: "diverter", onTxt: "Reject", offTxt: "Accept" },
  { key: "valve_accept_push", label: "Accept Cylinder", subsystem: "diverter", onTxt: "Pushed", offTxt: "Home" },
  { key: "valve_reject_push", label: "Reject Cylinder", subsystem: "diverter", onTxt: "Pushed", offTxt: "Home" },
];

export const OverviewScreen: React.FC = () => {
  const { telemetry, config, setScreen } = useHmi();
  const { machine, axes, outputs, counts, vision, alarms } = telemetry;

  const yieldVal = counts.total > 0 ? (counts.accept / counts.total) * 100 : null;
  const yieldText = yieldVal !== null ? yieldVal.toFixed(1) : "—";
  const yieldCol = yieldColorToken(
    yieldVal,
    counts.total,
    machine.yield_warn_pct ?? 90,
    machine.yield_alarm_pct ?? 75
  );

  const activeAlarms = alarms || [];
  const topAlarm = activeAlarms[0];

  return (
    <div className="overview-layout">
      {/* Dominant 62% Region: Machine Digital Twin */}
      <DigitalTwin />

      {/* Right Column: Current Step & Alarms + Axis Positions + Station Actuators + Counters */}
      <div
        style={{
          display: "grid",
          gridTemplateRows: "auto minmax(0, 1fr) auto auto",
          gap: "var(--gap)",
          minHeight: 0,
        }}
      >
        {/* Current Step & Active Alarms Mini-Panels (item 17, 5.1) */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "var(--gap)" }}>
          <Panel
            title="Current Step"
            right={
              <span className="mono" style={{ fontSize: "13px", color: "var(--info)" }}>
                {machine.step_id ? `${machine.step_elapsed_s.toFixed(1)}s` : "—"}
              </span>
            }
            bodyStyle={{ padding: "8px 10px" }}
          >
            <div style={{ fontSize: "15px", fontWeight: 700, color: "var(--text-0)" }}>
              {machine.step_id ? `#${machine.step_id} · ${machine.step_name}` : machine.homed ? "Ready" : "Homing required"}
            </div>
            <div style={{ fontSize: "13px", color: "var(--text-dim)", marginTop: "2px", textTransform: "capitalize" }}>
              Station: {machine.subsystem ? machine.subsystem.replace(/_/g, " ") : "Idle"}
            </div>
          </Panel>

          <Panel
            title="Active Alarms"
            right={
              <span className="mono" style={{ fontSize: "13px", color: activeAlarms.length > 0 ? "var(--alarm)" : "var(--text-dim)" }}>
                {activeAlarms.length}
              </span>
            }
            bodyStyle={{ padding: "8px 10px", cursor: activeAlarms.length > 0 ? "pointer" : "default" }}
          >
            {topAlarm ? (
              <div onClick={() => setScreen("alarms")}>
                <div style={{ fontSize: "15px", fontWeight: 700, color: "var(--alarm)" }}>{topAlarm.code}</div>
                <div style={{ fontSize: "13px", color: "var(--text-1)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {topAlarm.text}
                </div>
              </div>
            ) : (
              <div style={{ fontSize: "15px", color: "var(--text-dim)" }}>No active alarms</div>
            )}
          </Panel>
        </div>

        {/* Axis Positions (item 1, 7, 17, principle 4) */}
        <Panel title="Axis Positions" bodyClassName="flush" bodyStyle={{ overflowY: "auto" }}>
          {Object.entries(config?.axes ?? {}).map(([name, axCfg]) => {
            const t = axes[name];
            const pos = t?.pos ?? 0;
            const unit = axisUnit(axCfg.units);
            const isHomed = Boolean(t?.homed);
            const pct = Math.min(100, Math.max(0, (pos / Math.max(1, axCfg.max_travel)) * 100));
            const isMoving = t?.state === "moving";
            const isErr = t?.state === "error";

            return (
              <div
                key={name}
                style={{
                  display: "grid",
                  gridTemplateColumns: "minmax(115px, 1.3fr) minmax(55px, 0.8fr) auto auto",
                  alignItems: "center",
                  gap: "8px",
                  padding: "4px 10px",
                  borderBottom: "1px solid var(--border)",
                  background: isMoving ? "var(--info-bg)" : "transparent",
                }}
              >
                <span
                  style={{
                    fontWeight: 600,
                    fontSize: "15px",
                    lineHeight: 1.2,
                    color: "var(--text-0)",
                    whiteSpace: "normal",
                  }}
                >
                  {axCfg.label}
                </span>

                <div className="bar-track" style={{ height: "7px" }}>
                  <div
                    className={`bar-fill ${isErr ? "alarm" : isMoving ? "active" : !isHomed ? "warn" : ""}`}
                    style={{ width: `${isHomed ? pct : 0}%` }}
                  />
                </div>

                <div style={{ display: "flex", alignItems: "baseline", gap: "4px", justifyContent: "flex-end", minWidth: "96px" }}>
                  <span
                    className="num-val"
                    style={{ fontSize: "16px", color: isHomed ? "var(--text-0)" : "var(--text-dim)" }}
                  >
                    {isHomed ? pos.toFixed(1) : "?"}
                  </span>
                  <span className="num-unit" style={{ fontSize: "12px" }}>{unit}</span>
                </div>

                {!isHomed ? (
                  <span className="tag tag-warn" style={{ fontSize: "11px", padding: "1px 5px" }}>
                    unverified
                  </span>
                ) : (
                  <span
                    title={isErr ? "Error" : "Homed"}
                    className="status-dot"
                    style={{
                      background: isErr ? "var(--alarm)" : "var(--ok)",
                      justifySelf: "center",
                    }}
                  />
                )}
              </div>
            );
          })}
        </Panel>

        {/* Station Actuators: 2-Column List with State Word + LED */}
        <Panel title="Station Actuators" bodyStyle={{ padding: "6px 8px", overflow: "visible" }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px" }}>
            {ACTUATOR_LIST.map((act) => {
              const raw = outputs[act.key];
              const isOn = typeof raw === "boolean" ? raw : Number(raw ?? 0) > 45;
              const isSubActive = machine.subsystem === act.subsystem;

              return (
                <div
                  key={act.key}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "6px",
                    padding: "5px 8px",
                    borderRadius: "var(--radius-tag)",
                    background: isSubActive ? "var(--info-bg)" : "var(--bg-2)",
                    border: `1px solid ${isSubActive ? "var(--info)" : "var(--border)"}`,
                  }}
                >
                  <span style={{ fontSize: "15px", fontWeight: 600 }}>{act.label}</span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "14px", color: isOn ? "var(--text-0)" : "var(--text-1)" }}>
                    <span className="mono">{typeof raw === "number" ? `${raw}°` : isOn ? act.onTxt : act.offTxt}</span>
                    <span
                      className="status-dot"
                      style={{
                        width: "8px",
                        height: "8px",
                        background:
                          act.key === "valve_diverter" && isOn
                            ? "var(--alarm)"
                            : isOn
                            ? "var(--ok)"
                            : "var(--idle)",
                      }}
                    />
                  </span>
                </div>
              );
            })}
          </div>
        </Panel>

        {/* Counters Strip */}
        <Panel title="Production" bodyClassName="flush no-scroll">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)" }}>
            <div style={{ padding: "6px 10px", borderRight: "1px solid var(--border)" }}>
              <div style={{ fontSize: "13px", color: "var(--text-1)" }}>Total</div>
              <div className="num-val" style={{ fontSize: "20px" }}>{counts.total}</div>
            </div>
            <div style={{ padding: "6px 10px", borderRight: "1px solid var(--border)" }}>
              <div style={{ fontSize: "13px", color: "var(--text-1)" }}>Accept</div>
              <div className="num-val" style={{ fontSize: "20px", color: counts.accept > 0 ? "var(--ok)" : "var(--text-0)" }}>
                {counts.accept}
              </div>
            </div>
            <div style={{ padding: "6px 10px", borderRight: "1px solid var(--border)" }}>
              <div style={{ fontSize: "13px", color: "var(--text-1)" }}>Reject</div>
              <div className="num-val" style={{ fontSize: "20px", color: counts.reject > 0 ? "var(--alarm)" : "var(--text-0)" }}>
                {counts.reject}
              </div>
            </div>
            <div style={{ padding: "6px 10px" }}>
              <div style={{ fontSize: "13px", color: "var(--text-1)" }}>Yield</div>
              <div className="num-val" style={{ fontSize: "19px", color: yieldCol }}>
                {yieldText}
                {yieldVal !== null && <span className="num-unit">%</span>}
                {vision.last_verdict && (
                  <span style={{ fontSize: "13px", marginLeft: "6px", color: vision.last_verdict === "PASS" ? "var(--ok)" : "var(--alarm)" }}>
                    {vision.last_verdict}
                  </span>
                )}
              </div>
            </div>
          </div>
        </Panel>
      </div>
    </div>
  );
};
