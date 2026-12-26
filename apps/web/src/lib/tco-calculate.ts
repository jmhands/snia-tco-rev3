import {
  calculateDurability,
  getProtectionLayout,
  minimumEcNodes,
  dynamicLayout,
} from "@/lib/durability"
import {
  DEFAULT_DRIVE_PERFORMANCE,
  REFERENCE_SWITCH_PORTS,
  REFERENCE_SWITCH_SPEED_GBPS,
  type AnnualCost,
  type CostCategory,
  type DriveBreakdownItem,
  type DriveTierRole,
  type SavedScenario,
  type SensitivityItem,
  type TcoModel,
  type TcoResults,
} from "@/lib/tco-types"

const positive = (value: number, fallback = 0) =>
  Number.isFinite(value) ? Math.max(value, fallback) : fallback

function calculateUsedSwitchPorts(
  totalHostPorts: number,
  switchCount: number,
  breakoutFactor: number
) {
  const baseHostPortsPerSwitch = Math.floor(totalHostPorts / switchCount)
  const switchesWithExtraHostPort = totalHostPorts % switchCount

  return (
    switchesWithExtraHostPort *
      Math.ceil((baseHostPortsPerSwitch + 1) / breakoutFactor) +
    (switchCount - switchesWithExtraHostPort) *
      Math.ceil(baseHostPortsPerSwitch / breakoutFactor)
  )
}

