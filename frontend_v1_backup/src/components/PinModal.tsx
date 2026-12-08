import React, { useState } from "react";
import { useHmi } from "../store/hmiStore";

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
        background: "rgba(14, 17, 20, 0.88)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1000,
      }}
    >
      <div className="panel" style={{ width: "360px", maxWidth: "92vw", padding: "20px" }}>
        <div className="panel-header">
          <span>Engineer Access PIN</span>
          <button onClick={closePinModal} style={{ minHeight: "44px", minWidth: "44px" }}>
            X
          </button>
        </div>

        <div
          className="mono"
          style={{
            background: "var(--bg-0)",
            border: "2px solid var(--border)",
            borderRadius: "4px",
            padding: "12px",
            textAlign: "center",
            fontSize: "1.6rem",
            letterSpacing: "0.35em",
            marginBottom: "10px",
          }}
        >
          {pin ? "•".repeat(pin.length) : "----"}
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
              style={{ minHeight: "56px", fontSize: "1.2rem" }}
            >
              {k}
            </button>
          ))}
        </div>

        <div style={{ display: "flex", gap: "8px" }}>
          <button onClick={closePinModal} style={{ flex: 1 }}>
            Cancel
          </button>
          <button className="btn-info" onClick={submit} disabled={busy || !pin} style={{ flex: 1 }}>
            {busy ? "Checking..." : "Unlock"}
          </button>
        </div>
      </div>
    </div>
  );
};
