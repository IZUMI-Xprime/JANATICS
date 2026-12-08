import React, { useEffect, useState } from "react";
import { useHmi } from "../store/hmiStore";

interface ProdRecord {
  id: number;
  ts: number;
  cycle: number;
  verdict: string;
  image_path: string | null;
}

export const VisionScreen: React.FC = () => {
  const { telemetry, config, role, requestEngineerUnlock, refreshConfig, apiCall } = useHmi();
  const [liveMode, setLiveMode] = useState(true);
  const [history, setHistory] = useState<ProdRecord[]>([]);
  const [cal, setCal] = useState({
    cx: 320,
    cy: 240,
    r_inner: 84,
    r_outer: 119,
    ball_mode: 1,
    min_crown_area: 3500,
    min_presence_edges: 500,
    min_angular_uniformity: 0.72,
    ball_v_min: 115,
    v_max: 75,
  });
  const [busy, setBusy] = useState(false);
  const [snapTick, setSnapTick] = useState(0);

  useEffect(() => {
    if (config?.vision) {
      setCal({
        cx: config.vision.roi.cx,
        cy: config.vision.roi.cy,
        r_inner: config.vision.roi.r_inner,
        r_outer: config.vision.roi.r_outer,
        ball_mode: config.vision.thresholds.ball_mode ?? 1,
        min_crown_area: config.vision.thresholds.min_crown_area ?? 3500,
        min_presence_edges: config.vision.thresholds.min_presence_edges ?? 500,
        min_angular_uniformity: config.vision.thresholds.min_angular_uniformity ?? 0.72,
        ball_v_min: config.vision.thresholds.ball_v_min ?? 115,
        v_max: config.vision.thresholds.v_max ?? 75,
      });
    }
  }, [config]);

  const loadHistory = async () => {
    try {
      const res = await apiCall<{ records: ProdRecord[] }>("/production?limit=20", { silent: true });
      setHistory(res.records);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadHistory();
  }, [telemetry.counts.total]);

  // Periodic snapshot refresh fallback if MJPEG isn't used
  useEffect(() => {
    if (!liveMode) return;
    const id = window.setInterval(() => setSnapTick((t) => t + 1), 600);
    return () => window.clearInterval(id);
  }, [liveMode]);

  const triggerInspect = async () => {
    setBusy(true);
    try {
      await apiCall("/vision/trigger", { method: "POST" });
      await loadHistory();
    } finally {
      setBusy(false);
    }
  };

  const applyCalibration = async (save: boolean) => {
    setBusy(true);
    try {
      await apiCall("/vision/calibrate", {
        method: "POST",
        body: { ...cal, save },
      });
      if (save) await refreshConfig();
      setSnapTick((t) => t + 1);
    } finally {
      setBusy(false);
    }
  };

  const isEngineer = role === "ENGINEER";
  const imgSrc = liveMode
    ? `/vision/latest.jpg?annotated=1&t=${snapTick}`
    : telemetry.vision.last_image || `/vision/latest.jpg?annotated=1&t=${snapTick}`;

  return (
    <div style={{ display: "grid", gridTemplateColumns: "1.1fr 0.9fr", gap: "var(--gap)", height: "100%", minHeight: 0 }}>
      {/* Left: Live/Annotated Feed + 20-part History Strip */}
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--gap)", minHeight: 0 }}>
        <div className="panel" style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
          <div className="panel-header">
            <span>{liveMode ? "Live Annotated Feed" : "Last Saved Inspection"}</span>
            <div style={{ display: "flex", gap: "6px" }}>
              <button
                onClick={() => setLiveMode(!liveMode)}
                className={liveMode ? "btn-info" : ""}
                style={{ minHeight: "38px", padding: "4px 10px", fontSize: "0.85rem" }}
              >
                {liveMode ? "Showing Live" : "Showing Last"}
              </button>
              <button
                className="btn-ok"
                disabled={busy}
                onClick={triggerInspect}
                style={{ minHeight: "38px", padding: "4px 12px", fontSize: "0.85rem" }}
              >
                Trigger Check
              </button>
            </div>
          </div>

          <div
            style={{
              flex: 1,
              minHeight: 0,
              background: "#000",
              border: "2px solid var(--border)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              overflow: "hidden",
            }}
          >
            <img
              src={imgSrc}
              alt="Bearing Inspection Feed"
              style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }}
            />
          </div>
        </div>

        {/* Last 20 Parts Strip */}
        <div className="panel" style={{ height: "120px", display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--text-1)", marginBottom: "6px" }}>
            RECENT 20 PARTS
          </div>
          <div style={{ display: "flex", gap: "8px", overflowX: "auto", alignItems: "center" }}>
            {history.length === 0 && <span style={{ color: "var(--text-dim)" }}>No inspections logged yet.</span>}
            {history.map((item) => (
              <div
                key={item.id}
                style={{
                  flexShrink: 0,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  padding: "4px",
                  border: `2px solid ${item.verdict === "PASS" ? "var(--ok)" : "var(--alarm)"}`,
                  borderRadius: "4px",
                  background: "var(--bg-2)",
                }}
              >
                {item.image_path && (
                  <img
                    src={item.image_path}
                    alt={`#${item.cycle}`}
                    style={{ width: "54px", height: "40px", objectFit: "cover" }}
                  />
                )}
                <span className="mono" style={{ fontSize: "0.75rem" }}>
                  #{item.cycle} {item.verdict}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Right: Per-Check Results + Live Calibration + Sim Defect Selector */}
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--gap)", minHeight: 0, overflowY: "auto" }}>
        <div className="panel">
          <div className="panel-header">
            <span>Inspection Checks</span>
            {telemetry.vision.last_verdict && (
              <span className={`tag ${telemetry.vision.last_verdict === "PASS" ? "tag-ok" : "tag-alarm"}`}>
                {telemetry.vision.last_verdict}
              </span>
            )}
          </div>

          <table className="hmi-table">
            <thead>
              <tr>
                <th>Check</th>
                <th>Value</th>
                <th>Thresh</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {telemetry.vision.checks.map((chk) => (
                <tr key={chk.name}>
                  <td style={{ fontWeight: 700, textTransform: "uppercase" }}>{chk.name}</td>
                  <td className="mono">{chk.value}</td>
                  <td className="mono">{chk.threshold}</td>
                  <td>
                    <span className={`tag ${chk.pass ? "tag-ok" : "tag-alarm"}`}>
                      {chk.pass ? "PASS" : "FAIL"}
                    </span>
                  </td>
                </tr>
              ))}
              {telemetry.vision.checks.length === 0 && (
                <tr>
                  <td colSpan={4} style={{ color: "var(--text-dim)" }}>
                    Click "Trigger Check" to run inspection.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Sim Defect Injector */}
        {telemetry.machine.sim_mode && (
          <div className="panel">
            <div className="panel-header">
              <span>Simulation Camera Part Mode</span>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
              {(["auto", "pass", "missing_ball", "missing_spacer", "skewed_balls", "empty_bed"] as const).map(
                (m) => (
                  <button
                    key={m}
                    onClick={() => apiCall("/sim/vision-defect", { method: "POST", body: { mode: m } })}
                    style={{ minHeight: "42px", fontSize: "0.85rem", padding: "4px 10px" }}
                  >
                    {m.replace("_", " ")}
                  </button>
                )
              )}
            </div>
          </div>
        )}

        {/* ROI & Threshold Calibration */}
        <div className="panel" style={{ flex: 1 }}>
          <div className="panel-header">
            <span>ROI & Threshold Calibration</span>
            {!isEngineer && (
              <button className="btn-info" onClick={requestEngineerUnlock} style={{ minHeight: "36px", fontSize: "0.82rem" }}>
                Unlock Engineer
              </button>
            )}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
            {(
              [
                ["cx", "ROI Center X"],
                ["cy", "ROI Center Y"],
                ["r_inner", "Inner Radius"],
                ["r_outer", "Outer Radius"],
                ["min_presence_edges", "Min Edges"],
                ["min_crown_area", "Min Crown px"],
                ["ball_v_min", "Ball V Min"],
                ["v_max", "Crown V Max"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} style={{ display: "flex", flexDirection: "column", gap: "3px", fontSize: "0.85rem" }}>
                <span style={{ color: "var(--text-1)" }}>{label}</span>
                <input
                  type="number"
                  disabled={!isEngineer}
                  value={cal[key]}
                  onChange={(e) => setCal({ ...cal, [key]: Number(e.target.value) })}
                />
              </label>
            ))}

            <label style={{ display: "flex", flexDirection: "column", gap: "3px", fontSize: "0.85rem" }}>
              <span style={{ color: "var(--text-1)" }}>Ball Detector</span>
              <select
                disabled={!isEngineer}
                value={cal.ball_mode}
                onChange={(e) => setCal({ ...cal, ball_mode: Number(e.target.value) })}
              >
                <option value={1}>1: Metallic Crescent</option>
                <option value={0}>0: HoughCircles</option>
              </select>
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: "3px", fontSize: "0.85rem" }}>
              <span style={{ color: "var(--text-1)" }}>Min Uniformity</span>
              <input
                type="number"
                step="0.02"
                min="0"
                max="1"
                disabled={!isEngineer}
                value={cal.min_angular_uniformity}
                onChange={(e) => setCal({ ...cal, min_angular_uniformity: Number(e.target.value) })}
              />
            </label>
          </div>

          <div style={{ display: "flex", gap: "8px", marginTop: "10px" }}>
            <button
              disabled={!isEngineer || busy}
              onClick={() => applyCalibration(false)}
              style={{ flex: 1 }}
            >
              Preview Live
            </button>
            <button
              className="btn-ok"
              disabled={!isEngineer || busy}
              onClick={() => applyCalibration(true)}
              style={{ flex: 1 }}
            >
              Save to machine.yaml
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
