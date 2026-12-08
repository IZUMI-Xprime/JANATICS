import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

export type ScreenId =
  | "overview"
  | "auto"
  | "manual"
  | "vision"
  | "recipe"
  | "io"
  | "alarms"
  | "settings"
  | "log";

export type MachineStateName =
  | "BOOT"
  | "HOMING_REQUIRED"
  | "IDLE"
  | "RUNNING"
  | "PAUSED"
  | "CYCLE_PAUSE"
  | "ALARM"
  | "ESTOP"
  | "MANUAL";

export interface AlarmItem {
  id: string;
  code: string;
  level: string;
  text: string;
  suggested_action: string;
  halts_sequence: boolean;
  ts: number;
  ack: boolean;
  active: boolean;
}

export interface VisionCheck {
  name: string;
  pass: boolean;
  value: number;
  threshold: number;
  roi: { cx: number; cy: number; r_inner: number; r_outer: number };
  unit?: string;
  detail?: string;
}

export interface AxisTelemetry {
  pos: number;
  state: string;
  homed: boolean;
}

export interface TelemetryState {
  t: number;
  machine: {
    name: string;
    state: MachineStateName;
    step_id: number | null;
    step_name: string;
    subsystem: string;
    completed_steps: number[];
    step_times: Record<number, number>;
    step_elapsed_s: number;
    cycle: number;
    cycle_total: number;
    batch: number;
    pause_remaining: number | null;
    mode: "AUTO" | "MANUAL";
    sim_mode: boolean;
    recipe: string;
    homed: boolean;
  };
  axes: Record<string, AxisTelemetry>;
  outputs: Record<string, boolean | number>;
  inputs: Record<string, boolean>;
  controllers: {
    marlin: string;
    grbl: string;
    camera: string;
  };
  counts: {
    total: number;
    accept: number;
    reject: number;
    avg_cycle_time_s?: number;
    last_cycle_time_s?: number;
  };
  vision: {
    last_verdict: string | null;
    last_image: string | null;
    checks: VisionCheck[];
  };
  alarms: AlarmItem[];
}

export interface RecipeStep {
  id: number;
  name: string;
  subsystem: string;
  action: string;
  params: Record<string, unknown>;
  wait: string;
  timeout: number;
  on_timeout: string;
}

export interface Recipe {
  name: string;
  description: string;
  cycle_count: number;
  batch_pause_s: number;
  ball_count: number;
  steps: RecipeStep[];
}

export interface MachineConfigData {
  machine: {
    name: string;
    footprint_mm: number[];
    mode: "sim" | "real";
    active_recipe: string;
    engineer_pin: string;
    tablet_screen_size: string;
    cycle_defaults: { cycle_count: number; batch_pause_s: number; ball_count: number };
  };
  network: Record<string, unknown>;
  controllers: Record<string, Record<string, unknown>>;
  axes: Record<
    string,
    {
      label: string;
      subsystem: string;
      controller: "marlin" | "grbl";
      physical_axis: string;
      hardware_tag: string;
      units: string;
      steps_per_mm: number;
      min_travel: number;
      max_travel: number;
      home_dir: number;
      home_feed: number;
      speed_limits: { min_feed: number; max_feed: number };
    }
  >;
  outputs: Record<
    string,
    {
      label: string;
      subsystem: string;
      kind: "valve" | "mosfet" | "servo";
      controller: string;
      pin: number;
      pin_tag: string;
      cylinder_spec: string;
      closed_angle: number;
      open_angle: number;
      travel_time_s: number;
    }
  >;
  inputs: Record<
    string,
    {
      label: string;
      kind: string;
      controller: string;
      pin_tag: string;
    }
  >;
  vision: {
    camera_model: string;
    stream_url: string;
    led_output: string;
    led_settle_ms: number;
    sim_pass_probability: number;
    roi: { cx: number; cy: number; r_inner: number; r_outer: number };
    thresholds: Record<string, number>;
  };
  twin: {
    glb_url: string;
    glb_file_status: string;
    default_renderer: "3d" | "2d";
    nodes: Record<
      string,
      { glb_node: string; motion: "linear" | "rotary"; direction: number[]; scale: number; offset: number }
    >;
    actuators: Record<
      string,
      { glb_node: string; travel_distance: number; motion: "linear" | "rotary"; direction: number[] }
    >;
  };
}

