# Digital Twin Model Directory

Place your exported Fusion 360 GLB assembly here as `machine.glb`:
`/frontend/public/model/machine.glb`

Ensure moving component node names match the bindings in `backend/config/machine.yaml` under `twin.nodes` and `twin.actuators`.
When `machine.glb` is absent, the Three.js Digital Twin automatically renders the interactive 700 x 500 mm procedural placeholder cell.
