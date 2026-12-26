import { describe, expect, it } from "bun:test"
import { compare, compareFamilies } from "../src/lib/lifecycle"
import {
  defaultPlan,
  legacyPlan,
  parsePlan,
  upgradeReferencePlan,
  applyStarterWorkload,
  decodePlan,
  encodePlan,
} from "../src/lib/planning"
import { calculateTco, DEFAULT_MODEL } from "../src/lib/tco-model"

describe("10 PB starting workloads", () => {
  for (const family of ["ssd", "hdd"] as const) {
    it("meets demand and performance every year for " + family, () => {
      const p = defaultPlan(family)
      const s = p.settings
      expect(s).toMatchObject({
        demand: 10000,
        growth: 10,
        years: 5,
        reduction: 1,
        reserve: 10,
        block: 4,
        writes: 20,
        daily: 0,
        latency: 0,
        read: family === "ssd" ? 100 : 20,
        iops: family === "ssd" ? 1000000 : 25000,
      })
      const other = defaultPlan(family === "ssd" ? "hdd" : "ssd")
      for (const r of [...compare(p), ...compareFamilies(p, other)]) {
        expect(r.reason).toBeFalsy()
        expect(r.years).toHaveLength(5)
        expect(r.unit).toBeGreaterThan(0)
        expect(r.years[4].demand).toBeCloseTo(14641)
        for (const y of r.years) {
          expect(y.capacity).toBeGreaterThanOrEqual(y.demand)
          expect(y.read).toBeGreaterThanOrEqual(s.read)
          expect(y.iops).toBeGreaterThanOrEqual(s.iops)
        }
      }
    })
    it("updates only untouched local examples for " + family, () => {
      const previous = defaultPlan(family)
      if (family === "ssd") previous.designs = previous.designs.slice(0, 3)
      expect(upgradeReferencePlan(parsePlan(previous)).designs.length).toBe(5)
      const old = { ...previous, settings: legacyPlan().settings }
      const stored = parsePlan(JSON.parse(JSON.stringify(old)))
      expect(upgradeReferencePlan(stored).settings.demand).toBe(10000)
      expect(decodePlan(encodePlan(old)).settings.demand).toBe(4777.5744)
      for (const custom of [
        { ...old, settings: { ...old.settings, growth: 3 } },
        {
          ...old,
          designs: [
            { ...old.designs[0], name: "My hardware" },
            ...old.designs.slice(1),
          ],
        },
        { ...old, study: { ...old.study, high: 200 } },
        ...(family === "hdd"
          ? [{ ...old, selectedDesign: old.designs[1].id }]
          : []),
      ]) {
        const parsed = parsePlan(custom)
        expect(upgradeReferencePlan(parsed)).toEqual(parsed)
      }
    })
  }
  it("applies example inputs without discarding hardware, pricing or unrelated evidence", () => {
    const p = defaultPlan("hdd")
    p.settings.curve = [100, 200, 300, 400, 500]
    p.settings.growth = 0
    p.settings.discount = 8
    p.settings.read = 72
    p.notes.discount = p.notes.read = {
      confidence: "Measured",
      source: "User",
      date: "",
    }
    const next = applyStarterWorkload(p)
    expect(next.settings).toMatchObject({
      growth: 10,
      curve: [],
      read: 20,
      discount: 8,
    })
    expect(next.designs).toEqual(p.designs)
    expect(next.notes.discount).toEqual(p.notes.discount)
    expect(next.notes.read).toBeUndefined()
    expect(p.notes.read).toBeDefined()
    expect(p.settings.curve).toHaveLength(5)
    expect(calculateTco(DEFAULT_MODEL).effectiveCapacityTB).toBeCloseTo(
      4777.5744
    )
  })
})