export function calculateTco(model: TcoModel): TcoResults {
  const termYears = positive(model.workload.termYears, 1)
  const termMonths = termYears * 12
  const serverCount = positive(model.cluster.serverCount, 1)
  const switchCount = Math.max(
    1,
    Math.round(positive(model.cluster.switchCount, 1))
  )
  const switchPortsPerSwitch =
    model.cluster.switchPorts === 32 ? 32 : REFERENCE_SWITCH_PORTS
  const switchSpeedGbps =
    model.cluster.switchSpeedGbps === 400 ? 400 : REFERENCE_SWITCH_SPEED_GBPS
  const nicCount = Math.max(1, Math.round(positive(model.server.nicCount, 1)))
  const portsPerNic = Math.max(
    1,
    Math.round(positive(model.server.portsPerNic, 1))
  )
  const nicSpeedGbps = positive(model.server.nicSpeedGbps, 100)
  const isLinkSpeedMismatch = nicSpeedGbps > switchSpeedGbps
  const negotiatedNicSpeedGbps = Math.min(nicSpeedGbps, switchSpeedGbps)
  const hostPortsPerServer = nicCount * portsPerNic
  const totalHostPorts = serverCount * hostPortsPerServer
  const hostBandwidthPerServerGbps = hostPortsPerServer * negotiatedNicSpeedGbps
  const aggregateHostBandwidthGbps = totalHostPorts * negotiatedNicSpeedGbps
  const switchBreakoutFactor = Math.max(
    1,
    Math.floor(switchSpeedGbps / negotiatedNicSpeedGbps)
  )
  const usedSwitchPorts = calculateUsedSwitchPorts(
    totalHostPorts,
    switchCount,
    switchBreakoutFactor
  )
  const availableSwitchPorts = switchCount * switchPortsPerSwitch
  const minimumSwitchCount = Math.max(
    1,
    Math.ceil(totalHostPorts / (switchPortsPerSwitch * switchBreakoutFactor))
  )
  const switchPortUtilizationPercent =
    availableSwitchPorts > 0
      ? (usedSwitchPorts / availableSwitchPorts) * 100
      : 0
  const hostOpticCount = totalHostPorts
  const switchOpticCount = usedSwitchPorts

  const driveBreakdown: DriveBreakdownItem[] =
    model.server.driveAllocations.flatMap((allocation) => {
      const drive = model.drives.find(
        (candidate) => candidate.id === allocation.driveId
      )
      if (!drive) return []

      const role: DriveTierRole =
        allocation.role === "cache" ? "cache" : "capacity"
      const drivesPerServer = Math.round(positive(allocation.count))
      const totalDrives = serverCount * drivesPerServer
      const unitCost = positive(drive.capacityTB) * positive(drive.costPerTB)

      return [
        {
          drive,
          role,
          drivesPerServer,
          totalDrives,
          rawCapacityTB: totalDrives * positive(drive.capacityTB),
          unitCost,
          acquisitionCost: totalDrives * unitCost,
        },
      ]
    })

  const capacityItems = driveBreakdown.filter(
    (item) => item.role === "capacity"
  )
  const cacheItems = driveBreakdown.filter((item) => item.role === "cache")

  const drivesPerServer = driveBreakdown.reduce(
    (total, item) => total + item.drivesPerServer,
    0
  )
  const totalDrives = driveBreakdown.reduce(
    (total, item) => total + item.totalDrives,
    0
  )
  const capacityDriveCount = capacityItems.reduce(
    (total, item) => total + item.totalDrives,
    0
  )
  const cacheDriveCount = cacheItems.reduce(
    (total, item) => total + item.totalDrives,
    0
  )
  const cacheRawCapacityTB = cacheItems.reduce(
    (total, item) => total + item.rawCapacityTB,
    0
  )

  const nvmeItems = driveBreakdown.filter(
    (item) => item.drive.medium === "NVMe SSD"
  )
  const hddItems = driveBreakdown.filter((item) => item.drive.medium === "HDD")
  const nvmeDriveCount = nvmeItems.reduce(
    (total, item) => total + item.totalDrives,
    0
  )
  const hddDriveCount = hddItems.reduce(
    (total, item) => total + item.totalDrives,
    0
  )
  const nvmeRawCapacityTB = nvmeItems.reduce(
    (total, item) => total + item.rawCapacityTB,
    0
  )
  const hddRawCapacityTB = hddItems.reduce(
    (total, item) => total + item.rawCapacityTB,
    0
  )
  const nvmeCapex = nvmeItems.reduce(
    (total, item) => total + item.acquisitionCost,
    0
  )
  const hddCapex = hddItems.reduce(
    (total, item) => total + item.acquisitionCost,
    0
  )

  const totalCores =
    serverCount *
    positive(model.server.sockets, 1) *
    positive(model.server.coresPerSocket)

  // Raw capacity for storage pool uses capacity-tier drives; cache/metadata drives are tracked separately.
  const rawCapacityTB = capacityItems.reduce(
    (total, item) => total + item.rawCapacityTB,
    0
  )
  const rawCapacityPerServerTB = rawCapacityTB / serverCount
  const rawMediaCostPerServer = driveBreakdown.reduce(
    (total, item) => total + item.drivesPerServer * item.unitCost,
    0
  )

  // AFR for protection durability uses capacity-tier drives (or falls back to all drives if only cache drives exist).
  const afrBasisItems = capacityItems.length ? capacityItems : driveBreakdown
  const afrBasisDrivesPerServer = afrBasisItems.reduce(
    (total, item) => total + item.drivesPerServer,
    0
  )
  const weightedAfrPercent = afrBasisDrivesPerServer
    ? afrBasisItems.reduce(
        (total, item) =>
          total + item.drivesPerServer * positive(item.drive.afrPercent),
        0
      ) / afrBasisDrivesPerServer
    : 0

  const utilization = positive(model.workload.capacityUtilizationPercent) / 100
  const protectionLayout = getProtectionLayout(
    model.workload.protectionScheme,
    model.workload.dataShards,
    model.workload.parityShards,
    model.cluster.serverCount
  )
  const protection = protectionLayout.protectionFactor
  const dataReduction = positive(model.workload.dataReductionRatio, 0.01)
  const protectedCapacityTB = rawCapacityTB / protection
  const dataReducedCapacityTB = protectedCapacityTB * dataReduction
  const utilizedCapacityTB = dataReducedCapacityTB * utilization
  const effectiveCapacityTB = utilizedCapacityTB

  const dutyCycle = Math.min(
    positive(model.workload.activeDutyCyclePercent) / 100,
    1
  )
  const averageDrivePowerPerServerWatts = driveBreakdown.reduce(
    (total, item) =>
      total +
      item.drivesPerServer *
        (positive(item.drive.activeWatts) * dutyCycle +
          positive(item.drive.idleWatts) * (1 - dutyCycle)),
    0
  )
  const peakDrivePowerPerServerWatts = driveBreakdown.reduce(
    (total, item) =>
      total + item.drivesPerServer * positive(item.drive.activeWatts),
    0
  )
  const averageItPowerWatts =
    serverCount *
      (averageDrivePowerPerServerWatts +
        positive(model.server.basePowerWatts) +
        positive(model.cluster.networkOverheadWattsPerServer)) +
    switchCount * positive(model.cluster.switchPowerWatts)
  const peakItPowerWatts =
    serverCount *
      (peakDrivePowerPerServerWatts +
        positive(model.server.basePowerWatts) +
        positive(model.cluster.networkOverheadWattsPerServer)) +
    switchCount * positive(model.cluster.switchPowerWatts)
  const provisionedPowerKw = peakItPowerWatts / 1000
  const annualEnergyKwh =
    (averageItPowerWatts / 1000) * 8760 * positive(model.opex.pue, 1)

  const totalRackUnits =
    serverCount * positive(model.server.rackUnits) +
    switchCount * positive(model.cluster.switchRackUnits)
  const ruRackCount = Math.max(
    1,
    Math.ceil(totalRackUnits / positive(model.cluster.rackCapacityRU, 1))
  )
  const maxPowerKwPerRack = positive(model.cluster.maxPowerKwPerRack ?? 0, 0)
  const powerRackCount =
    maxPowerKwPerRack > 0
      ? Math.max(1, Math.ceil(provisionedPowerKw / maxPowerKwPerRack))
      : 1
  const rackCount = Math.max(ruRackCount, powerRackCount)
  const rackLimitingFactor: "ru" | "power" | "balanced" =
    maxPowerKwPerRack > 0 && powerRackCount > ruRackCount
      ? "power"
      : ruRackCount > powerRackCount
        ? "ru"
        : "balanced"

  // Performance & efficiency envelope
  // Back-end ceilings exclude cache hits.
  const aggregateMediaReadMBps = capacityItems.reduce((total, item) => {
    const read =
      item.drive.readMBps ??
      DEFAULT_DRIVE_PERFORMANCE[item.drive.medium].readMBps
    return total + item.totalDrives * positive(read)
  }, 0)
  const aggregateMediaWriteMBps = capacityItems.reduce((total, item) => {
    const write =
      item.drive.writeMBps ??
      DEFAULT_DRIVE_PERFORMANCE[item.drive.medium].writeMBps
    return total + item.totalDrives * positive(write)
  }, 0)
  const aggregateRandomIops = capacityItems.reduce((total, item) => {
    const iops =
      item.drive.randomIops ??
      DEFAULT_DRIVE_PERFORMANCE[item.drive.medium].randomIops
    return total + item.totalDrives * positive(iops)
  }, 0)
  const aggregateMediaReadGBps = aggregateMediaReadMBps / 1000
  const aggregateMediaWriteGBps = aggregateMediaWriteMBps / 1000
  const fabricBandwidthGBps = aggregateHostBandwidthGbps / 8
  const effectiveClusterBandwidthGBps = Math.min(
    aggregateMediaReadGBps,
    fabricBandwidthGBps
  )
  const iopsPerEffectiveTB = effectiveCapacityTB
    ? aggregateRandomIops / effectiveCapacityTB
    : 0
  const wattsPerEffectiveTB = effectiveCapacityTB
    ? averageItPowerWatts / effectiveCapacityTB
    : 0

  const driveCapex = driveBreakdown.reduce(
    (total, item) => total + item.acquisitionCost,
    0
  )
  const serverCapex = serverCount * positive(model.server.unitCost)
  const switchHardwareCost =
    switchCount *
    switchPortsPerSwitch *
    positive(model.cluster.switchCostPerPort)
  const hostOpticsTotal = hostOpticCount * positive(model.cluster.hostOpticCost)
  const switchOpticsTotal =
    switchOpticCount * positive(model.cluster.switchOpticCost)
  const networkCapex = switchHardwareCost + hostOpticsTotal + switchOpticsTotal
  const hardwareCapex = driveCapex + serverCapex + networkCapex

  const residualValuePercent = Math.min(
    50,
    positive(model.opex.residualValuePercent ?? 0, 0)
  )
  const residualValueCredit = hardwareCapex * (residualValuePercent / 100)
  const netHardwareCapex = Math.max(0, hardwareCapex - residualValueCredit)

  const totalInstalledRawTB = rawCapacityTB + cacheRawCapacityTB
  const upfrontSoftware =
    totalInstalledRawTB * positive(model.software.upfrontPerRawTB) +
    serverCount * positive(model.software.upfrontPerServer)
  const recurringSoftware =
    (totalCores * positive(model.software.monthlyPerCore) +
      totalInstalledRawTB * positive(model.software.monthlyPerRawTB)) *
    termMonths
  const softwareTotal = upfrontSoftware + recurringSoftware

  const electricityTotal =
    annualEnergyKwh * positive(model.opex.electricityPerKwh) * termYears
  const monthlyColoCost =
    provisionedPowerKw * positive(model.opex.coloPerKwMonth)
  const coloSpaceTotal = monthlyColoCost * termMonths
  const networkOpexTotal =
    positive(model.opex.internetBandwidthGbps) *
    rackCount *
    positive(model.opex.internetPerGbpsMonth) *
    termMonths
  const replacementTotal = driveBreakdown.reduce(
    (total, item) =>
      total +
      item.totalDrives *
        (positive(item.drive.afrPercent) / 100) *
        termYears *
        (item.unitCost + positive(model.opex.driveReplacementLabor)),
    0
  )
  const supportTotal =
    hardwareCapex *
    (positive(model.opex.annualHardwareSupportPercent) / 100) *
    termYears
  const adminTotal = positive(model.opex.annualAdminCost) * termYears
  const operationsTotal =
    electricityTotal +
    coloSpaceTotal +
    networkOpexTotal +
    replacementTotal +
    supportTotal +
    adminTotal
  const tco = hardwareCapex + softwareTotal + operationsTotal
  const netTco = netHardwareCapex + softwareTotal + operationsTotal
  const effectiveCapacityTermMonths = effectiveCapacityTB * termMonths
  const costPerGBpsRead = effectiveClusterBandwidthGBps
    ? tco / effectiveClusterBandwidthGBps
    : 0

  const discountRate =
    Math.min(30, positive(model.opex.discountRatePercent ?? 0, 0)) / 100
  const annualSoftware = recurringSoftware / termYears
  const annualOperations = operationsTotal / termYears
  const totalYears = Math.ceil(termYears)

  let cumulativeTotal = hardwareCapex + upfrontSoftware
  let cumulativeDiscountedTotal = hardwareCapex + upfrontSoftware

  const annualCosts: AnnualCost[] = [
    {
      period: "Acquire",
      yearIndex: 0,
      hardware: hardwareCapex,
      software: upfrontSoftware,
      operations: 0,
      residualCredit: 0,
      residualCreditBar: 0,
      total: hardwareCapex + upfrontSoftware,
      discountedTotal: hardwareCapex + upfrontSoftware,
      cumulativeTotal,
      cumulativeDiscountedTotal,
    },
    ...Array.from({ length: totalYears }, (_, index) => {
      const yearNumber = index + 1
      const isFinalYear = yearNumber === totalYears
      const residualCredit = isFinalYear ? residualValueCredit : 0
      const periodTotal = annualSoftware + annualOperations - residualCredit
      const discountFactor = Math.pow(1 + discountRate, yearNumber)
      const discountedTotal = periodTotal / discountFactor
      cumulativeTotal += periodTotal
      cumulativeDiscountedTotal += discountedTotal

      return {
        period: `Year ${yearNumber}`,
        yearIndex: yearNumber,
        hardware: 0,
        software: annualSoftware,
        operations: annualOperations,
        residualCredit,
        residualCreditBar: -residualCredit,
        total: periodTotal,
        discountedTotal,
        cumulativeTotal,
        cumulativeDiscountedTotal,
      }
    }),
  ]

  const npvTco = cumulativeDiscountedTotal

  const categories: CostCategory[] = [
    { name: "Hardware", value: hardwareCapex, key: "hardware" },
    { name: "Energy", value: electricityTotal, key: "energy" },
    { name: "Colocation", value: coloSpaceTotal, key: "facilities" },
    { name: "Internet bandwidth", value: networkOpexTotal, key: "network" },
    { name: "Software", value: softwareTotal, key: "software" },
    {
      name: "Support & operations",
      value: replacementTotal + supportTotal + adminTotal,
      key: "operations",
    },
  ]

  return {
    driveBreakdown,
    drivesPerServer,
    totalDrives,
    capacityDriveCount,
    cacheDriveCount,
    nvmeDriveCount,
    hddDriveCount,
    nvmeRawCapacityTB,
    hddRawCapacityTB,
    cacheRawCapacityTB,
    nvmeCapex,
    hddCapex,
    totalCores,
    hostPortsPerServer,
    totalHostPorts,
    negotiatedNicSpeedGbps,
    isLinkSpeedMismatch,
    hostBandwidthPerServerGbps,
    aggregateHostBandwidthGbps,
    switchPortsPerSwitch,
    switchSpeedGbps,
    switchBreakoutFactor,
    usedSwitchPorts,
    availableSwitchPorts,
    minimumSwitchCount,
    switchPortUtilizationPercent,
    hostOpticCount,
    switchOpticCount,
    rawCapacityPerServerTB,
    rawCapacityTB,
    protectedCapacityTB,
    dataReducedCapacityTB,
    utilizedCapacityTB,
    effectiveCapacityTB,
    protectionFactor: protectionLayout.protectionFactor,
    protectionDataShards: protectionLayout.dataShards,
    protectionParityShards: protectionLayout.parityShards,
    ruRackCount,
    powerRackCount,
    rackLimitingFactor,
    rackCount,
    totalRackUnits,
    averageItPowerWatts,
    peakItPowerWatts,
    provisionedPowerKw,
    annualEnergyKwh,
    rawMediaCostPerServer,
    averageDrivePowerPerServerWatts,
    peakDrivePowerPerServerWatts,
    weightedAfrPercent,
    aggregateMediaReadGBps,
    aggregateMediaWriteGBps,
    effectiveClusterBandwidthGBps,
    aggregateRandomIops,
    iopsPerEffectiveTB,
    wattsPerEffectiveTB,
    costPerGBpsRead,
    driveCapex,
    serverCapex,
    switchHardwareCost,
    hostOpticsTotal,
    switchOpticsTotal,
    networkCapex,
    hardwareCapex,
    residualValueCredit,
    netHardwareCapex,
    upfrontSoftware,
    recurringSoftware,
    softwareTotal,
    electricityTotal,
    monthlyColoCost,
    coloSpaceTotal,
    networkOpexTotal,
    replacementTotal,
    supportTotal,
    adminTotal,
    operationsTotal,
    tco,
    netTco,
    npvTco,
    tcoPerRawTB: rawCapacityTB ? tco / rawCapacityTB : 0,
    tcoPerEffectiveTB: effectiveCapacityTB ? tco / effectiveCapacityTB : 0,
    tcoPerEffectiveTBMonth:
      effectiveCapacityTB && termMonths
        ? tco / effectiveCapacityTB / termMonths
        : 0,
    npvPerEffectiveTBMonth: effectiveCapacityTermMonths
      ? npvTco / effectiveCapacityTermMonths
      : 0,
    hardwareCapexPerEffectiveTBMonth: effectiveCapacityTermMonths
      ? hardwareCapex / effectiveCapacityTermMonths
      : 0,
    operationsPerEffectiveTBMonth: effectiveCapacityTermMonths
      ? operationsTotal / effectiveCapacityTermMonths
      : 0,
    softwarePerEffectiveTBMonth: effectiveCapacityTermMonths
      ? softwareTotal / effectiveCapacityTermMonths
      : 0,
    capexPercent: tco ? ((hardwareCapex + upfrontSoftware) / tco) * 100 : 0,
    annualizedTco: tco / termYears,
    categories,
    annualCosts,
  }
}

