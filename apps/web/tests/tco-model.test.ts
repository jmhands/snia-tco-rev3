import { describe, expect, it } from "bun:test"

import {
  calculateDurability,
  formatDurabilityPercentage,
  getProtectionLayout,
} from "../src/lib/durability"
import {
  DEFAULT_MODEL,
  REFERENCE_SCENARIOS,
  buildMarkdownReport,
  calculateSensitivity,
  calculateTco,
  decodeModelFromUrlParam,
  encodeModelToUrlParam,
  escapeCsv,
  normalizeModelToTargetTBe,
  sanitizeModel,
  solveServerCountForTargetTBe,
} from "../src/lib/tco-model"

describe("SNIA TCO Model & Durability Engine", () => {
  it("calculates the exact Rev 1 baseline TCO and capacity bridge", () => {
    const results = calculateTco(DEFAULT_MODEL)

    // 12 servers * 24 drives * 15.36 TB = 4423.68 TB raw
    expect(results.totalDrives).toBe(288)
    expect(results.nvmeDriveCount).toBe(288)
    expect(results.hddDriveCount).toBe(0)
    expect(results.rawCapacityTB).toBeCloseTo(4423.68, 2)

    // RAID 6 (8+2) -> protection factor 1.25 -> 3538.944 TB protected
    expect(results.protectionFactor).toBeCloseTo(1.25, 4)
    expect(results.protectedCapacityTB).toBeCloseTo(3538.944, 3)

    // 1.5x reduction -> 5308.416 TBe; 90% utilization -> 4777.5744 TBe
    expect(results.dataReducedCapacityTB).toBeCloseTo(5308.416, 3)
    expect(results.effectiveCapacityTB).toBeCloseTo(4777.5744, 3)

    // 800G switch breakout for 12 * 4 = 48 host 200G ports (4:1 breakout -> 12 switch ports across 2 switches)
    expect(results.totalHostPorts).toBe(48)
    expect(results.switchBreakoutFactor).toBe(4)
    expect(results.usedSwitchPorts).toBe(12)
    expect(results.availableSwitchPorts).toBe(128)
    expect(results.isLinkSpeedMismatch).toBe(false)
    expect(results.rackCount).toBe(1) // 28 RU <= 42 RU and 18.2 kW <= 20 kW

    // Nominal TCO equals NPV TCO when discount rate and residual value are 0%
    expect(results.npvTco).toBeCloseTo(results.tco, 2)
    expect(results.annualCosts).toHaveLength(6) // Acquire + Years 1..5
  })

  it("models Nearline Hard Drives (HDD) and hybrid NVMe cache + HDD capacity tiers accurately", () => {
    const hddScenario = REFERENCE_SCENARIOS.find(
      (s) => s.id === "preset-nearline-hdd-24tb"
    )!
    const hddResults = calculateTco(hddScenario.model)

    expect(hddResults.hddDriveCount).toBe(720) // 12 servers * 60 drives
    expect(hddResults.nvmeDriveCount).toBe(0)
    expect(hddResults.rawCapacityTB).toBe(17280) // 720 * 24 TB
    expect(hddResults.hddCapex).toBe(17280 * 18)

    const hybridScenario = REFERENCE_SCENARIOS.find(
      (s) => s.id === "preset-hybrid-nvme-hdd"
    )!
    const hybridResults = calculateTco(hybridScenario.model)

    // 8 NVMe drives/server marked as cache tier; 36 HDD drives/server as capacity pool
    expect(hybridResults.nvmeDriveCount).toBe(96) // 12 * 8
    expect(hybridResults.hddDriveCount).toBe(432) // 12 * 36
    expect(hybridResults.cacheDriveCount).toBe(96)
    expect(hybridResults.capacityDriveCount).toBe(432)
    expect(hybridResults.totalDrives).toBe(528)
    expect(hybridResults.rawCapacityTB).toBe(432 * 24)
    expect(hybridResults.cacheRawCapacityTB).toBeCloseTo(96 * 15.36, 2)
    // Capacity pool AFR should reflect the HDD capacity tier (0.95%), not diluted by cache SSDs
    expect(hybridResults.weightedAfrPercent).toBeCloseTo(0.95, 2)
  })

  it("detects 400G switch vs 800G host NIC mismatch and down-negotiates bandwidth", () => {
    const mismatched = sanitizeModel({
      ...structuredClone(DEFAULT_MODEL),
      server: { ...DEFAULT_MODEL.server, nicSpeedGbps: 800 },
      cluster: { ...DEFAULT_MODEL.cluster, switchSpeedGbps: 400 },
    })
    const results = calculateTco(mismatched)

    expect(results.isLinkSpeedMismatch).toBe(true)
    expect(results.negotiatedNicSpeedGbps).toBe(400)
    expect(results.hostBandwidthPerServerGbps).toBe(
      results.hostPortsPerServer * 400
    )
    expect(results.switchBreakoutFactor).toBe(1)
  })

  it("computes power-constrained rack counts when peak kW exceeds per-rack power limit", () => {
    const powerLimited = sanitizeModel({
      ...structuredClone(DEFAULT_MODEL),
      cluster: {
        ...DEFAULT_MODEL.cluster,
        serverCount: 16, // 36 RU fits in 1x 42U rack, but peak power ~22.6 kW > 12 kW/rack
        rackCapacityRU: 42,
        maxPowerKwPerRack: 12,
      },
    })
    const results = calculateTco(powerLimited)

    expect(results.ruRackCount).toBe(1)
    expect(results.powerRackCount).toBe(2)
    expect(results.rackCount).toBe(2)
    expect(results.rackLimitingFactor).toBe("power")
  })

  it("applies NPV discount rate (WACC), residual value credit, and negative salvage bar", () => {
    const discountedModel = sanitizeModel({
      ...structuredClone(DEFAULT_MODEL),
      opex: {
        ...DEFAULT_MODEL.opex,
        discountRatePercent: 8,
        residualValuePercent: 10,
      },
    })
    const results = calculateTco(discountedModel)

    expect(results.residualValueCredit).toBeCloseTo(
      results.hardwareCapex * 0.1,
      2
    )
    expect(results.netHardwareCapex).toBeCloseTo(
      results.hardwareCapex * 0.9,
      2
    )
    expect(results.npvTco).toBeLessThan(results.tco)
    expect(results.npvPerEffectiveTBMonth).toBeLessThan(
      results.tcoPerEffectiveTBMonth
    )
    const finalYear = results.annualCosts[results.annualCosts.length - 1]!
    expect(finalYear.residualCreditBar).toBeCloseTo(
      -results.residualValueCredit,
      2
    )
  })

  it("goal-seeks server count for target TBe and normalizes scenarios to equal capacity", () => {
    const targetTBe = 10000 // 10 PBe
    const solved = solveServerCountForTargetTBe(DEFAULT_MODEL, targetTBe)
    expect(solved.serverCount).toBe(26) // ~398.13 TBe/node -> ceil(10000/398.13) = 26

    const normalized = normalizeModelToTargetTBe(DEFAULT_MODEL, targetTBe)
    const normalizedResults = calculateTco(normalized)
    expect(normalizedResults.effectiveCapacityTB).toBeGreaterThanOrEqual(
      targetTBe
    )
    expect(normalized.cluster.switchCount).toBeGreaterThanOrEqual(
      normalizedResults.minimumSwitchCount
    )
  })

  it("produces sorted Tornado sensitivity swings and a clean Markdown report", () => {
    const sensitivity = calculateSensitivity(DEFAULT_MODEL)
    expect(sensitivity.length).toBeGreaterThan(3)
    for (let i = 1; i < sensitivity.length; i += 1) {
      expect(sensitivity[i - 1]!.spread).toBeGreaterThanOrEqual(
        sensitivity[i]!.spread
      )
    }

    const report = buildMarkdownReport(DEFAULT_MODEL, calculateTco(DEFAULT_MODEL))
    expect(report).toContain("# SNIA Storage TCO Lab — Executive Summary")
    expect(report).toContain("Cost / Effective TB / Month")
  })

  it("handles zero-drive models without NaN or Infinity across all outputs", () => {
    const emptyServer = sanitizeModel({
      ...structuredClone(DEFAULT_MODEL),
      server: { ...DEFAULT_MODEL.server, driveAllocations: [] },
    })
    const results = calculateTco(emptyServer)

    expect(results.totalDrives).toBe(0)
    expect(results.rawCapacityTB).toBe(0)
    expect(results.tcoPerEffectiveTBMonth).toBe(0)
    expect(Number.isFinite(results.tco)).toBe(true)
    expect(Number.isFinite(results.costPerGBpsRead)).toBe(true)
    expect(Number.isFinite(results.wattsPerEffectiveTB)).toBe(true)
    expect(Number.isFinite(results.iopsPerEffectiveTB)).toBe(true)
  })

  it("validates all 4 built-in reference scenarios produce valid, finite TCO results", () => {
    for (const scenario of REFERENCE_SCENARIOS) {
      const results = calculateTco(scenario.model)
      expect(results.effectiveCapacityTB).toBeGreaterThan(0)
      expect(results.tco).toBeGreaterThan(0)
      expect(results.tcoPerEffectiveTBMonth).toBeGreaterThan(0)
      expect(results.effectiveClusterBandwidthGBps).toBeGreaterThan(0)
    }
  })

  it("sanitizes malformed models, round-trips URL encoding, and hardens CSV formula injection", () => {
    const fallback = sanitizeModel(null)
    expect(fallback.cluster.serverCount).toBe(DEFAULT_MODEL.cluster.serverCount)

    const partial = sanitizeModel({
      drives: [{ medium: "HDD", capacityTB: 30, costPerTB: 20 }],
      cluster: { serverCount: -5, switchPorts: 32, switchSpeedGbps: 400 },
    })
    expect(partial.drives[0]?.medium).toBe("HDD")
    expect(partial.cluster.serverCount).toBe(1)
    expect(partial.cluster.switchPorts).toBe(32)
    expect(partial.cluster.switchSpeedGbps).toBe(400)

    const encoded = encodeModelToUrlParam(partial)
    const decoded = decodeModelFromUrlParam(encoded)
    expect(decoded).not.toBeNull()
    expect(decoded?.drives[0]?.capacityTB).toBe(30)
    expect(decoded?.cluster.switchPorts).toBe(32)

    // CSV formula injection defense
    expect(escapeCsv("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)")
    expect(escapeCsv("+cmd|' /C calc'!A0")).toBe("'+cmd|' /C calc'!A0")
    expect(escapeCsv("@IMPORTXML")).toBe("'@IMPORTXML")
    expect(escapeCsv(-1234.5)).toBe("-1234.5")
  })

  it("computes single-set and fleet-wide durability and validates failure domains", () => {
    const layout = getProtectionLayout("raid6", 8, 2)
    expect(layout.totalShards).toBe(10)

    const valid = calculateDurability(layout, 0.0044, 24, {
      totalDrives: 288,
      serverCount: 12,
      failureDomain: "server",
    })
    expect(valid.isTopologyValid).toBe(true)
    expect(valid.topologyWarning).toBeNull()
    expect(valid.protectionSetCount).toBeCloseTo(28.8, 2)
    expect(valid.clusterAnnualLossRate).toBeGreaterThan(valid.annualLossRate)
    expect(valid.formattedPercentage.endsWith("%")).toBe(true)

    const invalidNodes = calculateDurability(layout, 0.0044, 24, {
      totalDrives: 144,
      serverCount: 6,
      failureDomain: "server",
    })
    expect(invalidNodes.isTopologyValid).toBe(false)
    expect(invalidNodes.topologyWarning).toContain("at least 10 servers")

    expect(formatDurabilityPercentage(0.015, 1)).toBe("98.50%")
  })
})
