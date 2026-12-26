import { describe, expect, it } from "bun:test"
import {
  compare,
  compareFamilies,
  project,
  selectedResult,
} from "../src/lib/lifecycle"
import {
  defaultPlan,
  parsePlan,
  legacyPlan,
  splitLegacy,
  jbodDesign,
  referenceDesign,
  encodePlan,
  decodePlan,
} from "../src/lib/planning"
import { explore, planCsv } from "../src/lib/decision"

// Preserve the original capacity-only reference cases independently of UI defaults.
function capacityPlan(family: "ssd" | "hdd") {
  return { ...defaultPlan(family), settings: legacyPlan().settings }
}

describe("Independent planners", () => {
  it("keeps the chosen HDD design in the editor after reranking, failed constraints and reload", () => {
    const p = capacityPlan("hdd")
    expect(selectedResult(p, compare(p)).design.id).toBe("dx1")
    p.selectedDesign = "meta7"
    p.settings.read = 80
    const copy = decodePlan(encodePlan(p))
    expect(compare(copy)[0].design.id).toBe("meta5")
    const selected = selectedResult(copy, compare(copy))
    expect(selected.design.id).toBe("meta7")
    expect(selected.years.at(-1)?.nodes).toBe(4)
    copy.settings.rackLimit = 1
    const blocked = selectedResult(copy, compare(copy))
    expect(blocked.design.id).toBe("meta7")
    expect(blocked.reason).toContain("rack")
    copy.designs = copy.designs.filter((d) => d.id !== "meta7")
    const removed = parsePlan(copy)
    expect(removed.selectedDesign).toBeUndefined()
    expect(selectedResult(removed, compare(removed))).toBeDefined()
  })
  it("preserves each family through sharing and rejects mixed plans", () => {
    const a = defaultPlan(),
      b = defaultPlan("hdd")
    expect(a.designs.length).toBe(5)
    expect(b.designs.length).toBe(5)
    for (const p of [a, b]) {
      const copy = decodePlan(encodePlan(p))
      expect(compare(copy).map((r) => r.gross)).toEqual(
        compare(p).map((r) => r.gross)
      )
      expect(() =>
        parsePlan({ ...p, designs: [...a.designs, ...b.designs] })
      ).toThrow()
    }
    const old = parsePlan(legacyPlan())
    expect(splitLegacy(old).designs.length).toBe(2)
    expect(old.designs.length).toBe(4)
  })
  it("applies one workload and facility across families without modifying either plan", () => {
    const s = capacityPlan("ssd"),
      h = capacityPlan("hdd")
    s.settings.years = 2
    h.settings.read = 80
    const before = JSON.stringify([s, h])
    const rows = compareFamilies(s, h)
    expect(rows).toHaveLength(10)
    for (const r of rows) expect(r.years).toHaveLength(2)
    const t = rows.find((r) => r.design.id === "meta7")!
    expect(t.total.internet).toBeGreaterThan(0)
    expect(t.years[0].nodes).toBe(2)
    expect(
      compareFamilies(h, s).find((r) => r.design.id === "meta7")!.years[0].nodes
    ).toBe(4)
    expect(JSON.stringify([s, h])).toBe(before)
  })
})
describe("Whole OCP systems", () => {
  const s = { ...legacyPlan().settings, demand: 100 }
  for (const [id, hosts, shelves, external, disks, cables, units] of [
    ["meta5", 2, 1, 0, 72, 0, 4],
    ["meta7", 1, 3, 2, 216, 4, 12],
    ["dx1", 1, 1, 1, 88, 4, 5],
    ["dx2", 2, 1, 1, 88, 4, 6],
    ["dx4", 4, 1, 1, 88, 4, 8],
  ] as const)
    it("counts each disk, chassis, host and cable once for " + id, () => {
      const d = referenceDesign(id)
      const y = project(d, s).years[0]
      const j = y.jbod!
      expect(y.nodes).toBe(hosts)
      expect(j).toMatchObject({ shelves, external, disks, cables })
      expect(j.ru).toBe(units + y.switches * d.model.cluster.switchRackUnits)
      expect(y.capacity).toBeCloseTo(((disks * 24 * 8) / 11) * 0.9)
      expect(y.ledger.equipment).toBeCloseTo(
        j.hostCost +
          j.enclosureCost +
          j.diskCost +
          j.attachmentCost +
          j.networkCost
      )
    })
  it("distinguishes shared chassis from host failure domains and rounds complete orders", () => {
    const d = referenceDesign("dx4")
    expect(project(d, { ...s, nodes: true }).years[0].jbod!.shelves).toBe(3)
    d.jbod.separateShelves = true
    expect(
      project(d, { ...s, nodes: true, batch: 2 }).years[0].jbod!.shelves
    ).toBe(12)
    d.jbod.spare = 1
    expect(project(d, s).reason).toContain("evenly")
    const t = referenceDesign("meta7")
    t.model.cluster.rackCapacityRU = 11
    expect(project(t, s).reason).toContain("rack")
  })
  it("scales the physical inventory with throughput and cost in the explorer", () => {
    const p = capacityPlan("hdd")
    expect(compare(p)[0].design.id).toBe("dx1")
    p.settings.read = 80
    expect(compare(p)[0].design.id).toBe("meta5")
    const r = compare(p)
    expect(r.every((v) => v.years[0].read >= 80)).toBe(true)
    const csv = planCsv(p, r)
    expect(csv).toContain("External JBODs")
    expect(csv).toContain("Spinning data HDDs")
    p.study.dimension = "media"
    const samples = explore(p)!.samples
    expect(samples[100].left).toBeGreaterThan(samples[0].left)
  })
  it("reduces power and media throughput for a cold duty schedule without losing capacity", () => {
    const d = referenceDesign("meta5")
    const warm = project(d, s).years[0]
    d.jbod.awake = 4
    const cold = project(d, s).years[0]
    expect(cold.capacity).toBe(warm.capacity)
    expect(cold.read).toBeCloseTo(4 * 0.26)
    expect(cold.iops).toBeCloseTo(4 * 180)
    expect(cold.kw).toBe(warm.kw)
    expect(cold.ledger.energy).toBeLessThan(warm.ledger.energy)
  })
})
describe("Expandable external JBOD", () => {
  it("orders and refreshes shelves independently of hosts, with raw licensing and retirement", () => {
    const d = jbodDesign(60, 3)
    d.jbod.install = 20
    d.jbod.disposal = 60
    d.model.software.monthlyPerRawTB = 1
    const s = {
      ...legacyPlan().settings,
      years: 4,
      curve: [500, 1200, 1200, 500],
      life: 2,
      wipe: 2,
      freight: 150,
    }
    const [a, b, c, e] = project(d, s).years
    expect([a, b, c, e].map((y) => y.nodes)).toEqual([1, 1, 1, 1])
    expect([a, b, c, e].map((y) => y.jbod!.shelves)).toEqual([1, 2, 2, 2])
    expect(b.ledger.software).toBe(120 * 24 * 12)
    expect(b.ledger.shipping).toBe(150)
    expect(b.ledger.install).toBe(20)
    expect(b.ledger.equipment).toBe(60 * 24 * 18 + 10000 + 240)
    expect(c.ledger.equipment).toBe(a.ledger.equipment)
    expect(e.jbod!.refreshed).toBe(1)
    expect(e.ledger.equipment).toBe(b.ledger.equipment)
    expect(e.ledger.retire).toBe(3 * (60 + 2 * 60))
  })
  it("derates hosts for ports, network, power and measured reads", () => {
    const d = jbodDesign(60, 3)
    const s = legacyPlan().settings
    expect(project(d, s).years[0].nodes).toBe(3)
    d.jbod.hbas = 1
    expect(project(d, s).years[0].nodes).toBe(6)
    d.measuredRead = 1
    expect(project(d, { ...s, read: 9 }).years[0].nodes).toBe(9)
    d.model.cluster.maxPowerKwPerRack = 0.5
    expect(project(d, s).reason).toContain("rack")
    d.jbod.links = 3
    expect(project(d, s).reason).toContain("ports")
  })
})
