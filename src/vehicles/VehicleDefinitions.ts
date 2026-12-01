import type {
  Vec3Tuple,
  VehicleArchetype,
  VehicleDefinition,
} from '../core/types';

export interface VehicleHandlingTuning {
  bodyColliderHalfH: number;
  wheelHardpoints: readonly Vec3Tuple[];
  steerWheelIndices: readonly number[];
  driveWheelIndices: readonly number[];
  rearWheelIndices: readonly number[];
  suspensionStiffness: number;
  suspensionCompression: number;
  suspensionRelaxation: number;
  maxSuspensionTravel: number;
  maxSuspensionForce: number;
  frictionSlip: number;
  sideFrictionStiffness: number;
  driftRearSideStiffness: number;
  driftYawAssist: number;
  linearDamping: number;
  angularDamping: number;
  inertiaScale: Vec3Tuple;
  speedSteerReduction: number;
}

export interface VehicleSpec {
  definition: VehicleDefinition;
  tuning: VehicleHandlingTuning;
}

export const SEDAN_COLOR_PALETTE: readonly number[] = [
  0xe2e8f0, // Silver-white
  0x94a3b8, // Metallic slate
  0x2563eb, // Cobalt blue
  0x7f1d1d, // Maroon
  0x0f766e, // Teal
  0x334155, // Charcoal
] as const;

export const VEHICLE_DEFINITIONS: Record<VehicleArchetype, VehicleDefinition> = {
  taxi: {
    archetype: 'taxi',
    displayName: 'Kaali-Peeli Taxi',
    dimensions: [1.75, 1.50, 4.10],
    mass: 1250,
    centerOfMassOffset: [0, -0.30, 0],
    maxHp: 200,
    maxSpeedKmh: 115,
    maxEngineForce: 3200,
    maxBrakeForce: 95,
    maxSteerAngle: 0.56,
    wheelCount: 4,
    wheelRadius: 0.34,
    wheelWidth: 0.24,
    suspensionRestLength: 0.32,
    defaultTint: {
      primaryColor: 0x18181b,
      secondaryColor: 0xfacc15,
      accentColor: 0xeab308,
    },
  },
  bus: {
    archetype: 'bus',
    displayName: 'BEST Double-Decker Bus',
    dimensions: [2.50, 4.10, 9.50],
    mass: 7500,
    centerOfMassOffset: [0, -1.35, 0],
    maxHp: 480,
    maxSpeedKmh: 75,
    maxEngineForce: 14500,
    maxBrakeForce: 420,
    maxSteerAngle: 0.46,
    wheelCount: 4,
    wheelRadius: 0.52,
    wheelWidth: 0.34,
    suspensionRestLength: 0.40,
    defaultTint: {
      primaryColor: 0xd32f2f,
      secondaryColor: 0xb71c1c,
      accentColor: 0xf5f5f5,
    },
  },
  rickshaw: {
    archetype: 'rickshaw',
    displayName: 'Auto-Rickshaw',
    dimensions: [1.42, 1.75, 2.65],
    mass: 480,
    centerOfMassOffset: [0, -0.45, 0.15],
    maxHp: 140,
    maxSpeedKmh: 70,
    maxEngineForce: 1450,
    maxBrakeForce: 55,
    maxSteerAngle: 0.52,
    wheelCount: 3,
    wheelRadius: 0.26,
    wheelWidth: 0.18,
    suspensionRestLength: 0.28,
    defaultTint: {
      primaryColor: 0x1a1a1a,
      secondaryColor: 0xeab308,
      accentColor: 0x16a34a,
    },
  },
  sedan: {
    archetype: 'sedan',
    displayName: 'City Sedan',
    dimensions: [1.80, 1.45, 4.30],
    mass: 1300,
    centerOfMassOffset: [0, -0.30, 0],
    maxHp: 200,
    maxSpeedKmh: 125,
    maxEngineForce: 3500,
    maxBrakeForce: 100,
    maxSteerAngle: 0.54,
    wheelCount: 4,
    wheelRadius: 0.35,
    wheelWidth: 0.24,
    suspensionRestLength: 0.32,
    defaultTint: {
      primaryColor: 0x3b82f6,
      secondaryColor: 0x1e293b,
      accentColor: 0xe2e8f0,
    },
  },
  police: {
    archetype: 'police',
    displayName: 'Mumbai Police Jeep',
    dimensions: [1.88, 1.82, 4.25],
    mass: 1650,
    centerOfMassOffset: [0, -0.38, 0],
    maxHp: 280,
    maxSpeedKmh: 140,
    maxEngineForce: 5200,
    maxBrakeForce: 140,
    maxSteerAngle: 0.58,
    wheelCount: 4,
    wheelRadius: 0.38,
    wheelWidth: 0.26,
    suspensionRestLength: 0.35,
    defaultTint: {
      primaryColor: 0xf8fafc,
      secondaryColor: 0x1e3a8a,
      accentColor: 0xdc2626,
    },
  },
};

