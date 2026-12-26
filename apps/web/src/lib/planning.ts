import { bufferInputs, bufferTier, type WriteBuffer } from "./write-buffer"
import {
  shelfInputs,
  layouts,
  referenceKeys,
  integrated,
  type Reference,
  type Shelf,
} from "./jbod"
import {
  DRIVE_PRESETS,
  REFERENCE_SCENARIOS,
  LEGACY_SCENARIOS,
  SSD_PRESETS,
  sanitizeModel,
  type TcoModel,
} from "./tco-model"

// Label, legacy fallback, minimum, maximum, integer. New plans use starterWorkload.
type Spec = [string, number, number?, number?, boolean?]
export const fields = {
  spread: ["Stress range · ±%", 20, 0, 90],
  demand: ["Starting demand · TBe", 4777.5744, 1, 1e8],
  growth: ["Annual growth · %", 0, 0, 200],
  years: ["Term · years", 5, 1, 20, true],
  read: ["Peak reads · GB/s", 0],
  iops: ["Random IOPS", 0],
  block: ["Block size · KiB", 4, 1, 4096],
  writes: ["Write mix · %", 0, 0, 100],
  reserve: ["Rebuild reserve · %", 0, 0, 95],
  latency: ["Max p99 latency · ms", 0],
  daily: ["Host writes · TB/day", 0],
  parity: ["Min. parity shards", 0, 0, 10, true],
  rackLimit: ["Rack budget", 0, 0, 10000, true],
  powerLimit: ["Site IT limit · kW", 0],
  reduction: ["Shared reduction · ×", 0, 0, 100],
  utilization: ["Shared target fill · %", 0, 0, 100],
  batch: ["Nodes per order", 1, 1, 512, true],
  lead: ["Order lead · months", 0, 0, 36, true],
  discount: ["Discount rate · %", 0, 0, 50],
  residual: ["Resale at retirement · %", 0, 0, 100],
  trend: ["Annual hardware price Δ · %", 0, -50, 100],
  install: ["Install · $/node", 0],
  freight: ["Shipping · $/order", 0],
  tax: ["Hardware tax · %", 0, 0, 100],
  migration: ["Migration labor · hours", 0],
  labor: ["Labor · $/hour", 0],
  transfer: ["Data transfer · $/TBe", 0],
  overlap: ["Old system · $/mo", 0],
  dual: ["Parallel run · months", 0, 0, 240],
  spares: ["Cold spares · % of media", 0, 0, 100],
  escalator: ["Power price growth · %/yr", 0, -50, 100],
  renewal: ["License growth · %/yr", 0, -50, 100],
  minimum: ["License minimum · $/mo", 0],
  oncall: ["On-call labor · hours/mo", 0],
  staffing: ["Annual staffing growth · %", 0, 0, 100],
  life: ["Refresh after · years", 0, 0, 20, true],
  refresh: ["Refresh overlap · $/node", 0],
  wipe: ["Sanitize · $/drive", 0],
  disposal: ["Disposal · $/node", 0],
  incidents: ["Incidents per year", 0],
  downtime: ["Hours per incident", 0],
  impact: ["Business impact · $/hour", 0],
} satisfies Record<string, Spec>
export type Key = keyof typeof fields
export const keys = Object.keys(fields) as Key[]
export const groups: [string, Key[]][] = [
  [
    "Workload and placement",
    [
      "iops",
      "block",
      "writes",
      "reserve",
      "latency",
      "daily",
      "parity",
      "rackLimit",
      "powerLimit",
      "reduction",
      "utilization",
    ],
  ],
  ["Purchases and finance", ["batch", "lead", "discount", "residual", "trend"]],
  [
    "Install and migrate",
    [
      "install",
      "freight",
      "tax",
      "migration",
      "labor",
      "transfer",
      "overlap",
      "dual",
      "spares",
    ],
  ],
  [
    "Operate and renew",
    ["escalator", "renewal", "minimum", "oncall", "staffing"],
  ],
  ["Refresh and retire", ["life", "refresh", "wipe", "disposal"]],
  ["Outage exposure", ["incidents", "downtime", "impact"]],
]
export const flags = {
  upfront: "Purchase full capacity in year one",
  nodes: "Require one shard per node (excludes dynamic EC)",
  site: "Use first design’s facility and Internet rates for all",
  bundled: "Electricity included in colocation",
  covered: "Support covers replacement media",
  flat: "One Internet contract for the whole site",
  excludeCache: "Exclude cache from capacity licenses",
  risk: "Include expected outage cost in gross TCO",
}
export type Flag = keyof typeof flags
export type Settings = Record<Key, number> &
  Record<Flag, boolean> & { curve: number[] }
