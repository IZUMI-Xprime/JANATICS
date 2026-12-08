import React, { useState } from "react";
import { useHmi } from "../store/hmiStore";
import { Panel } from "./Panel";

export const PinModal: React.FC = () => {
  const { showPinModal, closePinModal, verifyPin } = useHmi();
  const [pin, setPin] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  if (!showPinModal) return null;

  const tapDigit = (d: string) => {
    setErr("");
    if (pin.length < 8) setPin((p) => p + d);
  };

  const submit = async () => {
    if (!pin) return;
    setBusy(true);
    setErr("");
    try {
      await verifyPin(pin);
      setPin("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Invalid PIN");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(10, 13, 17, 0.88)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1000,
      }}
    >
      <Panel
        title="Engineer Access PIN"
        style={{ width: "360px", maxWidth: "92vw" }}
        right={
          <button className="btn-sm" onClick={closePinModal}>
            Close
          </button>
        }
      >
        <div
          className="mono"
          style={{
            background: "var(--bg-0)",
            border: "1px solid var(--border-strong)",
            borderRadius: "var(--radius-btn)",
            padding: "12px",
            textAlign: "center",
            fontSize: "24px",
            letterSpacing: "0.35em",
            marginBottom: "10px",
          }}
        >
          {pin ? "*".repeat(pin.length) : "----"}
        </div>

        {err && (
          <div className="tag tag-alarm" style={{ width: "100%", justifyContent: "center", marginBottom: "10px" }}>
            {err}
          </div>
        )}

        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "8px", marginBottom: "12px" }}>
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", "CLR", "0", "DEL"].map((k) => (
            <button
              key={k}
              onClick={() => {
                if (k === "CLR") setPin("");
                else if (k === "DEL") setPin((p) => p.slice(0, -1));
                else tapDigit(k);
              }}
              style={{ minHeight: "56px", fontSize: "18px" }}
            >
              {k}
            </button>
          ))}
        </div>

        <div style={{ display: "flex", gap: "8px" }}>
          <button onClick={closePinModal} style={{ flex: 1 }}>
            Cancel
          </button>
          <button className="btn-primary" onClick={submit} disabled={busy || !pin} style={{ flex: 1 }}>
            {busy ? "Checking..." : "Unlock"}
          </button>
        </div>
      </Panel>
    </div>
  );
};
