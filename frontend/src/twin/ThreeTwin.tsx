import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import URDFLoader from "urdf-loader";
import { MachineConfigData } from "../store/hmiStore";
import { isSoftwareWebGL } from "../utils/format";

export interface TwinPose {
  axes: Record<string, number>;
  outputs: Record<string, boolean | number>;
  activeSubsystem: string;
}

interface ThreeTwinProps {
  pose: TwinPose;
  config: MachineConfigData | null;
  unhomed?: boolean;
  onModelSourceChange?: (src: "urdf" | "placeholder") => void;
}

/**
 * Real cell model, built from the SolidWorks export in `urdf/janatics_description`
 * (converted to `public/model/janatics/janatics.urdf`). The CAD assembly has 9
 * joints; this table maps the HMI axes onto the ones that exist.
 *
 * Joint value 0 is the position the CAD was drawn in, so every axis is anchored
 * there: axis = 0 keeps the model exactly as designed (nothing drifts or floats
 * while the machine is unhomed) and travel runs from 0 to the joint limit.
 */
const LINEAR_MAP: {
  joints: string[]; // one HMI axis can drive more than one CAD joint
  axis: string;
  j1: number; // joint value at axis = max_travel (0 = CAD position)
  fallbackTravel: number;
}[] = [
  // Rail 1 of the transfer (the shuttle rail)
  { joints: ["Slider 44"], axis: "transfer_x", j1: -0.415, fallbackTravel: 620 },
  // Rail 2 only starts after the pick and place arm has dropped the part
  { joints: ["Slider 50"], axis: "rail_2_x", j1: -0.425, fallbackTravel: 300 },
  // Vertical carriage over the gripper (limits -0.19 .. -0.03 on Z)
  { joints: ["Slider 45"], axis: "gripper_z", j1: -0.19, fallbackTravel: 120 },
  // Cross carriage of the gripper (limits -0.19 .. -0.02 on Y)
  { joints: ["Slider 46"], axis: "gripper_y", j1: -0.19, fallbackTravel: 250 },
];

// Accept / Reject cylinders at the end of the line (correct_1, fault_1)
// Joint 0 puts the pusher plate at the outer edge of the station, so it reads as
// extended. The retracted pose is the other end of the 75 mm stroke (joint 0.075),
// and the push moves the plate from there out to joint 0.
const DIVERTER_JOINTS = { pass: "Slider 51", fail: "Slider 52", home: 0.075, push: 0.0 };

// The CAD has two revolute joints. The upper one is the pick and place arm that
// swings 180 degrees to drop the bearing on the second rail. The pick head hangs
// on it through a pulley belt, so it turns the other way and the gripper always
// faces down. No motor drives the head; it follows the arm.
const ROTARY_MAP: { joint: string; axis: string; degMax: number }[] = [
  { joint: "Revolute 48", axis: "pick_place_arm", degMax: 180 },
];

// Pulley joint of the pick head: it turns against the arm to keep the jaw vertical.
// The joint sits on the head's top mount, so the head hangs from the arm end and turns in place.
const PULLEY_JOINT = "Revolute 49";

// Pneumatic press ram: it waits above the shuttle and punches down onto the
// moving rail (CAD joint 0 is the top of the stroke, -0.025 m is the rail top).
const PRESS_JOINT = { joint: "Slider 47", up: 0.0, down: -0.025 };

// Link -> subsystem, so the active station can light up on the real model.
const LINK_SUBSYSTEM: Record<string, string[]> = {
  base_link: [],
  rail1_1: ["transfer"],
  rail_2_1: ["transfer"],
  x__axis_1: ["gripper"],
  y_axis_1: ["gripper"],
  press_1: ["press"],
  switch_1: ["dispenser", "ball_feed", "distancer"],
  switch_pick_1: ["dispenser", "ball_feed"],
  correct_1: ["diverter", "vision"],
  fault_1: ["diverter", "vision"],
};

// Version tag: bump it when the CAD file changes, so a browser never keeps an old copy.
const URDF_URL = "/model/janatics/janatics.urdf?v=4";
const ACTIVE_EMISSIVE = 0x1d4f88;

