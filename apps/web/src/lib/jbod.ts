import {
  calculateTco,
  DEFAULT_DRIVE_PERFORMANCE,
  type TcoModel,
} from "./tco-model"
import type { Design, Settings } from "./planning"

const meta =
  "https://www.opencompute.org/documents/grand-canyon-storage-system-specification-v1-0-pdf/#page=33"
const microsoft =
  "https://www.opencompute.org/documents/project-olympus-dx-88-expansion-chassis/#page=9"
// Each fixed design is purchased as a whole set of compute and storage.
export const layouts = {
  meta5: {
    name: "Grand Canyon T5",
    source: meta,
    hosts: 2,
    shelves: 1,
    bays: 72,
    links: 0,
    note: "Two integrated hosts each own 36 HDDs in one 4 OU chassis. Include each host’s two E1.S SSDs and internal controller in its price and watts.",
  },
  meta7: {
    name: "Grand Canyon T7",
    source: meta,
    hosts: 1,
    shelves: 3,
    bays: 72,
    links: 2,
    note: "One integrated host serves 72 local disks and two external 72-disk JBODs. Price the expansion IOC as the adapter. Include local storage control in the host.",
  },
  dx1: {
    name: "DX-88 Cool",
    source: microsoft,
    hosts: 1,
    shelves: 1,
    bays: 88,
    links: 4,
    note: "One external host controls all four 22-disk segments of a 4U shelf.",
  },
  dx2: {
    name: "DX-88 Standard",
    source: microsoft,
    hosts: 2,
    shelves: 1,
    bays: 88,
    links: 2,
    note: "Two external hosts each control 44 disks in a single 4U shelf.",
  },
  dx4: {
    name: "DX-88 Hot",
    source: microsoft,
    hosts: 4,
    shelves: 1,
    bays: 88,
    links: 1,
    note: "Four external hosts each control 22 disks in a single 4U shelf.",
  },
}
export type Reference = keyof typeof layouts
export const referenceKeys = Object.keys(layouts) as Reference[]
export function reference(j: Shelf) {
  return j.layout === "custom" ? undefined : layouts[j.layout]
}
export function integrated(j: Shelf) {
  return j.layout === "meta5" || j.layout === "meta7"
}

