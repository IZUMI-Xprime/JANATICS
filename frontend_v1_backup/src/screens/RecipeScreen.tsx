import React, { useEffect, useState } from "react";
import { Recipe, RecipeStep, useHmi } from "../store/hmiStore";

const ACTIONS = [
  "move",
  "home",
  "valve",
  "servo",
  "delay",
  "wait_input",
  "vision_inspect",
  "divert",
  "counter",
];

export const RecipeScreen: React.FC = () => {
  const { telemetry, recipe, role, requestEngineerUnlock, refreshRecipe, apiCall } = useHmi();
  const [recipes, setRecipes] = useState<string[]>(["default"]);
  const [selectedName, setSelectedName] = useState<string>("default");
  const [draft, setDraft] = useState<Recipe | null>(null);
  const [paramDrafts, setParamDrafts] = useState<Record<number, string>>({});
  const [dupName, setDupName] = useState("");
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const loadList = async () => {
    try {
      const res = await apiCall<{ active: string; recipes: string[] }>("/recipes", { silent: true });
      setRecipes(res.recipes);
      setSelectedName((prev) => (res.recipes.includes(prev) ? prev : res.active));
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadList();
  }, []);

  useEffect(() => {
    if (recipe && recipe.name === selectedName && !draft) {
      setDraft(structuredClone(recipe));
      const pMap: Record<number, string> = {};
      recipe.steps.forEach((s) => {
        pMap[s.id] = JSON.stringify(s.params);
      });
      setParamDrafts(pMap);
    }
  }, [recipe, selectedName, draft]);

  const loadRecipeByName = async (name: string) => {
    setSelectedName(name);
    setStatusMsg(null);
    const data = await apiCall<Recipe>(`/recipes/${encodeURIComponent(name)}`);
    setDraft(data);
    const pMap: Record<number, string> = {};
    data.steps.forEach((s) => {
      pMap[s.id] = JSON.stringify(s.params);
    });
    setParamDrafts(pMap);
  };

  const isEngineer = role === "ENGINEER";
  const isIdle = telemetry.machine.state === "IDLE" || telemetry.machine.state === "HOMING_REQUIRED";
  const canEdit = isEngineer && isIdle;

  let lockReason = "";
  if (!isEngineer) lockReason = "Engineer PIN required to edit or save recipes.";
  else if (!isIdle) lockReason = `Recipe changes take effect only when IDLE or HOMING_REQUIRED (currently ${telemetry.machine.state}).`;

  const moveStep = (idx: number, dir: -1 | 1) => {
    if (!draft) return;
    const next = idx + dir;
    if (next < 0 || next >= draft.steps.length) return;
    const copy = [...draft.steps];
    [copy[idx], copy[next]] = [copy[next], copy[idx]];
    setDraft({ ...draft, steps: copy });
  };

  const updateStep = (idx: number, patch: Partial<RecipeStep>) => {
    if (!draft) return;
    const copy = [...draft.steps];
    copy[idx] = { ...copy[idx], ...patch };
    setDraft({ ...draft, steps: copy });
  };

  const addStep = () => {
    if (!draft) return;
    const maxId = draft.steps.reduce((m, s) => Math.max(m, s.id), 0);
    const nextId = maxId + 1;
    const newStep: RecipeStep = {
      id: nextId,
      name: "New Delay Step",
      subsystem: "transfer",
      action: "delay",
      params: { seconds: 0.2 },
      wait: "delay",
      timeout: 3.0,
      on_timeout: "alarm",
    };
    setDraft({ ...draft, steps: [...draft.steps, newStep] });
    setParamDrafts((p) => ({ ...p, [nextId]: JSON.stringify(newStep.params) }));
  };

  const removeStep = (idx: number) => {
    if (!draft || draft.steps.length <= 1) return;
    const copy = draft.steps.filter((_, i) => i !== idx);
    setDraft({ ...draft, steps: copy });
  };

  const validateAndSave = async () => {
    if (!draft) return;
    setStatusMsg(null);
    const parsedSteps: RecipeStep[] = [];
    for (const st of draft.steps) {
      const raw = paramDrafts[st.id] ?? JSON.stringify(st.params);
      try {
        const parsed = JSON.parse(raw);
        parsedSteps.push({ ...st, params: parsed });
      } catch {
        setStatusMsg({ ok: false, text: `Step #${st.id}: Invalid JSON in params` });
        return;
      }
    }

    const payload: Recipe = { ...draft, steps: parsedSteps };
    try {
      const res = await apiCall<{ ok: boolean; recipe: Recipe }>(
        `/recipes/${encodeURIComponent(selectedName)}`,
        { method: "PUT", body: payload }
      );
      setDraft(res.recipe);
      await refreshRecipe(selectedName);
      setStatusMsg({ ok: true, text: `Validated & saved recipe '${selectedName}'` });
    } catch (e) {
      setStatusMsg({ ok: false, text: e instanceof Error ? e.message : "Validation failed" });
    }
  };

  const activateSelected = async () => {
    try {
      await apiCall(`/recipes/${encodeURIComponent(selectedName)}/activate`, { method: "POST" });
      await refreshRecipe(selectedName);
      setStatusMsg({ ok: true, text: `Activated '${selectedName}'` });
    } catch {
      // handled
    }
  };

  const duplicateSelected = async () => {
    if (!dupName.trim()) return;
    try {
      await apiCall(`/recipes/${encodeURIComponent(selectedName)}/duplicate`, {
        method: "POST",
        body: { new_name: dupName.trim() },
      });
      await loadList();
      await loadRecipeByName(dupName.trim());
      setDupName("");
    } catch {
      // handled
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--gap)", height: "100%", minHeight: 0 }}>
      {lockReason && (
        <div className="inline-reason">
          <span>{lockReason}</span>
          {!isEngineer && (
            <button className="btn-info" onClick={requestEngineerUnlock}>
              Unlock Engineer PIN
            </button>
          )}
        </div>
      )}

      {/* Recipe Header Bar */}
      <div className="panel" style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center" }}>
        <label style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <span style={{ color: "var(--text-1)", fontWeight: 700 }}>Recipe:</span>
          <select value={selectedName} onChange={(e) => loadRecipeByName(e.target.value)}>
            {recipes.map((r) => (
              <option key={r} value={r}>
                {r} {r === telemetry.machine.recipe ? "(ACTIVE)" : ""}
              </option>
            ))}
          </select>
        </label>

        {draft && (
          <>
            <label style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <span style={{ color: "var(--text-1)" }}>Cycles/Batch:</span>
              <input
                type="number"
                min={1}
                disabled={!canEdit}
                value={draft.cycle_count}
                onChange={(e) => setDraft({ ...draft, cycle_count: Number(e.target.value) })}
                style={{ width: "86px" }}
              />
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <span style={{ color: "var(--text-1)" }}>Pause (s):</span>
              <input
                type="number"
                min={0}
                step="0.5"
                disabled={!canEdit}
                value={draft.batch_pause_s}
                onChange={(e) => setDraft({ ...draft, batch_pause_s: Number(e.target.value) })}
                style={{ width: "86px" }}
              />
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <span style={{ color: "var(--text-1)" }}>Balls:</span>
              <input
                type="number"
                min={1}
                disabled={!canEdit}
                value={draft.ball_count}
                onChange={(e) => setDraft({ ...draft, ball_count: Number(e.target.value) })}
                style={{ width: "76px" }}
              />
            </label>
          </>
        )}

        <div style={{ marginLeft: "auto", display: "flex", gap: "8px", alignItems: "center" }}>
          <input
            placeholder="Copy as name..."
            disabled={!canEdit}
            value={dupName}
            onChange={(e) => setDupName(e.target.value)}
            style={{ width: "150px" }}
          />
          <button disabled={!canEdit || !dupName.trim()} onClick={duplicateSelected}>
            Duplicate
          </button>
          <button
            className="btn-info"
            disabled={!isIdle || selectedName === telemetry.machine.recipe}
            onClick={activateSelected}
          >
            Set Active
          </button>
          <button className="btn-ok" disabled={!canEdit} onClick={validateAndSave}>
            Validate & Save
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className={`tag ${statusMsg.ok ? "tag-ok" : "tag-alarm"}`} style={{ padding: "8px 12px" }}>
          {statusMsg.text}
        </div>
      )}

      {/* Editable Step Table */}
      <div className="panel" style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
        <div className="panel-header">
          <span>Step Sequence Table ({draft?.steps.length ?? 0} steps)</span>
          <button disabled={!canEdit} onClick={addStep} style={{ minHeight: "40px", fontSize: "0.88rem" }}>
            + Add Step
          </button>
        </div>

        <div style={{ flex: 1, overflowY: "auto" }}>
          <table className="hmi-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Name</th>
                <th>Subsystem</th>
                <th>Action</th>
                <th>Params (JSON)</th>
                <th>Timeout</th>
                <th>On Timeout</th>
                <th>Order</th>
              </tr>
            </thead>
            <tbody>
              {draft?.steps.map((step, idx) => (
                <tr key={`${step.id}-${idx}`}>
                  <td className="mono">{step.id}</td>
                  <td>
                    <input
                      disabled={!canEdit}
                      value={step.name}
                      onChange={(e) => updateStep(idx, { name: e.target.value })}
                      style={{ width: "100%", minWidth: "160px" }}
                    />
                  </td>
                  <td>
                    <input
                      disabled={!canEdit}
                      value={step.subsystem}
                      onChange={(e) => updateStep(idx, { subsystem: e.target.value })}
                      style={{ width: "110px" }}
                    />
                  </td>
                  <td>
                    <select
                      disabled={!canEdit}
                      value={step.action}
                      onChange={(e) => updateStep(idx, { action: e.target.value })}
                    >
                      {ACTIONS.map((a) => (
                        <option key={a} value={a}>
                          {a}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      disabled={!canEdit}
                      value={paramDrafts[step.id] ?? JSON.stringify(step.params)}
                      onChange={(e) => setParamDrafts({ ...paramDrafts, [step.id]: e.target.value })}
                      style={{ width: "100%", minWidth: "240px" }}
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      step="0.5"
                      disabled={!canEdit}
                      value={step.timeout}
                      onChange={(e) => updateStep(idx, { timeout: Number(e.target.value) })}
                      style={{ width: "78px" }}
                    />
                  </td>
                  <td>
                    <input
                      disabled={!canEdit}
                      value={step.on_timeout}
                      onChange={(e) => updateStep(idx, { on_timeout: e.target.value })}
                      style={{ width: "100px" }}
                    />
                  </td>
                  <td>
                    <div style={{ display: "flex", gap: "4px" }}>
                      <button
                        disabled={!canEdit || idx === 0}
                        onClick={() => moveStep(idx, -1)}
                        style={{ minHeight: "42px", minWidth: "42px", padding: "4px" }}
                      >
                        ▲
                      </button>
                      <button
                        disabled={!canEdit || idx === draft.steps.length - 1}
                        onClick={() => moveStep(idx, 1)}
                        style={{ minHeight: "42px", minWidth: "42px", padding: "4px" }}
                      >
                        ▼
                      </button>
                      <button
                        className="btn-alarm"
                        disabled={!canEdit || draft.steps.length <= 1}
                        onClick={() => removeStep(idx)}
                        style={{ minHeight: "42px", minWidth: "42px", padding: "4px" }}
                      >
                        ×
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