export interface TbdItem {
  path: string;
  value: string;
}

const INITIAL_STATE: TelemetryState = {
  t: 0,
  machine: {
    name: "JANATICS Bearing Cell 01",
    state: "BOOT",
    step_id: null,
    step_name: "Connecting...",
    subsystem: "",
    completed_steps: [],
    step_times: {},
    step_elapsed_s: 0,
    cycle: 0,
    cycle_total: 5,
    batch: 0,
    pause_remaining: null,
    mode: "AUTO",
    sim_mode: true,
    recipe: "default",
    homed: false,
  },
  axes: {},
  outputs: {},
  inputs: {},
  controllers: { marlin: "DISCONNECTED", grbl: "DISCONNECTED", camera: "DISCONNECTED" },
  counts: { total: 0, accept: 0, reject: 0, avg_cycle_time_s: 0, last_cycle_time_s: 0 },
  vision: { last_verdict: null, last_image: null, checks: [] },
  alarms: [],
};

interface HmiContextValue {
  telemetry: TelemetryState;
  wsConnected: boolean;
  screen: ScreenId;
  setScreen: (s: ScreenId) => void;
  role: "OPERATOR" | "ENGINEER";
  engineerPin: string;
  requestEngineerUnlock: () => void;
  lockOperator: () => void;
  showPinModal: boolean;
  closePinModal: () => void;
  verifyPin: (pin: string) => Promise<void>;
  config: MachineConfigData | null;
  tbdItems: TbdItem[];
  recipe: Recipe | null;
  refreshConfig: () => Promise<void>;
  refreshRecipe: (name?: string) => Promise<void>;
  twinRenderer: "3d" | "2d";
  setTwinRenderer: (mode: "3d" | "2d") => void;
  simScrubEnabled: boolean;
  setSimScrubEnabled: (v: boolean) => void;
  simScrubProgress: number;
  setSimScrubProgress: (v: number) => void;
  bannerFeedback: { level: "ok" | "alarm" | "warn"; text: string } | null;
  clearFeedback: () => void;
  apiCall: <T = Record<string, unknown>>(
    path: string,
    opts?: { method?: string; body?: unknown; silent?: boolean }
  ) => Promise<T>;
}

const HmiContext = createContext<HmiContextValue | null>(null);

