import { describe, expect, it } from "bun:test"
import { compare, project, lines } from "../src/lib/lifecycle"
import {
  defaultPlan,
  parsePlan,
  encodePlan,
  decodePlan,
} from "../src/lib/planning"
import {
  decisionText,
  explore,
  stress,
  planCsv,
  report,
} from "../src/lib/decision"
import {
  calculateTco,
  solveServerCountForTargetTBe,
  normalizeModelToTargetTBe,
} from "../src/lib/tco-model"

describe("Storage planner", () => {
  it("keeps current Rev 1 costs and separates demand from paid capacity", () => {
    const p = defaultPlan()
    const [tlc, qlc] = p.designs.map((d) => project(d, p.settings))
    expect(tlc.gross).toBeCloseTo(4260960.80512, 5)
    expect(tlc.unit).toBeCloseTo(14.86, 2)
    expect(qlc.unit).toBeCloseTo(11.56, 2)
    expect(qlc.sizedUnit).toBeCloseTo(9.25, 2)
    expect(qlc.years[0].capacity / p.settings.demand).toBeCloseTo(1.25)
    expect(qlc.years[0].nodes).toBe(4)
  })
  it("charges additions once and recurring expenses on installed nodes", () => {
    const p = defaultPlan()
    const d = p.designs[1]
    const annual = project(d, { ...p.settings, growth: 20, lead: 3 })
    const upfront = project(d, { ...p.settings, growth: 20, upfront: true })
    expect(annual.years.map((y) => y.nodes)).toEqual([4, 4, 5, 6, 7])
    expect(annual.years.map((y) => y.added)).toEqual([4, 0, 1, 1, 1])
    expect(annual.years[2].orderMonth).toBe(21)
    expect(annual.gross).toBeCloseTo(4535898.34, 2)
    expect(upfront.gross).toBeCloseTo(5137556.35, 2)
    expect(annual.total.equipment).toBeCloseTo(upfront.total.equipment)
    expect(annual.total.software).toBeLessThan(upfront.total.software)
  })
  it("keeps previous purchases through a demand dip and respects order batches", () => {
    const p = defaultPlan()
    const r = project(p.designs[0], {
      ...p.settings,
      years: 3,
      curve: [400, 4000, 1000],
      batch: 4,
    })
    expect(r.years.map((y) => y.nodes)).toEqual([4, 12, 12])
    expect(r.unit).toBeCloseTo(r.gross / (5400 * 12))
  })
  it("reconciles the ledger, categories and present value with purchases and refresh", () => {
    const p = defaultPlan()
    Object.assign(p.settings, {
      growth: 20,
      life: 2,
      trend: -8,
      residual: 12,
      discount: 7,
      migration: 100,
      labor: 50,
      transfer: 1,
      dual: 15,
      overlap: 2000,
      disposal: 300,
      wipe: 5,
      spares: 5,
      freight: 45,
      tax: 2,
      refresh: 500,
    })
    const r = project(p.designs[1], p.settings)
    expect(r.years.map((y) => y.refreshed)).toEqual([0, 0, 4, 0, 5])
    expect(r.years[1].ledger.overlap).toBe(6000)
    expect(r.total.retire).toBe((4 + 5 + 7) * (300 + 24 * 5))
    expect(r.gross).toBeCloseTo(
      r.parts.reduce((a, b) => a + b, 0),
      6
    )
    expect(r.gross).toBeCloseTo(
      r.years.reduce((a, y) => a + y.gross, 0),
      6
    )
    for (const k of lines)
      expect(r.total[k]).toBeCloseTo(
        r.years.reduce((a, y) => a + y.ledger[k], 0),
        6
      )
    expect(r.net).toBeCloseTo(r.gross - r.total.equipment * 0.12, 6)
    expect(r.npv).toBeLessThan(r.net)
  })
  it("matches the fixed financial engine for a static fleet", () => {
    const p = defaultPlan()
    const d = p.designs[0]
    const m = d.model
    m.opex.discountRatePercent = 9
    m.opex.residualValuePercent = 10
    m.software.upfrontPerServer = 2000
    const r = project(d, { ...p.settings, discount: 9, residual: 10 })
    expect(r.npv).toBeCloseTo(calculateTco(m).npvTco, 5)
  })
  it("accounts for covered media, bundled energy, site billing and optional outages", () => {
    const p = defaultPlan()
    const d = p.designs[0]
    const s = {
      ...p.settings,
      demand: 14 * 398.1312,
      incidents: 2,
      downtime: 3,
      impact: 1000,
    }
    const r = project(d, s)
    const alt = project(d, {
      ...s,
      flat: true,
      covered: true,
      bundled: true,
      risk: true,
    })
    expect(r.total.internet).toBe(1200000)
    expect(alt.total.internet).toBe(600000)
    expect(alt.total.energy).toBe(0)
    expect(alt.total.replacement).toBeCloseTo(14 * 24 * 0.0044 * 5 * 100)
    expect(r.total.outage).toBe(0)
    expect(alt.total.outage).toBe(30000)
    expect(project(d, { ...s, demand: 13 * 398.1312 }).years[0].racks).toBe(1)
  })
  it("sizes capacity media independently of the cache tier", () => {
    const p = defaultPlan()
    const d = p.designs[3]
    const r = project(d, p.settings)
    expect(r.years[0].read).toBeCloseTo(6 * 36 * 0.26)
    expect(
      r.total.software -
        project(d, { ...p.settings, excludeCache: true }).total.software
    ).toBeCloseTo(6 * 8 * 15.36 * 2 * 60)
    expect(calculateTco(d.model).aggregateMediaReadGBps).toBeCloseTo(
      12 * 36 * 0.26
    )
  })
  it("enforces read, IOPS, write mix, latency, endurance, power and reserve limits", () => {
    const p = defaultPlan()
    const [tlc, , hdd] = p.designs
    expect(
      project(hdd, { ...p.settings, read: 78, reserve: 50 }).years[0].nodes
    ).toBe(10)
    expect(
      project(hdd, { ...p.settings, iops: 54000, writes: 100 }).years[0].nodes
    ).toBe(7)
    expect(project(tlc, { ...p.settings, latency: 2 }).reason).toContain("p99")
    expect(
      project({ ...tlc, p99: 1 }, { ...p.settings, latency: 2 }).reason
    ).toBe("")
    expect(project(tlc, { ...p.settings, daily: 100 }).reason).toContain(
      "endurance"
    )
    expect(
      project({ ...tlc, dwpd: 1 }, { ...p.settings, daily: 5000 }).years[0]
        .nodes
    ).toBe(17)
    expect(project(hdd, { ...p.settings, powerLimit: 10 }).reason).toContain(
      "kW"
    )
    expect(
      project(hdd, { ...p.settings, read: 200, rackLimit: 1 }).reason
    ).toContain("racks")
  })
  it("rejects impossible placement, empty and unreachable configurations", () => {
    const p = defaultPlan()
    const d = p.designs[1]
    d.model.workload.failureDomain = "server"
    expect(project(d, p.settings).years[0].nodes).toBe(8)
    expect(solveServerCountForTargetTBe(d.model, 1).serverCount).toBe(8)
    expect(solveServerCountForTargetTBe(d.model, 1e8).feasible).toBe(false)
    expect(normalizeModelToTargetTBe(d.model, 1e8)).toEqual(d.model)
    d.model.cluster.switchCount = 4097
    expect(project(d, p.settings).reason).toContain("fabric")
    d.model.cluster.switchCount = 2
    d.model.cluster.maxPowerKwPerRack = 1
    expect(project(d, p.settings).reason).toContain("rack")
    d.model.server.driveAllocations = []
    expect(project(d, p.settings).reason).toContain("capacity")
    p.settings.demand = 1e8
    expect(compare(p).every((v) => v.reason)).toBe(true)
    expect(decisionText(compare(p))).toContain("No design")
  })
  it("detects the crossover at a rack boundary and honors the input range", () => {
    const p = defaultPlan()
    const analysis = explore(p)!
    expect(analysis.crossings[0].after.x).toBeCloseTo(140.4, 4)
    expect(analysis.crossings[0].before.nodes).toEqual([4, 9])
    expect(analysis.crossings[0].after.nodes).toEqual([4, 10])
    p.study.high = 120
    expect(explore(p)?.crossings).toHaveLength(0)
    p.study.dimension = "media"
    p.study.high = 500
    // Under preset licenses, even free QLC media does not beat the HDD plan.
    expect(explore(p)?.samples[0].delta).toBeCloseTo(236124.57568, 4)
    expect(explore(p)?.crossings).toHaveLength(0)
    p.study.second = p.designs[0].id
    expect(explore(p)?.crossings[0].after.x).toBeCloseTo(296.63746, 4)
  })
  it("stress tests all corners, excluding unverified latency and handling ties", () => {
    const p = defaultPlan()
    p.settings.spread = 0
    const result = stress(p)
    expect(result.stats[2].wins).toBe(16)
    expect(result.stats[2].low).toBe(result.stats[2].high)
    p.settings.latency = 1
    expect(stress(p).misses).toBe(16)
  })
  it("round-trips versioned snapshots and protects original defaults", () => {
    const p = defaultPlan()
    p.designs[0].name = "=SUM(2,3)"
    p.notes.labor = {
      source: "Équipe de Montréal",
      date: "2026-01-01",
      confidence: "Confirmed",
    }
    const copy = decodePlan(encodePlan(p))
    expect(compare(copy).map((r) => r.unit)).toEqual(
      compare(p).map((r) => r.unit)
    )
    expect(copy.notes).toEqual(p.notes)
    expect(planCsv(copy, compare(copy))).toContain("'=SUM(2,3)")
    expect(report(copy, compare(copy), explore(copy))).toContain("140.4")
    expect(defaultPlan().designs[0].name).toBe("TLC flash")
    expect(() => parsePlan({ ...p, version: 2 })).toThrow()
    expect(() => parsePlan({ ...p, designs: [] })).toThrow()
    expect(parsePlan({ ...p, settings: { years: 10000 } }).settings.years).toBe(
      20
    )
  })
  it("reconciles 480 preset plans with independently priced annual configurations", () => {
    for (const demand of [1000, 4777.5744, 10000])
      for (const growth of [0, 10, 20, 30])
        for (const read of [0, 100, 200, 400, 600])
          for (const upfront of [true, false]) {
            const p = defaultPlan()
            Object.assign(p.settings, { demand, growth, read, upfront })
            for (const r of compare(p)) {
              expect(r.reason).toBe("")
              const model = r.design.model
              const cost = r.years.reduce((total, y) => {
                const fixed = calculateTco({
                  ...model,
                  cluster: {
                    ...model.cluster,
                    serverCount: y.nodes,
                    switchCount: y.switches,
                  },
                })
                expect(y.capacity + 1e-7).toBeGreaterThanOrEqual(y.demand)
                expect(y.read + 1e-7).toBeGreaterThanOrEqual(read)
                return (
                  total +
                  fixed.annualCosts[1].total +
                  (y.year === 5 ? fixed.hardwareCapex : 0) +
                  (y.racks - fixed.rackCount) * 120000
                )
              }, 0)
              expect(r.gross).toBeCloseTo(cost, 4)
            }
          }
  })
})
