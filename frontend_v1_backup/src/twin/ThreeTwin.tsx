import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MachineConfigData } from "../store/hmiStore";

export interface TwinPose {
  axes: Record<string, number>;
  outputs: Record<string, boolean | number>;
  activeSubsystem: string;
}

interface ThreeTwinProps {
  pose: TwinPose;
  config: MachineConfigData | null;
}

interface NodeAnimRef {
  obj: THREE.Object3D;
  basePos: THREE.Vector3;
  baseRot: THREE.Euler;
}

function buildProceduralCell(scene: THREE.Scene): {
  nodes: Record<string, NodeAnimRef>;
  subsystems: Record<string, THREE.MeshStandardMaterial[]>;
  ledMaterial: THREE.MeshStandardMaterial;
} {
  const nodes: Record<string, NodeAnimRef> = {};
  const subsystems: Record<string, THREE.MeshStandardMaterial[]> = {};

  const regSub = (sub: string, mat: THREE.MeshStandardMaterial) => {
    if (!subsystems[sub]) subsystems[sub] = [];
    subsystems[sub].push(mat);
    return mat;
  };
  const regNode = (name: string, obj: THREE.Object3D) => {
    obj.name = name;
    nodes[name] = { obj, basePos: obj.position.clone(), baseRot: obj.rotation.clone() };
  };

  // Base frame: 700 x 500 mm (0.70 x 0.50 m)
  const bedGeo = new THREE.BoxGeometry(0.70, 0.02, 0.50);
  const bedMat = new THREE.MeshStandardMaterial({ color: 0x1b2229, roughness: 0.75, metalness: 0.25 });
  const bed = new THREE.Mesh(bedGeo, bedMat);
  bed.position.set(0, -0.01, 0);
  scene.add(bed);

  const grid = new THREE.GridHelper(0.7, 14, 0x3b8eea, 0x26303a);
  grid.position.y = 0.001;
  scene.add(grid);

  // 1. Stacked Magazines + Rotating Dispenser Arm (left side x = -0.27)
  const dispMat = regSub("dispenser", new THREE.MeshStandardMaterial({ color: 0x4f6478, metalness: 0.4, roughness: 0.45 }));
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

  // 2. Stepper Linear Transfer Rail & Shuttle (transfer_x: x = -0.31 .. +0.31)
  const transMat = regSub("transfer", new THREE.MeshStandardMaterial({ color: 0x62778c, metalness: 0.5, roughness: 0.4 }));
  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.014, 0.055), new THREE.MeshStandardMaterial({ color: 0x2d3741 }));
  rail.position.set(0, 0.008, 0.03);
  scene.add(rail);

  const shuttle = new THREE.Group();
  shuttle.position.set(-0.31, 0.025, 0.03);
  const shuttleBlock = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.02, 0.065), transMat);
  shuttle.add(shuttleBlock);
  const ringCarrier = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.005, 10, 24), new THREE.MeshStandardMaterial({ color: 0xc2cbd4, metalness: 0.8, roughness: 0.25 }));
  ringCarrier.rotation.x = Math.PI / 2;
  ringCarrier.position.y = 0.014;
  shuttle.add(ringCarrier);
  scene.add(shuttle);
  regNode("transfer_x", shuttle);

  // 3. Inner Ring Lateral Shift Cylinder (x = -0.175)
  const shiftMat = regSub("inner_shift", new THREE.MeshStandardMaterial({ color: 0x3b8eea, roughness: 0.4 }));
  const shiftBody = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.03, 0.05), new THREE.MeshStandardMaterial({ color: 0x2d3741 }));
  shiftBody.position.set(-0.175, 0.025, -0.06);
  scene.add(shiftBody);
  const shiftRod = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.05, 12), shiftMat);
  shiftRod.rotation.x = Math.PI / 2;
  shiftRod.position.set(-0.175, 0.025, -0.025);
  scene.add(shiftRod);
  regNode("valve_inner_shift", shiftRod);

  // 4. 7-Ball Servo Gate & Ball Distancer (x = -0.045)
  const ballMat = regSub("ball_feed", new THREE.MeshStandardMaterial({ color: 0x9aa6b2, metalness: 0.6, roughness: 0.3 }));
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

  const distMat = regSub("distancer", new THREE.MeshStandardMaterial({ color: 0x4b9cd3, roughness: 0.4 }));
  const distPivot = new THREE.Group();
  distPivot.position.set(-0.045, 0.06, 0.11);
  const distHead = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.016, 7), distMat);
  distPivot.add(distHead);
  scene.add(distPivot);
  regNode("ball_distancer", distPivot);

  // 5. Cartesian 3-Axis Spacer Gripper Gantry (gripper_x, gripper_y, gripper_z)
  const gripMat = regSub("gripper", new THREE.MeshStandardMaterial({ color: 0x5c7288, metalness: 0.45, roughness: 0.4 }));
  const gantryPostL = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.18, 0.02), new THREE.MeshStandardMaterial({ color: 0x262f38 }));
  gantryPostL.position.set(-0.12, 0.09, -0.18);
  const gantryPostR = gantryPostL.clone();
  gantryPostR.position.set(0.18, 0.09, -0.18);
  scene.add(gantryPostL, gantryPostR);

  const gantryRailX = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.018, 0.02), new THREE.MeshStandardMaterial({ color: 0x35424e }));
  gantryRailX.position.set(0.03, 0.175, -0.18);
  scene.add(gantryRailX);

  const carriageX = new THREE.Group();
  carriageX.position.set(-0.12, 0.175, -0.18);
  const xBlock = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.028, 0.035), gripMat);
  carriageX.add(xBlock);
  scene.add(carriageX);
  regNode("gripper_x", carriageX);

  const carriageY = new THREE.Group();
  carriageY.position.set(0, 0, 0);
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

  // 6. Pneumatic Press (x = +0.10)
  const pressMat = regSub("press", new THREE.MeshStandardMaterial({ color: 0xf2a900, roughness: 0.45 }));
  const pressArch = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 0.02), new THREE.MeshStandardMaterial({ color: 0x2a343d }));
  pressArch.position.set(0.10, 0.08, 0.10);
  scene.add(pressArch);
  const pressRam = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.07, 16), pressMat);
  pressRam.position.set(0.10, 0.115, 0.03);
  scene.add(pressRam);
  regNode("valve_press", pressRam);

  // 7. Glass-Bed Vision Station (x = +0.23) + Top LED
  const visMat = regSub("vision", new THREE.MeshStandardMaterial({ color: 0x2fb26b, transparent: true, opacity: 0.65 }));
  const glassBed = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.008, 0.075), visMat);
  glassBed.position.set(0.23, 0.006, 0.03);
  scene.add(glassBed);

  const ledMaterial = new THREE.MeshStandardMaterial({ color: 0x556677, emissive: 0x000000 });
  const ledRing = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.006, 10, 24), ledMaterial);
  ledRing.rotation.x = Math.PI / 2;
  ledRing.position.set(0.23, 0.13, 0.03);
  scene.add(ledRing);

  // 8. Pneumatic Diverter + Accept / Reject Bins (x = +0.30)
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

  return { nodes, subsystems, ledMaterial };
}

