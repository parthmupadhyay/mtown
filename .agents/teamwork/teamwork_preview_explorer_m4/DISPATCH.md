# DISPATCH

## 2026-11-28T18:19:35Z

Sender: `50d663e7-5f96-4b6f-9240-a511a479f0d2`
Priority: `MESSAGE_PRIORITY_HIGH`

Mission: M4 Vehicles & Traffic Explorer (`teamwork_preview_explorer_m4`).
Inspect `node_modules/@dimforge/rapier3d-compat/dist/dynamics/` (`vehicle_controller.d.ts` or `dynamic_raycast_vehicle_controller.d.ts`, `rigid_body.d.ts`, `collider.d.ts`) and `public/map-chunks/road_graph.json` to specify exact implementation details for Milestone M4 (`src/vehicles/{VehicleDefinitions,VehicleController,VehicleInstancer,TrafficManager}.ts`).

Constraints:
- NEVER call `run_command`.
- Read-only investigation (only write metadata/reports to `.agents/teamwork/teamwork_preview_explorer_m4/`).
