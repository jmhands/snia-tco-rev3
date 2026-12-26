import type {
  DriveConfig,
  DrivePreset,
  SavedScenario,
  TcoModel,
} from "./tco-types"
import type { WriteBuffer } from "./write-buffer"

// Drive ceilings and planning estimates are documented in docs/MODEL.md.
// Random IOPS uses a mixed workload for capacity and writes for the buffer.
const qlc: DriveConfig = {
  id: "p5336-61",
  name: "61.44 TB QLC · D5-P5336",
  medium: "NVMe SSD",
  interface: "PCIe Gen4",
  capacityTB: 61.44,
  activeWatts: 23,
  idleWatts: 5,
  afrPercent: 0.5,
  costPerTB: 160,
  readMBps: 7000,
  writeMBps: 3000,
  randomIops: 98500,
}
const slc: DriveConfig = {
  id: "p5810-16",
  name: "1.6 TB SLC · D7-P5810",
  medium: "NVMe SSD",
  interface: "PCIe Gen4",
  capacityTB: 1.6,
  activeWatts: 15,
  idleWatts: 5.5,
  afrPercent: 0.5,
  costPerTB: 1000,
  readMBps: 7000,
  writeMBps: 3000,
  randomIops: 475000,
}
const tlc: DriveConfig = {
  id: "9550-max-128",
  name: "12.8 TB TLC · 9550 MAX",
  medium: "NVMe SSD",
  interface: "PCIe Gen5",
  capacityTB: 12.8,
  activeWatts: 25,
  idleWatts: 5,
  afrPercent: 0.44,
  costPerTB: 400,
  readMBps: 14000,
  writeMBps: 10000,
  randomIops: 1300000,
}
function profile({ id, ...drive }: DriveConfig, summary: string): DrivePreset {
  return { ...drive, presetKey: id, summary }
}
export const systemMedia = [
  profile(qlc, "Read-intensive QLC · 4 KiB mixed IOPS"),
  profile(slc, "Persistent write buffer · random write IOPS"),
  profile(tlc, "High-endurance AI cache · 4 KiB mixed IOPS"),
]

export type SsdPreset = SavedScenario & {
  dwpd: number
  buffer?: WriteBuffer
  source: string
}

export function ssdPresets(base: TcoModel): SsdPreset[] {
  const ebox = structuredClone(base)
  ebox.drives = [{ ...qlc }, { ...slc }]
  ebox.server = {
    ...ebox.server,
    name: "1U · 9 QLC + 3 SLC · 2 × 400G",
    cpuModel: "AMD EPYC 9555P",
    coresPerSocket: 64,
    dramGB: 384,
    rackUnits: 1,
    nicCount: 2,
    portsPerNic: 1,
    nicSpeedGbps: 400,
    unitCost: 25000,
    basePowerWatts: 550,
    driveAllocations: [
      { driveId: qlc.id, count: 9, role: "capacity" },
      { driveId: slc.id, count: 3, role: "cache" },
    ],
  }
  ebox.cluster = { ...ebox.cluster, serverCount: 23, hostOpticCost: 800 }
  ebox.workload = {
    ...ebox.workload,
    protectionScheme: "dynamic",
    failureDomain: "server",
    dataShards: 40,
    parityShards: 4,
    dataReductionRatio: 1,
    activeDutyCyclePercent: 40,
  }

  const ai = structuredClone(base)
  ai.drives = [{ ...tlc }]
  ai.server = {
    ...ai.server,
    name: "2U · 16 TLC · 4 × 400G",
    cpuModel: "Dual-socket x86",
    sockets: 2,
    coresPerSocket: 48,
    dramGB: 1024,
    rackUnits: 2,
    basePowerWatts: 950,
    unitCost: 45000,
    nicCount: 4,
    portsPerNic: 1,
    nicSpeedGbps: 400,
    driveAllocations: [{ driveId: tlc.id, count: 16, role: "capacity" }],
  }
  ai.cluster = {
    ...ai.cluster,
    serverCount: 68,
    switchCount: 4,
    hostOpticCost: 800,
    networkOverheadWattsPerServer: 180,
  }
  ai.workload = {
    ...ai.workload,
    protectionScheme: "erasure",
    failureDomain: "server",
    dataShards: 8,
    parityShards: 2,
    dataReductionRatio: 1,
    activeDutyCyclePercent: 60,
  }

  return [
    {
      id: "preset-ebox-12",
      name: "VAST-like EBox · QLC + SLC",
      description:
        "23 × 1U · 9 × 61.44 TB QLC + 3 × 1.6 TB SLC per node · dynamic EC · 2 × 400G. Estimated pricing.",
      model: ebox,
      isPreset: true,
      updatedAt: "2026-12-25T00:00:00.000Z",
      dwpd: 0.58,
      buffer: { copies: 2, ec: true, dwpd: 50, destagePercent: 100 },
      source:
        "VAST Gen 2 1U12 · Solidigm P5336 (16 KiB aligned) + P5810 · estimated prices and EC policy",
    },
    {
      id: "preset-ai-tlc",
      name: "Performance TLC · AI cache",
      description:
        "68 × 2U · 16 × 12.8 TB TLC per node · 4 × 400G · 8+2 EC. Usable hot data for AI training and checkpoints. Estimated pricing.",
      model: ai,
      isPreset: true,
      updatedAt: "2026-12-25T00:00:00.000Z",
      dwpd: 3,
      source:
        "Micron 9550 MAX 12.8 TB · mixed IOPS and 4 KiB endurance · illustrative node and prices",
    },
  ]
}