// Example inputs, not quotes. Disk pricing, host and network rates live on the design.
export const shelfSpec = {
  bays: ["Bays / shelf", 60, 1, 200, true],
  filled: ["Installed disks / shelf", 60, 1, 200, true],
  spare: ["Hot spares / shelf", 2, 0, 199, true],
  awake: ["Spinning data HDDs / shelf", 0, 0, 200, true],
  standby: ["Standby W / HDD", 0.8, 0, 100, false],
  shelfRU: ["RU / shelf", 4, 1, 60, true],
  shelfPrice: ["Empty shelf · $", 10000, 0, 1e7, false],
  shelfW: ["Shelf overhead · W", 200, 0, 1e5, false],
  fanout: ["Max shelves / host", 2, 1, 32, true],
  hbas: ["HBAs / host", 2, 1, 32, true],
  ports: ["External ports / HBA", 2, 1, 32, true],
  hbaPrice: ["Price / HBA · $", 900, 0, 1e6, false],
  hbaW: ["Power / HBA · W", 20, 0, 1e4, false],
  hbaRate: ["Usable GB/s / HBA", 10, 0.01, 1000, false],
  links: ["Links / external shelf per host", 2, 1, 32, true],
  cable: ["Price / cable · $", 120, 0, 1e5, false],
  linkRate: ["Usable GB/s / link", 4.8, 0.01, 1000, false],
  install: ["Install / shelf · $", 0, 0, 1e6, false],
  disposal: ["Disposal / shelf · $", 0, 0, 1e6, false],
} as const
export type ShelfKey = keyof typeof shelfSpec
export const shelfKeys = Object.keys(shelfSpec) as ShelfKey[]
export type Shelf = Record<ShelfKey, number> & {
  layout: Reference | "custom"
  separateShelves: boolean
}
export function shelfValue(k: ShelfKey, n: number) {
  const [, initial, min, max, whole] = shelfSpec[k]
  return Number.isFinite(n)
    ? Math.max(min, Math.min(max, whole ? Math.round(n) : n))
    : initial
}
export function shelfInputs(raw: Partial<Shelf> = {}): Shelf {
  const layout = raw.layout ?? "custom"
  if (layout !== "custom" && !referenceKeys.includes(layout))
    throw Error("Unknown shelf layout")
  const v = { layout, separateShelves: raw.separateShelves === true } as Shelf
  for (const k of shelfKeys) v[k] = shelfValue(k, raw[k] ?? shelfSpec[k][1])
  const ref = reference(v)
  if (ref)
    Object.assign(v, {
      bays: ref.bays,
      filled: ref.bays,
      shelfRU: 4,
      links: ref.links,
      hbas: layout === "meta5" ? 0 : 1,
      ports: layout === "meta7" ? 4 : ref.links,
      fanout: ref.shelves,
    })
  return v
}
export type JbodInventory = {
  external: number
  shelves: number
  disks: number
  hotSpares: number
  spinning: number
  adapters: number
  cables: number
  ru: number
  enclosureCost: number
  attachmentCost: number
  diskCost: number
  hostCost: number
  networkCost: number
}
export function jbodProblem(m: TcoModel, j: Shelf) {
  if (
    m.drives.length !== 1 ||
    m.drives[0].medium !== "HDD" ||
    m.server.driveAllocations.length
  )
    return "Use one HDD profile per shelf and a diskless host"
  if (j.filled > j.bays) return "Installed disks exceed shelf bays"
  if (j.spare >= j.filled) return "A shelf needs at least one data disk"
  if (j.spare % (reference(j)?.hosts ?? 1))
    return "Divide hot spares evenly among the hosts in each chassis"
  if (j.awake > j.filled - j.spare || j.awake % (reference(j)?.hosts ?? 1))
    return "Spinning disks must fit and divide evenly among host segments"
  if (
    m.drives[0].idleWatts > m.drives[0].activeWatts ||
    (j.awake && j.standby > m.drives[0].idleWatts)
  )
    return "Check standby, idle and active watts in increasing order"
  if (j.links > j.ports * j.hbas)
    return "Not enough HBA ports to connect a shelf"
  return ""
}
const ceil = (n: number) => Math.ceil(n - 1e-10)
// Fit intact host/shelf groups and switches. Balance attachments across hosts.
function rackCount(
  m: TcoModel,
  units: { ru: number; w: number; count: number }[]
) {
  const maxRU = m.cluster.rackCapacityRU,
    maxW = (m.cluster.maxPowerKwPerRack || Infinity) * 1000
  const racks: { ru: number; w: number }[] = []
  units.sort(
    (a, b) =>
      Math.max(b.ru / maxRU, b.w / maxW) - Math.max(a.ru / maxRU, a.w / maxW)
  )
  for (const u of units) {
    if (!u.count) continue
    if (u.ru > maxRU || u.w > maxW) return 0
    for (let i = 0; i < u.count; i++) {
      let rack = racks.find(
        (r) => r.ru + u.ru <= maxRU && r.w + u.w <= maxW + 1e-7
      )
      if (!rack) {
        rack = { ru: 0, w: 0 }
        racks.push(rack)
      }
      rack.ru += u.ru
      rack.w += u.w
    }
  }
  return racks.length
}

