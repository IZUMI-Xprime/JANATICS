import React, { useEffect, useState } from "react";
import { MachineConfigData, useHmi } from "../store/hmiStore";

interface BackupInfo {
  name: string;
  size_bytes: number;
  modified_ts: number;
}

export const SettingsScreen: React.FC = () => {
  const {
    config,
    tbdItems,
    role,
    requestEngineerUnlock,
    lockOperator,
    twinRenderer,
    setTwinRenderer,
    refreshConfig,
    apiCall,
  } = useHmi();

  const [draft, setDraft] = useState<MachineConfigData | null>(null);
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [status, setStatus] = useState("");

  useEffect(() => {
    if (config) setDraft(structuredClone(config));
  }, [config]);

  const loadBackups = async () => {
    try {
      const res = await apiCall<{ backups: BackupInfo[] }>("/config/backups", { silent: true });
      setBackups(res.backups);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadBackups();
  }, []);

  const isEngineer = role === "ENGINEER";

  const saveConfig = async () => {
    if (!draft) return;
    setStatus("");
    try {
      const res = await apiCall<{ backup: string }>("/config", { method: "PUT", body: draft });
      await refreshConfig();
      await loadBackups();
      setStatus(`Saved machine.yaml (auto-backup: ${res.backup})`);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Save failed");
    }
  };

  const restoreBackup = async (name: string) => {
    await apiCall("/config/restore", { method: "POST", body: { backup_name: name } });
    await refreshConfig();
    await loadBackups();
    setStatus(`Restored backup ${name}`);
  };

  return (
    <div style={{ display: "grid", gridTemplateColumns: "1.1fr 0.9fr", gap: "var(--gap)", height: "100%", minHeight: 0 }}>
      {/* Left: Axis Steps/mm & Limits Calibration */}
      <div className="panel" style={{ display: "flex", flexDirection: "column", minHeight: 0 }}>
        <div className="panel-header">
          <span>Axis Steps/mm & Limits</span>
          <div style={{ display: "flex", gap: "8px" }}>
            {!isEngineer ? (
              <button className="btn-info" onClick={requestEngineerUnlock} style={{ minHeight: "40px" }}>
                Engineer PIN
              </button>
            ) : (
              <button className="btn-ok" onClick={saveConfig} style={{ minHeight: "40px" }}>
                Save Config
              </button>
            )}
          </div>
        </div>

        {status && (
          <div className="tag tag-info" style={{ marginBottom: "8px", padding: "6px 10px" }}>
            {status}
          </div>
        )}

        <div style={{ flex: 1, overflowY: "auto" }}>
          <table className="hmi-table">
            <thead>
              <tr>
                <th>Axis</th>
                <th>Ctrl / Pin</th>
                <th>Steps/mm</th>
                <th>Max Travel</th>
                <th>Max Feed</th>
              </tr>
            </thead>
            <tbody>
              {draft &&
                Object.entries(draft.axes).map(([name, ax]) => (
                  <tr key={name}>
                    <td>
                      <div style={{ fontWeight: 700 }}>{name}</div>
                      <div style={{ fontSize: "0.78rem", color: "var(--text-1)" }}>{ax.hardware_tag}</div>
                    </td>
                    <td className="mono">
                      {ax.controller.toUpperCase()} {ax.physical_axis}
                    </td>
                    <td>
                      <input
                        type="number"
                        disabled={!isEngineer}
                        value={ax.steps_per_mm}
                        onChange={(e) => {
                          const next = structuredClone(draft);
                          next.axes[name].steps_per_mm = Number(e.target.value);
                          setDraft(next);
                        }}
                        style={{ width: "92px" }}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        disabled={!isEngineer}
                        value={ax.max_travel}
                        onChange={(e) => {
                          const next = structuredClone(draft);
                          next.axes[name].max_travel = Number(e.target.value);
                          setDraft(next);
                        }}
                        style={{ width: "92px" }}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        disabled={!isEngineer}
                        value={ax.speed_limits.max_feed}
                        onChange={(e) => {
                          const next = structuredClone(draft);
                          next.axes[name].speed_limits.max_feed = Number(e.target.value);
                          setDraft(next);
                        }}
                        style={{ width: "96px" }}
                      />
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Right: Display, Access Level, Backups, Network & TBD Audit */}
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--gap)", minHeight: 0, overflowY: "auto" }}>
        <div className="panel" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          <div className="panel-header">
            <span>Display, Access & Network</span>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>Digital Twin Renderer</span>
            <div style={{ display: "flex", gap: "8px" }}>
              <button className={twinRenderer === "3d" ? "btn-info" : ""} onClick={() => setTwinRenderer("3d")}>
                3D Three.js
              </button>
              <button className={twinRenderer === "2d" ? "btn-info" : ""} onClick={() => setTwinRenderer("2d")}>
                2D SVG Fallback
              </button>
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>User Access Level: <strong>{role}</strong></span>
            {isEngineer ? (
              <button className="btn-warn" onClick={lockOperator}>
                Lock to Operator
              </button>
            ) : (
              <button className="btn-info" onClick={requestEngineerUnlock}>
                Unlock Engineer (PIN)
              </button>
            )}
          </div>

          <div className="mono" style={{ fontSize: "0.85rem", color: "var(--text-1)" }}>
            <div>Host: {window.location.host} | WS: /ws (10 Hz)</div>
            <div>ESP32-CAM URL: {config?.vision.stream_url}</div>
            <div>Tablet Screen: {config?.machine.tablet_screen_size}</div>
          </div>
        </div>

        {/* Config Backups */}
        <div className="panel">
          <div className="panel-header">
            <span>Config Backups ({backups.length})</span>
          </div>
          <div style={{ maxHeight: "140px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "6px" }}>
            {backups.length === 0 && <span style={{ color: "var(--text-dim)" }}>No backups saved yet.</span>}
            {backups.map((b) => (
              <div
                key={b.name}
                style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}
              >
                <span className="mono" style={{ fontSize: "0.82rem" }}>{b.name}</span>
                <button
                  disabled={!isEngineer}
                  onClick={() => restoreBackup(b.name)}
                  style={{ minHeight: "38px", fontSize: "0.82rem" }}
                >
                  Restore
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Open TBD Hardware Placeholders */}
        <div className="panel" style={{ flex: 1, minHeight: "140px", display: "flex", flexDirection: "column" }}>
          <div className="panel-header">
            <span>Pending Hardware TBD Items ({tbdItems.length})</span>
          </div>
          <div className="mono" style={{ flex: 1, overflowY: "auto", fontSize: "0.8rem", color: "var(--warn)" }}>
            {tbdItems.map((item) => (
              <div key={item.path} style={{ marginBottom: "3px" }}>
                {item.path}: {item.value}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
