import { describe, expect, it } from "bun:test"
import { compare, project } from "../src/lib/lifecycle"
import {
  defaultPlan,
  legacyPlan,
  parsePlan,
  encodePlan,
  decodePlan,
} from "../src/lib/planning"
import { bufferedCopy, bufferTier, bufferInputs } from "../src/lib/write-buffer"
import { planCsv, report } from "../src/lib/decision"
import { calculateTco } from "../src/lib/tco-model"

describe("SSD write buffer", () => {
  // A fixed fleet isolates the per-bay cost and endurance effects.
  const p = { ...defaultPlan(), settings: legacyPlan().settings }
  const source = { ...p.designs[1], dwpd: 0.05, p99: 1, measuredRead: 2 }
  const settings = { ...p.settings, demand: 500, daily: 400 }
  function sample(destagePercent = 100, dwpd = 100) {
    const d = bufferedCopy(source)
    d.buffer = bufferInputs({ destagePercent, dwpd })
    return d
  }
  it("reuses bays and charges for buffer hardware, power and raw licenses without adding usable capacity", () => {
    const d = sample()
    const t = bufferTier(d.model)!
    expect(t.count).toBe(2)
    expect(d.p99 + d.measuredRead).toBe(0)
    expect(source.model.server.driveAllocations[0].count).toBe(24)
    const r = calculateTco(d.model)
    expect(r.drivesPerServer).toBe(24)
    expect(r.rawCapacityPerServerTB).toBeCloseTo(22 * 61.44)
    expect(r.cacheRawCapacityTB).toBeCloseTo(8 * 2 * 1.6)
    const copy = structuredClone(d)
    copy.model.server.driveAllocations.pop()
    const a = project(d, p.settings),
      b = project(copy, p.settings)
    expect(b.reason).toContain("buffer")
    delete copy.buffer
    const c = project(copy, p.settings)
    const n = a.years[0].nodes
    expect(a.years[0].capacity).toBe(c.years[0].capacity)
    expect(a.total.equipment - c.total.equipment).toBeCloseTo(n * 2 * 1600)
    expect(a.total.energy).toBeGreaterThan(c.total.energy)
    expect(a.total.software - c.total.software).toBeCloseTo(n * 3.2 * 3 * 60)
    expect(
      project(d, { ...p.settings, excludeCache: true }).total.software
    ).toBeCloseTo(c.total.software)
  })
  it("does not assume savings and counts protection and copies at their respective tiers", () => {
    const original = project(source, settings).years[0]
    const full = project(sample(), settings).years[0]
    const half = project(sample(50), settings).years[0]
    expect(full.endurance!.capacityTB).toBe(original.endurance!.capacityTB)
    expect(full.nodes).toBe(8)
    expect(half.nodes).toBe(4)
    expect(half.endurance!.capacityTB).toBeCloseTo((200 * 8) / 6)
    expect(half.endurance!.bufferTB).toBe(800)
    expect(half.endurance!.bufferDwpd).toBeCloseTo(62.5)
    expect(half.endurance!.capacityDwpd).toBeLessThan(source.dwpd)
    expect(
      project(sample(50), { ...settings, reduction: 3 }).years[0].endurance
    ).toEqual(half.endurance)
  })
  it("screens both ratings and enforces buffer throughput and endurance", () => {
    const d = sample(50, 10)
    const y = project(d, settings).years[0]
    expect(y.nodes).toBe(25)
    expect(y.limit).toBe("Buffer endurance")
    expect(project(sample(50, 0), settings).reason).toContain(
      "Buffer SSD endurance"
    )
    expect(project({ ...d, dwpd: 0 }, settings).reason).toContain(
      "Capacity SSD endurance"
    )
    bufferTier(d.model)!.drive.writeMBps = 100
    expect(project(d, settings).years[0].limit).toBe("Buffer write bandwidth")
    d.buffer!.copies = 3
    expect(project(d, settings).reason).toContain("own SSD")
  })
  it("preserves assumptions in shared plans and decisions and rejects phantom cache", () => {
    const d = sample(50)
    const plan = { ...p, designs: [source, d], settings }
    const copy = decodePlan(encodePlan(plan))
    expect(copy.designs[1].buffer).toEqual(d.buffer)
    const results = compare(copy)
    expect(results.map((r) => r.gross)).toEqual(
      compare(plan).map((r) => r.gross)
    )
    expect(report(copy, results, null)).toContain("50% forwarded")
    expect(planCsv(copy, results)).toContain("Buffer DWPD required")
    expect(() =>
      parsePlan({ ...p, designs: [{ ...source, buffer: d.buffer }] })
    ).toThrow()
    expect(bufferInputs({ destagePercent: 0, copies: 99 })).toEqual({
      destagePercent: 1,
      copies: 3,
      dwpd: 0,
    })
  })
})
