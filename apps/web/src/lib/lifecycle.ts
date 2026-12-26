import { dynamicLayout, minimumEcNodes, MIN_EC_NODES } from "./durability"
import {
  bufferTier,
  writeLoad,
  bufferOverhead,
  bufferDataShards,
} from "./write-buffer"
import {
  calculateTco,
  DEFAULT_DRIVE_PERFORMANCE,
  type TcoModel,
} from "./tco-model"
import { sizeJbod, jbodProblem, type JbodInventory } from "./jbod"
import { demandCurve, type Design, type Plan, type Settings } from "./planning"

export const lineNames = {
  equipment: "Equipment",
  spares: "Cold spares",
  tax: "Hardware tax",
  shipping: "Shipping",
  install: "Installation",
  migration: "Migration",
  overlap: "Parallel operation",
  software: "Licenses",
  energy: "Electricity",
  colo: "Colocation",
  internet: "Internet",
  maintenance: "Support",
  replacement: "Drive service",
  staff: "Administration",
  retire: "Retirement",
  outage: "Outages",
}
export type Line = keyof typeof lineNames
export const lines = Object.keys(lineNames) as Line[]
type Ledger = Record<Line, number>
export type Year = {
  endurance?: {
    capacityTB: number
    bufferTB: number
    capacityDwpd: number
    bufferDwpd: number
  }
  jbod?: JbodInventory & { added: number; refreshed: number }
  capacityEc?: string
  bufferEc?: string
  year: number
  demand: number
  capacity: number
  nodes: number
  added: number
  refreshed: number
  switches: number
  racks: number
  kw: number
  read: number
  iops: number
  limit: string
  orderMonth: number
  ledger: Ledger
  gross: number
  credit: number
  pv: number
}
export type Result = {
  design: Design
  years: Year[]
  total: Ledger
  gross: number
  net: number
  npv: number
  unit: number
  sizedUnit: number
  exposure: number
  reason: string
  parts: number[]
}
function sum(values: number[]) {
  return values.reduce((a, b) => a + b, 0)
}
function moneyLines() {
  return Object.fromEntries(lines.map((k) => [k, 0])) as Ledger
}
function ceil(n: number) {
  return Math.ceil(n - 1e-10)
}
function ratio(need: number, rate: number) {
  return need > 0 ? (rate > 0 ? ceil(need / rate) : Infinity) : 0
}

// Place whole switches and hosts. Try balanced and packed switch layouts.
// A returned rack count always corresponds to an actual placement.
function pack(model: TcoModel, peak: number, lower: number) {
  const { cluster: c, server } = model
  const max = c.maxPowerKwPerRack ? c.maxPowerKwPerRack * 1000 : Infinity
  const watts = (peak - c.switchCount * c.switchPowerWatts) / c.serverCount
  const fit = (count: number) =>
    Math.min(
      Math.floor(
        (c.rackCapacityRU - count * c.switchRackUnits) /
          Math.max(1, server.rackUnits)
      ),
      watts > 0
        ? Math.floor((max - count * c.switchPowerWatts + 1e-7) / watts)
        : Infinity
    )
  const per = Math.min(
    Math.floor(c.rackCapacityRU / Math.max(1, c.switchRackUnits)),
    c.switchPowerWatts ? Math.floor(max / c.switchPowerWatts) : Infinity,
    c.switchCount
  )
  if (!per || fit(0) < 1) return 0
  const packed = Math.floor(c.switchCount / per)
  const rest = c.switchCount % per
  const packedRacks =
    packed +
    Number(rest > 0) +
    Math.max(
      0,
      ceil(
        (c.serverCount - packed * fit(per) - (rest ? fit(rest) : 0)) / fit(0)
      )
    )
  for (
    let r = Math.max(lower, ceil(c.switchCount / per));
    r < packedRacks;
    r++
  ) {
    const q = Math.floor(c.switchCount / r),
      extra = c.switchCount % r
    if ((r - extra) * fit(q) + extra * fit(q + 1) >= c.serverCount) return r
  }
  return packedRacks
}

