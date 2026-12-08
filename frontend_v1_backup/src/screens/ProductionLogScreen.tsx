import React, { useCallback, useEffect, useState } from "react";
import { useHmi, VisionCheck } from "../store/hmiStore";

interface ProdRecord {
  id: number;
  ts: number;
  cycle: number;
  batch_cycle: number;
  verdict: string;
  cycle_time_s: number;
  checks: VisionCheck[];
  image_path: string | null;
}

export const ProductionLogScreen: React.FC = () => {
  const { telemetry, apiCall } = useHmi();
  const [records, setRecords] = useState<ProdRecord[]>([]);
  const [previewImg, setPreviewImg] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiCall<{ records: ProdRecord[] }>("/production?limit=100", { silent: true });
      setRecords(res.records);
    } catch {
      // ignore
    }
  }, [apiCall]);

  useEffect(() => {
    load();
  }, [load, telemetry.counts.total]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--gap)", height: "100%", minHeight: 0 }}>
      <div className="panel" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ display: "flex", gap: "18px" }}>
          <span>
            Total: <strong className="mono">{telemetry.counts.total}</strong>
          </span>
          <span style={{ color: "var(--ok)" }}>
            Accept: <strong className="mono">{telemetry.counts.accept}</strong>
          </span>
          <span style={{ color: "var(--alarm)" }}>
            Reject: <strong className="mono">{telemetry.counts.reject}</strong>
          </span>
        </div>

        <a href="/production/export.csv" download="production_log.csv" style={{ textDecoration: "none" }}>
          <button className="btn-info">Export CSV</button>
        </a>
      </div>

      <div className="panel" style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
        <table className="hmi-table">
          <thead>
            <tr>
              <th>Thumb</th>
              <th>Cycle</th>
              <th>Batch</th>
              <th>Timestamp</th>
              <th>Verdict</th>
              <th>Cycle Time</th>
              <th>Checks</th>
            </tr>
          </thead>
          <tbody>
            {records.map((rec) => (
              <tr key={rec.id}>
                <td>
                  {rec.image_path ? (
                    <img
                      src={rec.image_path}
                      alt={`Cycle ${rec.cycle}`}
                      onClick={() => setPreviewImg(rec.image_path)}
                      style={{
                        width: "68px",
                        height: "48px",
                        objectFit: "cover",
                        border: "2px solid var(--border)",
                        cursor: "pointer",
                      }}
                    />
                  ) : (
                    "-"
                  )}
                </td>
                <td className="mono">#{rec.cycle}</td>
                <td className="mono">{rec.batch_cycle}</td>
                <td className="mono">{new Date(rec.ts * 1000).toLocaleString()}</td>
                <td>
                  <span className={`tag ${rec.verdict === "PASS" ? "tag-ok" : "tag-alarm"}`}>
                    {rec.verdict}
                  </span>
                </td>
                <td className="mono">{rec.cycle_time_s.toFixed(2)}s</td>
                <td className="mono" style={{ fontSize: "0.82rem" }}>
                  {rec.checks.map((c) => `${c.name}:${c.value}/${c.threshold}`).join(" | ")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {previewImg && (
        <div
          onClick={() => setPreviewImg(null)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(14, 17, 20, 0.9)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 900,
          }}
        >
          <img
            src={previewImg}
            alt="Full Inspection"
            style={{ maxWidth: "90vw", maxHeight: "90vh", border: "2px solid var(--border)" }}
          />
        </div>
      )}
    </div>
  );
};
