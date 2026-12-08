import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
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
  onModelSourceChange?: (src: "placeholder" | "glb") => void;
}

interface NodeAnimRef {
  obj: THREE.Object3D;
  basePos: THREE.Vector3;
  baseRot: THREE.Euler;
}

const ACTUATOR_DEFAULTS: Record<string, { travel: number; dir: number[]; rotary?: boolean }> = {
  valve_inner_shift: { travel: 0.035, dir: [0, 0, 1] },
  valve_press: { travel: 0.055, dir: [0, -1, 0] },
  valve_diverter: { travel: 0.65, dir: [0, 1, 0], rotary: true },
  servo_ball_gate: { travel: 1.1, dir: [0, 1, 0], rotary: true },
};

const STATION_ANCHORS: { sub: string; label: string; world: [number, number, number] }[] = [
  { sub: "dispenser", label: "Dispenser", world: [-0.25, 0.14, -0.14] },
  { sub: "transfer", label: "Transfer", world: [-0.12, 0.05, 0.08] },
  { sub: "ball_feed", label: "Ball feed", world: [-0.045, 0.16, -0.05] },
  { sub: "gripper", label: "Gripper", world: [0.03, 0.21, -0.18] },
  { sub: "press", label: "Press", world: [0.10, 0.17, 0.08] },
  { sub: "vision", label: "Camera", world: [0.23, 0.15, 0.03] },
  { sub: "diverter", label: "Diverter", world: [0.31, 0.06, 0.03] },
];