export function solveServerCountForTargetTBe(
  model: TcoModel,
  targetEffectiveTB: number
): { serverCount: number; minimumSwitchCount: number; feasible: boolean } {
  const currentResults = calculateTco(model)
  const effectivePerServer =
    currentResults.effectiveCapacityTB / Math.max(1, model.cluster.serverCount)

  if (
    effectivePerServer <= 0 ||
    !Number.isFinite(targetEffectiveTB) ||
    targetEffectiveTB <= 0
  ) {
    return {
      serverCount: model.cluster.serverCount,
      feasible: false,
      minimumSwitchCount: currentResults.minimumSwitchCount,
    }
  }

  const width =
    currentResults.protectionDataShards + currentResults.protectionParityShards
  const placement =
    model.workload.failureDomain === "server"
      ? width
      : Math.ceil(
          (width * model.cluster.serverCount) /
            currentResults.capacityDriveCount
        )
  const dynamic = model.workload.protectionScheme === "dynamic"
  const requiredServers = dynamic
    ? minimumEcNodes(
        (n) =>
          (n * effectivePerServer * currentResults.protectionFactor) /
            dynamicLayout(n).protectionFactor >=
          targetEffectiveTB - 1e-8
      )
    : Math.max(
        placement,
        Math.ceil(targetEffectiveTB / effectivePerServer - 1e-10)
      )
  const nextModel: TcoModel = {
    ...model,
    cluster: { ...model.cluster, serverCount: requiredServers },
  }
  const nextResults = calculateTco(nextModel)

  return {
    serverCount: requiredServers,
    minimumSwitchCount: nextResults.minimumSwitchCount,
    feasible:
      requiredServers <= 512 &&
      (!dynamic ||
        currentResults.capacityDriveCount >= 2 * model.cluster.serverCount),
  }
}