export type Evidence = { source: string; date: string; confidence: string }
export type Family = "ssd" | "hdd"
export type Design = {
  buffer?: WriteBuffer
  jbod?: Shelf
  id: string
  name: string
  model: TcoModel
  p99: number
  dwpd: number
  measuredRead: number
  evidence: Evidence
}
export const dimensions = {
  media: "First design · capacity media $/TB",
  license: "First design · license $/raw TB/mo",
  growth: "Annual growth · %",
  read: "Peak reads · GB/s",
  internet: "All designs · Internet $/Gb/s/mo",
  power: "All designs · electricity $/kWh",
}
export type Dimension = keyof typeof dimensions
export type Study = {
  first: string
  second: string
  dimension: Dimension
  low: number
  high: number
}
export type Plan = {
  selectedDesign?: string
  version: 1 | 2
  family?: Family
  settings: Settings
  designs: Design[]
  notes: Partial<Record<Key, Evidence>>
  study: Study
}
export function bound(key: Key, value: number) {
  const [, initial, min = 0, max = 1e10, integer] = fields[key] as Spec
  return Number.isFinite(value)
    ? Math.max(min, Math.min(max, integer ? Math.round(value) : value))
    : initial
}
function numberValue(x: unknown) {
  return typeof x === "number" && Number.isFinite(x)
    ? Math.min(1e10, Math.max(0, x))
    : 0
}
function clean(x: unknown) {
  return typeof x === "string" ? x.slice(0, 160).trim() : ""
}
function evidence(x?: Partial<Evidence>): Evidence {
  return {
    source: clean(x?.source),
    date: clean(x?.date),
    confidence: clean(x?.confidence) || "Unverified",
  }
}
export function makeDesign(id: string, name: string, model: TcoModel): Design {
  return {
    id,
    name,
    model,
    measuredRead: 0,
    dwpd: 0,
    p99: 0,
    evidence: evidence(),
  }
}
export function ssdPresetDesign(
  preset: (typeof SSD_PRESETS)[number],
  id = preset.id
): Design {
  return {
    ...makeDesign(id, preset.name, structuredClone(preset.model)),
    dwpd: preset.dwpd,
    ...(preset.buffer ? { buffer: { ...preset.buffer } } : {}),
    evidence: { source: preset.source, date: "", confidence: "Estimate" },
  }
}
export function legacyPlan(): Plan {
  const designs = LEGACY_SCENARIOS.map((s, i) =>
    makeDesign(
      s.id,
      ["TLC flash", "QLC flash", "Nearline HDD", "Hybrid"][i],
      structuredClone(s.model)
    )
  )
  const settings = { curve: [] } as unknown as Settings
  for (const key of keys) settings[key] = fields[key][1]
  for (const key of Object.keys(flags) as Flag[]) settings[key] = false
  return {
    version: 1,
    settings,
    designs,
    notes: {},
    study: {
      first: designs[1].id,
      second: designs[2].id,
      dimension: "read",
      low: 0,
      high: 600,
    },
  }
}
export function flashOnly(m: TcoModel) {
  return m.drives.every((v) => v.medium === "NVMe SSD")
}
// The calculator library may include unused HDD profiles. Only take an SSD
// snapshot when every installed tier is flash, including cache.
export function calculatorSsdModel(model: TcoModel): TcoModel | null {
  const drives = model.drives.filter((d) => d.medium === "NVMe SSD")
  const installed = model.server.driveAllocations
  if (
    !installed.some((a) => a.role !== "cache" && a.count > 0) ||
    !installed.every((a) => drives.some((d) => d.id === a.driveId))
  )
    return null
  return { ...model, drives }
}

