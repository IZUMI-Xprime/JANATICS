import React, { useCallback, useEffect, useState } from "react";
import { useHmi } from "../store/hmiStore";

interface SerialEntry {
  ts: number;
  dir: string;
  line: string;
}

interface DiagnosticsPayload {
  controllers: {
    marlin: {
      status: string;
      state: string;
      latency_ms: number;
      error_count: number;
      tx_count: number;
      rx_count: number;
      last_error: string | null;
      serial_log: SerialEntry[];
      settings: Record<string, string>;
    };
    grbl: {
      status: string;
      state: string;
      latency_ms: number;
      error_count: number;
      tx_count: number;
      rx_count: number;
      last_error: string | null;
      serial_log: SerialEntry[];
      settings: Record<string, string>;
    };
    camera: {
      status: string;
      stream_url: string;
      frame_count: number;
      last_error: string | null;
    };
  };
}

export const IoDiagnosticsScreen: React.FC = () => {
  const { telemetry, config, role, engineerPin, requestEngineerUnlock, apiCall } = useHmi();
  const [diag, setDiag] = useState<DiagnosticsPayload | null>(null);
  const [activeTab, setActiveTab] = useState<"marlin" | "grbl">("marlin");
  const [rawCmd, setRawCmd] = useState("");
  const [rawReply, setRawReply] = useState("");

  const fetchDiag = useCallback(async () => {
    try {
      const data = await apiCall<DiagnosticsPayload>("/diagnostics", { silent: true });
      setDiag(data);
    } catch {
      // ignore
    }
  }, [apiCall]);

  useEffect(() => {
    fetchDiag();
    const id = window.setInterval(fetchDiag, 1200);
    return () => window.clearInterval(id);
  }, [fetchDiag]);

  const sendSerial = async () => {
    if (!rawCmd.trim()) return;
    try {
      const res = await apiCall<{ ok: boolean; lines: string[]; error?: string }>(
        `/diagnostics/serial/${activeTab}`,
        { method: "POST", body: { command: rawCmd.trim(), pin: engineerPin } }
      );
      setRawReply(res.lines.join(" | ") || (res.ok ? "ok" : res.error || "ERR"));
      setRawCmd("");
      fetchDiag();
    } catch (e) {
      setRawReply(e instanceof Error ? e.message : "Failed");
    }
  };

  const ctrlDiag = diag?.controllers[activeTab];
  const isEngineer = role === "ENGINEER";

  return (
    <div style={{ display: "grid", gridTemplateColumns: "0.9fr 1.1fr", gap: "var(--gap)", height: "100%", minHeight: 0 }}>
      {/* Left: Live Inputs/Endstops/Outputs + Sim Fault Tools */}
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--gap)", minHeight: 0, overflowY: "auto" }}>
        <div className="panel">
          <div className="panel-header">
            <span>Inputs & Endstops</span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px" }}>
            {Object.entries(telemetry.inputs).map(([key, val]) => {
              const cfgIn = config?.inputs[key];
              const isAlert = (key === "estop" || key.startsWith("limit_")) && val;
              return (
                <div
                  key={key}
                  style={{
                    padding: "8px 10px",
                    border: `2px solid ${isAlert ? "var(--alarm)" : "var(--border)"}`,
                    borderRadius: "4px",
                    background: isAlert ? "var(--alarm-bg)" : "var(--bg-2)",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "6px",
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: "0.86rem", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {cfgIn?.label ?? key}
                    </div>
                    <div className="mono" style={{ fontSize: "0.75rem", color: "var(--text-1)" }}>
                      {cfgIn?.pin_tag ?? key}
                    </div>
                  </div>
                  <span className={`tag ${val ? (isAlert ? "tag-alarm" : "tag-ok") : "tag-idle"}`}>
                    {val ? "HIGH" : "LOW"}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="panel">
          <div className="panel-header">
            <span>Outputs State</span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px" }}>
            {Object.entries(telemetry.outputs).map(([key, val]) => {
              const on = typeof val === "boolean" ? val : Number(val) > 45;
              return (
                <div
                  key={key}
                  style={{
                    padding: "8px 10px",
                    border: "2px solid var(--border)",
                    borderRadius: "4px",
                    background: "var(--bg-2)",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <span style={{ fontSize: "0.86rem", fontWeight: 600 }}>{key}</span>
                  <span className={`tag ${on ? "tag-ok" : "tag-idle"}`}>
                    {typeof val === "boolean" ? (val ? "ON" : "OFF") : `${val}°`}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {telemetry.machine.sim_mode && (
          <div className="panel">
            <div className="panel-header">
              <span>Simulation Fault Injection</span>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
              <button
                className={telemetry.inputs.estop ? "btn-alarm" : ""}
                onClick={() =>
                  apiCall("/sim/estop", { method: "POST", body: { active: !telemetry.inputs.estop } })
                }
              >
                {telemetry.inputs.estop ? "Release Sim E-Stop" : "Trigger Sim E-Stop"}
              </button>
              <button
                className={telemetry.controllers.marlin !== "READY" ? "btn-ok" : "btn-warn"}
                onClick={() =>
                  apiCall("/sim/disconnect", {
                    method: "POST",
                    body: { target: "marlin", disconnected: telemetry.controllers.marlin === "READY" },
                  })
                }
              >
                {telemetry.controllers.marlin === "READY" ? "Unplug Marlin" : "Reconnect Marlin"}
              </button>
              <button
                className={telemetry.controllers.grbl !== "READY" ? "btn-ok" : "btn-warn"}
                onClick={() =>
                  apiCall("/sim/disconnect", {
                    method: "POST",
                    body: { target: "grbl", disconnected: telemetry.controllers.grbl === "READY" },
                  })
                }
              >
                {telemetry.controllers.grbl === "READY" ? "Unplug GRBL" : "Reconnect GRBL"}
              </button>
              <button
                className={telemetry.controllers.camera !== "READY" ? "btn-ok" : "btn-warn"}
                onClick={() =>
                  apiCall("/sim/disconnect", {
                    method: "POST",
                    body: { target: "camera", disconnected: telemetry.controllers.camera === "READY" },
                  })
                }
              >
                {telemetry.controllers.camera === "READY" ? "Drop Camera" : "Restore Camera"}
              </button>
              <button
                onClick={() => apiCall("/sim/fault-press", { method: "POST", body: { enabled: true } })}
              >
                Inject Press Fault
              </button>
              <button
                onClick={() => apiCall("/sim/fault-press", { method: "POST", body: { enabled: false } })}
              >
                Clear Press Fault
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Right: Controller Link Stats, Serial Console & Firmware Settings */}
      <div className="panel" style={{ display: "flex", flexDirection: "column", gap: "10px", minHeight: 0 }}>
        <div className="panel-header">
          <span>Controller Diagnostics</span>
          <div style={{ display: "flex", gap: "6px" }}>
            <button
              className={activeTab === "marlin" ? "btn-info" : ""}
              onClick={() => setActiveTab("marlin")}
              style={{ minHeight: "38px", padding: "4px 12px" }}
            >
              Marlin
            </button>
            <button
              className={activeTab === "grbl" ? "btn-info" : ""}
              onClick={() => setActiveTab("grbl")}
              style={{ minHeight: "38px", padding: "4px 12px" }}
            >
              GRBL (Mega)
            </button>
          </div>
        </div>

        {/* Link Stats */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "8px" }}>
          <div style={{ background: "var(--bg-2)", padding: "8px", border: "2px solid var(--border)" }}>
            <div style={{ fontSize: "0.75rem", color: "var(--text-1)" }}>STATUS</div>
            <div className="mono" style={{ fontWeight: 700 }}>{ctrlDiag?.state ?? "-"}</div>
          </div>
          <div style={{ background: "var(--bg-2)", padding: "8px", border: "2px solid var(--border)" }}>
            <div style={{ fontSize: "0.75rem", color: "var(--text-1)" }}>LATENCY</div>
            <div className="mono" style={{ fontWeight: 700 }}>{ctrlDiag?.latency_ms ?? 0} ms</div>
          </div>
          <div style={{ background: "var(--bg-2)", padding: "8px", border: "2px solid var(--border)" }}>
            <div style={{ fontSize: "0.75rem", color: "var(--text-1)" }}>TX / RX</div>
            <div className="mono" style={{ fontWeight: 700 }}>
              {ctrlDiag?.tx_count ?? 0} / {ctrlDiag?.rx_count ?? 0}
            </div>
          </div>
          <div style={{ background: "var(--bg-2)", padding: "8px", border: "2px solid var(--border)" }}>
            <div style={{ fontSize: "0.75rem", color: "var(--text-1)" }}>ERRORS</div>
            <div className="mono" style={{ fontWeight: 700, color: (ctrlDiag?.error_count ?? 0) > 0 ? "var(--alarm)" : "var(--ok)" }}>
              {ctrlDiag?.error_count ?? 0}
            </div>
          </div>
        </div>

        {/* Raw Serial Console */}
        <div
          className="mono"
          style={{
            flex: 1,
            minHeight: "140px",
            background: "var(--bg-0)",
            border: "2px solid var(--border)",
            padding: "8px",
            overflowY: "auto",
            fontSize: "0.84rem",
          }}
        >
          {(ctrlDiag?.serial_log ?? []).slice(-60).map((entry, idx) => (
            <div
              key={idx}
              style={{
                color:
                  entry.dir.startsWith("TX")
                    ? "var(--info)"
                    : entry.dir === "SYS"
                    ? "var(--warn)"
                    : "var(--text-0)",
              }}
            >
              [{entry.dir}] {entry.line}
            </div>
          ))}
        </div>

        {/* Raw Console Command Input (Engineer only) */}
        {isEngineer ? (
          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            <input
              placeholder={`Send raw ${activeTab.toUpperCase()} command (e.g. ${activeTab === "marlin" ? "M114" : "$$"})`}
              value={rawCmd}
              onChange={(e) => setRawCmd(e.target.value)}
              style={{ flex: 1 }}
            />
            <button className="btn-info" onClick={sendSerial}>
              Send
            </button>
          </div>
        ) : (
          <div className="inline-reason">
            <span>Serial console is read-only for Operators.</span>
            <button className="btn-info" onClick={requestEngineerUnlock}>
              Engineer PIN
            </button>
          </div>
        )}
        {rawReply && (
          <div className="mono" style={{ fontSize: "0.85rem", color: "var(--ok)" }}>
            Reply: {rawReply}
          </div>
        )}

        {/* Read-only Firmware Settings */}
        <div style={{ maxHeight: "130px", overflowY: "auto", borderTop: "2px solid var(--border)", paddingTop: "6px" }}>
          <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--text-1)", marginBottom: "4px" }}>
            FIRMWARE SETTINGS (READ-ONLY)
          </div>
          <div className="mono" style={{ fontSize: "0.8rem", color: "var(--text-1)" }}>
            {Object.entries(ctrlDiag?.settings ?? {}).map(([k, v]) => (
              <div key={k}>
                {k}: {v}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