export function normalizeModelToTargetTBe(
  model: TcoModel,
  targetEffectiveTB: number
): TcoModel {
  const solved = solveServerCountForTargetTBe(model, targetEffectiveTB)
  if (!solved.feasible) return structuredClone(model)
  return {
    ...structuredClone(model),
    cluster: {
      ...structuredClone(model.cluster),
      serverCount: solved.serverCount,
      switchCount: Math.max(
        solved.minimumSwitchCount,
        model.cluster.switchCount >= 2 ? 2 : 1
      ),
    },
  }
}

export function calculateSensitivity(model: TcoModel): SensitivityItem[] {
  const baseResults = calculateTco(model)
  const baseUnitCost = baseResults.tcoPerEffectiveTBMonth
  if (baseUnitCost <= 0) return []

  const drivers: Array<{
    key: string
    label: string
    lowValueLabel: string
    highValueLabel: string
    apply: (factor: number) => TcoModel
  }> = [
    {
      key: "media-cost",
      label: "Drive media $/TB",
      lowValueLabel: "-20% media price",
      highValueLabel: "+20% media price",
      apply: (factor) => ({
        ...model,
        drives: model.drives.map((drive) => ({
          ...drive,
          costPerTB: drive.costPerTB * factor,
        })),
      }),
    },
    {
      key: "data-reduction",
      label: "Data reduction ratio",
      lowValueLabel: "+20% reduction",
      highValueLabel: "-20% reduction",
      apply: (factor) => ({
        ...model,
        workload: {
          ...model.workload,
          dataReductionRatio: Math.max(
            0.5,
            model.workload.dataReductionRatio * factor
          ),
        },
      }),
    },
    {
      key: "utilization",
      label: "Capacity utilization",
      lowValueLabel: "+20% utilization (capped at 100%)",
      highValueLabel: "-20% utilization",
      apply: (factor) => ({
        ...model,
        workload: {
          ...model.workload,
          capacityUtilizationPercent: Math.min(
            100,
            Math.max(10, model.workload.capacityUtilizationPercent * factor)
          ),
        },
      }),
    },
    {
      key: "server-chassis",
      label: "Server chassis cost",
      lowValueLabel: "-20% chassis cost",
      highValueLabel: "+20% chassis cost",
      apply: (factor) => ({
        ...model,
        server: {
          ...model.server,
          unitCost: model.server.unitCost * factor,
        },
      }),
    },
    {
      key: "software",
      label: "Software licensing",
      lowValueLabel: "-20% license rates",
      highValueLabel: "+20% license rates",
      apply: (factor) => ({
        ...model,
        software: {
          upfrontPerRawTB: model.software.upfrontPerRawTB * factor,
          upfrontPerServer: model.software.upfrontPerServer * factor,
          monthlyPerCore: model.software.monthlyPerCore * factor,
          monthlyPerRawTB: model.software.monthlyPerRawTB * factor,
        },
      }),
    },
    {
      key: "colocation",
      label: "Colocation $/kW/mo",
      lowValueLabel: "-20% colo rate",
      highValueLabel: "+20% colo rate",
      apply: (factor) => ({
        ...model,
        opex: {
          ...model.opex,
          coloPerKwMonth: model.opex.coloPerKwMonth * factor,
        },
      }),
    },
    {
      key: "internet",
      label: "Internet bandwidth rate",
      lowValueLabel: "-20% Internet rate",
      highValueLabel: "+20% Internet rate",
      apply: (factor) => ({
        ...model,
        opex: {
          ...model.opex,
          internetPerGbpsMonth: model.opex.internetPerGbpsMonth * factor,
        },
      }),
    },
    {
      key: "electricity",
      label: "Electricity $/kWh",
      lowValueLabel: "-20% power rate",
      highValueLabel: "+20% power rate",
      apply: (factor) => ({
        ...model,
        opex: {
          ...model.opex,
          electricityPerKwh: model.opex.electricityPerKwh * factor,
        },
      }),
    },
  ]

  return drivers
    .map((driver) => {
      const minus20 = calculateTco(driver.apply(0.8)).tcoPerEffectiveTBMonth
      const plus20 = calculateTco(driver.apply(1.2)).tcoPerEffectiveTBMonth
      const deltaA = minus20 - baseUnitCost
      const deltaB = plus20 - baseUnitCost
      const lowDelta = Math.min(deltaA, deltaB)
      const highDelta = Math.max(deltaA, deltaB)

      return {
        key: driver.key,
        label: driver.label,
        lowDelta,
        highDelta,
        lowValueLabel: driver.lowValueLabel,
        highValueLabel: driver.highValueLabel,
        spread: highDelta - lowDelta,
      }
    })
    .filter((item) => item.spread > 0.0005)
    .sort((a, b) => b.spread - a.spread)
}

