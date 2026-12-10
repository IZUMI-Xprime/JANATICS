import React, { memo } from "react";
import type { TwinPose } from "./ThreeTwin";

interface SvgTwinProps {
  pose: TwinPose;
  unhomed?: boolean;
}

export const SvgTwin: React.FC<SvgTwinProps> = memo(({ pose, unhomed = false }) => {
  const xPos = unhomed ? 0 : pose.axes.transfer_x ?? 0;
  const shuttleSvgX = 65 + Math.min(540, Math.max(0, (xPos / 620) * 540));
  const dispDeg = unhomed ? 0 : pose.axes.dispenser_arm ?? 0;
  const gx = 240 + ((unhomed ? 0 : pose.axes.transfer_x ?? 0) / 620) * 200;
  const gy = 80 + ((unhomed ? 0 : pose.axes.gripper_y ?? 0) / 250) * 180;
  const gz = unhomed ? 0 : pose.axes.gripper_z ?? 0;

  const shiftOn = Boolean(pose.outputs.valve_inner_shift);
  const pressOn = Boolean(pose.outputs.valve_press);
  const diverterOn = Boolean(pose.outputs.valve_diverter);
  const ledOn = Boolean(pose.outputs.inspection_led);
  const gateOpen = Number(pose.outputs.servo_ball_gate ?? 0) > 45;

  const subColor = (sub: string) => (pose.activeSubsystem === sub ? "#4294F0" : "#2D3643");
  const subStrokeWidth = (sub: string) => (pose.activeSubsystem === sub ? 3.2 : 2);
  const movingOpacity = unhomed ? 0.35 : 1;

  return (
    <svg
      viewBox="0 0 700 440"
      style={{ width: "100%", height: "100%", background: "#14191F", display: "block" }}
    >
      {/* 700x500 Cell Bed */}
      <rect x="20" y="20" width="660" height="400" fill="#181D24" stroke="#2D3643" strokeWidth="2" rx="2" />
      <text x="34" y="42" fill="#9BA7B4" fontSize="13" fontFamily="JetBrains Mono, monospace">
        TOP VIEW · 700 x 500 mm CELL {unhomed ? "(UNVERIFIED / UNHOMED)" : ""}
      </text>

      {/* Dispenser */}
      <g stroke={subColor("dispenser")} strokeWidth={subStrokeWidth("dispenser")} opacity={movingOpacity}>
        <circle cx="72" cy="110" r="24" fill="#212832" />
        <circle cx="130" cy="110" r="18" fill="#212832" />
        <g transform={`translate(95 215) rotate(${dispDeg})`}>
          <rect x="-12" y="-12" width="84" height="24" fill="#2A3340" rx="2" />
          <circle cx="56" cy="0" r="11" fill="none" stroke="#9BA7B4" />
        </g>
      </g>
      <text x="48" y="75" fill={pose.activeSubsystem === "dispenser" ? "#4294F0" : "#9BA7B4"} fontSize="13" fontWeight="700">
        Dispenser
      </text>

      {/* Transfer Rail & Shuttle */}
      <rect x="50" y="242" width="585" height="36" fill="#1B2229" stroke={subColor("transfer")} strokeWidth={subStrokeWidth("transfer")} />
      <g transform={`translate(${shuttleSvgX} 260)`} opacity={movingOpacity}>
        <rect
          x="-26"
          y="-22"
          width="52"
          height="44"
          fill="#293542"
          stroke={unhomed ? "#F0A818" : "#4294F0"}
          strokeWidth="2.5"
          strokeDasharray={unhomed ? "4 3" : undefined}
          rx="2"
        />
        <circle cx="0" cy="0" r="14" fill="none" stroke="#F0F3F6" strokeWidth="2.5" strokeDasharray={unhomed ? "3 3" : undefined} />
      </g>
      <text x="54" y="298" fill={pose.activeSubsystem === "transfer" ? "#4294F0" : "#9BA7B4"} fontSize="13" fontWeight="700">
        Transfer
      </text>

      {/* Inner Shift */}
      <rect
        x="165"
        y={shiftOn ? 196 : 168}
        width="34"
        height="40"
        fill={shiftOn ? "#15283E" : "#212832"}
        stroke={subColor("inner_shift")}
        strokeWidth={subStrokeWidth("inner_shift")}
        opacity={movingOpacity}
      />
      <text x="148" y="156" fill={pose.activeSubsystem === "inner_shift" ? "#4294F0" : "#9BA7B4"} fontSize="13" fontWeight="700">
        Inner shift
      </text>

      {/* Ball Feed & Distancer */}
      <circle cx="295" cy="186" r="22" fill="#212832" stroke={subColor("ball_feed")} strokeWidth={subStrokeWidth("ball_feed")} opacity={movingOpacity} />
      <line
        x1="280"
        y1="212"
        x2={gateOpen ? "320" : "308"}
        y2={gateOpen ? "232" : "212"}
        stroke="#F0A818"
        strokeWidth="4"
        opacity={movingOpacity}
      />
      <circle
        cx="295"
        cy="325"
        r="24"
        fill="#212832"
        stroke={subColor("distancer")}
        strokeWidth={subStrokeWidth("distancer")}
        transform={`rotate(${unhomed ? 0 : pose.axes.ball_distancer ?? 0} 295 325)`}
        opacity={movingOpacity}
      />
      <text x="262" y="368" fill={pose.activeSubsystem === "ball_feed" || pose.activeSubsystem === "distancer" ? "#4294F0" : "#9BA7B4"} fontSize="13" fontWeight="700">
        Ball feed
      </text>

      {/* Gripper XYZ */}
      <rect x="230" y="65" width="230" height="205" fill="none" stroke={subColor("gripper")} strokeWidth={subStrokeWidth("gripper")} strokeDasharray="6 4" />
      <g opacity={movingOpacity}>
        <line x1="230" y1={gy} x2="460" y2={gy} stroke="#4294F0" strokeWidth="1.5" opacity="0.6" />
        <line x1={gx} y1="65" x2={gx} y2="270" stroke="#4294F0" strokeWidth="1.5" opacity="0.6" />
        <circle cx={gx} cy={gy} r={12 + (gz / 120) * 6} fill="#15283E" stroke="#4294F0" strokeWidth="2.5" />
      </g>
      <text x="236" y="56" fill={pose.activeSubsystem === "gripper" ? "#4294F0" : "#9BA7B4"} fontSize="13" fontWeight="700">
        Gripper
      </text>

      {/* Press */}
      <rect
        x="402"
        y="300"
        width="54"
        height="54"
        fill={pressOn ? "#33270E" : "#212832"}
        stroke={pressOn ? "#F0A818" : subColor("press")}
        strokeWidth={subStrokeWidth("press")}
        opacity={movingOpacity}
      />
      <text x="410" y="374" fill={pose.activeSubsystem === "press" ? "#4294F0" : "#9BA7B4"} fontSize="13" fontWeight="700">
        Press
      </text>

      {/* Camera */}
      <rect
        x="512"
        y="230"
        width="64"
        height="60"
        fill={ledOn ? "#152D22" : "#212832"}
        stroke={ledOn ? "#2EB86C" : subColor("vision")}
        strokeWidth={subStrokeWidth("vision")}
      />
      <circle cx="544" cy="260" r="18" fill="none" stroke={ledOn ? "#2EB86C" : "#687584"} strokeWidth="2" />
      <text x="518" y="310" fill={pose.activeSubsystem === "vision" ? "#4294F0" : "#9BA7B4"} fontSize="13" fontWeight="700">
        Camera
      </text>

      {/* Diverter */}
      <line
        x1="590"
        y1="260"
        x2="635"
        y2={diverterOn ? "200" : "320"}
        stroke={diverterOn ? "#E54D52" : "#2EB86C"}
        strokeWidth="5"
        opacity={movingOpacity}
      />
      <text x="580" y="246" fill={pose.activeSubsystem === "diverter" ? "#4294F0" : "#9BA7B4"} fontSize="13" fontWeight="700">
        Diverter
      </text>
      <rect x="612" y="132" width="58" height="54" fill="#38181B" stroke="#E54D52" strokeWidth="2" />
      <text x="616" y="164" fill="#F0F3F6" fontSize="12" fontWeight="700">REJECT</text>
      <rect x="612" y="330" width="58" height="54" fill="#152D22" stroke="#2EB86C" strokeWidth="2" />
      <text x="615" y="362" fill="#F0F3F6" fontSize="12" fontWeight="700">ACCEPT</text>
    </svg>
  );
});