export const ThreeTwin: React.FC<ThreeTwinProps> = ({ pose, config }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const poseRef = useRef<TwinPose>(pose);
  const configRef = useRef<MachineConfigData | null>(config);
  const [modelSource, setModelSource] = useState<"glb" | "placeholder">("placeholder");

  poseRef.current = pose;
  configRef.current = config;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0e1114);

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 420;

    const camera = new THREE.PerspectiveCamera(44, width / height, 0.05, 10);
    camera.position.set(0.0, 0.72, 0.68);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 0.05, 0.0);

    const ambient = new THREE.AmbientLight(0xdce6f0, 0.85);
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.15);
    keyLight.position.set(0.6, 1.2, 0.8);
    scene.add(ambient, keyLight);

    const { nodes, subsystems, ledMaterial } = buildProceduralCell(scene);

    // Attempt loading Fusion GLB if exported at /model/machine.glb
    const glbUrl = configRef.current?.twin?.glb_url;
    if (glbUrl) {
      fetch(glbUrl, { method: "HEAD" })
        .then((res) => {
          const ct = res.headers.get("content-type") || "";
          if (!res.ok || ct.includes("text/html")) return;
          const loader = new GLTFLoader();
          loader.load(
            glbUrl,
            (gltf) => {
              scene.clear();
              scene.add(ambient, keyLight);
              scene.add(gltf.scene);
              // Rebind named nodes from config.twin.nodes / actuators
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
              setModelSource("glb");
            },
            undefined,
            () => setModelSource("placeholder")
          );
        })
        .catch(() => setModelSource("placeholder"));
    }

    // Smoothed state for 60 fps interpolation between 10 Hz WebSocket frames
    const smoothAxes: Record<string, number> = {};
    const smoothActuators: Record<string, number> = {};
    let lastTime = performance.now();
    let rafId = 0;

    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(100, container.clientWidth);
      const h = Math.max(100, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;
      const alpha = 1 - Math.exp(-16 * dt);

      const cur = poseRef.current;
      const cfg = configRef.current;

      // 1. Lerp linear/rotary stepper axes
      Object.entries(cur.axes).forEach(([axName, targetVal]) => {
        const prev = smoothAxes[axName] ?? targetVal;
        const val = prev + (targetVal - prev) * alpha;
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

      // 2. Smooth pneumatic cylinders & servo over travel_time_s
      const actuatorDefaults: Record<string, { travel: number; dir: number[]; rotary?: boolean }> = {
        valve_inner_shift: { travel: 0.035, dir: [0, 0, 1] },
        valve_press: { travel: 0.055, dir: [0, -1, 0] },
        valve_diverter: { travel: 0.65, dir: [0, 1, 0], rotary: true },
        servo_ball_gate: { travel: 1.1, dir: [0, 1, 0], rotary: true },
      };

      Object.entries(actuatorDefaults).forEach(([outName, def]) => {
        const rawOut = cur.outputs[outName];
        let targetNorm = 0;
        if (typeof rawOut === "boolean") targetNorm = rawOut ? 1 : 0;
        else if (typeof rawOut === "number") targetNorm = rawOut > 45 ? 1 : 0;

        const travelTime = cfg?.outputs[outName]?.travel_time_s ?? 0.3;
        const step = travelTime > 0 ? dt / travelTime : 1;
        const prev = smoothActuators[outName] ?? 0;
        const next =
          prev < targetNorm ? Math.min(targetNorm, prev + step) : Math.max(targetNorm, prev - step);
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

      // 3. Highlight active subsystem & inspection LED
      Object.entries(subsystems).forEach(([sub, mats]) => {
        const active = cur.activeSubsystem === sub;
        mats.forEach((m) => m.emissive.setHex(active ? 0x1d4f88 : 0x000000));
      });
      const ledOn = Boolean(cur.outputs.inspection_led);
      ledMaterial.emissive.setHex(ledOn ? 0xd0efff : 0x000000);
      ledMaterial.color.setHex(ledOn ? 0xffffff : 0x556677);

      controls.update();
      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <div ref={containerRef} style={{ width: "100%", height: "100%" }} />
      <span
        className="tag tag-idle"
        style={{ position: "absolute", right: 8, bottom: 8, pointerEvents: "none", fontSize: "0.75rem" }}
      >
        3D: {modelSource === "glb" ? "machine.glb" : "Procedural Cell (GLB Pending)"}
      </span>
    </div>
  );
};