function makeConnY(height: number): number {
  return -(height * 0.42) + 0.14;
}

const TAXI_CONN_Y = makeConnY(VEHICLE_DEFINITIONS.taxi.dimensions[1]);
const BUS_CONN_Y = makeConnY(VEHICLE_DEFINITIONS.bus.dimensions[1]);
const RICKSHAW_CONN_Y = makeConnY(VEHICLE_DEFINITIONS.rickshaw.dimensions[1]);
const SEDAN_CONN_Y = makeConnY(VEHICLE_DEFINITIONS.sedan.dimensions[1]);
const POLICE_CONN_Y = makeConnY(VEHICLE_DEFINITIONS.police.dimensions[1]);

export const VEHICLE_TUNING: Record<VehicleArchetype, VehicleHandlingTuning> = {
  taxi: {
    bodyColliderHalfH: VEHICLE_DEFINITIONS.taxi.dimensions[1] * 0.42,
    wheelHardpoints: [
      [-0.78, TAXI_CONN_Y, -1.32],
      [0.78, TAXI_CONN_Y, -1.32],
      [-0.78, TAXI_CONN_Y, 1.32],
      [0.78, TAXI_CONN_Y, 1.32],
    ],
    steerWheelIndices: [0, 1],
    driveWheelIndices: [2, 3],
    rearWheelIndices: [2, 3],
    suspensionStiffness: 40,
    suspensionCompression: 4.4,
    suspensionRelaxation: 5.0,
    maxSuspensionTravel: VEHICLE_DEFINITIONS.taxi.suspensionRestLength * 0.85,
    maxSuspensionForce: Math.max(25000, VEHICLE_DEFINITIONS.taxi.mass * 28),
    frictionSlip: 10.5,
    sideFrictionStiffness: 1.9,
    driftRearSideStiffness: 0.55,
    driftYawAssist: 2.2,
    linearDamping: 0.08,
    angularDamping: 1.2,
    inertiaScale: [1.15, 1.0, 1.15],
    speedSteerReduction: 0.55,
  },
  bus: {
    bodyColliderHalfH: VEHICLE_DEFINITIONS.bus.dimensions[1] * 0.42,
    wheelHardpoints: [
      [-1.12, BUS_CONN_Y, -3.15],
      [1.12, BUS_CONN_Y, -3.15],
      [-1.12, BUS_CONN_Y, 3.15],
      [1.12, BUS_CONN_Y, 3.15],
    ],
    steerWheelIndices: [0, 1],
    driveWheelIndices: [2, 3],
    rearWheelIndices: [2, 3],
    suspensionStiffness: 44,
    suspensionCompression: 4.8,
    suspensionRelaxation: 5.5,
    maxSuspensionTravel: VEHICLE_DEFINITIONS.bus.suspensionRestLength * 0.85,
    maxSuspensionForce: Math.max(25000, VEHICLE_DEFINITIONS.bus.mass * 28),
    frictionSlip: 10.0,
    sideFrictionStiffness: 2.2,
    driftRearSideStiffness: 0.9,
    driftYawAssist: 1.1,
    linearDamping: 0.10,
    angularDamping: 2.0,
    inertiaScale: [1.4, 1.0, 1.4],
    speedSteerReduction: 0.55,
  },
  rickshaw: {
    bodyColliderHalfH: VEHICLE_DEFINITIONS.rickshaw.dimensions[1] * 0.42,
    wheelHardpoints: [
      [0.0, RICKSHAW_CONN_Y, -0.96],
      [-0.64, RICKSHAW_CONN_Y, 0.88],
      [0.64, RICKSHAW_CONN_Y, 0.88],
    ],
    steerWheelIndices: [0],
    driveWheelIndices: [1, 2],
    rearWheelIndices: [1, 2],
    suspensionStiffness: 42,
    suspensionCompression: 4.2,
    suspensionRelaxation: 5.0,
    maxSuspensionTravel: VEHICLE_DEFINITIONS.rickshaw.suspensionRestLength * 0.85,
    maxSuspensionForce: Math.max(25000, VEHICLE_DEFINITIONS.rickshaw.mass * 28),
    frictionSlip: 9.5,
    sideFrictionStiffness: 1.7,
    driftRearSideStiffness: 0.65,
    driftYawAssist: 1.6,
    linearDamping: 0.10,
    angularDamping: 2.8,
    inertiaScale: [1.5, 1.0, 1.6],
    speedSteerReduction: 0.62,
  },
  sedan: {
    bodyColliderHalfH: VEHICLE_DEFINITIONS.sedan.dimensions[1] * 0.42,
    wheelHardpoints: [
      [-0.80, SEDAN_CONN_Y, -1.38],
      [0.80, SEDAN_CONN_Y, -1.38],
      [-0.80, SEDAN_CONN_Y, 1.38],
      [0.80, SEDAN_CONN_Y, 1.38],
    ],
    steerWheelIndices: [0, 1],
    driveWheelIndices: [2, 3],
    rearWheelIndices: [2, 3],
    suspensionStiffness: 40,
    suspensionCompression: 4.4,
    suspensionRelaxation: 5.0,
    maxSuspensionTravel: VEHICLE_DEFINITIONS.sedan.suspensionRestLength * 0.85,
    maxSuspensionForce: Math.max(25000, VEHICLE_DEFINITIONS.sedan.mass * 28),
    frictionSlip: 11.0,
    sideFrictionStiffness: 2.0,
    driftRearSideStiffness: 0.55,
    driftYawAssist: 2.3,
    linearDamping: 0.08,
    angularDamping: 1.2,
    inertiaScale: [1.15, 1.0, 1.15],
    speedSteerReduction: 0.55,
  },
  police: {
    bodyColliderHalfH: VEHICLE_DEFINITIONS.police.dimensions[1] * 0.42,
    wheelHardpoints: [
      [-0.84, POLICE_CONN_Y, -1.36],
      [0.84, POLICE_CONN_Y, -1.36],
      [-0.84, POLICE_CONN_Y, 1.36],
      [0.84, POLICE_CONN_Y, 1.36],
    ],
    steerWheelIndices: [0, 1],
    driveWheelIndices: [0, 1, 2, 3],
    rearWheelIndices: [2, 3],
    suspensionStiffness: 46,
    suspensionCompression: 4.6,
    suspensionRelaxation: 5.2,
    maxSuspensionTravel: VEHICLE_DEFINITIONS.police.suspensionRestLength * 0.85,
    maxSuspensionForce: Math.max(25000, VEHICLE_DEFINITIONS.police.mass * 28),
    frictionSlip: 12.0,
    sideFrictionStiffness: 2.4,
    driftRearSideStiffness: 0.65,
    driftYawAssist: 2.4,
    linearDamping: 0.07,
    angularDamping: 1.3,
    inertiaScale: [1.2, 1.0, 1.2],
    speedSteerReduction: 0.50,
  },
};

export function getVehicleSpec(archetype: VehicleArchetype): VehicleSpec {
  return {
    definition: VEHICLE_DEFINITIONS[archetype],
    tuning: VEHICLE_TUNING[archetype],
  };
}