export function jbodDesign(bays: number, driveIndex: number) {
  const m = structuredClone(REFERENCE_SCENARIOS[2].model)
  const v = DRIVE_PRESETS[driveIndex]
  const id = "jbod-" + bays + "-" + v.presetKey
  m.drives = [{ ...v, id: v.presetKey }]
  m.server = {
    ...m.server,
    name: "Storage host",
    driveAllocations: [],
    unitCost: 18000,
    basePowerWatts: 350,
    rackUnits: 2,
  }
  m.cluster.serverCount = 1
  m.software.monthlyPerRawTB = 0
  m.opex.internetBandwidthGbps = 0
  m.workload.dataReductionRatio = 1
  return {
    ...makeDesign(id, bays + "-bay JBOD", m),
    jbod: shelfInputs({
      bays,
      filled: bays,
      shelfPrice: bays === 60 ? 10000 : 14000,
      shelfW: bays === 60 ? 200 : 300,
    }),
  }
}
export function referenceDesign(layout: Reference) {
  const ref = layouts[layout]
  const d = jbodDesign(ref.bays, 3)
  d.id = layout
  d.name = ref.name
  d.jbod = shelfInputs({
    ...d.jbod,
    layout,
    spare: 0,
    shelfPrice: ref.bays * 160,
    shelfW: ref.bays * 3,
    hbaRate: layout === "meta7" ? 6 : 10,
  })
  const meta = integrated(d.jbod)
  d.model.server.name = meta
    ? "Meta · Open Rack v2"
    : "Microsoft · Project Olympus"
  d.model.server.rackUnits = 1
  if (meta) {
    Object.assign(d.model.server, {
      cpuModel: "Cooper Lake",
      sockets: 1,
      coresPerSocket: 26,
      dramGB: layout === "meta5" ? 64 : 128,
    })
    d.model.cluster.rackCapacityRU = layout === "meta5" ? 35 : 38
    d.model.cluster.switchRackUnits = 1
  }
  return d
}
// Decimal PB of effective demand. These are editable examples, not measured
// service levels. Do not infer sustained daily writes from a peak IOPS target.
export function starterWorkload(family: Family) {
  return {
    demand: 10_000,
    years: 5,
    growth: 10,
    read: family === "ssd" ? 100 : 20,
    iops: family === "ssd" ? 1_000_000 : 25_000,
    block: 4,
    writes: 20,
    reserve: 10,
    reduction: 1,
  }
}

export function applyStarterWorkload(plan: Plan): Plan {
  const preset = starterWorkload(plan.family ?? "ssd")
  const notes = { ...plan.notes }
  for (const key of Object.keys(preset) as Key[]) delete notes[key]
  return {
    ...plan,
    notes,
    settings: { ...plan.settings, ...preset, curve: [] },
  }
}

export function defaultPlan(family: Family = "ssd"): Plan {
  const p = legacyPlan()
  const ssd = family === "ssd"
  const designs = ssd
    ? p.designs.slice(0, 2)
    : referenceKeys.map(referenceDesign)
  if (ssd) {
    const v = DRIVE_PRESETS[2]
    const m = structuredClone(designs[1].model)
    m.drives = [{ ...v, id: v.presetKey }]
    m.server.driveAllocations = [
      { driveId: v.presetKey, count: 24, role: "capacity" },
    ]
    designs.push(
      makeDesign(v.presetKey, "122 TB QLC", m),
      ...SSD_PRESETS.map((p) => ssdPresetDesign(p))
    )
  }
  return {
    ...p,
    version: 2,
    settings: { ...p.settings, ...starterWorkload(family) },
    family,
    designs,
    study: {
      first: designs[1].id,
      second: designs[0].id,
      dimension: ssd ? "media" : "read",
      low: 0,
      high: ssd ? 500 : 100,
    },
  }
}
// The app autosaved both reference plans even when only Calculator was opened.
// Upgrade only exact, untouched local examples. Imports and shared copies use
// parsePlan directly so historical results remain reproducible.
export function upgradeReferencePlan(plan: Plan): Plan {
  if (!plan.family) return plan
  const current = defaultPlan(plan.family)
  const previous =
    plan.family === "ssd"
      ? { ...current, designs: current.designs.slice(0, 3) }
      : current
  const saved = JSON.stringify(plan)
  for (const settings of [current.settings, legacyPlan().settings]) {
    if (saved === JSON.stringify(parsePlan({ ...previous, settings })))
      return current
  }
  return plan
}

