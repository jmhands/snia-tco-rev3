import { describe, expect, it } from "bun:test"
import {
  capacityAllocations,
  lastCapacity,
  splitCache,
} from "../src/lib/drive-tiers"
import { planningSection, readRoute, routeUrl } from "../src/lib/navigation"
import {
  calculatorSsdModel,
  defaultPlan,
  encodePlan,
  decodePlan,
} from "../src/lib/planning"
import { compare, project } from "../src/lib/lifecycle"
import { planCsv } from "../src/lib/decision"
import {
  DEFAULT_MODEL,
  REFERENCE_SCENARIOS,
  SECTION_META,
  calculateTco,
  sanitizeModel,
  encodeModelToUrlParam,
  decodeModelFromUrlParam,
  type SectionId,
} from "../src/lib/tco-model"

describe("Calculator and Planner navigation", () => {
  const url = (path: string) => new URL(path, "https://example.test/")
  it("defaults to Calculator and preserves legacy scenario and planner links", () => {
    for (const path of [
      "/",
      "/#unknown",
      "/?s=sample",
      "/?family=hdd&s=sample#summary",
    ]) {
      expect(readRoute(url(path))).toEqual({
        section: "summary",
        planning: false,
      })
    }
    for (const path of [
      "/?family=ssd",
      "/?family=hdd",
      "/#compare?plan=sample",
    ]) {
      expect(readRoute(url(path))).toEqual({
        section: "compare",
        planning: true,
      })
    }
    expect(readRoute(url("/#drive?plan=sample"))).toEqual({
      section: "drive",
      planning: true,
    })
  })
  it("keeps shared copies isolated across every section and clears the HDD flag on return", () => {
    const base = url("/?copy=123&family=hdd#plan")
    for (const id of Object.keys(SECTION_META) as SectionId[]) {
      const hdd = routeUrl(base, id, "hdd")
      expect(readRoute(hdd)).toEqual({ section: id, planning: true })
      const next = routeUrl(hdd, id, planningSection(id) ? "ssd" : undefined)
      expect(next.searchParams.get("copy")).toBe("123")
      expect(next.searchParams.get("family")).toBe(
        planningSection(id) ? "ssd" : null
      )
      expect(readRoute(next)).toEqual({
        section: id,
        planning: planningSection(id),
      })
    }
  })
})

