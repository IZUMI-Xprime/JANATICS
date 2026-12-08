import React, { useEffect, useState } from "react";
import { useHmi } from "../store/hmiStore";

const STEP_SIZES = [0.1, 1, 10];

export const ManualScreen: React.FC = () => {
  const { telemetry, config, role, requestEngineerUnlock, apiCall } = useHmi();
  const axesList = Object.entries(config?.axes ?? {});
  const outputsList = Object.entries(config?.outputs ?? {});

  const [selectedAxis, setSelectedAxis] = useState<string>("transfer_x");
  const [stepSize, setStepSize] = useState<number>(1);
  const [gotoTarget, setGotoTarget] = useState<string>("0");
  const [servoAngle, setServoAngle] = useState<number>(95);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (axesList.length > 0 && !axesList.some(([k]) => k === selectedAxis)) {
      setSelectedAxis(axesList[0][0]);
    }
  }, [axesList, selectedAxis]);

  const inManual = telemetry.machine.state === "MANUAL";
  const isEngineer = role === "ENGINEER";
  const hasFault = Boolean(telemetry.inputs.estop) || telemetry.alarms.some((a) => a.active && a.halts_sequence);

  let disabledReason = "";
  if (!isEngineer) disabledReason = "Engineer PIN required to operate manual axis jog & I/O outputs.";
  else if (hasFault) disabledReason = "Clear active E-Stop / halting alarms before using Manual controls.";
  else if (!inManual) disabledReason = `Manual controls locked while machine state is ${telemetry.machine.state}.`;

  const canSwitchManual =
    isEngineer &&
    !hasFault &&
    (telemetry.machine.state === "IDLE" || telemetry.machine.state === "HOMING_REQUIRED");

  const jog = async (dir: -1 | 1) => {
    setBusy(true);
    try {
      await apiCall("/manual/jog", {
        method: "POST",
        body: { axis: selectedAxis, delta: dir * stepSize },
      });
    } catch {
      // handled by toast
    } finally {
      setBusy(false);
    }
  };

  const gotoPos = async () => {
    setBusy(true);
    try {
      await apiCall("/manual/goto", {
        method: "POST",
        body: { axis: selectedAxis, target: Number(gotoTarget) },
      });
    } catch {
      // handled
    } finally {
      setBusy(false);
    }
  };

  const homeAxis = async (axes?: string[]) => {
    setBusy(true);
    try {
      await apiCall("/cmd/home", { method: "POST", body: axes ? { axes } : {} });
    } catch {
      // handled
    } finally {
      setBusy(false);
    }
  };

  const toggleOutput = async (name: string, nextState: boolean) => {
    setBusy(true);
    try {
      await apiCall("/manual/output", { method: "POST", body: { output: name, state: nextState } });
    } catch {
      // handled
    } finally {
      setBusy(false);
    }
  };

  const setServo = async (name: string, angle: number) => {
    setBusy(true);
    try {
      await apiCall("/manual/output", { method: "POST", body: { output: name, angle } });
    } catch {
      // handled
    } finally {
      setBusy(false);
    }
  };

  const selTelemetry = telemetry.axes[selectedAxis];
  const selCfg = config?.axes[selectedAxis];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--gap)", height: "100%", overflowY: "auto" }}>
      {/* Inline Interlock / Mode Banner (never hidden in tooltip) */}
      {disabledReason ? (
        <div className="inline-reason">
          <span>{disabledReason}</span>
          {!isEngineer ? (
            <button className="btn-info" onClick={requestEngineerUnlock}>
              Unlock Engineer PIN
            </button>
          ) : canSwitchManual ? (
            <button
              className="btn-info"
              onClick={() => apiCall("/cmd/mode", { method: "POST", body: { mode: "MANUAL" } })}
            >
              Enter MANUAL Mode
            </button>
          ) : null}
        </div>
      ) : (
        <div
          className="inline-reason"
          style={{ borderColor: "var(--info)", background: "var(--info-bg)" }}
        >
          <span>
            MANUAL MODE ACTIVE {!telemetry.machine.homed && "• POSITION UNVERIFIED (HOME RECOMMENDED)"}
          </span>
          <button
            className="btn-warn"
            onClick={() => apiCall("/cmd/mode", { method: "POST", body: { mode: "AUTO" } })}
          >
            Exit MANUAL to AUTO
          </button>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "1.15fr 0.85fr", gap: "var(--gap)", flex: 1, minHeight: 0 }}>
        {/* Left: Axis Selector + Jog + Go-To + Home */}
        <div className="panel" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          <div className="panel-header">
            <span>Axis Jog & Homing</span>
            <button
              disabled={Boolean(disabledReason) || busy}
              onClick={() => homeAxis()}
              style={{ minHeight: "44px", fontSize: "0.9rem" }}
            >
              HOME ALL AXES
            </button>
          </div>

          {/* Axis Buttons */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "8px" }}>
            {axesList.map(([name, ax]) => {
              const t = telemetry.axes[name];
              const selected = name === selectedAxis;
              return (
                <button
                  key={name}
                  onClick={() => setSelectedAxis(name)}
                  className={selected ? "btn-info" : ""}
                  style={{ flexDirection: "column", alignItems: "flex-start", padding: "8px 10px" }}
                >
                  <span style={{ fontSize: "0.85rem", fontWeight: 700 }}>{ax.label}</span>
                  <span className="mono" style={{ fontSize: "0.95rem" }}>
                    {(t?.pos ?? 0).toFixed(2)} {ax.units}{" "}
                    <span style={{ color: t?.homed ? "var(--ok)" : "var(--warn)", fontSize: "0.75rem" }}>
                      {t?.homed ? "HOMED" : "UNVER"}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {/* Selected Axis Status */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              padding: "10px 12px",
              background: "var(--bg-0)",
              border: "2px solid var(--border)",
              borderRadius: "4px",
            }}
          >
            <div>
              <div style={{ fontSize: "0.85rem", color: "var(--text-1)" }}>
                SELECTED: {selCfg?.label ?? selectedAxis} ({selCfg?.controller.toUpperCase()} {selCfg?.physical_axis})
              </div>
              <div className="mono" style={{ fontSize: "1.5rem", fontWeight: 800 }}>
                {(selTelemetry?.pos ?? 0).toFixed(2)} {selCfg?.units ?? "mm"}
              </div>
            </div>
            <div className="mono" style={{ fontSize: "0.85rem", color: "var(--text-1)", textAlign: "right" }}>
              <div>Limits: [{selCfg?.min_travel ?? 0} .. {selCfg?.max_travel ?? 0}]</div>
              <div>State: {selTelemetry?.state ?? "idle"}</div>
            </div>
          </div>

          {/* Step Size + Jog +/- */}
          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            <span style={{ color: "var(--text-1)", fontWeight: 700 }}>STEP:</span>
            {STEP_SIZES.map((s) => (
              <button
                key={s}
                onClick={() => setStepSize(s)}
                className={stepSize === s ? "btn-info" : ""}
                style={{ flex: 1 }}
              >
                {s} {selCfg?.units ?? "mm"}
              </button>
            ))}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "8px" }}>
            <button className="btn-warn" disabled={Boolean(disabledReason) || busy} onClick={() => jog(-1)}>
              JOG - {stepSize}
            </button>
            <button disabled={Boolean(disabledReason) || busy} onClick={() => homeAxis([selectedAxis])}>
              HOME {selectedAxis.split("_")[0].toUpperCase()}
            </button>
            <button className="btn-ok" disabled={Boolean(disabledReason) || busy} onClick={() => jog(1)}>
              JOG + {stepSize}
            </button>
          </div>

          {/* Go-To Position */}
          <div style={{ display: "flex", gap: "8px", alignItems: "center", marginTop: "auto" }}>
            <span style={{ fontWeight: 700, color: "var(--text-1)" }}>GO TO:</span>
            <input
              type="number"
              value={gotoTarget}
              onChange={(e) => setGotoTarget(e.target.value)}
              style={{ width: "130px" }}
            />
            <button
              className="btn-info"
              disabled={Boolean(disabledReason) || busy}
              onClick={gotoPos}
              style={{ flex: 1 }}
            >
              Move to {gotoTarget} {selCfg?.units ?? "mm"}
            </button>
          </div>
        </div>

        {/* Right: Output Toggle Grid (Valves, Servo Gate, LED) */}
        <div className="panel" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          <div className="panel-header">
            <span>Outputs & Servo Gate</span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {outputsList.map(([name, outCfg]) => {
              const cur = telemetry.outputs[name];
              if (outCfg.kind === "servo") {
                return (
                  <div
                    key={name}
                    style={{
                      padding: "10px",
                      background: "var(--bg-2)",
                      border: "2px solid var(--border)",
                      borderRadius: "4px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "8px",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span style={{ fontWeight: 700 }}>{outCfg.label}</span>
                      <span className="mono">{String(cur ?? outCfg.closed_angle)}°</span>
                    </div>
                    <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                      <button
                        disabled={Boolean(disabledReason) || busy}
                        onClick={() => setServo(name, outCfg.closed_angle)}
                        style={{ flex: 1 }}
                      >
                        Close ({outCfg.closed_angle}°)
                      </button>
                      <button
                        className="btn-warn"
                        disabled={Boolean(disabledReason) || busy}
                        onClick={() => setServo(name, outCfg.open_angle)}
                        style={{ flex: 1 }}
                      >
                        Open ({outCfg.open_angle}°)
                      </button>
                      <input
                        type="number"
                        min={0}
                        max={180}
                        value={servoAngle}
                        onChange={(e) => setServoAngle(Number(e.target.value))}
                        style={{ width: "84px" }}
                      />
                      <button
                        className="btn-info"
                        disabled={Boolean(disabledReason) || busy}
                        onClick={() => setServo(name, servoAngle)}
                      >
                        Set
                      </button>
                    </div>
                  </div>
                );
              }

              const on = Boolean(cur);
              return (
                <button
                  key={name}
                  className={on ? "btn-ok" : ""}
                  disabled={Boolean(disabledReason) || busy}
                  onClick={() => toggleOutput(name, !on)}
                  style={{ justifyContent: "space-between", padding: "10px 14px" }}
                >
                  <span>{outCfg.label}</span>
                  <span className={`tag ${on ? "tag-ok" : "tag-idle"}`}>{on ? "ON" : "OFF"}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
