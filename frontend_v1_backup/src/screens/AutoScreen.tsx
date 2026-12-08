import React, { useEffect, useRef } from "react";
import { useHmi } from "../store/hmiStore";

export const AutoScreen: React.FC = () => {
  const { telemetry, recipe } = useHmi();
  const { machine, counts, vision } = telemetry;
  const activeRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest" });
  }, [machine.step_id]);

  const steps = recipe?.steps ?? [];
  const completedSet = new Set(machine.completed_steps);
  const batchPct = machine.cycle_total > 0 ? Math.min(100, (machine.cycle / machine.cycle_total) * 100) : 0;
  const yieldPct = counts.total > 0 ? ((counts.accept / counts.total) * 100).toFixed(1) : "0.0";

  const pauseTotal = recipe?.batch_pause_s || 10;
  const pauseRem = machine.pause_remaining ?? 0;
  const pauseFrac = machine.state === "CYCLE_PAUSE" && pauseTotal > 0 ? Math.min(1, pauseRem / pauseTotal) : 0;
  const r = 42;
  const circ = 2 * Math.PI * r;

  return (
    <div className="auto-grid">
      {/* Left: Vertical Step Sequence */}
      <div className="panel" style={{ display: "flex", flexDirection: "column", minHeight: 0 }}>
        <div className="panel-header">
          <span>Sequence Execution ({steps.length} Steps)</span>
          <span className="mono" style={{ fontSize: "0.85rem" }}>
            Batch #{machine.batch || 1}
          </span>
        </div>

        <div className="step-list">
          {steps.map((step) => {
            const isActive = machine.step_id === step.id;
            const isDone = completedSet.has(step.id);
            const elapsed = isActive ? machine.step_elapsed_s : machine.step_times[step.id];

            return (
              <div
                key={step.id}
                ref={isActive ? activeRef : null}
                className={`step-row ${isActive ? "active" : isDone ? "done" : ""}`}
              >
                <span className="mono" style={{ fontWeight: 700 }}>
                  {isDone ? "✓" : `#${step.id}`}
                </span>
                <span style={{ fontWeight: isActive ? 700 : 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {step.name}
                </span>
                <span className="tag tag-idle" style={{ justifyContent: "center", fontSize: "0.75rem" }}>
                  {step.subsystem}
                </span>
                <span className="mono" style={{ textAlign: "right", color: isActive ? "var(--info)" : "var(--text-1)" }}>
                  {elapsed !== undefined ? `${elapsed.toFixed(2)}s` : `${step.timeout}s`}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right: Batch Progress, Pause Countdown Ring, Counters & Cycle Times */}
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--gap)", minHeight: 0 }}>
        {/* Batch Progress + Countdown Ring */}
        <div className="panel" style={{ display: "flex", alignItems: "center", gap: "16px" }}>
          <div style={{ position: "relative", width: "104px", height: "104px", flexShrink: 0 }}>
            <svg width="104" height="104" viewBox="0 0 104 104">
              <circle cx="52" cy="52" r={r} fill="none" stroke="var(--bg-2)" strokeWidth="10" />
              <circle
                cx="52"
                cy="52"
                r={r}
                fill="none"
                stroke={machine.state === "CYCLE_PAUSE" ? "var(--warn)" : "var(--ok)"}
                strokeWidth="10"
                strokeDasharray={circ}
                strokeDashoffset={
                  machine.state === "CYCLE_PAUSE" ? circ * (1 - pauseFrac) : circ * (1 - batchPct / 100)
                }
                transform="rotate(-90 52 52)"
              />
            </svg>
            <div
              className="mono"
              style={{
                position: "absolute",
                inset: 0,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                fontWeight: 800,
              }}
            >
              {machine.state === "CYCLE_PAUSE" ? (
                <>
                  <span style={{ color: "var(--warn)", fontSize: "1.15rem" }}>{pauseRem.toFixed(1)}s</span>
                  <span style={{ fontSize: "0.7rem", color: "var(--text-1)" }}>RESUME</span>
                </>
              ) : (
                <>
                  <span style={{ fontSize: "1.15rem" }}>
                    {machine.cycle}/{machine.cycle_total}
                  </span>
                  <span style={{ fontSize: "0.7rem", color: "var(--text-1)" }}>BATCH</span>
                </>
              )}
            </div>
          </div>

          <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "8px" }}>
            <div style={{ fontWeight: 700 }}>
              {machine.state === "CYCLE_PAUSE"
                ? `Auto-Resuming Batch #${machine.batch + 1}`
                : `Cycle ${machine.cycle} of ${machine.cycle_total}`}
            </div>
            <div
              style={{
                height: "18px",
                background: "var(--bg-0)",
                border: "2px solid var(--border)",
                borderRadius: "4px",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  width: `${batchPct}%`,
                  height: "100%",
                  background: machine.state === "CYCLE_PAUSE" ? "var(--warn)" : "var(--ok)",
                }}
              />
            </div>
            <div style={{ fontSize: "0.85rem", color: "var(--text-1)" }}>
              Auto-pause interval: <span className="mono">{pauseTotal}s</span> (no manual reset)
            </div>
          </div>
        </div>

        {/* Accept / Reject / Total / Yield */}
        <div className="panel" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
          <div style={{ background: "var(--bg-2)", padding: "10px", border: "2px solid var(--border)", borderRadius: "4px" }}>
            <div style={{ fontSize: "0.8rem", color: "var(--text-1)" }}>TOTAL PRODUCED</div>
            <div className="mono" style={{ fontSize: "1.8rem", fontWeight: 800 }}>{counts.total}</div>
          </div>
          <div style={{ background: "var(--bg-2)", padding: "10px", border: "2px solid var(--border)", borderRadius: "4px" }}>
            <div style={{ fontSize: "0.8rem", color: "var(--text-1)" }}>YIELD RATE</div>
            <div className="mono" style={{ fontSize: "1.8rem", fontWeight: 800, color: "var(--info)" }}>{yieldPct}%</div>
          </div>
          <div style={{ background: "var(--ok-bg)", padding: "10px", border: "2px solid var(--ok)", borderRadius: "4px" }}>
            <div style={{ fontSize: "0.8rem", color: "var(--ok)" }}>ACCEPT BIN</div>
            <div className="mono" style={{ fontSize: "1.8rem", fontWeight: 800, color: "var(--ok)" }}>{counts.accept}</div>
          </div>
          <div style={{ background: "var(--alarm-bg)", padding: "10px", border: "2px solid var(--alarm)", borderRadius: "4px" }}>
            <div style={{ fontSize: "0.8rem", color: "var(--alarm)" }}>REJECT BIN</div>
            <div className="mono" style={{ fontSize: "1.8rem", fontWeight: 800, color: "var(--alarm)" }}>{counts.reject}</div>
          </div>
        </div>

        {/* Cycle Time & Last Inspection */}
        <div className="panel" style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: "8px", minHeight: 0 }}>
          <div className="panel-header" style={{ marginBottom: 0 }}>
            <span>Cycle Timing & Vision</span>
            {vision.last_verdict && (
              <span className={`tag ${vision.last_verdict === "PASS" ? "tag-ok" : "tag-alarm"}`}>
                LAST: {vision.last_verdict}
              </span>
            )}
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            {(vision.checks.length > 0
              ? vision.checks
              : [
                  { name: "presence", pass: true, value: 0, threshold: 7 },
                  { name: "engagement", pass: true, value: 0, threshold: 3500 },
                  { name: "orientation", pass: true, value: 0, threshold: 0.72 },
                ]
            ).map((c) => (
              <div
                key={c.name}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "6px 10px",
                  background: "var(--bg-2)",
                  border: "2px solid var(--border)",
                  borderRadius: "4px",
                  fontSize: "0.88rem",
                }}
              >
                <span style={{ textTransform: "uppercase", fontWeight: 700 }}>{c.name}</span>
                <span className="mono" style={{ color: vision.last_verdict ? (c.pass ? "var(--ok)" : "var(--alarm)") : "var(--text-1)" }}>
                  {vision.last_verdict ? `${c.value} / ${c.threshold} (${c.pass ? "PASS" : "FAIL"})` : `thresh ${c.threshold}`}
                </span>
              </div>
            ))}
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: "2px solid var(--border)", paddingTop: "8px" }}>
            <div>
              <div style={{ fontSize: "0.8rem", color: "var(--text-1)" }}>LAST CYCLE</div>
              <div className="mono" style={{ fontSize: "1.35rem", fontWeight: 800 }}>
                {(counts.last_cycle_time_s ?? 0).toFixed(2)}s
              </div>
            </div>
            <div>
              <div style={{ fontSize: "0.8rem", color: "var(--text-1)" }}>AVERAGE CYCLE</div>
              <div className="mono" style={{ fontSize: "1.35rem", fontWeight: 800 }}>
                {(counts.avg_cycle_time_s ?? 0).toFixed(2)}s
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
