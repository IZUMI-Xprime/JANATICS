# Digital Twin Model Directory

The 3D twin loads a URDF, not a GLB.

| Item | Path |
|---|---|
| URDF | `janatics/janatics.urdf` |
| Meshes | `janatics/meshes/*.stl` (about 18 MB, `base_link.stl` is 15 MB) |
| Served at | `/model/janatics/...` by the existing static mount in `backend/main.py` |
| Loaded by | `frontend/src/twin/ThreeTwin.tsx` |

The URDF comes from the ROS 2 package `janatics_description` (from `Urdf.zip`),
with inertial and collision blocks dropped and the mesh paths made relative.
The joint/axis map is the table at the top of `ThreeTwin.tsx`.

`twin.glb_url` and the `twin.nodes` / `twin.actuators` bindings still exist in
`backend/config/machine.yaml` for an optional Fusion GLB export. If you add
`machine.glb` here, rename the moving nodes to those bindings. With no GLB, the
twin renders the URDF.

`SvgTwin.tsx` and `DigitalTwin.tsx` are the 2D and procedural fallbacks and
follow the same 7-axis set.