export function resolvedModel(d: Design, s: Settings, site: TcoModel) {
  const m = d.model
  const rates = s.site ? site.opex : m.opex
  return {
    ...m,
    workload: {
      ...m.workload,
      termYears: 1,
      capacityUtilizationPercent:
        s.utilization || m.workload.capacityUtilizationPercent,
      dataReductionRatio: s.reduction || m.workload.dataReductionRatio,
    },
    opex: {
      ...m.opex,
      electricityPerKwh: rates.electricityPerKwh,
      pue: rates.pue,
      coloPerKwMonth: rates.coloPerKwMonth,
      internetBandwidthGbps: rates.internetBandwidthGbps,
      internetPerGbpsMonth: rates.internetPerGbpsMonth,
    },
  }
}
function sizeServers(
  m: TcoModel,
  d: Design,
  s: Settings,
  target: number,
  nodes: number
) {
  const base = calculateTco(m)
  const failed = (reason: string) => ({ reason })
  const pool = base.driveBreakdown.filter((v) => v.role === "capacity")
  const rate = (key: "readMBps" | "writeMBps" | "randomIops") =>
    sum(
      pool.map(
        ({ drive, drivesPerServer }) =>
          drivesPerServer *
          (drive[key] ?? DEFAULT_DRIVE_PERFORMANCE[drive.medium][key])
      )
    )
  const hasFlash = pool.some((v) => v.drive.medium === "NVMe SSD")
  if (hasFlash && s.daily && !d.dwpd)
    return failed("Capacity SSD endurance rating required")
  const tier = d.buffer ? bufferTier(m) : undefined
  if (d.buffer && (!tier || (!d.buffer.ec && tier.count < d.buffer.copies)))
    return failed("Each buffer copy requires its own SSD per node")
  if (d.buffer && s.daily && !d.buffer.dwpd)
    return failed("Buffer SSD endurance rating required")
  const dynamic = m.workload.protectionScheme === "dynamic"
  if (dynamic && s.nodes)
    return failed(
      "Dynamic EC uses two shards per node. Disable one-shard placement or select fixed EC."
    )
  if (dynamic && base.capacityDriveCount < 2 * m.cluster.serverCount)
    return failed("Dynamic EC needs two capacity drives per node")
  const scales = dynamic || d.buffer?.ec
  const bufferRaw = tier ? tier.drive.capacityTB * tier.count : 0
  const beforeProtection =
    (base.effectiveCapacityTB * base.protectionFactor) / m.cluster.serverCount
  const fabric = base.hostBandwidthPerServerGbps / 8
  const available = 1 - s.reserve / 100
  const read =
    Math.min(fabric, d.measuredRead || rate("readMBps") / 1000) * available
  const rawWrite = (rate("writeMBps") / 1000) * available
  const random = rate("randomIops") * available
  const bufferWrite = tier
    ? ((tier.count *
        (tier.drive.writeMBps ??
          DEFAULT_DRIVE_PERFORMANCE["NVMe SSD"].writeMBps)) /
        1000) *
      available
    : Infinity
  const mix = s.writes / 100
  const blockGB = (s.block * 1024) / 1e9
  function requirementsAt(candidate: number) {
    const protection = dynamic
      ? dynamicLayout(candidate).protectionFactor
      : base.protectionFactor
    const load = writeLoad(d, s.daily, protection, candidate)
    const write = rawWrite / protection
    const iops = Math.min(
      random / (1 + mix * (protection - 1)),
      1 - mix > 0 ? read / blockGB / (1 - mix) : Infinity,
      mix ? write / blockGB / mix : Infinity,
      (fabric * available) / blockGB,
      mix && tier && d.buffer
        ? Math.min(
            bufferWrite / blockGB,
            tier.count *
              (tier.drive.randomIops ??
                DEFAULT_DRIVE_PERFORMANCE["NVMe SSD"].randomIops) *
              available
          ) /
            mix /
            bufferOverhead(d.buffer, candidate)
        : Infinity
    )
    const width = base.protectionDataShards + base.protectionParityShards
    const placement = dynamic
      ? MIN_EC_NODES
      : s.nodes || m.workload.failureDomain === "server"
        ? width
        : ceil((width * m.cluster.serverCount) / base.capacityDriveCount)
    const limits = {
      Placement: d.buffer?.ec ? Math.max(MIN_EC_NODES, placement) : placement,
      "Read throughput": ratio(s.read, read),
      "Random IOPS": ratio(s.iops, iops),
      "Write rate": ratio(load.capacityTB, rawWrite * 86.4),
      "Host write bandwidth": ratio(s.daily, fabric * available * 86.4),
      "Buffer write bandwidth": ratio(load.bufferTB, bufferWrite * 86.4),
      "Buffer endurance": ratio(
        load.bufferTB,
        (d.buffer?.dwpd ?? 0) * bufferRaw
      ),
      "SSD endurance": hasFlash
        ? ratio(load.capacityTB, d.dwpd * base.rawCapacityPerServerTB)
        : 0,
    }
    const requirements = {
      Capacity: ceil((target * protection) / beforeProtection),
      ...limits,
    }
    const [limit, needed] = Object.entries(requirements).sort(
      (a, b) => b[1] - a[1]
    )[0]
    return { limit, needed, iops, load }
  }
  // Wider stripes can reduce the required node count. Solve for the first
  // feasible fleet, then use the actual purchased fleet for all yearly rates.
  const needed = scales
    ? minimumEcNodes((n) => requirementsAt(n).needed <= n)
    : requirementsAt(m.cluster.serverCount).needed
  const count = Math.max(nodes, ceil(needed / s.batch) * s.batch)
  const { iops, load, limit } = requirementsAt(count)
  if (count > 512) return failed(`${limit} needs ${count} nodes (limit 512)`)
  const switches = Math.max(
    m.cluster.switchCount,
    ceil(
      (count * base.hostPortsPerServer) /
        (base.switchPortsPerSwitch * base.switchBreakoutFactor)
    )
  )
  if (switches > 4096) return failed("Fabric exceeds 4096 switches")
  const config = {
    ...m,
    cluster: { ...m.cluster, serverCount: count, switchCount: switches },
  }
  const r = calculateTco(config)
  if (r.usedSwitchPorts > r.availableSwitchPorts)
    return failed("Switch port shortfall")
  const racks = pack(config, r.peakItPowerWatts, r.rackCount)
  if (!racks) return failed("A node or switch exceeds one rack")
  return {
    count,
    switches,
    racks,
    r,
    inv: undefined,
    endurance:
      hasFlash && s.daily
        ? {
            ...load,
            capacityDwpd:
              load.capacityTB / (count * base.rawCapacityPerServerTB),
            bufferDwpd: bufferRaw ? load.bufferTB / (count * bufferRaw) : 0,
          }
        : undefined,
    capacity: r.effectiveCapacityTB,
    read: read * count,
    iops: iops * count,
    limit: count > needed ? "Batch / prior order" : limit,
  }
}
export function project(
  d: Design,
  s: Settings,
  site: TcoModel = d.model
): Result {
  const m = resolvedModel(d, s, site)
  const annual = demandCurve(s)
  const years: Year[] = []
  const total = moneyLines()
  const exposure = s.incidents * s.downtime * s.impact * s.years
  const failed = (reason: string): Result => ({
    design: d,
    years: [],
    total: moneyLines(),
    gross: 0,
    net: 0,
    npv: 0,
    unit: 0,
    sizedUnit: 0,
    parts: [0, 0, 0],
    reason,
    exposure,
  })
  if (
    m.cluster.switchCount > 4096 ||
    m.server.nicCount * m.server.portsPerNic > 4096
  )
    return failed("Unsupported fabric size")
  const base = calculateTco(m)
  if (!d.jbod && (!base.effectiveCapacityTB || !base.capacityDriveCount))
    return failed("No usable capacity drives")
  if (s.parity > base.protectionParityShards)
    return failed("Insufficient parity shards")
  if (s.latency && !d.p99) return failed("Measured p99 latency required")
  if (s.latency && d.p99 > s.latency)
    return failed("p99 latency exceeds target")
  if (d.jbod) {
    const error = jbodProblem(m, d.jbod)
    if (error) return failed(error)
  }
  let shelves = 0
  const lots: {
    shelves: number
    start: number
    count: number
    price: number
    media: number
  }[] = []
  let nodes = 0,
    hardware = 0,
    media = 0,
    upfront = 0,
    creditTotal = 0,
    pv = 0
  const peak = Math.max(...annual)
  for (let i = 0; i < s.years; i++) {
    const demand = annual[i]
    const target = s.upfront ? peak : demand
    const fleet = d.jbod
      ? sizeJbod(m, d.jbod, d, s, target, nodes, shelves)
      : sizeServers(m, d, s, target, nodes)
    if ("reason" in fleet)
      return failed("Year " + (i + 1) + " · " + fleet.reason)
    const { count, switches, racks, r, inv, capacity, read, iops, limit } =
      fleet
    const newShelves = (inv?.shelves ?? 0) - shelves
    let refreshedShelves = 0
    if (s.rackLimit && racks > s.rackLimit)
      return failed(
        `Year ${i + 1} · needs ${racks} racks (limit ${s.rackLimit})`
      )
    if (s.powerLimit && r.provisionedPowerKw > s.powerLimit)
      return failed(
        `Year ${i + 1} · needs ${r.provisionedPowerKw.toFixed(2)} kW (limit ${s.powerLimit})`
      )
    const added = count - nodes
    const factor = (1 + s.trend / 100) ** i
    let credit = 0,
      refreshed = 0
    const ledger = moneyLines()
    for (const lot of lots) {
      if (s.life && i - lot.start >= s.life) {
        credit +=
          (lot.price * (1 + s.trend / 100) ** lot.start * s.residual) / 100
        refreshed += lot.count
        refreshedShelves += lot.shelves
        lot.start = i
        ledger.equipment += lot.price * factor
        ledger.spares += (lot.media * factor * s.spares) / 100
      }
    }
    if (added || newShelves) {
      const price = r.hardwareCapex - hardware
      const driveCost = r.driveCapex - media
      lots.push({
        shelves: newShelves,
        start: i,
        count: added,
        price,
        media: driveCost,
      })
      ledger.equipment += price * factor
      ledger.spares += (driveCost * factor * s.spares) / 100
    }
    const last = i === s.years - 1
    const basis = sum(lots.map((l) => l.price * (1 + s.trend / 100) ** l.start))
    const exitCredit = last ? (basis * s.residual) / 100 : 0
    ledger.tax = ((ledger.equipment + ledger.spares) * s.tax) / 100
    ledger.shipping =
      added + refreshed + newShelves + refreshedShelves ? s.freight : 0
    ledger.install =
      (added + refreshed) * s.install +
      (newShelves + refreshedShelves) * (d.jbod?.install ?? 0)
    ledger.migration = i ? 0 : s.migration * s.labor + s.transfer * demand
    ledger.overlap =
      Math.min(12, Math.max(0, s.dual - 12 * i)) * s.overlap +
      refreshed * s.refresh
    const cache = s.excludeCache ? r.cacheRawCapacityTB : 0
    const license = r.upfrontSoftware - cache * m.software.upfrontPerRawTB
    const startLicense = license - upfront
    ledger.software =
      startLicense +
      Math.max(
        s.minimum * 12,
        r.recurringSoftware - cache * m.software.monthlyPerRawTB * 12
      ) *
        (1 + s.renewal / 100) ** i
    ledger.energy = s.bundled
      ? 0
      : r.electricityTotal * (1 + s.escalator / 100) ** i
    ledger.colo = r.coloSpaceTotal
    ledger.internet =
      (s.flat ? 1 : racks) *
      m.opex.internetBandwidthGbps *
      m.opex.internetPerGbpsMonth *
      12
    ledger.maintenance = (basis * m.opex.annualHardwareSupportPercent) / 100
    ledger.replacement = sum(
      r.driveBreakdown.map(
        (v) =>
          ((v.totalDrives * v.drive.afrPercent) / 100) *
          ((s.covered ? 0 : v.unitCost * factor) + m.opex.driveReplacementLabor)
      )
    )
    ledger.staff =
      (m.opex.annualAdminCost + s.oncall * 12 * s.labor) *
      (1 + s.staffing / 100) ** i
    const retireCost =
      s.disposal + s.wipe * ("drivesPerServer" in r ? r.drivesPerServer : 0)
    const shelfRetire = d.jbod ? d.jbod.disposal + s.wipe * d.jbod.filled : 0
    ledger.retire =
      (refreshed + (last ? count : 0)) * retireCost +
      (refreshedShelves + (last ? (inv?.shelves ?? 0) : 0)) * shelfRetire
    ledger.outage = s.risk ? exposure / s.years : 0
    for (const key of lines) total[key] += ledger[key]
    const gross = sum(Object.values(ledger))
    const initial =
      ledger.equipment +
      ledger.spares +
      ledger.tax +
      ledger.shipping +
      ledger.install +
      ledger.migration +
      startLicense +
      refreshed * (retireCost + s.refresh) +
      refreshedShelves * shelfRetire
    const discount = 1 + s.discount / 100
    const discounted =
      (initial - credit) / discount ** i +
      (gross - initial - exitCredit) / discount ** (i + 1)
    if (
      ![discounted, gross, capacity, read, iops, r.provisionedPowerKw].every(
        Number.isFinite
      )
    )
      return failed("Inputs exceed supported range")
    creditTotal += credit + exitCredit
    pv += discounted
    years.push({
      ...(m.workload.protectionScheme === "dynamic" &&
      "protectionDataShards" in r
        ? {
            capacityEc: `${r.protectionDataShards}+${r.protectionParityShards}`,
          }
        : {}),
      ...(d.buffer?.ec ? { bufferEc: `${bufferDataShards(count)}+2` } : {}),
      year: i + 1,
      demand,
      capacity,
      ...(inv
        ? { jbod: { ...inv, added: newShelves, refreshed: refreshedShelves } }
        : {}),
      ...("endurance" in fleet && fleet.endurance
        ? { endurance: fleet.endurance }
        : {}),
      nodes: count,
      added,
      refreshed,
      switches,
      racks,
      kw: r.provisionedPowerKw,
      read,
      iops,
      limit,
      orderMonth: i * 12 - s.lead,
      ledger,
      gross,
      credit: credit + exitCredit,
      pv: discounted,
    })
    shelves = inv?.shelves ?? 0
    nodes = count
    hardware = r.hardwareCapex
    media = r.driveCapex
    upfront = license
  }
  const gross = sum(Object.values(total))
  const acquisition =
    total.equipment +
    total.spares +
    total.tax +
    total.shipping +
    total.install +
    total.migration
  return {
    design: d,
    years,
    total,
    gross,
    net: gross - creditTotal,
    npv: pv,
    unit: gross / (sum(annual) * 12),
    sizedUnit: gross / (sum(years.map((y) => y.capacity)) * 12),
    exposure,
    reason: "",
    parts: [
      acquisition,
      total.software,
      Math.max(0, gross - acquisition - total.software),
    ],
  }
}
export function selectedResult(plan: Plan, results: Result[]) {
  return results.find((r) => r.design.id === plan.selectedDesign) ?? results[0]
}
export function compare(plan: Plan) {
  return plan.designs
    .map((d) => project(d, plan.settings, plan.designs[0].model))
    .sort(
      (a, b) => Number(!!a.reason) - Number(!!b.reason) || a.gross - b.gross
    )
}

// Temporary view only. Never serialize mixed designs as a family snapshot.
export function compareFamilies(source: Plan, other: Plan) {
  if (!source.family || !other.family || source.family === other.family)
    throw Error("Select one plan from each family")
  return compare({
    ...source,
    settings: { ...source.settings, site: true },
    designs: [...source.designs, ...other.designs],
  })
}
