import React from "react";
import { TwinPose } from "./ThreeTwin";

interface SvgTwinProps {
  pose: TwinPose;
}

export const SvgTwin: React.FC<SvgTwinProps> = ({ pose }) => {
  const xPos = pose.axes.transfer_x ?? 0;
  // Map transfer_x (0..620 mm) into bed coordinate (60..620)
  const shuttleSvgX = 65 + Math.min(540, Math.max(0, (xPos / 620) * 540));
  const dispDeg = pose.axes.dispenser_arm ?? 0;
  const gx = 240 + ((pose.axes.gripper_x ?? 0) / 300) * 200;
  const gy = 80 + ((pose.axes.gripper_y ?? 0) / 250) * 180;
  const gz = pose.axes.gripper_z ?? 0;

  const shiftOn = Boolean(pose.outputs.valve_inner_shift);
  const pressOn = Boolean(pose.outputs.valve_press);
  const diverterOn = Boolean(pose.outputs.valve_diverter);
  const ledOn = Boolean(pose.outputs.inspection_led);
  const gateOpen = Number(pose.outputs.servo_ball_gate ?? 0) > 45;

  const subColor = (sub: string) => (pose.activeSubsystem === sub ? "#3B8EEA" : "#2E3842");

  return (
    <svg
      viewBox="0 0 700 440"
      style={{ width: "100%", height: "100%", background: "#0E1114", display: "block" }}
    >
      {/* 700x500 Cell Bed Outline */}
      <rect x="20" y="20" width="660" height="400" fill="#161B20" stroke="#2E3842" strokeWidth="3" rx="4" />
      <text x="34" y="42" fill="#9AA6B2" fontSize="13" fontFamily="JetBrains Mono, monospace">
        TOP VIEW • 700 x 500 mm CELL
      </text>

      {/* Magazines & Dispenser Arm */}
      <g stroke={subColor("dispenser")} strokeWidth="2.5">
        <circle cx="72" cy="110" r="24" fill="#1F262D" />
        <circle cx="130" cy="110" r="18" fill="#1F262D" />
        <g transform={`translate(95 215) rotate(${dispDeg})`}>
          <rect x="-12" y="-12" width="84" height="24" fill="#2A343F" rx="3" />
          <circle cx="56" cy="0" r="11" fill="none" stroke="#9AA6B2" />
        </g>
      </g>
      <text x="48" y="75" fill="#9AA6B2" fontSize="12">DISPENSER</text>

      {/* Transfer Rail & Shuttle */}
      <rect x="50" y="242" width="585" height="36" fill="#1B2229" stroke={subColor("transfer")} strokeWidth="2" />
      <g transform={`translate(${shuttleSvgX} 260)`}>
        <rect x="-26" y="-22" width="52" height="44" fill="#293542" stroke="#3B8EEA" strokeWidth="2.5" rx="3" />
        <circle cx="0" cy="0" r="14" fill="none" stroke="#E6EAEE" strokeWidth="3" />
      </g>

      {/* Inner Shift Cylinder */}
      <rect
        x="165"
        y={shiftOn ? 196 : 168}
        width="34"
        height="40"
        fill={shiftOn ? "#112844" : "#1F262D"}
        stroke={subColor("inner_shift")}
        strokeWidth="2.5"
      />
      <text x="148" y="156" fill="#9AA6B2" fontSize="12">SHIFT</text>

      {/* 7-Ball Servo Gate & Distancer */}
      <circle cx="295" cy="186" r="22" fill="#1F262D" stroke={subColor("ball_feed")} strokeWidth="2.5" />
      <line
        x1="280"
        y1="212"
        x2={gateOpen ? "320" : "308"}
        y2={gateOpen ? "232" : "212"}
        stroke="#F2A900"
        strokeWidth="4"
      />
      <circle
        cx="295"
        cy="325"
        r="24"
        fill="#1F262D"
        stroke={subColor("distancer")}
        strokeWidth="2.5"
        transform={`rotate(${pose.axes.ball_distancer ?? 0} 295 325)`}
      />
      <text x="262" y="366" fill="#9AA6B2" fontSize="12">7-BALL + DIST</text>

      {/* Cartesian Spacer Gripper */}
      <rect x="230" y="65" width="230" height="205" fill="none" stroke={subColor("gripper")} strokeWidth="2" strokeDasharray="6 4" />
      <line x1="230" y1={gy} x2="460" y2={gy} stroke="#3B8EEA" strokeWidth="1.5" opacity="0.6" />
      <line x1={gx} y1="65" x2={gx} y2="270" stroke="#3B8EEA" strokeWidth="1.5" opacity="0.6" />
      <circle cx={gx} cy={gy} r={12 + (gz / 120) * 6} fill="#112844" stroke="#3B8EEA" strokeWidth="2.5" />
      <text x="236" y="56" fill="#9AA6B2" fontSize="12">GRIPPER XYZ</text>

      {/* Pneumatic Press */}
      <rect
        x="402"
        y="300"
        width="54"
        height="54"
        fill={pressOn ? "#3A2D08" : "#1F262D"}
        stroke={pressOn ? "#F2A900" : subColor("press")}
        strokeWidth="2.5"
      />
      <text x="408" y="372" fill="#9AA6B2" fontSize="12">PRESS</text>

      {/* Glass-Bed Vision */}
      <rect
        x="512"
        y="230"
        width="64"
        height="60"
        fill={ledOn ? "#12301F" : "#1F262D"}
        stroke={ledOn ? "#2FB26B" : subColor("vision")}
        strokeWidth="2.5"
      />
      <circle cx="544" cy="260" r="18" fill="none" stroke={ledOn ? "#2FB26B" : "#5E6B78"} strokeWidth="2" />
      <text x="514" y="308" fill="#9AA6B2" fontSize="12">VISION</text>

      {/* Diverter & Bins */}
      <line
        x1="590"
        y1="260"
        x2="635"
        y2={diverterOn ? "200" : "320"}
        stroke={diverterOn ? "#E5484D" : "#2FB26B"}
        strokeWidth="5"
      />
      <rect x="612" y="132" width="54" height="54" fill="#3D1618" stroke="#E5484D" strokeWidth="2" />
      <text x="617" y="164" fill="#E6EAEE" fontSize="12">REJECT</text>
      <rect x="612" y="330" width="54" height="54" fill="#12301F" stroke="#2FB26B" strokeWidth="2" />
      <text x="615" y="362" fill="#E6EAEE" fontSize="12">ACCEPT</text>
    </svg>
  );
};