describe("Cache / metadata allocation", () => {
  const first = DEFAULT_MODEL.server.driveAllocations[0]
  it("splits the default server into 22 capacity and 2 cache drives and survives sharing", () => {
    const before = calculateTco(DEFAULT_MODEL)
    const m = splitCache(DEFAULT_MODEL, first.driveId, 2)
    expect(first.count).toBe(24)
    expect(m.server.driveAllocations.map((a) => a.count)).toEqual([22, 2])
    expect(m.drives.at(-1)?.id).not.toBe(first.driveId)
    const after = calculateTco(m)
    expect(after.effectiveCapacityTB).toBeCloseTo(
      (before.effectiveCapacityTB * 22) / 24,
      7
    )
    expect(after.tcoPerEffectiveTBMonth).toBeCloseTo(
      (before.tcoPerEffectiveTBMonth * 24) / 22,
      7
    )
    expect(
      calculateTco(decodeModelFromUrlParam(encodeModelToUrlParam(m))!)
    ).toEqual(after)
  })
  it("retains equipment, power and cost for each reference design across bay counts", () => {
    for (const { model } of REFERENCE_SCENARIOS) {
      const m = structuredClone(model)
      const [source] = capacityAllocations(m)
      for (const count of [2, 8, 24, 60, 108]) {
        source.count = count
        const before = calculateTco(m)
        for (const n of new Set([1, Math.floor(count / 2), count - 1])) {
          const after = calculateTco(splitCache(m, source.driveId, n))
          expect(after.totalDrives).toBe(before.totalDrives)
          expect(after.cacheDriveCount).toBe(
            before.cacheDriveCount + n * m.cluster.serverCount
          )
          expect(after.capacityDriveCount).toBe(
            (count - n) * m.cluster.serverCount
          )
          expect(after.hardwareCapex).toBeCloseTo(before.hardwareCapex, 6)
          expect(after.tco).toBeCloseTo(before.tco, 6)
          expect(after.averageItPowerWatts).toBeCloseTo(
            before.averageItPowerWatts,
            6
          )
          expect(after.tcoPerEffectiveTBMonth).toBeGreaterThan(0)
        }
      }
    }
  })
  it("rejects invalid quantities and protects the last installed capacity tier", () => {
    const id = first.driveId
    for (const quantity of [-1, 0, 1.25, 24, 25, NaN])
      expect(() => splitCache(DEFAULT_MODEL, id, quantity)).toThrow()
    expect(() => splitCache(DEFAULT_MODEL, "absent", 1)).toThrow()
    const m = splitCache(DEFAULT_MODEL, id, 23)
    const cache = m.server.driveAllocations[1]
    expect(() => splitCache(m, id, 1)).toThrow()
    expect(() => splitCache(m, cache.driveId, 1)).toThrow()
    expect(lastCapacity(m, id)).toBe(true)
    expect(lastCapacity(m, cache.driveId)).toBe(false)
    cache.role = "capacity"
    expect(lastCapacity(m, id)).toBe(false)
    cache.count = 0
    expect(lastCapacity(m, id)).toBe(true)
  })
  it("gives repeated profiles in old snapshots independent tier controls", () => {
    const m = structuredClone(DEFAULT_MODEL)
    m.server.driveAllocations.push({ ...first, role: "cache", count: 2 })
    const restored = sanitizeModel(m)
    expect(restored.server.driveAllocations[1].driveId).not.toBe(first.driveId)
    expect(calculateTco(restored).tco).toBeCloseTo(calculateTco(m).tco, 7)
    expect(
      calculateTco(splitCache(restored, first.driveId, 2)).cacheDriveCount
    ).toBe(4 * m.cluster.serverCount)
  })
  it("never ranks a legacy cache-only design or imports it as an SSD snapshot", () => {
    const p = defaultPlan()
    const d = p.designs[0]
    d.model.server.driveAllocations[0].role = "cache"
    expect(capacityAllocations(d.model)).toHaveLength(0)
    expect(calculatorSsdModel(d.model)).toBeNull()
    expect(project(d, p.settings).reason).toContain("capacity")
    expect(compare(p)[0].design.id).not.toBe(d.id)
  })
  it("filters unused HDD profiles and rejects installed HDDs for SSD planning", () => {
    const m = splitCache(DEFAULT_MODEL, first.driveId, 2)
    const hdd = REFERENCE_SCENARIOS[2].model.drives[0]
    m.drives.push(hdd)
    expect(calculatorSsdModel(m)?.drives).toHaveLength(2)
    expect(m.drives).toHaveLength(3)
    m.server.driveAllocations[1].driveId = hdd.id
    expect(calculatorSsdModel(m)).toBeNull()
    expect(calculatorSsdModel(REFERENCE_SCENARIOS[3].model)).toBeNull()
  })
  it("projects a split through plan links and CSV and respects cache licensing", () => {
    const plan = defaultPlan()
    const m = splitCache(DEFAULT_MODEL, first.driveId, 2)
    m.software = { ...m.software, monthlyPerRawTB: 1 }
    plan.designs[0].model = m
    const p = decodePlan(encodePlan(plan))
    const d = p.designs[0]
    const r = project(d, p.settings)
    expect(r.unit).toBeGreaterThan(0)
    const excluded = project(d, { ...p.settings, excludeCache: true })
    expect(excluded.total.software).toBeLessThan(r.total.software)
    expect(excluded.total.equipment).toBe(r.total.equipment)
    expect(planCsv(p, compare(p))).not.toMatch(/NaN|Infinity/)
  })
})
