import React, { lazy, memo, Suspense, useMemo, useState } from "react";
import { Panel } from "../components/Panel";
import { useHmi } from "../store/hmiStore";
import { SvgTwin } from "./SvgTwin";
import type { TwinPose } from "./ThreeTwin";

const ThreeTwin = lazy(() => import("./ThreeTwin").then((m) => ({ default: m.ThreeTwin })));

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

export const DigitalTwin: React.FC = memo(() => {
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

  const [modelSource, setModelSource] = useState<"placeholder" | "glb">("placeholder");
  const [glbDismissed, setGlbDismissed] = useState(false);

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
  const isScrubbing = Boolean(telemetry.machine.sim_mode && simScrubEnabled);
  const pose = isScrubbing ? scrubPose : livePose;
  const unhomed = !telemetry.machine.homed && !isScrubbing;

  const captionAction = telemetry.machine.step_name
    ? telemetry.machine.step_name
    : isScrubbing
    ? `Preview cycle ${simScrubProgress}%`
    : unhomed
    ? "Position unverified — home axes first"
    : "Cell ready";

  return (
    <Panel
      title={unhomed ? "Machine View (Unverified / Unhomed)" : "Machine View"}
      right={
        <>
          {telemetry.machine.sim_mode && (
            <button
              onClick={() => setSimScrubEnabled(!simScrubEnabled)}
              className={`btn-sm ${simScrubEnabled ? "btn-primary" : ""}`}
            >
              {simScrubEnabled ? "Live View" : "Cycle Scrub"}
            </button>
          )}
          <button
            className="btn-sm"
            onClick={() => setTwinRenderer(twinRenderer === "3d" ? "2d" : "3d")}
          >
            {twinRenderer === "3d" ? "2D View" : "3D View"}
          </button>
        </>
      }
      bodyClassName="flush no-scroll"
      bodyStyle={{ display: "flex", flexDirection: "column" }}
      style={{ height: "100%" }}
    >
      {/* Dismissible GLB Pending Banner at top of view (section 5.1) */}
      {twinRenderer === "3d" && modelSource === "placeholder" && !glbDismissed && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "4px 10px",
            background: "var(--bg-2)",
            borderBottom: "1px solid var(--border)",
            fontSize: "13px",
            color: "var(--text-1)",
          }}
        >
          <span>Procedural cell twin active (CAD assembly model pending)</span>
          <button
            className="btn-sm"
            style={{ minHeight: "24px", padding: "0 8px", fontSize: "12px" }}
            onClick={() => setGlbDismissed(true)}
          >
            Dismiss
          </button>
        </div>
      )}

      <div style={{ position: "relative", flex: 1, minHeight: 0, background: "#14191F" }}>
        {twinRenderer === "3d" ? (
          <Suspense fallback={<SvgTwin pose={pose} unhomed={unhomed} />}>
            <ThreeTwin
              pose={pose}
              config={config}
              unhomed={unhomed}
              onModelSourceChange={setModelSource}
            />
          </Suspense>
        ) : (
          <SvgTwin pose={pose} unhomed={unhomed} />
        )}
      </div>

      {telemetry.machine.sim_mode && simScrubEnabled ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "12px",
            padding: "6px 12px",
            background: "var(--bg-2)",
            borderTop: "1px solid var(--border)",
          }}
        >
          <span className="mono" style={{ fontSize: "14px", color: "var(--info)", fontWeight: 700 }}>
            {simScrubProgress}% · {pose.activeSubsystem.replace(/_/g, " ")}
          </span>
          <input
            type="range"
            min={0}
            max={100}
            value={simScrubProgress}
            onChange={(e) => setSimScrubProgress(Number(e.target.value))}
            style={{ flex: 1, minHeight: "28px" }}
          />
        </div>
      ) : (
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "6px 12px",
            background: "var(--bg-2)",
            borderTop: "1px solid var(--border)",
            fontSize: "15px",
            color: "var(--text-1)",
          }}
        >
          <span>
            {telemetry.machine.subsystem ? (
              <strong style={{ color: "var(--info)", textTransform: "capitalize", marginRight: "8px" }}>
                {telemetry.machine.subsystem.replace(/_/g, " ")}:
              </strong>
            ) : null}
            {captionAction}
          </span>
          <span className="mono" style={{ fontSize: "14px", color: unhomed ? "var(--text-dim)" : "var(--text-0)" }}>
            {unhomed
              ? "Transfer ? mm · Gripper ?/?/?"
              : `Transfer ${(pose.axes.transfer_x ?? 0).toFixed(1)} mm · Gripper ${(pose.axes.gripper_x ?? 0).toFixed(0)}/${(pose.axes.gripper_y ?? 0).toFixed(0)}/${(pose.axes.gripper_z ?? 0).toFixed(0)}`}
          </span>
        </div>
      )}
    </Panel>
  );
});