function buildProceduralCell(scene: THREE.Scene): {
  nodes: Record<string, NodeAnimRef>;
  subsystems: Record<string, THREE.MeshStandardMaterial[]>;
  movingMats: THREE.MeshStandardMaterial[];
  ledMaterial: THREE.MeshStandardMaterial;
} {
  const nodes: Record<string, NodeAnimRef> = {};
  const subsystems: Record<string, THREE.MeshStandardMaterial[]> = {};
  const movingMats: THREE.MeshStandardMaterial[] = [];

  const regSub = (sub: string, mat: THREE.MeshStandardMaterial, isMovingPart = true) => {
    mat.transparent = true;
    if (!subsystems[sub]) subsystems[sub] = [];
    subsystems[sub].push(mat);
    if (isMovingPart) movingMats.push(mat);
    return mat;
  };
  const regNode = (name: string, obj: THREE.Object3D) => {
    obj.name = name;
    nodes[name] = { obj, basePos: obj.position.clone(), baseRot: obj.rotation.clone() };
  };

  // Base frame: 700 x 500 mm (0.70 x 0.50 m) brushed dark slate bed
  const bedGeo = new THREE.BoxGeometry(0.70, 0.02, 0.50);
  const bedMat = new THREE.MeshStandardMaterial({ color: 0x2b3440, roughness: 0.55, metalness: 0.35 });
  const bed = new THREE.Mesh(bedGeo, bedMat);
  bed.position.set(0, -0.01, 0);
  scene.add(bed);

  const grid = new THREE.GridHelper(0.7, 14, 0x4b5c70, 0x34404e);
  grid.position.y = 0.001;
  scene.add(grid);

  // 1. Dispenser
  const dispMat = regSub("dispenser", new THREE.MeshStandardMaterial({ color: 0x6f87a1, metalness: 0.45, roughness: 0.4 }));
  const magOuter = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.14, 24), dispMat);
  magOuter.position.set(-0.28, 0.07, -0.14);
  scene.add(magOuter);

  const magInner = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.14, 24), dispMat);
  magInner.position.set(-0.21, 0.07, -0.14);
  scene.add(magInner);

  const armPivot = new THREE.Group();
  armPivot.position.set(-0.25, 0.03, -0.04);
  const armBar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.018, 0.026), dispMat);
  armBar.position.set(0.04, 0, 0);
  armPivot.add(armBar);
  scene.add(armPivot);
  regNode("dispenser_arm", armPivot);

  // 2. Transfer rail & shuttle
  const transMat = regSub("transfer", new THREE.MeshStandardMaterial({ color: 0x8ea4ba, metalness: 0.55, roughness: 0.35 }));
  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.014, 0.055), new THREE.MeshStandardMaterial({ color: 0x455362, metalness: 0.4 }));
  rail.position.set(0, 0.008, 0.03);
  scene.add(rail);

  const shuttle = new THREE.Group();
  shuttle.position.set(-0.31, 0.025, 0.03);
  const shuttleBlock = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.02, 0.065), transMat);
  shuttle.add(shuttleBlock);
  const ringCarrier = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.005, 10, 24), transMat);
  ringCarrier.rotation.x = Math.PI / 2;
  ringCarrier.position.y = 0.014;
  shuttle.add(ringCarrier);
  scene.add(shuttle);
  regNode("transfer_x", shuttle);

  // 3. Inner shift cylinder
  const shiftMat = regSub("inner_shift", new THREE.MeshStandardMaterial({ color: 0x4294f0, roughness: 0.35 }));
  const shiftBody = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.03, 0.05), new THREE.MeshStandardMaterial({ color: 0x3b4856 }));
  shiftBody.position.set(-0.175, 0.025, -0.06);
  scene.add(shiftBody);
  const shiftRod = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.05, 12), shiftMat);
  shiftRod.rotation.x = Math.PI / 2;
  shiftRod.position.set(-0.175, 0.025, -0.025);
  scene.add(shiftRod);
  regNode("valve_inner_shift", shiftRod);

  // 4. 7-Ball servo gate & distancer
  const ballMat = regSub("ball_feed", new THREE.MeshStandardMaterial({ color: 0xaab7c4, metalness: 0.6, roughness: 0.3 }));
  const hopper = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.014, 0.11, 18), ballMat);
  hopper.position.set(-0.045, 0.11, -0.05);
  scene.add(hopper);

  const gatePivot = new THREE.Group();
  gatePivot.position.set(-0.045, 0.055, -0.02);
  const gateBlade = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.008, 0.02), ballMat);
  gateBlade.position.set(0.018, 0, 0);
  gatePivot.add(gateBlade);
  scene.add(gatePivot);
  regNode("servo_ball_gate", gatePivot);

  const distMat = regSub("distancer", new THREE.MeshStandardMaterial({ color: 0x56a3eb, roughness: 0.35 }));
  const distPivot = new THREE.Group();
  distPivot.position.set(-0.045, 0.06, 0.11);
  const distHead = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.016, 7), distMat);
  distPivot.add(distHead);
  scene.add(distPivot);
  regNode("ball_distancer", distPivot);

  // 5. Cartesian Spacer Gripper
  const gripMat = regSub("gripper", new THREE.MeshStandardMaterial({ color: 0x8ea3b8, metalness: 0.45, roughness: 0.35 }));
  const gantryPostL = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.18, 0.02), new THREE.MeshStandardMaterial({ color: 0x455464 }));
  gantryPostL.position.set(-0.12, 0.09, -0.18);
  const gantryPostR = gantryPostL.clone();
  gantryPostR.position.set(0.18, 0.09, -0.18);
  scene.add(gantryPostL, gantryPostR);

  const gantryRailX = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.018, 0.02), new THREE.MeshStandardMaterial({ color: 0x5c6f84 }));
  gantryRailX.position.set(0.03, 0.175, -0.18);
  scene.add(gantryRailX);

  const carriageX = new THREE.Group();
  carriageX.position.set(-0.12, 0.175, -0.18);
  carriageX.add(new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.028, 0.035), gripMat));
  scene.add(carriageX);
  regNode("gripper_x", carriageX);

  const carriageY = new THREE.Group();
  const yArm = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.02, 0.24), gripMat);
  yArm.position.set(0, 0, 0.10);
  carriageY.add(yArm);
  carriageX.add(carriageY);
  regNode("gripper_y", carriageY);

  const quillZ = new THREE.Group();
  quillZ.position.set(0, 0.01, 0.12);
  const zRod = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.11, 14), gripMat);
  zRod.position.y = -0.055;
  quillZ.add(zRod);
  carriageY.add(quillZ);
  regNode("gripper_z", quillZ);

  // 6. Pneumatic Press
  const pressMat = regSub("press", new THREE.MeshStandardMaterial({ color: 0xf2a900, roughness: 0.45 }));
  const pressArch = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 0.02), new THREE.MeshStandardMaterial({ color: 0x2a343d }));
  pressArch.position.set(0.10, 0.08, 0.10);
  scene.add(pressArch);
  const pressRam = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.07, 16), pressMat);
  pressRam.position.set(0.10, 0.115, 0.03);
  scene.add(pressRam);
  regNode("valve_press", pressRam);

  // 7. Camera / Vision Station
  const visMat = regSub("vision", new THREE.MeshStandardMaterial({ color: 0x2fb26b, transparent: true, opacity: 0.65 }), false);
  const glassBed = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.008, 0.075), visMat);
  glassBed.position.set(0.23, 0.006, 0.03);
  scene.add(glassBed);

  const ledMaterial = new THREE.MeshStandardMaterial({ color: 0x556677, emissive: 0x000000 });
  const ledRing = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.006, 10, 24), ledMaterial);
  ledRing.rotation.x = Math.PI / 2;
  ledRing.position.set(0.23, 0.13, 0.03);
  scene.add(ledRing);

  // 8. Diverter & Bins
  const divMat = regSub("diverter", new THREE.MeshStandardMaterial({ color: 0x7c8d9e, roughness: 0.4 }));
  const divPivot = new THREE.Group();
  divPivot.position.set(0.285, 0.025, 0.03);
  const paddle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.022, 0.008), divMat);
  paddle.position.set(0.03, 0, 0);
  divPivot.add(paddle);
  scene.add(divPivot);
  regNode("valve_diverter", divPivot);

  const acceptBin = new THREE.Mesh(
    new THREE.BoxGeometry(0.07, 0.03, 0.08),
    new THREE.MeshStandardMaterial({ color: 0x1e5c3a, roughness: 0.6 })
  );
  acceptBin.position.set(0.32, 0.015, 0.14);
  const rejectBin = new THREE.Mesh(
    new THREE.BoxGeometry(0.07, 0.03, 0.08),
    new THREE.MeshStandardMaterial({ color: 0x6e2023, roughness: 0.6 })
  );
  rejectBin.position.set(0.32, 0.015, -0.10);
  scene.add(acceptBin, rejectBin);

  return { nodes, subsystems, movingMats, ledMaterial };
}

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
  const labelElsRef = useRef<Record<string, HTMLDivElement | null>>({});
  const kickRef = useRef<() => void>(() => {});
  const poseSigRef = useRef<string>("");
  const [fallbackActive, setFallbackActive] = useState(false);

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

    const camera = new THREE.PerspectiveCamera(44, width / height, 0.05, 10);
    camera.position.set(0.0, 0.72, 0.68);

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
    controls.target.set(0, 0.05, 0.0);

    const hemi = new THREE.HemisphereLight(0xeef4fa, 0x2a3440, 1.0);
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.25);
    keyLight.position.set(0.6, 1.2, 0.8);
    const fillLight = new THREE.DirectionalLight(0xa8c8ea, 0.45);
    fillLight.position.set(-0.7, 0.6, -0.6);
    scene.add(hemi, keyLight, fillLight);

    const { nodes, subsystems, movingMats, ledMaterial } = buildProceduralCell(scene);

    const glbUrl = configRef.current?.twin?.glb_url;
    const glbStatus = configRef.current?.twin?.glb_file_status || "";
    if (glbUrl && !glbStatus.startsWith("TBD_")) {
      fetch(glbUrl, { method: "HEAD" })
        .then((res) => {
          const ct = res.headers.get("content-type") || "";
          if (!res.ok || ct.includes("text/html")) return;
          const loader = new GLTFLoader();
          loader.load(
            glbUrl,
            (gltf) => {
              scene.clear();
              scene.add(hemi, keyLight, fillLight);
              scene.add(gltf.scene);
              const cfg = configRef.current;
              if (cfg) {
                Object.entries(cfg.twin.nodes).forEach(([axis, b]) => {
                  const found = gltf.scene.getObjectByName(b.glb_node) || gltf.scene.getObjectByName(axis);
                  if (found) {
                    nodes[axis] = { obj: found, basePos: found.position.clone(), baseRot: found.rotation.clone() };
                  }
                });
                Object.entries(cfg.twin.actuators).forEach(([out, b]) => {
                  const found = gltf.scene.getObjectByName(b.glb_node) || gltf.scene.getObjectByName(out);
                  if (found) {
                    nodes[out] = { obj: found, basePos: found.position.clone(), baseRot: found.rotation.clone() };
                  }
                });
              }
              onModelSourceChange?.("glb");
              kickRef.current();
            },
            undefined,
            () => onModelSourceChange?.("placeholder")
          );
        })
        .catch(() => onModelSourceChange?.("placeholder"));
    }

    const smoothAxes: Record<string, number> = {};
    const smoothActuators: Record<string, number> = {};
    const labelCache: Record<string, string> = {};
    const projVec = new THREE.Vector3();
    let lastTime = performance.now();
    let lastRenderTs = 0;
    let rafId = 0;
    let inAnimate = false;
    let dirty = true;

    const kickRender = () => {
      dirty = true;
      if (inAnimate || rafId !== 0) return;
      lastTime = performance.now();
      try {
        rafId = requestAnimationFrame(animate);
      } catch {
        setFallbackActive(true);
      }
    };
    kickRef.current = kickRender;
    controls.addEventListener("change", kickRender);

    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(100, container.clientWidth);
      const h = Math.max(100, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      kickRender();
    });
    ro.observe(container);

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

      // Ghost moving assemblies when position unverified (unhomed)
      const ghostOpacity = isUnhomed ? 0.38 : 1.0;
      movingMats.forEach((m) => {
        if (m.opacity !== ghostOpacity) m.opacity = ghostOpacity;
      });

      Object.entries(cur.axes).forEach(([axName, targetVal]) => {
        const prev = smoothAxes[axName] ?? targetVal;
        const diff = targetVal - prev;
        const val = Math.abs(diff) < 1e-4 ? targetVal : prev + diff * alpha;
        if (val !== targetVal) stillAnimating = true;
        smoothAxes[axName] = val;

        const nodeRef = nodes[axName];
        if (!nodeRef) return;
        const binding = cfg?.twin.nodes[axName];
        const scale = binding?.scale ?? 0.001;
        const dir = binding?.direction ?? [1, 0, 0];

        if (binding?.motion === "rotary") {
          nodeRef.obj.rotation.set(
            nodeRef.baseRot.x + dir[0] * val * scale,
            nodeRef.baseRot.y + dir[1] * val * scale,
            nodeRef.baseRot.z + dir[2] * val * scale
          );
        } else {
          nodeRef.obj.position.set(
            nodeRef.basePos.x + dir[0] * val * scale,
            nodeRef.basePos.y + dir[1] * val * scale,
            nodeRef.basePos.z + dir[2] * val * scale
          );
        }
      });

      Object.entries(ACTUATOR_DEFAULTS).forEach(([outName, def]) => {
        const rawOut = cur.outputs[outName];
        let targetNorm = 0;
        if (typeof rawOut === "boolean") targetNorm = rawOut ? 1 : 0;
        else if (typeof rawOut === "number") targetNorm = rawOut > 45 ? 1 : 0;

        const travelTime = cfg?.outputs[outName]?.travel_time_s ?? 0.3;
        const step = travelTime > 0 ? dt / travelTime : 1;
        const prev = Math.min(1, Math.max(0, smoothActuators[outName] ?? 0));
        const next = Math.min(
          1,
          Math.max(0, prev < targetNorm ? Math.min(targetNorm, prev + step) : Math.max(targetNorm, prev - step))
        );
        if (next !== targetNorm) stillAnimating = true;
        smoothActuators[outName] = next;

        const nodeRef = nodes[outName];
        if (!nodeRef) return;
        const b = cfg?.twin.actuators[outName];
        const dist = (b?.travel_distance ?? def.travel) * next;
        const dir = b?.direction ?? def.dir;
        const isRotary = b ? b.motion === "rotary" : Boolean(def.rotary);

        if (isRotary) {
          nodeRef.obj.rotation.set(
            nodeRef.baseRot.x + dir[0] * dist,
            nodeRef.baseRot.y + dir[1] * dist,
            nodeRef.baseRot.z + dir[2] * dist
          );
        } else {
          nodeRef.obj.position.set(
            nodeRef.basePos.x + dir[0] * dist,
            nodeRef.basePos.y + dir[1] * dist,
            nodeRef.basePos.z + dir[2] * dist
          );
        }
      });

      Object.entries(subsystems).forEach(([sub, mats]) => {
        const activeHex = cur.activeSubsystem === sub ? 0x1d4f88 : 0x000000;
        mats.forEach((m) => {
          if (m.emissive.getHex() !== activeHex) m.emissive.setHex(activeHex);
        });
      });
      const ledOn = Boolean(cur.outputs.inspection_led);
      ledMaterial.emissive.setHex(ledOn ? 0xd0efff : 0x000000);
      ledMaterial.color.setHex(ledOn ? 0xffffff : 0x556677);

        const controlsMoved = controls.update();
        if (softGl && now - lastRenderTs < 48 && (stillAnimating || controlsMoved || dirty)) {
          rafId = requestAnimationFrame(animate);
          return;
        }
        if (dirty || stillAnimating || controlsMoved) {
          dirty = false;
          lastRenderTs = now;
          renderer.render(scene, camera);

          const cw = container.clientWidth || 1;
          const ch = container.clientHeight || 1;
          STATION_ANCHORS.forEach((st) => {
            const el = labelElsRef.current[st.sub];
            if (!el) return;
            projVec.set(st.world[0], st.world[1], st.world[2]).project(camera);
            const nextState =
              projVec.z > 1
                ? "H"
                : `${Math.round(((projVec.x + 1) / 2) * cw)},${Math.round(((-projVec.y + 1) / 2) * ch)}`;
            if (labelCache[st.sub] === nextState) return;
            labelCache[st.sub] = nextState;
            if (nextState === "H") {
              el.style.opacity = "0";
            } else {
              el.style.opacity = "1";
              const [px, py] = nextState.split(",");
              el.style.transform = `translate(-50%, -100%) translate(${px}px, ${py}px)`;
            }
          });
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
      cancelAnimationFrame(rafId);
      controls.removeEventListener("change", kickRender);
      ro.disconnect();
      controls.dispose();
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
    const sig = `${pose.activeSubsystem}|${unhomed}|${axKey}|${outKey}|${Boolean(config)}`;
    if (sig === poseSigRef.current) return;
    poseSigRef.current = sig;
    kickRef.current();
  }, [pose, config, unhomed]);

  return (
    <div style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}>
      <div ref={containerRef} style={{ width: "100%", height: "100%" }} />

      {/* Flat station labels anchored to 3D station nodes (section 5.1) */}
      {!fallbackActive &&
        STATION_ANCHORS.map((st) => {
          const isAct = pose.activeSubsystem === st.sub || (st.sub === "ball_feed" && pose.activeSubsystem === "distancer");
          return (
            <div
              key={st.sub}
              ref={(el) => {
                labelElsRef.current[st.sub] = el;
              }}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                pointerEvents: "none",
                padding: "2px 6px",
                borderRadius: "2px",
                background: isAct ? "var(--info-bg)" : "rgba(16, 20, 25, 0.85)",
                border: isAct ? "2px solid var(--info)" : "1px solid var(--border-strong)",
                color: isAct ? "#ffffff" : "var(--text-1)",
                fontSize: "12px",
                fontWeight: isAct ? 700 : 600,
                whiteSpace: "nowrap",
              }}
            >
              {st.label}
            </div>
          );
        })}
    </div>
  );
};