export const ThreeTwin: React.FC<ThreeTwinProps> = ({
  pose,
  config,
  unhomed = false,
  onModelSourceChange,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const poseRef = useRef(pose);
  const configRef = useRef(config);
  const unhomedRef = useRef(unhomed);
  const kickRef = useRef<() => void>(() => {});
  const poseSigRef = useRef<string>("");
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  poseRef.current = pose;
  configRef.current = config;
  unhomedRef.current = unhomed;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x14191f);

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 420;

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.02, 20);
    camera.position.set(0.55, 0.55, 0.75);

    const softGl = isSoftwareWebGL();
    const renderer = new THREE.WebGLRenderer({
      antialias: !softGl,
      powerPreference: softGl ? "low-power" : "high-performance",
    });
    renderer.setPixelRatio(softGl ? 1 : Math.min(window.devicePixelRatio, 1.5));
    renderer.setSize(width, height);
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0.2, 0.12, 0.1);

    const hemi = new THREE.HemisphereLight(0xeef4fa, 0x2a3440, 1.15);
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
    keyLight.position.set(0.6, 1.2, 0.8);
    const fillLight = new THREE.DirectionalLight(0xa8c8ea, 0.5);
    fillLight.position.set(-0.7, 0.6, -0.6);
    scene.add(hemi, keyLight, fillLight);

    let disposed = false;
    const linkMaterials: Record<string, THREE.MeshStandardMaterial[]> = {};
    let joints: Record<string, any> = {};
    let pressJoint: any = null;
    let grid: THREE.GridHelper | null = null;
    let robotRef: THREE.Object3D | null = null;
    let framed = false;
    let userMoved = false;

    // The URDF arrives before its STL meshes finish loading, so frame the camera
    // only once the model has real size, and retry from the render loop.
    // Fit the camera to the box of the model, not to its bounding sphere, so the
    // model fills the whole view and no empty space is left at the sides.
    const frameModel = () => {
      if (framed || !robotRef) return;
      const box = new THREE.Box3().setFromObject(robotRef);
      const size = box.getSize(new THREE.Vector3());
      // The cell is ~0.7 m across; smaller means the STL files are still loading.
      if (Math.max(size.x, size.z) < 0.25) return;

      const center = box.getCenter(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z);

      // Look across the long side of the cell, so the long axis runs left to right
      // on the screen and fills the width of the view.
      const dir =
        size.x >= size.z
          ? new THREE.Vector3(0.25, 0.52, 0.95).normalize()
          : new THREE.Vector3(0.95, 0.52, 0.25).normalize();
      const forward = dir.clone().negate();
      const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
      const up = new THREE.Vector3().crossVectors(right, forward).normalize();

      const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
      const tanH = tanV * Math.max(0.4, camera.aspect);

      // Smallest distance that keeps the 8 corners of the box inside the view.
      let dist = 0;
      const corner = new THREE.Vector3();
      for (let i = 0; i < 8; i += 1) {
        corner.set(
          (i & 1 ? box.max.x : box.min.x) - center.x,
          (i & 2 ? box.max.y : box.min.y) - center.y,
          (i & 4 ? box.max.z : box.min.z) - center.z
        );
        const along = corner.dot(forward);
        dist = Math.max(
          dist,
          Math.abs(corner.dot(right)) / tanH - along,
          Math.abs(corner.dot(up)) / tanV - along
        );
      }
      dist = Math.max(dist, maxDim * 0.5) * 0.94;

      controls.target.copy(center);
      camera.position.copy(center).addScaledVector(dir, dist);
      camera.near = Math.max(0.01, dist * 0.01);
      camera.far = dist * 12;
      camera.updateProjectionMatrix();
      controls.update();

      if (!grid) {
        grid = new THREE.GridHelper(maxDim * 2.1, 24, 0x4b5c70, 0x2c3642);
        scene.add(grid);
      }
      // Keep the grid clear of the machine base: 40 mm below its lowest point.
      grid.position.set(center.x, box.min.y - 0.04, center.z);
      framed = true;
      kickRef.current();
    };

    // Re-frame once every mesh is in, so the camera never locks onto a partial model.
    const manager = new THREE.LoadingManager();
    manager.onLoad = () => {
      framed = false;
      kickRef.current();
    };

    const loader = new URDFLoader(manager);
    loader.load(
      URDF_URL,
      (robot) => {
        if (disposed) return;
        // URDF is Z-up, three.js is Y-up
        robot.rotation.x = -Math.PI / 2;

        robot.traverse((obj: THREE.Object3D) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh) return;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          mats.forEach((m) => {
            const std = m as THREE.MeshStandardMaterial;
            if (!("color" in std)) return;
            std.metalness = 0.35;
            std.roughness = 0.55;
            std.side = THREE.DoubleSide;
            std.transparent = true;
          });
          // remember the materials of every URDF link for the highlight
          let node: THREE.Object3D | null = mesh;
          let linkName = "";
          while (node) {
            if (node.name && node.name in LINK_SUBSYSTEM) {
              linkName = node.name;
              break;
            }
            node = node.parent;
          }
          if (linkName) {
            if (!linkMaterials[linkName]) linkMaterials[linkName] = [];
            linkMaterials[linkName].push(...(mats as THREE.MeshStandardMaterial[]));
          }
        });

        scene.add(robot);
        robotRef = robot as unknown as THREE.Object3D;
        frameModel();

        joints = (robot as any).joints || {};
        pressJoint = joints[PRESS_JOINT.joint] ?? null;
        setStatus("ready");
        onModelSourceChange?.("urdf");
        kickRef.current();
      },
      undefined,
      () => {
        if (disposed) return;
        setStatus("error");
        onModelSourceChange?.("placeholder");
      }
    );

    const smoothAxes: Record<string, number> = {};
    let smoothPress = 0;
    let inAnimate = false;
    let dirty = true;
    let frameTries = 0;
    let rafId = 0;
    let lastTime = performance.now();
    let lastRenderTs = 0;

    const kickRender = () => {
      dirty = true;
      if (inAnimate || rafId !== 0) return;
      lastTime = performance.now();
      rafId = requestAnimationFrame(animate);
    };
    kickRef.current = kickRender;
    controls.addEventListener("change", kickRender);

    controls.addEventListener("start", () => {
      userMoved = true;
    });

    const ro = new ResizeObserver(() => {
      const w = Math.max(100, container.clientWidth);
      const h = Math.max(100, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      // Re-frame on a big size change unless the operator already moved the camera
      if (!userMoved) framed = false;
      kickRender();
    });
    ro.observe(container);

    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

    const setJoint = (name: string, value: number, lo: number, hi: number) => {
      const j = joints[name];
      if (!j) return;
      const v = clamp(value, Math.min(lo, hi), Math.max(lo, hi));
      if (Math.abs((j.jointValue ?? j.angle ?? 0) - v) > 1e-5) j.setJointValue(v);
    };

    const animate = (now: number) => {
      rafId = 0;
      inAnimate = true;
      try {
        const dt = Math.max(0, Math.min(0.1, (now - lastTime) / 1000));
        lastTime = now;
        const alpha = 1 - Math.exp(-16 * dt);

        const cur = poseRef.current;
        const cfg = configRef.current;
        const isUnhomed = unhomedRef.current;
        let stillAnimating = false;

        if (!framed) {
          frameModel();
          // The STL meshes arrive after the URDF, so the first box can be empty.
          // Keep the loop alive until the model has a real size.
          if (!framed && frameTries < 600) {
            frameTries += 1;
            dirty = true;
          }
        }

        // Landscape of the real model: ghost the moving links while unverified
        const ghostOpacity = isUnhomed ? 0.45 : 1.0;
        Object.values(linkMaterials).forEach((mats) => {
          mats.forEach((m) => {
            if (m.opacity !== ghostOpacity) m.opacity = ghostOpacity;
            // keep the solid model in the opaque pass, or double-sided faces show through
            const wantTransparent = ghostOpacity < 1;
            if (m.transparent !== wantTransparent) m.transparent = wantTransparent;
          });
        });

        LINEAR_MAP.forEach((m) => {
          const target = cur.axes[m.axis];
          if (target === undefined) return;
          const prev = smoothAxes[m.axis] ?? target;
          const diff = target - prev;
          const val = Math.abs(diff) < 1e-4 ? target : prev + diff * alpha;
          if (val !== target) stillAnimating = true;
          smoothAxes[m.axis] = val;

          const travel = cfg?.axes?.[m.axis]?.max_travel || m.fallbackTravel;
          const t = clamp(val / Math.max(1, travel), 0, 1);
          m.joints.forEach((j) => setJoint(j, m.j1 * t, Math.min(0, m.j1), Math.max(0, m.j1)));
        });

        ROTARY_MAP.forEach((m) => {
          const raw = cur.axes[m.axis] ?? (m.axis === "servo_ball_gate" ? Number(cur.outputs[m.axis] ?? 0) : 0);
          const target = raw;
          const prev = smoothAxes[m.axis] ?? target;
          const diff = target - prev;
          const val = Math.abs(diff) < 0.5 ? target : prev + diff * alpha;
          if (Math.abs(val - target) > 0.01) stillAnimating = true;
          smoothAxes[m.axis] = val;

          const t = clamp(val / m.degMax, 0, 1);
          const rad = ((m.degMax * t) * Math.PI) / 180;
          setJoint(m.joint, rad, 0, Math.PI);
        });

        // Pulley: the pick head turns the same angle the other way, so the gripper
        // keeps facing down through the whole 180 degree swing.
        const armRad = ((smoothAxes["pick_place_arm"] ?? 0) * Math.PI) / 180;
        setJoint(PULLEY_JOINT, -armRad, -Math.PI, 0);

        // Accept / Reject cylinders: each has its own output now
        const acceptPush = Boolean(cur.outputs.valve_accept_push);
        const rejectPush = Boolean(cur.outputs.valve_reject_push);
        setJoint(DIVERTER_JOINTS.pass, acceptPush ? DIVERTER_JOINTS.push : DIVERTER_JOINTS.home, 0, 0.075);
        setJoint(DIVERTER_JOINTS.fail, rejectPush ? DIVERTER_JOINTS.push : DIVERTER_JOINTS.home, 0, 0.075);

        if (pressJoint) {
          const targetPress = cur.outputs.valve_press ? 1 : 0;
          const step = dt / 0.3;
          smoothPress =
            smoothPress < targetPress
              ? Math.min(targetPress, smoothPress + step)
              : Math.max(targetPress, smoothPress - step);
          if (smoothPress !== targetPress) stillAnimating = true;
          const v = PRESS_JOINT.up + (PRESS_JOINT.down - PRESS_JOINT.up) * smoothPress;
          setJoint(PRESS_JOINT.joint, v, PRESS_JOINT.up, PRESS_JOINT.down);
        }

        // Light the station that is running
        Object.entries(linkMaterials).forEach(([link, mats]) => {
          const subs = LINK_SUBSYSTEM[link] || [];
          const active = subs.includes(cur.activeSubsystem);
          const hex = active ? ACTIVE_EMISSIVE : 0x000000;
          mats.forEach((m) => {
            if (m.emissive && m.emissive.getHex() !== hex) m.emissive.setHex(hex);
          });
        });

        const controlsMoved = controls.update();
        if (softGl && now - lastRenderTs < 48 && (stillAnimating || controlsMoved || dirty)) {
          rafId = requestAnimationFrame(animate);
          return;
        }
        if (dirty || stillAnimating || controlsMoved) {
          dirty = false;
          lastRenderTs = now;
          renderer.render(scene, camera);
        }
        if (dirty || stillAnimating || controlsMoved) {
          rafId = requestAnimationFrame(animate);
        }
      } finally {
        inAnimate = false;
      }
    };

    kickRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      controls.removeEventListener("change", kickRender);
      ro.disconnect();
      controls.dispose();
      if (grid) {
        grid.geometry.dispose();
        (grid.material as THREE.Material).dispose();
      }
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.dispose();
        if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
        else mesh.material?.dispose();
      });
      renderer.dispose();
    };
  }, [onModelSourceChange]);

  useEffect(() => {
    const axKey = Object.entries(pose.axes)
      .map(([k, v]) => `${k}:${v.toFixed(3)}`)
      .join(",");
    const outKey = Object.entries(pose.outputs)
      .map(([k, v]) => `${k}:${v}`)
      .join(",");
    const sig = `${pose.activeSubsystem}|${unhomed}|${axKey}|${outKey}`;
    if (sig === poseSigRef.current) return;
    poseSigRef.current = sig;
    kickRef.current();
  }, [pose, unhomed]);

  return (
    <div style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}>
      <div ref={containerRef} style={{ width: "100%", height: "100%" }} />
      {status !== "ready" && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: status === "error" ? "var(--alarm)" : "var(--text-1)",
            fontSize: "14px",
            pointerEvents: "none",
          }}
        >
          {status === "error"
            ? "CAD model could not be loaded (/model/janatics/janatics.urdf)"
            : "Loading CAD model…"}
        </div>
      )}
    </div>
  );
};
