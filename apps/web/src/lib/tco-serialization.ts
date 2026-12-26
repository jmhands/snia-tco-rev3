import type { FailureDomain, ProtectionScheme } from "@/lib/durability"
import { DEFAULT_MODEL } from "@/lib/tco-presets"
import {
  DEFAULT_DRIVE_PERFORMANCE,
  REFERENCE_SWITCH_PORTS,
  REFERENCE_SWITCH_SPEED_GBPS,
  type CableType,
  type ClusterConfig,
  type DriveAllocation,
  type DriveConfig,
  type DriveMedium,
  type DriveTierRole,
  type NicSpeedGbps,
  type OpexConfig,
  type ServerConfig,
  type SoftwareConfig,
  type SwitchPortCount,
  type SwitchSpeedGbps,
  type TcoModel,
  type WorkloadConfig,
} from "@/lib/tco-types"

const positive = (value: number, fallback = 0) =>
  Number.isFinite(value) ? Math.max(value, fallback) : fallback

const finiteOr = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 1e12
    ? value
    : fallback

export function sanitizeModel(input: unknown): TcoModel {
  const base = structuredClone(DEFAULT_MODEL)
  if (!input || typeof input !== "object") {
    return base
  }

  const raw = input as Partial<Record<keyof TcoModel, unknown>>

  const drives: DriveConfig[] = Array.isArray(raw.drives)
    ? raw.drives.flatMap((item, index) => {
        if (!item || typeof item !== "object") return []
        const candidate = item as Partial<DriveConfig>
        const medium: DriveMedium =
          candidate.medium === "HDD" ? "HDD" : "NVMe SSD"
        const defaultCapacity = medium === "HDD" ? 24 : 15.36
        const perfDefaults = DEFAULT_DRIVE_PERFORMANCE[medium]
        return [
          {
            id:
              typeof candidate.id === "string" && candidate.id.trim()
                ? candidate.id
                : `drive-${index + 1}`,
            name:
              typeof candidate.name === "string" && candidate.name.trim()
                ? candidate.name
                : `${defaultCapacity} TB ${medium}`,
            medium,
            interface:
              typeof candidate.interface === "string" &&
              candidate.interface.trim()
                ? candidate.interface
                : medium === "HDD"
                  ? "SATA 6G"
                  : "PCIe Gen5",
            capacityTB: positive(
              finiteOr(candidate.capacityTB, defaultCapacity),
              0.1
            ),
            activeWatts: positive(finiteOr(candidate.activeWatts, 15), 0),
            idleWatts: positive(finiteOr(candidate.idleWatts, 3), 0),
            afrPercent: positive(finiteOr(candidate.afrPercent, 0.44), 0),
            costPerTB: positive(finiteOr(candidate.costPerTB, 350), 0),
            readMBps: positive(
              finiteOr(candidate.readMBps, perfDefaults.readMBps),
              1
            ),
            writeMBps: positive(
              finiteOr(candidate.writeMBps, perfDefaults.writeMBps),
              1
            ),
            randomIops: positive(
              finiteOr(candidate.randomIops, perfDefaults.randomIops),
              1
            ),
          },
        ]
      })
    : base.drives

  const rawServer =
    raw.server && typeof raw.server === "object"
      ? (raw.server as Partial<ServerConfig>)
      : {}
  const driveAllocations: DriveAllocation[] = Array.isArray(
    rawServer.driveAllocations
  )
    ? rawServer.driveAllocations.flatMap((item) => {
        if (!item || typeof item !== "object") return []
        const candidate = item as Partial<DriveAllocation>
        if (typeof candidate.driveId !== "string") return []
        const role: DriveTierRole =
          candidate.role === "cache" ? "cache" : "capacity"
        return [
          {
            driveId: candidate.driveId,
            count: Math.max(
              1,
              Math.round(positive(finiteOr(candidate.count, 1), 1))
            ),
            role,
          },
        ]
      })
    : base.server.driveAllocations

  // Older snapshots can reference the same profile from several rows.
  // Give each allocation an independent editor key without changing its tier.
  const assigned = new Set<string>()
  for (const allocation of driveAllocations) {
    if (assigned.has(allocation.driveId)) {
      const profile = drives.find((d) => d.id === allocation.driveId)
      if (!profile) continue
      allocation.driveId = crypto.randomUUID()
      drives.push({ ...profile, id: allocation.driveId })
    }
    assigned.add(allocation.driveId)
  }

  const nicSpeedCandidate = finiteOr(
    rawServer.nicSpeedGbps,
    base.server.nicSpeedGbps
  )
  const nicSpeedGbps: NicSpeedGbps = [100, 200, 400, 800].includes(
    nicSpeedCandidate
  )
    ? (nicSpeedCandidate as NicSpeedGbps)
    : base.server.nicSpeedGbps

  const rawCluster =
    raw.cluster && typeof raw.cluster === "object"
      ? (raw.cluster as Partial<ClusterConfig>)
      : {}
  const switchPortsCandidate = finiteOr(
    rawCluster.switchPorts,
    REFERENCE_SWITCH_PORTS
  )
  const switchPorts: SwitchPortCount = switchPortsCandidate === 32 ? 32 : 64
  const switchSpeedCandidate = finiteOr(
    rawCluster.switchSpeedGbps,
    REFERENCE_SWITCH_SPEED_GBPS
  )
  const switchSpeedGbps: SwitchSpeedGbps =
    switchSpeedCandidate === 400 ? 400 : 800
  const cableType: CableType =
    rawCluster.cableType === "dac" || rawCluster.cableType === "aoc"
      ? rawCluster.cableType
      : "optics"

  const rawSoftware =
    raw.software && typeof raw.software === "object"
      ? (raw.software as Partial<SoftwareConfig>)
      : {}

  const rawWorkload =
    raw.workload && typeof raw.workload === "object"
      ? (raw.workload as Partial<WorkloadConfig>)
      : {}
  const protectionScheme: ProtectionScheme =
    rawWorkload.protectionScheme === "mirror" ||
    rawWorkload.protectionScheme === "raid5" ||
    rawWorkload.protectionScheme === "raid6" ||
    rawWorkload.protectionScheme === "dynamic" ||
    rawWorkload.protectionScheme === "erasure"
      ? rawWorkload.protectionScheme
      : base.workload.protectionScheme
  const failureDomain: FailureDomain =
    protectionScheme === "dynamic" || rawWorkload.failureDomain === "server"
      ? "server"
      : "drive"

  const rawOpex =
    raw.opex && typeof raw.opex === "object"
      ? (raw.opex as Partial<OpexConfig>)
      : {}

  return {
    drives,
    server: {
      name:
        typeof rawServer.name === "string" && rawServer.name.trim()
          ? rawServer.name
          : base.server.name,
      driveAllocations,
      cpuModel:
        typeof rawServer.cpuModel === "string"
          ? rawServer.cpuModel
          : base.server.cpuModel,
      sockets: Math.max(
        1,
        Math.round(
          positive(finiteOr(rawServer.sockets, base.server.sockets), 1)
        )
      ),
      coresPerSocket: Math.max(
        1,
        Math.round(
          positive(
            finiteOr(rawServer.coresPerSocket, base.server.coresPerSocket),
            1
          )
        )
      ),
      dramGB: positive(finiteOr(rawServer.dramGB, base.server.dramGB), 1),
      rackUnits: Math.max(
        1,
        Math.round(
          positive(finiteOr(rawServer.rackUnits, base.server.rackUnits), 1)
        )
      ),
      basePowerWatts: positive(
        finiteOr(rawServer.basePowerWatts, base.server.basePowerWatts),
        0
      ),
      nicCount: Math.max(
        1,
        Math.round(
          positive(finiteOr(rawServer.nicCount, base.server.nicCount), 1)
        )
      ),
      nicSpeedGbps,
      portsPerNic: Math.max(
        1,
        Math.round(
          positive(finiteOr(rawServer.portsPerNic, base.server.portsPerNic), 1)
        )
      ),
      unitCost: positive(finiteOr(rawServer.unitCost, base.server.unitCost), 0),
    },
    cluster: {
      serverCount: Math.max(
        1,
        Math.round(
          positive(
            finiteOr(rawCluster.serverCount, base.cluster.serverCount),
            1
          )
        )
      ),
      rackCapacityRU: Math.max(
        1,
        Math.round(
          positive(
            finiteOr(rawCluster.rackCapacityRU, base.cluster.rackCapacityRU),
            1
          )
        )
      ),
      maxPowerKwPerRack: Math.min(
        100,
        positive(
          finiteOr(
            rawCluster.maxPowerKwPerRack,
            base.cluster.maxPowerKwPerRack ?? 20
          ),
          0
        )
      ),
      networkOverheadWattsPerServer: positive(
        finiteOr(
          rawCluster.networkOverheadWattsPerServer,
          base.cluster.networkOverheadWattsPerServer
        ),
        0
      ),
      switchCount: Math.max(
        1,
        Math.round(
          Math.min(
            4096,
            positive(
              finiteOr(rawCluster.switchCount, base.cluster.switchCount),
              1
            )
          )
        )
      ),
      switchPorts,
      switchSpeedGbps,
      cableType,
      switchCostPerPort: positive(
        finiteOr(rawCluster.switchCostPerPort, base.cluster.switchCostPerPort),
        0
      ),
      hostOpticCost: positive(
        finiteOr(rawCluster.hostOpticCost, base.cluster.hostOpticCost),
        0
      ),
      switchOpticCost: positive(
        finiteOr(rawCluster.switchOpticCost, base.cluster.switchOpticCost),
        0
      ),
      switchPowerWatts: positive(
        finiteOr(rawCluster.switchPowerWatts, base.cluster.switchPowerWatts),
        0
      ),
      switchRackUnits: Math.max(
        1,
        Math.round(
          positive(
            finiteOr(rawCluster.switchRackUnits, base.cluster.switchRackUnits),
            1
          )
        )
      ),
    },
    software: {
      upfrontPerRawTB: positive(
        finiteOr(rawSoftware.upfrontPerRawTB, base.software.upfrontPerRawTB),
        0
      ),
      upfrontPerServer: positive(
        finiteOr(rawSoftware.upfrontPerServer, base.software.upfrontPerServer),
        0
      ),
      monthlyPerCore: positive(
        finiteOr(rawSoftware.monthlyPerCore, base.software.monthlyPerCore),
        0
      ),
      monthlyPerRawTB: positive(
        finiteOr(rawSoftware.monthlyPerRawTB, base.software.monthlyPerRawTB),
        0
      ),
    },
    workload: {
      termYears: Math.max(
        1,
        Math.round(
          Math.min(
            100,
            positive(
              finiteOr(rawWorkload.termYears, base.workload.termYears),
              1
            )
          )
        )
      ),
      protectionScheme,
      dataShards: Math.max(
        1,
        Math.round(
          positive(
            finiteOr(rawWorkload.dataShards, base.workload.dataShards),
            1
          )
        )
      ),
      parityShards: Math.max(
        1,
        Math.round(
          positive(
            finiteOr(rawWorkload.parityShards, base.workload.parityShards),
            1
          )
        )
      ),
      rebuildTimeHours: Math.max(
        1,
        Math.round(
          positive(
            finiteOr(
              rawWorkload.rebuildTimeHours,
              base.workload.rebuildTimeHours
            ),
            1
          )
        )
      ),
      capacityUtilizationPercent: Math.min(
        100,
        positive(
          finiteOr(
            rawWorkload.capacityUtilizationPercent,
            base.workload.capacityUtilizationPercent
          ),
          1
        )
      ),
      activeDutyCyclePercent: Math.min(
        100,
        positive(
          finiteOr(
            rawWorkload.activeDutyCyclePercent,
            base.workload.activeDutyCyclePercent
          ),
          0
        )
      ),
      dataReductionRatio: positive(
        finiteOr(
          rawWorkload.dataReductionRatio,
          base.workload.dataReductionRatio
        ),
        0.1
      ),
      failureDomain,
    },
    opex: {
      electricityPerKwh: positive(
        finiteOr(rawOpex.electricityPerKwh, base.opex.electricityPerKwh),
        0
      ),
      pue: positive(finiteOr(rawOpex.pue, base.opex.pue), 1),
      coloPerKwMonth: positive(
        finiteOr(rawOpex.coloPerKwMonth, base.opex.coloPerKwMonth),
        0
      ),
      internetBandwidthGbps: positive(
        finiteOr(
          rawOpex.internetBandwidthGbps,
          base.opex.internetBandwidthGbps
        ),
        0
      ),
      internetPerGbpsMonth: positive(
        finiteOr(rawOpex.internetPerGbpsMonth, base.opex.internetPerGbpsMonth),
        0
      ),
      annualAdminCost: positive(
        finiteOr(rawOpex.annualAdminCost, base.opex.annualAdminCost),
        0
      ),
      annualHardwareSupportPercent: positive(
        finiteOr(
          rawOpex.annualHardwareSupportPercent,
          base.opex.annualHardwareSupportPercent
        ),
        0
      ),
      driveReplacementLabor: positive(
        finiteOr(
          rawOpex.driveReplacementLabor,
          base.opex.driveReplacementLabor
        ),
        0
      ),
      discountRatePercent: Math.min(
        30,
        positive(finiteOr(rawOpex.discountRatePercent, 0), 0)
      ),
      residualValuePercent: Math.min(
        50,
        positive(finiteOr(rawOpex.residualValuePercent, 0), 0)
      ),
    },
  }
}

export function encodeModelToUrlParam(model: TcoModel): string {
  const json = JSON.stringify(model)
  const bytes = new TextEncoder().encode(json)
  let binary = ""
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

export function decodeModelFromUrlParam(encoded: string): TcoModel | null {
  try {
    const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/")
    const padded = base64.padEnd(
      base64.length + ((4 - (base64.length % 4)) % 4),
      "="
    )
    const binary = atob(padded)
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
    const json = new TextDecoder().decode(bytes)
    return sanitizeModel(JSON.parse(json))
  } catch {
    return null
  }
}

export function escapeCsv(value: string | number): string {
  const raw = String(value)
  const safe =
    typeof value === "string" && /^[=+\-@]/.test(raw) ? `'${raw}` : raw
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}
