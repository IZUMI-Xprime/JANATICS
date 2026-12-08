import React, { useCallback, useEffect, useState } from "react";
import { useHmi } from "../store/hmiStore";

interface AlarmHistoryRow {
  id: number;
  alarm_id: string;
  code: string;
  level: string;
  text: string;
  suggested_action: string;
  ts: number;
  ack: number;
  cleared_ts: number | null;
}

export const AlarmsScreen: React.FC = () => {
  const { telemetry, apiCall } = useHmi();
  const [history, setHistory] = useState<AlarmHistoryRow[]>([]);
  const [levelFilter, setLevelFilter] = useState<string>("");
  const [codeFilter, setCodeFilter] = useState<string>("");

  const fetchHistory = useCallback(async () => {
    const params = new URLSearchParams({ limit: "150" });
    if (levelFilter) params.set("level", levelFilter);
    if (codeFilter.trim()) params.set("code", codeFilter.trim());
    try {
      const res = await apiCall<{ history: AlarmHistoryRow[] }>(`/alarms/history?${params}`, { silent: true });
      setHistory(res.history);
    } catch {
      // ignore
    }
  }, [apiCall, levelFilter, codeFilter]);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory, telemetry.alarms.length]);

  const ackAlarm = async (alarmId?: string) => {
    await apiCall("/cmd/ack_alarm", { method: "POST", body: alarmId ? { alarm_id: alarmId } : {} });
    await fetchHistory();
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--gap)", height: "100%", minHeight: 0 }}>
      {/* Active Alarms Panel */}
      <div className="panel" style={{ maxHeight: "42%", display: "flex", flexDirection: "column", minHeight: 0 }}>
        <div className="panel-header">
          <span>Active Alarms ({telemetry.alarms.length})</span>
          <button
            className="btn-warn"
            disabled={telemetry.alarms.every((a) => a.ack)}
            onClick={() => ackAlarm()}
            style={{ minHeight: "42px" }}
          >
            Acknowledge All
          </button>
        </div>

        <div style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: "8px" }}>
          {telemetry.alarms.length === 0 && (
            <div style={{ color: "var(--ok)", fontWeight: 700, padding: "8px" }}>
              No active alarms. Machine alarm latch clear.
            </div>
          )}
          {telemetry.alarms.map((al) => (
            <div
              key={al.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "12px",
                padding: "10px 12px",
                border: `2px solid ${al.level === "WARN" ? "var(--warn)" : "var(--alarm)"}`,
                background: al.level === "WARN" ? "var(--warn-bg)" : "var(--alarm-bg)",
                borderRadius: "4px",
              }}
            >
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "4px" }}>
                  <span className={`tag ${al.level === "WARN" ? "tag-warn" : "tag-alarm"}`}>{al.level}</span>
                  <span className="mono" style={{ fontWeight: 800 }}>{al.code}</span>
                  <span className="mono" style={{ fontSize: "0.85rem", color: "var(--text-1)" }}>
                    {new Date(al.ts * 1000).toLocaleTimeString([], { hour12: false })}
                  </span>
                </div>
                <div style={{ fontWeight: 700 }}>{al.text}</div>
                <div style={{ fontSize: "0.88rem", color: "var(--text-1)", marginTop: "2px" }}>
                  Action: {al.suggested_action}
                </div>
              </div>
              <button
                className={al.ack ? "" : "btn-warn"}
                disabled={al.ack}
                onClick={() => ackAlarm(al.id)}
              >
                {al.ack ? "ACKED" : "ACK"}
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Alarm History Log */}
      <div className="panel" style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
        <div className="panel-header" style={{ flexWrap: "wrap" }}>
          <span>Alarm History</span>
          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            <select value={levelFilter} onChange={(e) => setLevelFilter(e.target.value)}>
              <option value="">All Severities</option>
              <option value="CRITICAL">CRITICAL</option>
              <option value="ALARM">ALARM</option>
              <option value="WARN">WARN</option>
            </select>
            <input
              placeholder="Filter code..."
              value={codeFilter}
              onChange={(e) => setCodeFilter(e.target.value)}
              style={{ width: "160px" }}
            />
          </div>
        </div>

        <div style={{ flex: 1, overflowY: "auto" }}>
          <table className="hmi-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Severity</th>
                <th>Code</th>
                <th>Description</th>
                <th>Ack</th>
              </tr>
            </thead>
            <tbody>
              {history.map((row) => (
                <tr key={row.id}>
                  <td className="mono">{new Date(row.ts * 1000).toLocaleString()}</td>
                  <td>
                    <span className={`tag ${row.level === "WARN" ? "tag-warn" : "tag-alarm"}`}>{row.level}</span>
                  </td>
                  <td className="mono">{row.code}</td>
                  <td>{row.text}</td>
                  <td className="mono">{row.ack ? "YES" : "NO"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
