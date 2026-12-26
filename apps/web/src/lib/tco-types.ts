import type { FailureDomain, ProtectionScheme } from "@/lib/durability"

export type PlannerSection = "compare" | "plan" | "explore" | "audit"
export type SectionId =
  | PlannerSection
  | "drive"
  | "server"
  | "cluster"
  | "software"
  | "workload"
  | "opex"
  | "summary"

export type DriveMedium = "HDD" | "NVMe SSD"
export type DriveTierRole = "capacity" | "cache"

export type DriveConfig = {
  id: string
  name: string
  medium: DriveMedium
  interface: string
  capacityTB: number
  activeWatts: number
  idleWatts: number
  afrPercent: number
  costPerTB: number
  readMBps?: number
  writeMBps?: number
  randomIops?: number
}

export type DrivePreset = Omit<DriveConfig, "id"> & {
  presetKey: string
  summary: string
}

export const NVME_CAPACITY_STEPS = [
  0.96, 1.6, 1.92, 3.84, 7.68, 12.8, 15.36, 30.72, 61.44, 122.88, 245.76,
]
export const HDD_CAPACITY_STEPS = [
  4, 8, 12, 16, 18, 20, 22, 24, 26, 28, 30, 32, 36,
]

export const DRIVE_INTERFACES: Record<DriveMedium, string[]> = {
  "NVMe SSD": ["PCIe Gen5", "PCIe Gen4", "NVMe-oF"],
  HDD: ["SATA 6G", "SAS 12G", "SAS 24G (Dual-Actuator)"],
}

export const DEFAULT_DRIVE_PERFORMANCE: Record<
  DriveMedium,
  { readMBps: number; writeMBps: number; randomIops: number }
> = {
  "NVMe SSD": { readMBps: 14000, writeMBps: 7000, randomIops: 1500000 },
  HDD: { readMBps: 260, writeMBps: 240, randomIops: 180 },
}

export type DriveAllocation = {
  driveId: string
  count: number
  role?: DriveTierRole
}

export type NicSpeedGbps = 100 | 200 | 400 | 800
export type SwitchSpeedGbps = 400 | 800
export type SwitchPortCount = 32 | 64
export type CableType = "optics" | "aoc" | "dac"

export const REFERENCE_SWITCH_PORTS = 64
export const REFERENCE_SWITCH_SPEED_GBPS = 800
export const DEFAULT_DRIVE_ID = "nvme-15-36-default"

export type ServerConfig = {
  name: string
  driveAllocations: DriveAllocation[]
  cpuModel: string
  sockets: number
  coresPerSocket: number
  dramGB: number
  rackUnits: number
  basePowerWatts: number
  nicCount: number
  nicSpeedGbps: NicSpeedGbps
  portsPerNic: number
  unitCost: number
}

export type ClusterConfig = {
  serverCount: number
  rackCapacityRU: number
  maxPowerKwPerRack?: number
  networkOverheadWattsPerServer: number
  switchCount: number
  switchPorts?: SwitchPortCount
  switchSpeedGbps?: SwitchSpeedGbps
  cableType?: CableType
  switchCostPerPort: number
  hostOpticCost: number
  switchOpticCost: number
  switchPowerWatts: number
  switchRackUnits: number
}

export type SoftwareConfig = {
  upfrontPerRawTB: number
  upfrontPerServer: number
  monthlyPerCore: number
  monthlyPerRawTB: number
}

export type WorkloadConfig = {
  termYears: number
  protectionScheme: ProtectionScheme
  dataShards: number
  parityShards: number
  rebuildTimeHours: number
  capacityUtilizationPercent: number
  activeDutyCyclePercent: number
  dataReductionRatio: number
  failureDomain?: FailureDomain
}

export type OpexConfig = {
  electricityPerKwh: number
  pue: number
  coloPerKwMonth: number
  internetBandwidthGbps: number
  internetPerGbpsMonth: number
  annualAdminCost: number
  annualHardwareSupportPercent: number
  driveReplacementLabor: number
  discountRatePercent?: number
  residualValuePercent?: number
}

export type TcoModel = {
  drives: DriveConfig[]
  server: ServerConfig
  cluster: ClusterConfig
  software: SoftwareConfig
  workload: WorkloadConfig
  opex: OpexConfig
}

export type SavedScenario = {
  id: string
  name: string
  description: string
  isPreset?: boolean
  updatedAt: string
  model: TcoModel
}

export type CostCategory = {
  name: string
  value: number
  key:
    "hardware" | "energy" | "facilities" | "network" | "software" | "operations"
}

export type AnnualCost = {
  period: string
  yearIndex: number
  hardware: number
  software: number
  operations: number
  residualCredit: number
  residualCreditBar: number
  total: number
  discountedTotal: number
  cumulativeTotal: number
  cumulativeDiscountedTotal: number
}

export type DriveBreakdownItem = {
  drive: DriveConfig
  role: DriveTierRole
  drivesPerServer: number
  totalDrives: number
  rawCapacityTB: number
  unitCost: number
  acquisitionCost: number
}

export type SensitivityItem = {
  key: string
  label: string
  lowDelta: number
  highDelta: number
  lowValueLabel: string
  highValueLabel: string
  spread: number
}