export function splitLegacy(p: Plan): Plan {
  const designs = p.designs.filter((d) => flashOnly(d.model))
  const base = defaultPlan()
  if (!designs.length) return base
  return {
    ...p,
    version: 2,
    family: "ssd",
    designs,
    study:
      designs.some((d) => d.id === p.study.first) &&
      designs.some((d) => d.id === p.study.second)
        ? p.study
        : base.study,
  }
}
export function parsePlan(input: unknown): Plan {
  const raw = input as Plan
  if (
    (raw?.version !== 1 &&
      !(
        raw?.version === 2 &&
        (raw.family === "ssd" || raw.family === "hdd")
      )) ||
    !raw.settings ||
    !Array.isArray(raw.designs) ||
    !raw.designs.length ||
    raw.designs.length > 12
  )
    throw Error("Invalid plan")
  const plan = raw.version === 1 ? legacyPlan() : defaultPlan(raw.family)
  for (const key of keys) {
    plan.settings[key] = bound(key, raw.settings[key])
    if (raw.notes?.[key]) plan.notes[key] = evidence(raw.notes[key])
  }
  for (const key of Object.keys(flags) as Flag[])
    plan.settings[key] = raw.settings[key] === true
  const curve = raw.settings.curve
  if (
    Array.isArray(curve) &&
    curve.length === plan.settings.years &&
    curve.every((n) => Number.isFinite(n) && n >= 1 && n <= 1e8)
  )
    plan.settings.curve = curve
  const ids = new Set<string>()
  plan.designs = raw.designs.map((d) => {
    const id = clean(d.id)
    if (
      !id ||
      ids.has(id) ||
      !Array.isArray(d.model?.drives) ||
      !d.model.server ||
      !d.model.cluster
    )
      throw Error("Invalid design")
    ids.add(id)
    const model = sanitizeModel(d.model)
    if (plan.family === "ssd" && (!flashOnly(model) || d.jbod))
      throw Error("Expected SSD configuration")
    if (
      plan.family === "hdd" &&
      (model.workload.protectionScheme === "dynamic" ||
        !d.jbod ||
        model.server.driveAllocations.length ||
        model.drives.length !== 1 ||
        model.drives[0].medium !== "HDD")
    )
      throw Error("Expected HDD shelf")
    if (d.buffer && (plan.family !== "ssd" || !bufferTier(model)))
      throw Error("Write buffer requires a dedicated SSD cache allocation")
    return {
      ...(d.buffer ? { buffer: bufferInputs(d.buffer) } : {}),
      ...(plan.family === "hdd" ? { jbod: shelfInputs(d.jbod) } : {}),
      id,
      name: clean(d.name) || "Custom design",
      model,
      p99: numberValue(d.p99),
      dwpd: numberValue(d.dwpd),
      measuredRead: numberValue(d.measuredRead),
      evidence: evidence(d.evidence),
    }
  })
  if (
    plan.family === "hdd" &&
    raw.selectedDesign &&
    ids.has(raw.selectedDesign)
  )
    plan.selectedDesign = raw.selectedDesign
  const s = raw.study
  if (s && Object.hasOwn(dimensions, s.dimension))
    plan.study = {
      first: clean(s.first),
      second: clean(s.second),
      dimension: s.dimension,
      low: numberValue(s.low),
      high: numberValue(s.high),
    }
  return plan
}
export function demandCurve(s: Settings) {
  return s.curve.length === s.years
    ? s.curve
    : Array.from(
        { length: s.years },
        (_, i) => s.demand * (1 + s.growth / 100) ** i
      )
}
export function encodePlan(plan: Plan) {
  return btoa(
    Array.from(new TextEncoder().encode(JSON.stringify(plan)), (b) =>
      String.fromCharCode(b)
    ).join("")
  )
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "")
}
export function decodePlan(data: string) {
  if (data.length > 2000000) throw Error("Oversized plan")
  return parsePlan(
    JSON.parse(
      new TextDecoder().decode(
        Uint8Array.from(
          atob(data.replaceAll("-", "+").replaceAll("_", "/")),
          (c) => c.charCodeAt(0)
        )
      )
    )
  )
}
