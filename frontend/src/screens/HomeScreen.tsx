import React from "react";
import { useHmi } from "../store/hmiStore";
import { DigitalTwin } from "../twin/DigitalTwin";
import { formatDateTime } from "../utils/format";

type Tone = "ok" | "warn" | "alarm" | "info" | "idle";

const STATE_TEXT: Record<string, { title: string; hint: string; tone: Tone; badge: string }> = {
  BOOT: { title: "Starting up", hint: "Please wait. The screen connects to the machine.", tone: "idle", badge: "…" },
  HOMING_REQUIRED: {
    title: "Needs to find home",
    hint: "Press Home all on the right side. The axes move slowly to their start position.",
    tone: "warn",
    badge: "⌂",
  },
  IDLE: { title: "Ready to start", hint: "The machine is at home. Press Start to make the first part.", tone: "ok", badge: "✓" },
  RUNNING: { title: "Making parts", hint: "The machine is working. You can pause it at any time.", tone: "ok", badge: "▶" },
  PAUSED: { title: "Paused", hint: "The machine waits. Press Resume to go on.", tone: "warn", badge: "❙❙" },
  CYCLE_PAUSE: { title: "Short pause", hint: "The machine rests between batches. It starts again by itself.", tone: "warn", badge: "⏸" },
  MANUAL: { title: "Manual mode", hint: "The axes move only when you ask them to move.", tone: "info", badge: "⇔" },
  ALARM: { title: "Stopped by an alarm", hint: "Read the alarm, make the machine safe, then press Reset.", tone: "alarm", badge: "!" },
  ESTOP: { title: "Emergency stop is on", hint: "Turn the red button to release it, then press Reset.", tone: "alarm", badge: "!" },
};

const secondsText = (value?: number): string => {
  if (!value || value <= 0) return "—";
  if (value < 60) return `${value.toFixed(1)} s`;
  return `${Math.floor(value / 60)} min ${Math.round(value % 60)} s`;
};

export const HomeScreen: React.FC = () => {
  const { telemetry, recipe, setScreen } = useHmi();
  const { machine, counts, alarms } = telemetry;

  const info = STATE_TEXT[machine.state] ?? {
    title: machine.state,
    hint: "",
    tone: "idle" as Tone,
    badge: "?",
  };

  const totalSteps = recipe?.steps.length ?? 0;
  const stepCount = machine.step_id ? machine.completed_steps.length : 0;
  const progress = totalSteps > 0 ? Math.min(100, (stepCount / totalSteps) * 100) : 0;

  const yieldVal = counts.total > 0 ? (counts.accept / counts.total) * 100 : null;
  const openAlarms = (alarms || []).length;

  return (
    <div className="fri-page">
      <section className="fri-hero">
        <div className="fri-hero-main">
          <div className={`fri-hero-badge ${info.tone}`}>{info.badge}</div>
          <div>
            <div className="fri-hero-title">{info.title}</div>
            <div className="fri-hero-hint">{info.hint}</div>
          </div>
        </div>
        <div className="fri-hero-stat">
          <div>
            Step {machine.step_id ?? "—"} of {totalSteps || "—"}
            {machine.step_name ? ` · ${machine.step_name}` : ""}
          </div>
          <div style={{ marginTop: 2 }}>{machine.step_elapsed_s.toFixed(1)} s in this step</div>
          <div style={{ marginTop: 6 }}>
            <span className="mono" style={{ fontSize: 13, color: "var(--text-dim)" }}>
              Batch {machine.cycle}/{machine.cycle_total || 5} · {formatDateTime(Date.now(), false)}
            </span>
          </div>
        </div>
      </section>

      <section className="fri-home-body">
        {/* The machine view takes the large part of the page. */}
        <div className="fri-twin">
          <DigitalTwin />
        </div>

        <div className="fri-home-side">
          <section className="fri-tiles">
            <div className="fri-tile">
              <div className="fri-tile-label">Good parts</div>
              <div className="fri-tile-val ok">{counts.accept}</div>
              <div className="fri-tile-sub">Passed the check</div>
            </div>
            <div className="fri-tile">
              <div className="fri-tile-label">Rejected parts</div>
              <div className={`fri-tile-val ${counts.reject > 0 ? "alarm" : ""}`}>{counts.reject}</div>
              <div className="fri-tile-sub">Failed the check</div>
            </div>
            <div className="fri-tile">
              <div className="fri-tile-label">Total parts</div>
              <div className="fri-tile-val">{counts.total}</div>
              <div className="fri-tile-sub">
                Yield {yieldVal !== null ? `${yieldVal.toFixed(1)} %` : "—"}
              </div>
            </div>
            <div className="fri-tile">
              <div className="fri-tile-label">Time for one part</div>
              <div className="fri-tile-val">{secondsText(counts.last_cycle_time_s)}</div>
              <div className="fri-tile-sub">Average {secondsText(counts.avg_cycle_time_s)}</div>
            </div>
          </section>

          <section className="fri-card">
            <div className="fri-card-head">
              <span className="fri-card-title">Program</span>
              <button className="btn-sm" onClick={() => setScreen("recipe_io")}>
                Open
              </button>
            </div>
            <div className="fri-card-line">
              <strong className="mono">{machine.recipe || "—"}</strong>
              <span style={{ color: "var(--text-dim)" }}>
                {totalSteps > 0 ? `${totalSteps} steps` : "no steps"}
              </span>
            </div>
            <div className="bar-track" style={{ height: 8, marginTop: 8 }}>
              <div
                className="bar-fill ok"
                style={{ width: `${progress}%`, background: "var(--info)", height: "100%" }}
              />
            </div>
            <div className="fri-card-line" style={{ marginTop: 6, fontSize: 13, color: "var(--text-1)" }}>
              <span>
                Step {stepCount} of {totalSteps || "—"}
              </span>
              <span>{Math.round(progress)} % done</span>
            </div>
          </section>

          <div className="fri-help">
            {openAlarms === 0
              ? "No alarms now. The machine is healthy."
              : `${openAlarms} alarm(s) are open. Touch Alerts at the bottom to read them.`}
          </div>
        </div>
      </section>
    </div>
  );
};
