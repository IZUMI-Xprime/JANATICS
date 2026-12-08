import React, { useMemo } from "react";
import { useHmi } from "../store/hmiStore";
import { SvgTwin } from "./SvgTwin";
import { ThreeTwin, TwinPose } from "./ThreeTwin";

function computeScrubPose(progressPct: number): TwinPose {
  const p = Math.max(0, Math.min(100, progressPct));
  const axes: Record<string, number> = {
    dispenser_arm: 0,
    transfer_x: 0,
    ball_distancer: 0,
    gripper_x: 0,
    gripper_y: 0,
    gripper_z: 0,
  };
  const outputs: Record<string, boolean | number> = {
    valve_inner_shift: false,
    valve_press: false,
    valve_diverter: false,
    inspection_led: false,
    servo_ball_gate: 15,
  };
  let activeSubsystem = "dispenser";

  if (p < 15) {
    activeSubsystem = "dispenser";
    axes.dispenser_arm = (p / 15) * 120;
  } else if (p < 30) {
    activeSubsystem = "inner_shift";
    axes.transfer_x = ((p - 15) / 15) * 135;
    outputs.valve_inner_shift = p > 23;
  } else if (p < 50) {
    activeSubsystem = p < 42 ? "ball_feed" : "distancer";
    axes.transfer_x = 135 + Math.min(1, (p - 30) / 10) * 130;
    outputs.servo_ball_gate = p >= 36 && p <= 43 ? 95 : 15;
    if (p > 42) axes.ball_distancer = ((p - 42) / 8) * 180;
  } else if (p < 70) {
    activeSubsystem = "gripper";
    axes.transfer_x = 265;
    const f = (p - 50) / 20;
    axes.gripper_x = 40 + f * 145;
    axes.gripper_y = 35 + f * 85;
    axes.gripper_z = Math.sin(f * Math.PI) * 65;
  } else if (p < 85) {
    activeSubsystem = "press";
    axes.transfer_x = 265 + Math.min(1, (p - 70) / 8) * 145;
    outputs.valve_press = p > 77;
  } else if (p < 94) {
    activeSubsystem = "vision";
    axes.transfer_x = 410 + Math.min(1, (p - 85) / 5) * 130;
    outputs.inspection_led = p > 88;
  } else {
    activeSubsystem = "diverter";
    axes.transfer_x = 540 - ((p - 94) / 6) * 540;
    outputs.valve_diverter = false;
  }

  return { axes, outputs, activeSubsystem };
}

export const DigitalTwin: React.FC = () => {
  const {
    telemetry,
    config,
    twinRenderer,
    setTwinRenderer,
    simScrubEnabled,
    setSimScrubEnabled,
    simScrubProgress,
    setSimScrubProgress,
  } = useHmi();

  const livePose: TwinPose = useMemo(() => {
    const axes: Record<string, number> = {};
    Object.entries(telemetry.axes).forEach(([k, v]) => {
      axes[k] = v.pos;
    });
    return {
      axes,
      outputs: telemetry.outputs,
      activeSubsystem: telemetry.machine.subsystem,
    };
  }, [telemetry.axes, telemetry.outputs, telemetry.machine.subsystem]);

  const scrubPose = useMemo(() => computeScrubPose(simScrubProgress), [simScrubProgress]);
  const pose = telemetry.machine.sim_mode && simScrubEnabled ? scrubPose : livePose;

  return (
    <div className="panel" style={{ display: "flex", flexDirection: "column", height: "100%", padding: "8px" }}>
      <div className="panel-header" style={{ marginBottom: "6px", flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <span>Digital Twin ({twinRenderer.toUpperCase()})</span>
          <span className="tag tag-idle" style={{ fontSize: "0.75rem" }}>
            CMD POSITION
          </span>
          {!telemetry.machine.homed && (
            <span className="tag tag-warn" style={{ fontSize: "0.75rem" }}>
              POSITION UNVERIFIED
            </span>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          {telemetry.machine.sim_mode && (
            <button
              onClick={() => setSimScrubEnabled(!simScrubEnabled)}
              className={simScrubEnabled ? "btn-info" : ""}
              style={{ minHeight: "36px", padding: "4px 10px", fontSize: "0.85rem" }}
            >
              {simScrubEnabled ? "Live View" : "Scrub Demo"}
            </button>
          )}
          <button
            onClick={() => setTwinRenderer(twinRenderer === "3d" ? "2d" : "3d")}
            style={{ minHeight: "36px", padding: "4px 10px", fontSize: "0.85rem" }}
          >
            Switch to {twinRenderer === "3d" ? "2D SVG" : "3D"}
          </button>
        </div>
      </div>

      {/* Viewport */}
      <div
        style={{
          position: "relative",
          flex: 1,
          minHeight: 0,
          border: "2px solid var(--border)",
          borderRadius: "4px",
          overflow: "hidden",
        }}
      >
        {twinRenderer === "3d" ? <ThreeTwin pose={pose} config={config} /> : <SvgTwin pose={pose} />}

        {/* Floating Step Label */}
        <div
          style={{
            position: "absolute",
            left: 8,
            top: 8,
            background: "rgba(14, 17, 20, 0.88)",
            border: "2px solid var(--border)",
            borderRadius: "4px",
            padding: "4px 10px",
            fontSize: "0.88rem",
            pointerEvents: "none",
          }}
        >
          <span style={{ color: "var(--text-1)" }}>ACTIVE: </span>
          <span style={{ fontWeight: 700 }}>
            {simScrubEnabled
              ? `SIM SCRUB (${pose.activeSubsystem.toUpperCase()})`
              : telemetry.machine.step_name || telemetry.machine.state}
          </span>
        </div>
      </div>

      {/* Simulate-only scrub slider */}
      {telemetry.machine.sim_mode && simScrubEnabled && (
        <div style={{ display: "flex", alignItems: "center", gap: "10px", marginTop: "6px" }}>
          <span className="mono" style={{ fontSize: "0.85rem", color: "var(--info)" }}>
            CYCLE SCRUB {simScrubProgress}%
          </span>
          <input
            type="range"
            min={0}
            max={100}
            value={simScrubProgress}
            onChange={(e) => setSimScrubProgress(Number(e.target.value))}
            style={{ flex: 1, minHeight: "36px" }}
          />
        </div>
      )}
    </div>
  );
};