export function formatCurrency(value: number, maximumFractionDigits = 0) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits,
  }).format(value)
}

export function formatCompactCurrency(value: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: "compact",
    maximumFractionDigits: 2,
  }).format(value)
}

export function formatCapacity(tb: number) {
  if (tb >= 1000) {
    return `${(tb / 1000).toFixed(tb >= 10000 ? 1 : 2)} PB`
  }

  return `${tb.toFixed(tb >= 100 ? 0 : 1)} TB`
}

export function formatDriveCapacity(value: number) {
  if (value < 1) {
    return `${Math.round(value * 1000)} GB`
  }
  return Number.isInteger(value) ? `${value} TB` : `${value.toFixed(2)} TB`
}

export function formatEffectiveCapacity(tb: number) {
  return formatCapacity(tb).replace(" PB", " PBe").replace(" TB", " TBe")
}

export function formatPower(watts: number) {
  return watts >= 1000
    ? `${(watts / 1000).toFixed(1)} kW`
    : `${watts.toFixed(0)} W`
}

export function formatBandwidth(gbps: number) {
  return gbps >= 1000
    ? `${(gbps / 1000).toFixed(gbps % 1000 ? 1 : 0)} Tb/s`
    : `${gbps.toLocaleString()} Gb/s`
}

export function formatThroughput(gbpsBytes: number) {
  if (gbpsBytes >= 1000) {
    return `${(gbpsBytes / 1000).toFixed(2)} TB/s`
  }
  return `${gbpsBytes.toFixed(gbpsBytes >= 100 ? 0 : 1)} GB/s`
}