export const HmiProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [telemetry, setTelemetry] = useState<TelemetryState>(INITIAL_STATE);
  const [wsConnected, setWsConnected] = useState(false);
  const [screen, setScreen] = useState<ScreenId>("overview");
  const [role, setRole] = useState<"OPERATOR" | "ENGINEER">("OPERATOR");
  const [engineerPin, setEngineerPin] = useState("");
  const [showPinModal, setShowPinModal] = useState(false);
  const [config, setConfig] = useState<MachineConfigData | null>(null);
  const [tbdItems, setTbdItems] = useState<TbdItem[]>([]);
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [twinRenderer, setTwinRendererState] = useState<"3d" | "2d">(() => {
    const saved = localStorage.getItem("hmi_twin_renderer");
    return saved === "2d" ? "2d" : "3d";
  });
  const [simScrubEnabled, setSimScrubEnabled] = useState(false);
  const [simScrubProgress, setSimScrubProgress] = useState(0);
  const [bannerFeedback, setBannerFeedback] = useState<{
    level: "ok" | "alarm" | "warn";
    text: string;
  } | null>(null);

  const feedbackTimer = useRef<number | null>(null);

  const pushFeedback = useCallback((level: "ok" | "alarm" | "warn", text: string) => {
    setBannerFeedback({ level, text });
    if (feedbackTimer.current) window.clearTimeout(feedbackTimer.current);
    feedbackTimer.current = window.setTimeout(() => setBannerFeedback(null), 5000);
  }, []);

  const clearFeedback = useCallback(() => setBannerFeedback(null), []);

  const setTwinRenderer = useCallback((mode: "3d" | "2d") => {
    setTwinRendererState(mode);
    localStorage.setItem("hmi_twin_renderer", mode);
  }, []);

  const apiCall = useCallback(
    async <T = Record<string, unknown>>(
      path: string,
      opts?: { method?: string; body?: unknown; silent?: boolean }
    ): Promise<T> => {
      const method = opts?.method ?? "GET";
      const res = await fetch(path, {
        method,
        headers: opts?.body !== undefined ? { "Content-Type": "application/json" } : undefined,
        body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
      });
      const text = await res.text();
      let json: Record<string, unknown> = {};
      try {
        json = text ? JSON.parse(text) : {};
      } catch {
        json = { detail: text };
      }
      if (!res.ok) {
        const msg = String(json.detail ?? `Request failed (${res.status})`);
        if (!opts?.silent) pushFeedback("alarm", msg);
        throw new Error(msg);
      }
      return json as T;
    },
    [pushFeedback]
  );

  const refreshConfig = useCallback(async () => {
    try {
      const data = await apiCall<{ config: MachineConfigData; tbd_items: TbdItem[] }>("/config", {
        silent: true,
      });
      setConfig(data.config);
      setTbdItems(data.tbd_items);
      if (!localStorage.getItem("hmi_twin_renderer") && data.config.twin?.default_renderer) {
        setTwinRendererState(data.config.twin.default_renderer);
      }
    } catch {
      // Backend still starting
    }
  }, [apiCall]);

  const refreshRecipe = useCallback(
    async (name?: string) => {
      const target = name || telemetry.machine.recipe || "default";
      try {
        const data = await apiCall<Recipe>(`/recipes/${encodeURIComponent(target)}`, { silent: true });
        setRecipe(data);
      } catch {
        // Ignore until backend ready
      }
    },
    [apiCall, telemetry.machine.recipe]
  );

  useEffect(() => {
    refreshConfig();
  }, [refreshConfig]);

  useEffect(() => {
    refreshRecipe(telemetry.machine.recipe);
  }, [telemetry.machine.recipe, refreshRecipe]);

  // Persistent 10 Hz WebSocket connection with automatic reconnect
  useEffect(() => {
    let closed = false;
    let ws: WebSocket | null = null;
    let retryTimer: number | null = null;
    let retryMs = 500;

    const connect = () => {
      if (closed) return;
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const url = `${proto}//${window.location.host}/ws`;
      ws = new WebSocket(url);
      ws.onopen = () => {
        setWsConnected(true);
        retryMs = 500;
        refreshConfig();
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.kind === "event") {
            return;
          }
          setTelemetry(msg as TelemetryState);
        } catch {
          // ignore malformed frame
        }
      };
      ws.onclose = () => {
        setWsConnected(false);
        if (!closed) {
          retryTimer = window.setTimeout(connect, retryMs);
          retryMs = Math.min(5000, retryMs * 1.5);
        }
      };
      ws.onerror = () => {
        ws?.close();
      };
    };

    connect();
    return () => {
      closed = true;
      if (retryTimer) window.clearTimeout(retryTimer);
      ws?.close();
    };
  }, [refreshConfig]);

  const verifyPin = useCallback(
    async (pin: string) => {
      await apiCall("/auth/verify-pin", { method: "POST", body: { pin } });
      setRole("ENGINEER");
      setEngineerPin(pin);
      setShowPinModal(false);
      pushFeedback("ok", "Engineer mode unlocked");
    },
    [apiCall, pushFeedback]
  );

  const lockOperator = useCallback(() => {
    setRole("OPERATOR");
    setEngineerPin("");
    pushFeedback("warn", "Returned to Operator access level");
  }, [pushFeedback]);

  return (
    <HmiContext.Provider
      value={{
        telemetry,
        wsConnected,
        screen,
        setScreen,
        role,
        engineerPin,
        requestEngineerUnlock: () => setShowPinModal(true),
        lockOperator,
        showPinModal,
        closePinModal: () => setShowPinModal(false),
        verifyPin,
        config,
        tbdItems,
        recipe,
        refreshConfig,
        refreshRecipe,
        twinRenderer,
        setTwinRenderer,
        simScrubEnabled,
        setSimScrubEnabled,
        simScrubProgress,
        setSimScrubProgress,
        bannerFeedback,
        clearFeedback,
        apiCall,
      }}
    >
      {children}
    </HmiContext.Provider>
  );
};

export function useHmi(): HmiContextValue {
  const ctx = useContext(HmiContext);
  if (!ctx) throw new Error("useHmi must be used inside HmiProvider");
  return ctx;
}
