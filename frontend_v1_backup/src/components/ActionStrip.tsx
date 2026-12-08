import React, { useRef, useState } from "react";
import { useHmi } from "../store/hmiStore";
import { IconHome, IconPause, IconPlay, IconReset, IconStop } from "./Icons";

interface HoldButtonProps {
  label: string;
  className: string;
  disabled: boolean;
  holdMs?: number;
  icon: React.ReactNode;
  onConfirm: () => void;
}

const HoldConfirmButton: React.FC<HoldButtonProps> = ({
  label,
  className,
  disabled,
  holdMs = 750,
  icon,
  onConfirm,
}) => {
  const [progress, setProgress] = useState(0);
  const timerRef = useRef<number | null>(null);
  const startRef = useRef<number>(0);

  const cancel = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setProgress(0);
  };

  const begin = () => {
    if (disabled) return;
    cancel();
    startRef.current = performance.now();
    timerRef.current = window.setInterval(() => {
      const pct = Math.min(100, ((performance.now() - startRef.current) / holdMs) * 100);
      setProgress(pct);
      if (pct >= 100) {
        cancel();
        onConfirm();
      }
    }, 30);
  };

  return (
    <button
      className={`action-btn ${className}`}
      disabled={disabled}
      onPointerDown={begin}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
    >
      {progress > 0 && <span className="hold-progress" style={{ width: `${progress}%` }} />}
      {icon}
      <span>{label}</span>
      <span className="hold-hint">HOLD</span>
    </button>
  );
};

export const ActionStrip: React.FC = () => {
  const { telemetry, apiCall } = useHmi();
  const st = telemetry.machine.state;
  const [busy, setBusy] = useState(false);

  const runCmd = async (path: string) => {
    setBusy(true);
    try {
      await apiCall(path, { method: "POST" });
    } catch {
      // error already displayed in top banner
    } finally {
      setBusy(false);
    }
  };

  const isRunning = st === "RUNNING" || st === "CYCLE_PAUSE";
  const isPaused = st === "PAUSED";
  const canStart = st === "IDLE" && telemetry.machine.homed && !busy;
  const canPauseOrResume = (isRunning || isPaused) && !busy;
  const canStop = (isRunning || isPaused) && !busy;
  const canReset = (st === "ALARM" || st === "ESTOP") && !telemetry.inputs.estop && !busy;
  const needsHome = st === "HOMING_REQUIRED";

  return (
    <aside className="hmi-actions" aria-label="Machine Actions">
      {needsHome ? (
        <button
          className="action-btn btn-warn"
          disabled={busy || Boolean(telemetry.inputs.estop)}
          onClick={() => runCmd("/cmd/home")}
        >
          <IconHome size={22} />
          <span>HOME ALL</span>
        </button>
      ) : (
        <button className="action-btn btn-ok" disabled={!canStart} onClick={() => runCmd("/cmd/start")}>
          <IconPlay size={22} />
          <span>START</span>
        </button>
      )}

      <button
        className={`action-btn ${isPaused ? "btn-ok" : "btn-warn"}`}
        disabled={!canPauseOrResume}
        onClick={() => runCmd(isPaused ? "/cmd/resume" : "/cmd/pause")}
      >
        {isPaused ? <IconPlay size={22} /> : <IconPause size={22} />}
        <span>{isPaused ? "RESUME" : "PAUSE"}</span>
      </button>

      <HoldConfirmButton
        label="STOP"
        className="btn-alarm"
        disabled={!canStop}
        icon={<IconStop size={22} />}
        onConfirm={() => runCmd("/cmd/stop")}
      />

      <HoldConfirmButton
        label="RESET"
        className="btn-info"
        disabled={!canReset}
        icon={<IconReset size={22} />}
        onConfirm={() => runCmd("/cmd/reset")}
      />
    </aside>
  );
};
