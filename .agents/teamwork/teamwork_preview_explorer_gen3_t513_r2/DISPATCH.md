## 2026-11-29T17:40:06Z
Sender: `6beb6463-14d2-4336-a72e-e435792b1bbd`
Task: Investigate T5-13 failure in latest `task-324` run (`hp` stayed `100`, sedan at `122 KM/H`, `test_obstacle` ~150m away).
Constraints: Read-only investigation; NEVER call `run_command`.
Deliverables: `progress.md`, `handoff.md`, `send_message` to `6beb6463-14d2-4336-a72e-e435792b1bbd`.

## 2026-11-29T17:42:43Z
Sender: `6beb6463-14d2-4336-a72e-e435792b1bbd`
Urgent Update: User playtest & source inspection confirmed `VehicleController.ts:420` (`engineForce = -effectiveThrottle * this.definition.maxEngineForce`) drives all vehicles in reverse (`+Z` instead of `-Z` forward), explaining why `T5-13` sedan reversed at 122 KM/H away from the `-Z` `test_obstacle` (`~150m` away) and bypassed the `speedMs > 0` top-speed governor.
Required in `handoff.md`: Verify `VehicleController.ts` line 420, `getSpeedMs()` / `currentVehicleSpeed()` sign, top-speed governor, braking/reversing threshold, steering signs (`PlayerController`, `VehicleController`, `TrafficManager`, `WantedSystem`), wheel spin/steer visual rotation signs, `CameraRig.ts`, and `T5-13` / `F7` / `F8` tests + crash thresholds.