export function sizeJbod(
  m: TcoModel,
  j: Shelf,
  d: Design,
  s: Settings,
  target: number,
  previous: number,
  previousShelves: number
) {
  const drive = m.drives[0],
    c = m.cluster,
    h = m.server
  const host = calculateTco(m)
  const data = j.filled - j.spare
  const awake = j.awake || data
  const capacity =
    (((data * drive.capacityTB) / host.protectionFactor) *
      m.workload.dataReductionRatio *
      m.workload.capacityUtilizationPercent) /
    100
  const width = host.protectionDataShards + host.protectionParityShards
  const hostDomains =
    s.nodes || m.workload.failureDomain === "server" ? width : 1
  const available = 1 - s.reserve / 100
  const hostW =
    h.basePowerWatts + c.networkOverheadWattsPerServer + j.hbas * j.hbaW
  const shelfW = j.shelfW + j.filled * drive.activeWatts
  const ref = reference(j)
  const hosts = ref?.hosts ?? 1,
    units = ref?.shelves ?? 1
  const byPorts = j.links ? Math.floor((j.hbas * j.ports) / j.links) : Infinity
  const byRU = Math.floor((c.rackCapacityRU - h.rackUnits) / j.shelfRU)
  const byPower =
    c.maxPowerKwPerRack && shelfW
      ? Math.floor((c.maxPowerKwPerRack * 1000 - hostW) / shelfW)
      : Infinity
  const fanout = Math.min(j.fanout, byPorts, byRU, byPower)
  if (!ref && fanout < 1)
    return {
      reason: "A host and one shelf exceed a rack or HBA port limit",
    } as const
  const defaults = DEFAULT_DRIVE_PERFORMANCE.HDD
  const bus = j.hbas * j.hbaRate,
    network = host.hostBandwidthPerServerGbps / 8
  const link = j.links * j.linkRate
  const mix = s.writes / 100,
    block = (s.block * 1024) / 1e9
  const perGroup = (n: number) => {
    const path = Math.min(n * link, bus)
    const transfer = (rate: number) => {
      const local = (awake * rate) / 1000
      if (j.layout === "meta5") return n * local
      if (j.layout === "meta7")
        return local + Math.min(2 * local, 2 * link, bus)
      return Math.min(n * local, ref ? Math.min(link, bus) : path)
    }
    const sas = transfer(Infinity)
    const read =
      Math.min(
        transfer(drive.readMBps ?? defaults.readMBps),
        network,
        d.measuredRead || Infinity
      ) * available
    const write =
      Math.min(
        network,
        transfer(drive.writeMBps ?? defaults.writeMBps) / host.protectionFactor
      ) * available
    const penalty = 1 + mix * (host.protectionFactor - 1)
    const iops = Math.min(
      (n * awake * (drive.randomIops ?? defaults.randomIops) * available) /
        penalty,
      (sas * available) / block / penalty,
      (network * available) / block,
      mix < 1 ? read / block / (1 - mix) : Infinity,
      mix ? write / block / mix : Infinity
    )
    return { read, write, iops }
  }
  // Fixed designs scale in indivisible blocks. Custom shelves can fill
  // existing hosts first, subject to each host's SAS and network ceiling.
  const one = perGroup(units / hosts)
  const needed = (value: number, rate: number) =>
    value ? ceil(value / rate) : 0
  const requirements = {
    Capacity: ceil(target / (capacity * units)),
    Placement: Math.max(
      ceil(hostDomains / hosts),
      ceil(width / (units * (j.separateShelves ? 1 : data)))
    ),
    "Read throughput": needed(s.read, hosts * one.read),
    "Random IOPS": needed(s.iops, hosts * one.iops),
    "Write rate": needed(s.daily, 86.4 * hosts * one.write),
  }
  const [limit, minimum] = Object.entries(requirements).sort(
    (a, b) => b[1] - a[1]
  )[0]
  const blocks = ceil(minimum / s.batch) * s.batch
  let shelves = Math.max(previousShelves, ref ? blocks * units : minimum)
  const start = ref
    ? (shelves / units) * hosts
    : Math.max(previous, hostDomains, ceil(shelves / fanout))
  let count = ref ? start : ceil(start / s.batch) * s.batch
  const layout = () => {
    if (ref)
      return {
        small: units,
        extra: 0,
        read: one.read * count,
        write: one.write * count,
        iops: one.iops * count,
      }
    shelves = Math.max(shelves, count)
    const small = Math.floor(shelves / count),
      extra = shelves % count
    const a = perGroup(small),
      b = perGroup(small + 1)
    return {
      small,
      extra,
      read: a.read * (count - extra) + b.read * extra,
      write: a.write * (count - extra) + b.write * extra,
      iops: a.iops * (count - extra) + b.iops * extra,
    }
  }
  let balance = layout()
  while (
    !ref &&
    count <= 512 &&
    (balance.read + 1e-8 < s.read ||
      balance.iops + 1e-8 < s.iops ||
      balance.write * 86.4 + 1e-8 < s.daily)
  ) {
    count += s.batch
    balance = layout()
  }
  if (!Number.isFinite(count) || count > 512)
    return { reason: "JBOD requires more than 512 hosts" } as const
  const switches = Math.max(
    c.switchCount,
    ceil(
      (count * host.hostPortsPerServer) /
        (host.switchPortsPerSwitch * host.switchBreakoutFactor)
    )
  )
  if (switches > 4096)
    return { reason: "Fabric exceeds 4096 switches" } as const
  const hc = calculateTco({
    ...m,
    cluster: { ...c, serverCount: count, switchCount: switches },
  })
  const hostUnits = integrated(j) ? 0 : h.rackUnits
  const group = (n: number, count: number) => ({
    count,
    ru: hosts * hostUnits + n * j.shelfRU,
    w: hosts * hostW + n * shelfW,
  })
  const racks = rackCount(m, [
    group(balance.small, count / hosts - balance.extra),
    group(balance.small + 1, balance.extra),
    { count: switches, ru: c.switchRackUnits, w: c.switchPowerWatts },
  ])
  if (!racks)
    return { reason: "JBOD group or switch exceeds rack limits" } as const
  const disks = shelves * j.filled,
    hotSpares = shelves * j.spare,
    adapters = count * j.hbas
  const external = shelves - (integrated(j) ? count / hosts : 0),
    cables = external * j.links * hosts
  const unitCost = drive.capacityTB * drive.costPerTB
  const inv: JbodInventory = {
    external,
    shelves,
    disks,
    hotSpares,
    spinning: shelves * awake,
    adapters,
    cables,
    ru: hostUnits * count + switches * c.switchRackUnits + shelves * j.shelfRU,
    enclosureCost: shelves * j.shelfPrice,
    attachmentCost: adapters * j.hbaPrice + cables * j.cable,
    diskCost: disks * unitCost,
    hostCost: hc.serverCapex,
    networkCost: hc.networkCapex,
  }
  const provisionedPowerKw =
    (hc.peakItPowerWatts + adapters * j.hbaW + shelves * shelfW) / 1000
  const averageW =
    hc.averageItPowerWatts +
    adapters * j.hbaW +
    shelves * j.shelfW +
    (hotSpares + inv.spinning) * drive.idleWatts +
    (disks - hotSpares - inv.spinning) * j.standby +
    (inv.spinning *
      (drive.activeWatts - drive.idleWatts) *
      m.workload.activeDutyCyclePercent) /
      100
  const raw = disks * drive.capacityTB
  const r = {
    usedSwitchPorts: hc.usedSwitchPorts,
    availableSwitchPorts: hc.availableSwitchPorts,
    provisionedPowerKw,
    cacheRawCapacityTB: 0,
    hardwareCapex:
      hc.hardwareCapex + inv.enclosureCost + inv.attachmentCost + inv.diskCost,
    driveCapex: inv.diskCost,
    upfrontSoftware: hc.upfrontSoftware + raw * m.software.upfrontPerRawTB,
    recurringSoftware:
      hc.recurringSoftware + raw * m.software.monthlyPerRawTB * 12,
    electricityTotal:
      (averageW / 1000) * 8760 * m.opex.pue * m.opex.electricityPerKwh,
    coloSpaceTotal: provisionedPowerKw * m.opex.coloPerKwMonth * 12,
    driveBreakdown: [{ drive, totalDrives: disks, unitCost }],
  }
  return {
    count,
    switches,
    racks,
    r,
    inv,
    capacity: shelves * capacity,
    read: balance.read,
    iops: balance.iops,
    limit:
      count > start
        ? "Host bandwidth / batch"
        : shelves > minimum * units
          ? "Prior order / batch"
          : limit,
  }
}