export type TcoResults = {
  driveBreakdown: DriveBreakdownItem[]
  drivesPerServer: number
  totalDrives: number
  capacityDriveCount: number
  cacheDriveCount: number
  nvmeDriveCount: number
  hddDriveCount: number
  nvmeRawCapacityTB: number
  hddRawCapacityTB: number
  cacheRawCapacityTB: number
  nvmeCapex: number
  hddCapex: number
  totalCores: number
  hostPortsPerServer: number
  totalHostPorts: number
  negotiatedNicSpeedGbps: number
  isLinkSpeedMismatch: boolean
  hostBandwidthPerServerGbps: number
  aggregateHostBandwidthGbps: number
  switchPortsPerSwitch: number
  switchSpeedGbps: number
  switchBreakoutFactor: number
  usedSwitchPorts: number
  availableSwitchPorts: number
  minimumSwitchCount: number
  switchPortUtilizationPercent: number
  hostOpticCount: number
  switchOpticCount: number
  rawCapacityPerServerTB: number
  rawCapacityTB: number
  protectedCapacityTB: number
  dataReducedCapacityTB: number
  utilizedCapacityTB: number
  effectiveCapacityTB: number
  protectionFactor: number
  protectionDataShards: number
  protectionParityShards: number
  ruRackCount: number
  powerRackCount: number
  rackLimitingFactor: "ru" | "power" | "balanced"
  rackCount: number
  totalRackUnits: number
  averageItPowerWatts: number
  peakItPowerWatts: number
  provisionedPowerKw: number
  annualEnergyKwh: number
  rawMediaCostPerServer: number
  averageDrivePowerPerServerWatts: number
  peakDrivePowerPerServerWatts: number
  weightedAfrPercent: number
  aggregateMediaReadGBps: number
  aggregateMediaWriteGBps: number
  effectiveClusterBandwidthGBps: number
  aggregateRandomIops: number
  iopsPerEffectiveTB: number
  wattsPerEffectiveTB: number
  costPerGBpsRead: number
  driveCapex: number
  serverCapex: number
  switchHardwareCost: number
  hostOpticsTotal: number
  switchOpticsTotal: number
  networkCapex: number
  hardwareCapex: number
  residualValueCredit: number
  netHardwareCapex: number
  upfrontSoftware: number
  recurringSoftware: number
  softwareTotal: number
  electricityTotal: number
  monthlyColoCost: number
  coloSpaceTotal: number
  networkOpexTotal: number
  replacementTotal: number
  supportTotal: number
  adminTotal: number
  operationsTotal: number
  tco: number
  netTco: number
  npvTco: number
  tcoPerRawTB: number
  tcoPerEffectiveTB: number
  tcoPerEffectiveTBMonth: number
  npvPerEffectiveTBMonth: number
  hardwareCapexPerEffectiveTBMonth: number
  operationsPerEffectiveTBMonth: number
  softwarePerEffectiveTBMonth: number
  capexPercent: number
  annualizedTco: number
  categories: CostCategory[]
  annualCosts: AnnualCost[]
}

export const SECTION_META: Record<
  SectionId,
  { label: string; eyebrow: string; description: string }
> = {
  compare: {
    label: "Compare",
    eyebrow: "Planner",
    description: "Compare designs against shared demand.",
  },
  plan: {
    label: "Plan inputs",
    eyebrow: "Planner",
    description: "Set the workload, constraints and lifecycle costs.",
  },
  explore: {
    label: "Break-even",
    eyebrow: "Planner",
    description: "Find when the preferred design changes.",
  },
  audit: {
    label: "Decision report",
    eyebrow: "Planner",
    description: "Review, audit and share the decision.",
  },
  drive: {
    label: "Drive config",
    eyebrow: "01 / Media library",
    description:
      "Define NVMe SSD and HDD profiles, capacities, power, reliability, performance, and acquisition cost.",
  },
  server: {
    label: "Server config",
    eyebrow: "02 / Node design",
    description:
      "Compose a storage node from capacity and cache/metadata media tiers, compute and memory, plus physical NIC topology.",
  },
  cluster: {
    label: "Cluster config",
    eyebrow: "03 / Scale out",
    description:
      "Set node count or size to a target TBe, configure rack RU and power ceilings, and model switch fabric economics.",
  },
  software: {
    label: "Software & license",
    eyebrow: "04 / Platform economics",
    description:
      "Model upfront and recurring licenses against raw capacity, servers, and physical cores.",
  },
  workload: {
    label: "Workload & data reduction",
    eyebrow: "05 / Effective capacity",
    description:
      "Translate raw media into protected, usable, workload-adjusted capacity with fleet and failure-domain durability.",
  },
  opex: {
    label: "OpEx config",
    eyebrow: "06 / Run the fleet",
    description:
      "Model peak-power colocation, PUE-adjusted energy, Internet bandwidth, fleet operations, and NPV discount rates.",
  },
  summary: {
    label: "TCO summary",
    eyebrow: "07 / Decision view",
    description:
      "See full-term TCO, NPV cash flows, performance envelope, sensitivity drivers, and normalized scenario comparisons.",
  },
}

export const HDD_SECTION_LABELS: Record<SectionId, string> = {
  compare: "Compare HDD systems",
  plan: "Shelves & hosts",
  explore: "Break-even explorer",
  audit: "Decision report",
  drive: "Drive config",
  server: "Host & shelf config",
  cluster: "Cluster config",
  software: "Software & license",
  workload: "Workload & reduction",
  opex: "OpEx config",
  summary: "Design TCO",
}
