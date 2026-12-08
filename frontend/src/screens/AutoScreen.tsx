import React, { useEffect, useRef } from "react";
import { Panel } from "../components/Panel";
import { useHmi } from "../store/hmiStore";
import { checkDisplayName, yieldColorToken } from "../utils/format";

export const AutoScreen: React.FC = () => {
  const { telemetry, recipe } = useHmi();
  const { machine, counts, vision } = telemetry;
  const activeRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "center", behavior: "auto" });
  }, [machine.step_id]);

  const steps = recipe?.steps ?? [];
  const completedSet = new Set(machine.completed_steps);
  const yieldVal = counts.total > 0 ? (counts.accept / counts.total) * 100 : null;
  const yieldText = yieldVal !== null ? yieldVal.toFixed(1) : "—";
  const yieldCol = yieldColorToken(
    yieldVal,
    counts.total,
    machine.yield_warn_pct ?? 90,
    machine.yield_alarm_pct ?? 75
  );

  const cycleTotal = Math.max(1, machine.cycle_total || recipe?.cycle_count || 5);
  const activeIdx = steps.findIndex((s) => s.id === machine.step_id);
  const nextStepId = activeIdx >= 0 && activeIdx + 1 < steps.length ? steps[activeIdx + 1].id : null;
  const stepPct = steps.length > 0 ? Math.min(100, (completedSet.size / steps.length) * 100) : 0;

  const pauseTotal = machine.pause_total || recipe?.batch_pause_s || 10;
  const pauseRem = Math.max(0, machine.pause_remaining || 0);
  const pauseRatio = Math.min(1, Math.max(0, pauseRem / Math.max(0.1, pauseTotal)));
  const ringR = 14;
  const ringC = 2 * Math.PI * ringR;

  const verdictBanner = vision.last_verdict ? (
    <span className={`tag ${vision.last_verdict === "PASS" ? "tag-ok" : "tag-alarm"}`}>
      {vision.last_verdict}
    </span>
  ) : (
    <span className="tag">NO PART</span>
  );

  return (
    <div className="auto-layout">
      {/* Left 58%: Step Table with Headers & Active-Step Marker */}
      <Panel
        title={`Run Sequence (${steps.length} Steps)`}
        right={
          <span style={{ fontSize: "14px", color: "var(--text-1)" }}>
            Program: <strong className="mono" style={{ color: "var(--text-0)" }}>{machine.recipe}</strong>
          </span>
        }
        bodyClassName="flush"
        bodyStyle={{ overflowY: "auto" }}
      >
        <div className="sfc-header">
          <span>#</span>
          <span>Step</span>
          <span>Station</span>
          <span style={{ textAlign: "right" }}>Est.</span>
          <span style={{ textAlign: "right" }}>Actual</span>
        </div>

        {steps.map((step) => {
          const isActive = machine.step_id === step.id;
          const isNext = nextStepId === step.id;
          const isDone = completedSet.has(step.id);
          const actual = isActive ? machine.step_elapsed_s : machine.step_times[step.id];

          return (
            <div
              key={step.id}
              ref={isActive ? activeRef : null}
              className={`sfc-row ${isActive ? "active" : isDone ? "done" : ""}`}
            >
              <span
                className="mono"
                style={{
                  fontWeight: 700,
                  color: isActive ? "var(--info)" : isDone ? "var(--ok)" : "var(--text-1)",
                }}
              >
                {isDone ? "✓" : step.id}
              </span>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  minWidth: 0,
                }}
              >
                <span
                  style={{
                    fontWeight: isActive ? 700 : 500,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    color: isActive ? "var(--text-0)" : undefined,
                  }}
                >
                  {step.name}
                </span>
                {isNext && (
                  <span
                    className="tag tag-info"
                    style={{ fontSize: "12px", padding: "1px 6px", flexShrink: 0 }}
                  >
                    NEXT
                  </span>
                )}
              </div>

              <span
                style={{
                  fontSize: "14px",
                  color: "var(--text-1)",
                  textTransform: "capitalize",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {step.subsystem.replace(/_/g, " ")}
              </span>

              <span className="mono" style={{ textAlign: "right", color: "var(--text-dim)" }}>
                {step.timeout.toFixed(0)}s
              </span>

              <span
                className="mono"
                style={{
                  textAlign: "right",
                  fontWeight: isActive ? 700 : 500,
                  color: isActive
                    ? "var(--info)"
                    : actual !== undefined
                    ? "var(--text-0)"
                    : "var(--text-dim)",
                }}
              >
                {actual !== undefined ? `${actual.toFixed(1)}s` : "—"}
              </span>
            </div>
          );
        })}
      </Panel>

      {/* Right Column: Batch Card + Counters + Last Inspection */}
      <div style={{ display: "grid", gridTemplateRows: "auto auto minmax(0, 1fr)", gap: "var(--gap)", minHeight: 0 }}>
        {/* Batch Card */}
        <Panel
          title="Batch Execution"
          right={
            <span className="mono" style={{ fontSize: "14px", color: "var(--text-0)", fontWeight: 700 }}>
              CYCLE {machine.cycle} / {cycleTotal}
            </span>
          }
          bodyStyle={{ display: "flex", flexDirection: "column", gap: "8px", overflow: "visible" }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
            <span style={{ fontWeight: 600, fontSize: "16px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {machine.step_name ||
                (machine.state === "CYCLE_PAUSE"
                  ? "Waiting between batch cycles"
                  : machine.homed
                  ? "Ready to start batch"
                  : "Homing required")}
            </span>

            {machine.state === "CYCLE_PAUSE" ? (
              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
                <svg width="34" height="34" viewBox="0 0 36 36">
                  <circle cx="18" cy="18" r={ringR} stroke="var(--bg-0)" strokeWidth="4" fill="none" />
                  <circle
                    cx="18"
                    cy="18"
                    r={ringR}
                    stroke="var(--warn)"
                    strokeWidth="4"
                    fill="none"
                    strokeDasharray={ringC}
                    strokeDashoffset={ringC * (1 - pauseRatio)}
                    transform="rotate(-90 18 18)"
                  />
                </svg>
                <span className="mono" style={{ fontWeight: 700, color: "var(--warn)" }}>
                  {Math.ceil(pauseRem)}s pause
                </span>
              </div>
            ) : (
              <span className="mono" style={{ fontSize: "15px", color: "var(--text-1)", flexShrink: 0 }}>
                Step <strong style={{ color: "var(--text-0)" }}>{completedSet.size}</strong> / {steps.length}
              </span>
            )}
          </div>

          {/* Segmented Batch Progress Bar */}
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(cycleTotal, 20)}, 1fr)`, gap: "3px" }}>
            {Array.from({ length: Math.min(cycleTotal, 20) }).map((_, i) => {
              const segIdx = i + 1;
              const isPast =
                machine.state === "IDLE"
                  ? segIdx <= machine.cycle && machine.cycle > 0 && completedSet.size === steps.length
                  : segIdx < machine.cycle || (segIdx === machine.cycle && completedSet.size >= steps.length);
              const isCurr =
                machine.state === "RUNNING" || machine.state === "PAUSED"
                  ? segIdx === machine.cycle && completedSet.size < steps.length
                  : false;
              return (
                <div
                  key={i}
                  style={{
                    height: "10px",
                    background: "var(--bg-0)",
                    border: "1px solid var(--border)",
                    borderRadius: "2px",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      height: "100%",
                      width: isPast ? "100%" : isCurr ? `${stepPct}%` : "0%",
                      background: isPast ? "var(--ok)" : "var(--info)",
                    }}
                  />
                </div>
              );
            })}
          </div>
        </Panel>

        {/* Counters Grid */}
        <Panel title="Run Counters" bodyClassName="flush no-scroll">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)" }}>
            <div style={{ padding: "8px 12px", borderRight: "1px solid var(--border)", borderBottom: "1px solid var(--border)" }}>
              <div style={{ fontSize: "13px", color: "var(--text-1)" }}>Total</div>
              <div className="num-val" style={{ fontSize: "22px" }}>{counts.total}</div>
            </div>
            <div style={{ padding: "8px 12px", borderRight: "1px solid var(--border)", borderBottom: "1px solid var(--border)" }}>
              <div style={{ fontSize: "13px", color: "var(--text-1)" }}>Accept</div>
              <div className="num-val" style={{ fontSize: "22px", color: counts.accept > 0 ? "var(--ok)" : "var(--text-0)" }}>
                {counts.accept}
              </div>
            </div>
            <div style={{ padding: "8px 12px", borderBottom: "1px solid var(--border)" }}>
              <div style={{ fontSize: "13px", color: "var(--text-1)" }}>Reject</div>
              <div className="num-val" style={{ fontSize: "22px", color: counts.reject > 0 ? "var(--alarm)" : "var(--text-0)" }}>
                {counts.reject}
              </div>
            </div>
            <div style={{ padding: "8px 12px", borderRight: "1px solid var(--border)" }}>
              <div style={{ fontSize: "13px", color: "var(--text-1)" }}>Yield</div>
              <div className="num-val" style={{ fontSize: "20px", color: yieldCol }}>
                {yieldText}
                {yieldVal !== null && <span className="num-unit">%</span>}
              </div>
            </div>
            <div style={{ padding: "8px 12px", borderRight: "1px solid var(--border)" }}>
              <div style={{ fontSize: "13px", color: "var(--text-1)" }}>Last Cycle</div>
              <div className="num-val" style={{ fontSize: "20px" }}>
                {(counts.last_cycle_time_s ?? 0).toFixed(1)}
                <span className="num-unit">s</span>
              </div>
            </div>
            <div style={{ padding: "8px 12px" }}>
              <div style={{ fontSize: "13px", color: "var(--text-1)" }}>Avg Cycle</div>
              <div className="num-val" style={{ fontSize: "20px" }}>
                {(counts.avg_cycle_time_s ?? 0).toFixed(1)}
                <span className="num-unit">s</span>
              </div>
            </div>
          </div>
        </Panel>

        {/* Last Inspection */}
        <Panel title="Last Inspection" right={verdictBanner} bodyStyle={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          {vision.last_verdict && vision.last_image ? (
            <>
              <div
                style={{
                  width: "100%",
                  aspectRatio: "4 / 3",
                  maxHeight: "128px",
                  background: "var(--bg-0)",
                  border: `2px solid ${vision.last_verdict === "PASS" ? "var(--ok)" : "var(--alarm)"}`,
                  borderRadius: "var(--radius-panel)",
                  overflow: "hidden",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                <img
                  src={vision.last_image}
                  alt="Last inspected bearing"
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                />
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "7px" }}>
                {vision.checks.map((c) => {
                  const maxScale = Math.max(c.threshold * 1.5, c.value * 1.1, 1);
                  const valPct = Math.min(100, (c.value / maxScale) * 100);
                  const threshPct = Math.min(98, (c.threshold / maxScale) * 100);
                  return (
                    <div key={c.name} style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "15px" }}>
                        <span style={{ fontWeight: 600 }}>{checkDisplayName(c.name)}</span>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <span className="mono" style={{ fontSize: "14px" }}>
                            {c.value} <span style={{ color: "var(--text-dim)" }}>/ {c.threshold}</span>
                          </span>
                          <span
                            className={`tag ${c.pass ? "tag-ok" : "tag-alarm"}`}
                            style={{ fontSize: "12px", padding: "1px 6px" }}
                          >
                            {c.pass ? "PASS" : "FAIL"}
                          </span>
                        </div>
                      </div>
                      <div className="bar-track" style={{ height: "8px" }}>
                        <div className={`bar-fill ${c.pass ? "ok" : "alarm"}`} style={{ width: `${valPct}%` }} />
                        <div className="bar-thresh" style={{ left: `${threshPct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <div
              style={{
                flex: 1,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: "8px",
                color: "var(--text-dim)",
                border: "1px dashed var(--border)",
                borderRadius: "var(--radius-panel)",
                padding: "12px",
              }}
            >
              <svg width="72" height="72" viewBox="0 0 80 80" aria-hidden="true">
                <circle cx="40" cy="40" r="30" stroke="var(--border-strong)" strokeWidth="2" fill="none" strokeDasharray="4 4" />
                <circle cx="40" cy="40" r="16" stroke="var(--border-strong)" strokeWidth="2" fill="none" strokeDasharray="4 4" />
                {[0, 1, 2, 3, 4, 5, 6].map((i) => {
                  const a = (i * Math.PI * 2) / 7;
                  return (
                    <circle
                      key={i}
                      cx={40 + 23 * Math.cos(a)}
                      cy={40 + 23 * Math.sin(a)}
                      r="3.2"
                      stroke="var(--border-strong)"
                      strokeWidth="1.5"
                      fill="none"
                    />
                  );
                })}
              </svg>
              <span style={{ fontSize: "15px" }}>No part inspected in this run</span>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
};
