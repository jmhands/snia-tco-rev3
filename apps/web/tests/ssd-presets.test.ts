import { describe, expect, it } from "bun:test"
import { dynamicLayout, calculateDurability } from "../src/lib/durability"
import { project, compare } from "../src/lib/lifecycle"
import {
  defaultPlan,
  decodePlan,
  encodePlan,
  ssdPresetDesign,
} from "../src/lib/planning"
import {
  SSD_PRESETS,
  calculateTco,
  solveServerCountForTargetTBe,
  normalizeModelToTargetTBe,
  buildMarkdownReport,
  decodeModelFromUrlParam,
  encodeModelToUrlParam,
} from "../src/lib/tco-model"
import { planCsv, report } from "../src/lib/decision"

describe("SSD systems", () => {
  const p = defaultPlan()
  const [ebox, ai] = SSD_PRESETS.map((v) => ssdPresetDesign(v))
  it("keeps 3 SLC drives out of the EBox's nine-drive pool and charges for all twelve", () => {
    const r = calculateTco(ebox.model)
    expect(r.rawCapacityPerServerTB).toBeCloseTo(552.96)
    expect(r.cacheRawCapacityTB).toBeCloseTo(4.8 * 23)
    expect(r.driveCapex).toBeCloseTo(23 * (552.96 * 160 + 4.8 * 1000))
    expect(r.aggregateMediaReadGBps).toBeCloseTo(9 * 7 * 23)
    expect(r.hostBandwidthPerServerGbps).toBe(800)
    expect(r.protectionFactor).toBeCloseTo(44 / 40)
    expect(r.effectiveCapacityTB).toBeCloseTo(((23 * 552.96 * 40) / 44) * 0.9)
    expect(buildMarkdownReport(ebox.model, r)).toContain("Dynamic EC 40+4")
  })
  it("scales QLC stripes with domains, keeps one out and caps at 150", () => {
    for (const [n, data] of [
      [8, 10],
      [12, 18],
      [23, 40],
      [32, 58],
      [75, 144],
      [76, 146],
      [100, 146],
      [512, 146],
    ]) {
      const layout = dynamicLayout(n)
      expect(layout.dataShards).toBe(data)
      expect(layout.parityShards).toBe(4)
      expect(
        calculateDurability(layout, 0.005, 24, {
          serverCount: n,
          totalDrives: n * 9,
          failureDomain: "server",
        }).isTopologyValid
      ).toBe(true)
      const model = structuredClone(ebox.model)
      model.cluster.serverCount = n
      const result = calculateTco(model)
      expect(result.protectionDataShards).toBe(data)
      expect(
        solveServerCountForTargetTBe(ebox.model, result.effectiveCapacityTB)
          .serverCount
      ).toBe(n)
      expect(
        solveServerCountForTargetTBe(
          ebox.model,
          result.effectiveCapacityTB + 0.01
        ).feasible
      ).toBe(n < 512)
      expect(
        solveServerCountForTargetTBe(
          ebox.model,
          result.effectiveCapacityTB + 0.01
        ).serverCount
      ).toBe(n + 1)
    }
  })
  it("uses the purchased fleet in each year and reconciles with Calculator", () => {
    const r = project(ebox, p.settings)
    expect(r.years.map((y) => y.nodes)).toEqual([23, 25, 27, 29, 32])
    expect(r.years.map((y) => y.capacityEc)).toEqual([
      "40+4",
      "44+4",
      "48+4",
      "52+4",
      "58+4",
    ])
    for (const y of r.years) {
      const m = normalizeModelToTargetTBe(ebox.model, y.demand)
      expect(m.cluster.serverCount).toBe(y.nodes)
      expect(calculateTco(m).effectiveCapacityTB).toBeCloseTo(y.capacity, 7)
      m.cluster.serverCount--
      expect(calculateTco(m).effectiveCapacityTB).toBeLessThan(y.demand)
    }
    const r2 = project(ebox, {
      ...p.settings,
      batch: 4,
      years: 3,
      curve: [10000, 14641, 1000],
    })
    expect(r2.years.map((y) => y.capacityEc)).toEqual(["42+4", "58+4", "58+4"])
    expect(r2.years[1].capacity).toBe(r2.years[2].capacity)
    expect(
      project(ebox, { ...p.settings, upfront: true }).years.every(
        (y) => y.capacityEc === "58+4"
      )
    ).toBe(true)
  })
  it("uses separate EC for persistent writes and sizes to buffer endurance", () => {
    const s = {
      ...p.settings,
      demand: 1,
      read: 0,
      iops: 0,
      growth: 0,
      years: 1,
      daily: 100,
    }
    for (const [nodes, shards] of [
      [8, 6],
      [10, 8],
      [12, 10],
      [32, 10],
    ]) {
      const y = project(ebox, { ...s, batch: nodes }).years[0]
      expect(y.bufferEc).toBe(shards + "+2")
      expect(y.endurance!.bufferTB).toBeCloseTo((100 * (shards + 2)) / shards)
      expect(y.endurance!.capacityTB).toBeCloseTo(
        (100 * (nodes - 1)) / (nodes - 3)
      )
    }
    const y = project(ebox, { ...s, daily: 5000 }).years[0]
    expect(y.limit).toBe("Buffer endurance")
    expect(y.nodes).toBe(25)
    expect(y.endurance!.bufferDwpd).toBeCloseTo(50)
    expect(y.endurance!.capacityDwpd).toBeLessThan(0.58)
    expect(project(ebox, { ...s, nodes: true }).reason).toContain("two shards")
    expect(project(ebox, { ...s, demand: 1e8 }).reason).toContain("512")
    expect(project(ebox, { ...s, parity: 5 }).reason).toContain("parity")
  })
  it("makes the AI working set usable and limits throughput to the four NICs", () => {
    const r = calculateTco(ai.model)
    expect(r.cacheDriveCount).toBe(0)
    expect(r.rawCapacityPerServerTB).toBeCloseTo(204.8)
    expect(ai.dwpd).toBe(3)
    expect(r.effectiveClusterBandwidthGBps).toBe(68 * 200)
    const y = project(ai, p.settings).years[0]
    expect(y.nodes).toBe(68)
    expect(y.read).toBeCloseTo(68 * 200 * 0.9)
    expect(y.capacityEc).toBeUndefined()
  })
  it("keeps policy, hardware, and cost through deep links, CSV and reports", () => {
    const m = decodeModelFromUrlParam(encodeModelToUrlParam(ebox.model))!
    expect(calculateTco(m)).toEqual(calculateTco(ebox.model))
    const copy = decodePlan(encodePlan(p))
    const rows = compare(copy)
    expect(rows.map((r) => r.gross)).toEqual(compare(p).map((r) => r.gross))
    expect(rows.find((r) => r.design.id === ebox.id)?.design.buffer).toEqual(
      ebox.buffer
    )
    for (const text of [report(copy, rows, null), planCsv(copy, rows)]) {
      expect(text).toContain("40+4")
      expect(text).toContain("58+4")
      expect(text).toContain("10+2")
    }
    expect(encodePlan(p).length).toBeLessThan(63000)
  })
})