export function formatIops(iops: number) {
  if (iops >= 1_000_000) {
    return `${(iops / 1_000_000).toFixed(2)}M IOPS`
  }
  if (iops >= 1_000) {
    return `${(iops / 1_000).toFixed(1)}K IOPS`
  }
  return `${Math.round(iops)} IOPS`
}

export function buildMarkdownReport(
  model: TcoModel,
  results: TcoResults,
  comparison?: {
    scenario: SavedScenario
    results: TcoResults
    normalized: boolean
  } | null
): string {
  const layout = getProtectionLayout(
    model.workload.protectionScheme,
    model.workload.dataShards,
    model.workload.parityShards,
    model.cluster.serverCount
  )
  const durability = calculateDurability(
    layout,
    results.weightedAfrPercent / 100,
    model.workload.rebuildTimeHours,
    {
      totalDrives: results.capacityDriveCount || results.totalDrives,
      serverCount: model.cluster.serverCount,
      failureDomain: model.workload.failureDomain ?? "drive",
    }
  )

  const lines: string[] = [
    `# SNIA Storage TCO Lab — Executive Summary`,
    ``,
    `- **Deployment Term:** ${model.workload.termYears} years`,
    `- **Cluster Footprint:** ${model.cluster.serverCount} × ${model.server.name} (${results.rackCount} ${results.rackCount === 1 ? "rack" : "racks"}, ${results.totalRackUnits} RU, ${results.provisionedPowerKw.toFixed(2)} kW peak)`,
    `- **Media Installed:** ${results.totalDrives.toLocaleString()} drives (${results.nvmeDriveCount} NVMe SSD, ${results.hddDriveCount} HDD${results.cacheDriveCount > 0 ? ` · ${results.cacheDriveCount} cache/metadata` : ""})`,
    `- **Capacity Bridge:** ${formatCapacity(results.rawCapacityTB)} raw → ${formatCapacity(results.protectedCapacityTB)} protected (${layout.label}) → ${formatEffectiveCapacity(results.effectiveCapacityTB)} utilized (${model.workload.dataReductionRatio}× reduction, ${model.workload.capacityUtilizationPercent}% util)`,
    `- **Annual Durability:** ${durability.nines >= 15 ? "15+" : durability.nines} nines single-set (${durability.formattedPercentage}) · ${durability.clusterNines >= 15 ? "15+" : durability.clusterNines} nines fleet-wide`,
    `- **Performance & Efficiency:** ${formatThroughput(results.effectiveClusterBandwidthGBps)} effective read (${formatThroughput(results.aggregateMediaReadGBps)} media) · ${formatIops(results.aggregateRandomIops)} · ${results.wattsPerEffectiveTB.toFixed(2)} W/TBe`,
    ``,
    `## Economic Summary`,
    ``,
    `| Metric | Value |`,
    `| --- | ---: |`,
    `| Gross ${model.workload.termYears}-Year TCO | ${formatCurrency(results.tco)} |`,
    `| Discounted NPV TCO (${(model.opex.discountRatePercent ?? 0).toFixed(1)}% WACC, ${model.opex.residualValuePercent ?? 0}% salvage) | ${formatCurrency(results.npvTco)} |`,
    `| Cost / Effective TB / Month | ${formatCurrency(results.tcoPerEffectiveTBMonth, 2)} |`,
    `| NPV / Effective TB / Month | ${formatCurrency(results.npvPerEffectiveTBMonth, 2)} |`,
    `| Hardware CapEx | ${formatCurrency(results.hardwareCapex)} |`,
    `| Software Licenses | ${formatCurrency(results.softwareTotal)} |`,
    `| Operating Expense (OpEx) | ${formatCurrency(results.operationsTotal)} |`,
  ]

  if (comparison) {
    lines.push(
      ``,
      `## Scenario Comparison vs. ${comparison.scenario.name}${comparison.normalized ? " (Sized to demand)" : ""}`,
      ``,
      `| Metric | Active Model | ${comparison.scenario.name} |`,
      `| --- | ---: | ---: |`,
      `| Total TCO | ${formatCurrency(results.tco)} | ${formatCurrency(comparison.results.tco)} |`,
      `| Cost / TBe / Month | ${formatCurrency(results.tcoPerEffectiveTBMonth, 2)} | ${formatCurrency(comparison.normalized ? comparison.results.tco / (results.effectiveCapacityTB * model.workload.termYears * 12) : comparison.results.tcoPerEffectiveTBMonth, 2)} |`,
      `| Utilized Capacity | ${formatEffectiveCapacity(results.effectiveCapacityTB)} | ${formatEffectiveCapacity(comparison.results.effectiveCapacityTB)} |`,
      `| Peak Power | ${results.provisionedPowerKw.toFixed(2)} kW | ${comparison.results.provisionedPowerKw.toFixed(2)} kW |`,
      `| Racks | ${results.rackCount} | ${comparison.results.rackCount} |`
    )
  }

  return lines.join("\n")
}
