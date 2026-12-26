import { useMemo, useState } from "react"
import {
  AlertTriangleIcon,
  ArrowRightIcon,
  BookmarkPlusIcon,
  ChevronDownIcon,
  CircuitBoardIcon,
  Clock3Icon,
  CopyIcon,
  DatabaseIcon,
  GaugeIcon,
  GitCompareArrowsIcon,
  HardDriveIcon,
  Layers3Icon,
  NetworkIcon,
  PrinterIcon,
  ReceiptTextIcon,
  ScaleIcon,
  ServerIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  ZapIcon,
} from "lucide-react"
import {
  Bar,
  BarChart,
  CartesianGrid,
  Label,
  Pie,
  PieChart,
  ReferenceLine,
  XAxis,
  YAxis,
} from "recharts"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@workspace/ui/components/chart"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import { Progress } from "@workspace/ui/components/progress"
import { toast } from "@workspace/ui/components/sonner"
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"

import { SummaryMetric } from "@/components/fields/model-fields"
import { calculateDurability, getProtectionLayout } from "@/lib/durability"
import {
  buildMarkdownReport,
  calculateSensitivity,
  calculateTco,
  formatCapacity,
  formatCompactCurrency,
  formatCurrency,
  formatEffectiveCapacity,
  formatIops,
  formatPower,
  formatThroughput,
  normalizeModelToTargetTBe,
  solveServerCountForTargetTBe,
  type SavedScenario,
  type SectionId,
  type TcoModel,
  type TcoResults,
} from "@/lib/tco-model"

const chartConfig = {
  hardware: { label: "Hardware", color: "var(--chart-1)" },
  energy: { label: "Energy", color: "var(--chart-2)" },
  facilities: { label: "Colocation", color: "var(--chart-4)" },
  network: { label: "Internet bandwidth", color: "var(--chart-5)" },
  software: { label: "Software", color: "var(--chart-3)" },
  operations: {
    label: "Support & operations",
    color: "var(--muted-foreground)",
  },
} satisfies ChartConfig

const annualChartConfig = {
  hardware: { label: "Hardware CapEx", color: "var(--chart-1)" },
  software: { label: "Software", color: "var(--chart-3)" },
  operations: { label: "OpEx", color: "var(--chart-2)" },
  residualCreditBar: { label: "Salvage credit", color: "var(--chart-4)" },
} satisfies ChartConfig

const sensitivityChartConfig = {
  lowDelta: { label: "Favorable (-20%)", color: "var(--chart-4)" },
  highDelta: { label: "Unfavorable (+20%)", color: "var(--chart-3)" },
} satisfies ChartConfig

function formatDeltaPercent(
  current: number,
  baseline: number,
  lowerIsBetter = true
) {
  if (!baseline || Math.abs(current - baseline) < 1e-6) return null
  const pct = ((current - baseline) / baseline) * 100
  const sign = pct > 0 ? "+" : ""
  const isFavorable = lowerIsBetter ? pct < 0 : pct > 0
  return {
    text: `${sign}${pct.toFixed(1)}%`,
    variant: (isFavorable ? "default" : "secondary") as "default" | "secondary",
  }
}

export function SummaryPage({
  results,
  model,
  scenarios = [],
  comparisonScenario,
  onCompareScenario,
  onLoadScenario,
  onSaveScenario,
  onModelChange,
  onSectionChange,
}: {
  results: TcoResults
  model: TcoModel
  scenarios?: SavedScenario[]
  comparisonScenario?: SavedScenario | null
  onCompareScenario?: (id: string | null) => void
  onLoadScenario?: (scenario: SavedScenario) => void
  onSaveScenario?: (customName?: string) => void
  onModelChange: (model: TcoModel) => void
  onSectionChange: (section: SectionId) => void
}) {
  const [requested, setNormalizeComparison] = useState(false)
  const hasCapacity = results.capacityDriveCount > 0
  const canSize =
    comparisonScenario &&
    solveServerCountForTargetTBe(
      comparisonScenario.model,
      results.effectiveCapacityTB
    ).feasible
  const normalizeComparison = Boolean(requested && canSize)
  const termMonths = model.workload.termYears * 12

  const comparisonModel = useMemo(() => {
    if (!comparisonScenario) return null
    if (!normalizeComparison || results.effectiveCapacityTB <= 0) {
      return comparisonScenario.model
    }
    return normalizeModelToTargetTBe(
      {
        ...comparisonScenario.model,
        workload: {
          ...comparisonScenario.model.workload,
          termYears: model.workload.termYears,
        },
      },
      results.effectiveCapacityTB
    )
  }, [
    comparisonScenario,
    normalizeComparison,
    results.effectiveCapacityTB,
    model.workload.termYears,
  ])

  const comparisonResults = useMemo(
    () => (comparisonModel ? calculateTco(comparisonModel) : null),
    [comparisonModel]
  )

  const sensitivityData = useMemo(
    () => (hasCapacity ? calculateSensitivity(model) : []),
    [hasCapacity, model]
  )

  const discountRatePercent = model.opex.discountRatePercent ?? 0
  const residualValuePercent = model.opex.residualValuePercent ?? 0

  const protectionLayout = getProtectionLayout(
    model.workload.protectionScheme,
    model.workload.dataShards,
    model.workload.parityShards,
    model.cluster.serverCount
  )
  const durability = calculateDurability(
    protectionLayout,
    results.weightedAfrPercent / 100,
    model.workload.rebuildTimeHours,
    {
      totalDrives: results.capacityDriveCount,
      serverCount: model.cluster.serverCount,
      failureDomain: model.workload.failureDomain ?? "drive",
    }
  )

  const comparisonDurability = useMemo(() => {
    if (!comparisonModel || !comparisonResults) return null
    const layout = getProtectionLayout(
      comparisonModel.workload.protectionScheme,
      comparisonModel.workload.dataShards,
      comparisonModel.workload.parityShards,
      comparisonModel.cluster.serverCount
    )
    return calculateDurability(
      layout,
      comparisonResults.weightedAfrPercent / 100,
      comparisonModel.workload.rebuildTimeHours,
      {
        totalDrives:
          comparisonResults.capacityDriveCount || comparisonResults.totalDrives,
        serverCount: comparisonModel.cluster.serverCount,
        failureDomain: comparisonModel.workload.failureDomain ?? "drive",
      }
    )
  }, [comparisonModel, comparisonResults])

  const isSwitchUnderprovisioned =
    model.cluster.switchCount < results.minimumSwitchCount
  const hasComparisonTermMismatch = Boolean(
    comparisonModel &&
    comparisonModel.workload.termYears !== model.workload.termYears
  )

  const tcoMixData = results.categories.map((category) => ({
    ...category,
    fill: `var(--color-${category.key})`,
  }))
  const effectiveCapexTotal =
    residualValuePercent > 0 ? results.netHardwareCapex : results.hardwareCapex
  const effectiveCapexPerTbMonth =
    results.effectiveCapacityTB && termMonths
      ? effectiveCapexTotal / (results.effectiveCapacityTB * termMonths)
      : 0
  const costPerEffectiveTbBreakdown = [
    {
      key: "capex",
      label:
        residualValuePercent > 0
          ? "Net depreciated hardware CapEx"
          : "Depreciated hardware CapEx",
      description:
        residualValuePercent > 0
          ? `Hardware acquisition minus ${residualValuePercent}% residual credit (${formatCompactCurrency(results.residualValueCredit)}) over ${termMonths} months.`
          : `Drive, server, and fabric acquisition spread evenly over ${termMonths} months.`,
      total: effectiveCapexTotal,
      perEffectiveTbMonth: effectiveCapexPerTbMonth,
    },
    {
      key: "opex",
      label: "OpEx",
      description:
        "Energy, colocation, internet, replacements, support, and administration.",
      total: results.operationsTotal,
      perEffectiveTbMonth: results.operationsPerEffectiveTBMonth,
    },
    {
      key: "software",
      label: "Software",
      description:
        "Upfront and recurring licenses priced from raw capacity, cores, and servers.",
      total: results.softwareTotal,
      perEffectiveTbMonth: results.softwarePerEffectiveTBMonth,
    },
  ]

  const tcoDelta = comparisonResults
    ? formatDeltaPercent(results.tco, comparisonResults.tco, true)
    : null
  const comparisonUnit = comparisonResults
    ? normalizeComparison
      ? comparisonResults.tco / (results.effectiveCapacityTB * termMonths)
      : comparisonResults.tcoPerEffectiveTBMonth
    : 0
  const unitCostDelta = comparisonResults
    ? formatDeltaPercent(results.tcoPerEffectiveTBMonth, comparisonUnit, true)
    : null
  const capacityDelta = comparisonResults
    ? formatDeltaPercent(
        results.effectiveCapacityTB,
        comparisonResults.effectiveCapacityTB,
        false
      )
    : null
  const powerDelta = comparisonResults
    ? formatDeltaPercent(
        results.averageItPowerWatts,
        comparisonResults.averageItPowerWatts,
        true
      )
    : null

  const copyMarkdownReport = () => {
    const markdown = buildMarkdownReport(
      model,
      results,
      comparisonScenario && comparisonResults
        ? {
            scenario: comparisonScenario,
            results: comparisonResults,
            normalized: normalizeComparison,
          }
        : null
    )
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(markdown).then(
        () => toast.success("Markdown executive report copied to clipboard"),
        () => toast.error("Could not access clipboard")
      )
    } else {
      toast.error("Clipboard API unavailable in this browser")
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="relative overflow-hidden rounded-xl border bg-card p-6 shadow-sm sm:p-8">
        <div className="absolute -top-16 -right-16 size-52 rounded-full bg-primary/10 blur-3xl print:hidden" />
        <div className="relative flex max-w-4xl flex-col gap-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="gap-1">
              <SparklesIcon data-icon="inline-start" />
              SNIA 2.0 model · enhanced
            </Badge>
            {!results.totalDrives ? null : results.nvmeDriveCount > 0 &&
              results.hddDriveCount > 0 ? (
              <Badge variant="secondary">Hybrid NVMe + HDD</Badge>
            ) : results.hddDriveCount > 0 ? (
              <Badge variant="secondary">Enterprise HDD</Badge>
            ) : (
              <Badge variant="secondary">All-Flash NVMe</Badge>
            )}
            {results.cacheDriveCount > 0 ? (
              <Badge variant="outline">
                {formatCapacity(results.cacheRawCapacityTB)} cache tier
              </Badge>
            ) : null}
          </div>
          <div className="flex flex-col gap-3">
            <h1 className="max-w-3xl font-heading text-3xl font-semibold tracking-tight text-balance sm:text-5xl">
              See the economics behind every effective terabyte.
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
              A transparent storage TCO model spanning NVMe and HDD media, node
              design, cluster fabric, workload efficiency, performance envelope,
              software, and operations.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <Button onClick={() => onSectionChange("drive")}>
              {hasCapacity ? "Tune the model" : "Configure drives"}
              <ArrowRightIcon data-icon="inline-end" />
            </Button>
            {onSaveScenario ? (
              <Button variant="outline" onClick={() => onSaveScenario()}>
                <BookmarkPlusIcon data-icon="inline-start" />
                Save scenario
              </Button>
            ) : null}
            {hasCapacity && scenarios.length && onCompareScenario ? (
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="outline" />}>
                  <GitCompareArrowsIcon data-icon="inline-start" />
                  {comparisonScenario
                    ? `Comparing vs. ${comparisonScenario.name}`
                    : "Compare scenario"}
                  <ChevronDownIcon data-icon="inline-end" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-80">
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>
                      Select baseline for side-by-side comparison
                    </DropdownMenuLabel>
                    {scenarios.map((scenario) => (
                      <DropdownMenuItem
                        key={scenario.id}
                        onClick={() =>
                          onCompareScenario(
                            comparisonScenario?.id === scenario.id
                              ? null
                              : scenario.id
                          )
                        }
                      >
                        <GitCompareArrowsIcon />
                        <span className="flex min-w-0 flex-col gap-0.5">
                          <span className="truncate font-medium">
                            {scenario.name}
                          </span>
                          <span className="truncate text-[0.625rem] text-muted-foreground">
                            {scenario.description}
                          </span>
                        </span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuGroup>
                  {comparisonScenario ? (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => onCompareScenario(null)}>
                        Clear comparison
                      </DropdownMenuItem>
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
            <Button
              variant="outline"
              disabled={!hasCapacity}
              onClick={copyMarkdownReport}
            >
              <CopyIcon data-icon="inline-start" />
              Copy Markdown
            </Button>
            <Button variant="outline" onClick={() => window.print()}>
              <PrinterIcon data-icon="inline-start" />
              Print / PDF
            </Button>
            <Badge variant="outline" className="font-mono">
              {model.workload.termYears}-YEAR TERM
            </Badge>
            <Badge variant="outline" className="font-mono">
              {model.cluster.serverCount} NODES
            </Badge>
          </div>
        </div>
      </div>

      {isSwitchUnderprovisioned ||
      results.isLinkSpeedMismatch ||
      (hasCapacity && !durability.isTopologyValid) ? (
        <Card className="border-amber-500/40 bg-amber-500/5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
              <AlertTriangleIcon />
              Architecture & topology advisories
            </CardTitle>
            <CardDescription>
              One or more physical constraints in the current configuration need
              attention.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-xs">
            {results.isLinkSpeedMismatch ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-background/80 p-2.5">
                <span>
                  Link speed mismatch: host NICs are{" "}
                  <strong>{model.server.nicSpeedGbps}G</strong> but switches are{" "}
                  <strong>{results.switchSpeedGbps}G</strong>. Host ports are
                  down-negotiated to{" "}
                  <strong>{results.negotiatedNicSpeedGbps}G</strong>.
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    onModelChange({
                      ...model,
                      cluster: { ...model.cluster, switchSpeedGbps: 800 },
                    })
                  }
                >
                  Upgrade switches to 800G
                </Button>
              </div>
            ) : null}
            {isSwitchUnderprovisioned ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-background/80 p-2.5">
                <span>
                  Switch fabric underprovisioned: {results.totalHostPorts} ×{" "}
                  {results.negotiatedNicSpeedGbps}G host ports require{" "}
                  <strong>{results.usedSwitchPorts}</strong>{" "}
                  {results.switchSpeedGbps}G switch ports (
                  {results.availableSwitchPorts} installed across{" "}
                  {model.cluster.switchCount} switches).
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    onModelChange({
                      ...model,
                      cluster: {
                        ...model.cluster,
                        switchCount: results.minimumSwitchCount,
                      },
                    })
                  }
                >
                  Auto-size to {results.minimumSwitchCount} switches
                </Button>
              </div>
            ) : null}
            {hasCapacity &&
            !durability.isTopologyValid &&
            durability.topologyWarning ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-background/80 p-2.5">
                <span>{durability.topologyWarning}</span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onSectionChange("workload")}
                >
                  Review protection layout
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryMetric
          label="Utilized effective capacity"
          value={formatEffectiveCapacity(results.effectiveCapacityTB)}
          hint={`${formatCapacity(results.rawCapacityTB)} raw pool after protection, reduction, and utilization.`}
          deltaBadge={
            capacityDelta ? (
              <Badge variant={capacityDelta.variant} className="font-mono">
                {capacityDelta.text}
              </Badge>
            ) : undefined
          }
          icon={DatabaseIcon}
        />
        <SummaryMetric
          label={`${model.workload.termYears}-year TCO`}
          value={formatCompactCurrency(results.tco)}
          hint={
            discountRatePercent > 0 || residualValuePercent > 0
              ? `NPV: ${formatCompactCurrency(results.npvTco)} (${discountRatePercent}% WACC, ${residualValuePercent}% salvage).`
              : `${results.capexPercent.toFixed(0)}% acquired upfront; ${formatCompactCurrency(results.annualizedTco)} annualized.`
          }
          deltaBadge={
            tcoDelta ? (
              <Badge variant={tcoDelta.variant} className="font-mono">
                {tcoDelta.text}
              </Badge>
            ) : undefined
          }
          icon={ReceiptTextIcon}
        />
        <SummaryMetric
          label="Cost / effective TB / mo"
          value={
            hasCapacity
              ? formatCurrency(results.tcoPerEffectiveTBMonth, 2)
              : "—"
          }
          hint={
            !hasCapacity
              ? "Unit costs appear once the capacity pool is configured."
              : discountRatePercent > 0 || residualValuePercent > 0
                ? `NPV: ${formatCurrency(results.npvPerEffectiveTBMonth, 2)} / TBe / mo (${formatCurrency(results.tcoPerEffectiveTB, 2)} nominal term).`
                : `${formatCurrency(results.tcoPerEffectiveTB, 2)} per effective TB across the full term.`
          }
          deltaBadge={
            unitCostDelta ? (
              <Badge variant={unitCostDelta.variant} className="font-mono">
                {unitCostDelta.text}
              </Badge>
            ) : undefined
          }
          icon={GaugeIcon}
        />
        <SummaryMetric
          label="Average IT power"
          value={formatPower(results.averageItPowerWatts)}
          hint={`${Math.round(results.annualEnergyKwh).toLocaleString()} kWh annually${hasCapacity ? ` · ${results.wattsPerEffectiveTB.toFixed(2)} W / TBe` : ""}.`}
          deltaBadge={
            powerDelta ? (
              <Badge variant={powerDelta.variant} className="font-mono">
                {powerDelta.text}
              </Badge>
            ) : undefined
          }
          icon={ZapIcon}
        />
      </div>

      {comparisonScenario && comparisonResults && comparisonModel ? (
        <Card className="border-primary/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <GitCompareArrowsIcon />
              Scenario comparison vs. {comparisonScenario.name}
            </CardTitle>
            <CardDescription>
              {comparisonScenario.description}
              {normalizeComparison
                ? ` · Scaled to ${comparisonModel.cluster.serverCount} nodes for the active term. Capacity above demand: ${formatEffectiveCapacity(Math.max(0, comparisonResults.effectiveCapacityTB - results.effectiveCapacityTB))}. Unit costs use the active demand.`
                : ""}
            </CardDescription>
            <CardAction>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant={normalizeComparison ? "default" : "outline"}
                  disabled={!canSize}
                  onClick={() => setNormalizeComparison((prev) => !prev)}
                  title="Auto-scale comparison baseline server count to meet the active demand"
                >
                  <ScaleIcon data-icon="inline-start" />
                  {normalizeComparison
                    ? "Sized to demand"
                    : canSize
                      ? "Size to demand"
                      : "Cannot size to demand"}
                </Button>
                {onLoadScenario ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onLoadScenario(comparisonScenario)}
                  >
                    Load baseline
                  </Button>
                ) : null}
                {onCompareScenario ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => onCompareScenario(null)}
                  >
                    Dismiss
                  </Button>
                ) : null}
              </div>
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {hasComparisonTermMismatch ? (
              <div className="flex items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-700 dark:text-amber-300">
                <AlertTriangleIcon className="size-4 shrink-0" />
                <span>
                  Term mismatch: active model is{" "}
                  <strong>{model.workload.termYears} years</strong> while{" "}
                  {comparisonScenario.name} is{" "}
                  <strong>{comparisonModel.workload.termYears} years</strong>.
                  Compare $/TBe/month for a term-normalized view.
                </span>
              </div>
            ) : null}
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Metric</TableHead>
                  <TableHead className="text-right">Active model</TableHead>
                  <TableHead className="text-right">
                    {comparisonScenario.name}
                    {normalizeComparison
                      ? ` (${comparisonModel.cluster.serverCount} nodes)`
                      : ""}
                  </TableHead>
                  <TableHead className="text-right">Delta</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[
                  {
                    label: "Total cost of ownership",
                    current: formatCurrency(results.tco),
                    base: formatCurrency(comparisonResults.tco),
                    delta: formatDeltaPercent(
                      results.tco,
                      comparisonResults.tco,
                      true
                    ),
                  },
                  ...(discountRatePercent > 0 ||
                  residualValuePercent > 0 ||
                  (comparisonModel.opex.discountRatePercent ?? 0) > 0 ||
                  (comparisonModel.opex.residualValuePercent ?? 0) > 0
                    ? [
                        {
                          label: "Discounted NPV TCO",
                          current: formatCurrency(results.npvTco),
                          base: formatCurrency(comparisonResults.npvTco),
                          delta: formatDeltaPercent(
                            results.npvTco,
                            comparisonResults.npvTco,
                            true
                          ),
                        },
                      ]
                    : []),
                  {
                    label: normalizeComparison
                      ? "Cost / demanded TBe / month"
                      : "Cost / effective TB / month",
                    current: formatCurrency(results.tcoPerEffectiveTBMonth, 2),
                    base: formatCurrency(comparisonUnit, 2),
                    delta: formatDeltaPercent(
                      results.tcoPerEffectiveTBMonth,
                      comparisonUnit,
                      true
                    ),
                  },
                  {
                    label: "Utilized effective capacity",
                    current: formatEffectiveCapacity(
                      results.effectiveCapacityTB
                    ),
                    base: formatEffectiveCapacity(
                      comparisonResults.effectiveCapacityTB
                    ),
                    delta: formatDeltaPercent(
                      results.effectiveCapacityTB,
                      comparisonResults.effectiveCapacityTB,
                      false
                    ),
                  },
                  {
                    label: "Hardware CapEx",
                    current: formatCurrency(results.hardwareCapex),
                    base: formatCurrency(comparisonResults.hardwareCapex),
                    delta: formatDeltaPercent(
                      results.hardwareCapex,
                      comparisonResults.hardwareCapex,
                      true
                    ),
                  },
                  {
                    label: "Operating expense (OpEx)",
                    current: formatCurrency(results.operationsTotal),
                    base: formatCurrency(comparisonResults.operationsTotal),
                    delta: formatDeltaPercent(
                      results.operationsTotal,
                      comparisonResults.operationsTotal,
                      true
                    ),
                  },
                  {
                    label: "Effective read throughput",
                    current: formatThroughput(
                      results.effectiveClusterBandwidthGBps
                    ),
                    base: formatThroughput(
                      comparisonResults.effectiveClusterBandwidthGBps
                    ),
                    delta: formatDeltaPercent(
                      results.effectiveClusterBandwidthGBps,
                      comparisonResults.effectiveClusterBandwidthGBps,
                      false
                    ),
                  },
                  {
                    label: "Random IOPS / TBe",
                    current: `${Math.round(results.iopsPerEffectiveTB).toLocaleString()} IOPS/TBe`,
                    base: `${Math.round(comparisonResults.iopsPerEffectiveTB).toLocaleString()} IOPS/TBe`,
                    delta: formatDeltaPercent(
                      results.iopsPerEffectiveTB,
                      comparisonResults.iopsPerEffectiveTB,
                      false
                    ),
                  },
                  {
                    label: "Annual durability (set / fleet)",
                    current: `${durability.nines >= 15 ? "15+" : durability.nines} / ${durability.clusterNines >= 15 ? "15+" : durability.clusterNines} nines`,
                    base: comparisonDurability
                      ? `${comparisonDurability.nines >= 15 ? "15+" : comparisonDurability.nines} / ${comparisonDurability.clusterNines >= 15 ? "15+" : comparisonDurability.clusterNines} nines`
                      : "—",
                    delta: null,
                  },
                  {
                    label: "Peak provisioned power",
                    current: `${results.provisionedPowerKw.toFixed(2)} kW`,
                    base: `${comparisonResults.provisionedPowerKw.toFixed(2)} kW`,
                    delta: formatDeltaPercent(
                      results.provisionedPowerKw,
                      comparisonResults.provisionedPowerKw,
                      true
                    ),
                  },
                  {
                    label: "Rack footprint",
                    current: `${results.rackCount} ${results.rackCount === 1 ? "rack" : "racks"} (${results.totalRackUnits} RU)`,
                    base: `${comparisonResults.rackCount} ${comparisonResults.rackCount === 1 ? "rack" : "racks"} (${comparisonResults.totalRackUnits} RU)`,
                    delta: formatDeltaPercent(
                      results.rackCount,
                      comparisonResults.rackCount,
                      true
                    ),
                  },
                ].map((row) => (
                  <TableRow key={row.label}>
                    <TableCell className="font-medium">{row.label}</TableCell>
                    <TableCell className="text-right font-mono">
                      {row.current}
                    </TableCell>
                    <TableCell className="text-right font-mono text-muted-foreground">
                      {row.base}
                    </TableCell>
                    <TableCell className="text-right font-mono">
                      {row.delta ? (
                        <Badge variant={row.delta.variant}>
                          {row.delta.text}
                        </Badge>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}

      {hasCapacity && (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Performance & efficiency envelope</CardTitle>
              <CardDescription>
                Compare capacity-tier throughput, IOPS density, and power
                efficiency alongside $/TBe/month economics.
              </CardDescription>
              <CardAction>
                <Badge variant="outline" className="font-mono">
                  {results.wattsPerEffectiveTB.toFixed(2)} W / TBe
                </Badge>
              </CardAction>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Card size="sm" className="bg-muted/20">
                <CardHeader>
                  <CardDescription>Effective read bandwidth</CardDescription>
                  <CardTitle className="font-mono text-xl">
                    {formatThroughput(results.effectiveClusterBandwidthGBps)}
                  </CardTitle>
                </CardHeader>
                <CardContent className="font-mono text-[0.625rem] text-muted-foreground">
                  Media: {formatThroughput(results.aggregateMediaReadGBps)} ·
                  Fabric:{" "}
                  {formatThroughput(results.aggregateHostBandwidthGbps / 8)}
                </CardContent>
              </Card>
              <Card size="sm" className="bg-muted/20">
                <CardHeader>
                  <CardDescription>Aggregate media write</CardDescription>
                  <CardTitle className="font-mono text-xl">
                    {formatThroughput(results.aggregateMediaWriteGBps)}
                  </CardTitle>
                </CardHeader>
                <CardContent className="font-mono text-[0.625rem] text-muted-foreground">
                  {formatCurrency(results.costPerGBpsRead)} TCO / GB/s read
                </CardContent>
              </Card>
              <Card size="sm" className="bg-muted/20">
                <CardHeader>
                  <CardDescription>Cluster random IOPS</CardDescription>
                  <CardTitle className="font-mono text-xl">
                    {formatIops(results.aggregateRandomIops)}
                  </CardTitle>
                </CardHeader>
                <CardContent className="font-mono text-[0.625rem] text-muted-foreground">
                  {Math.round(results.iopsPerEffectiveTB).toLocaleString()} IOPS
                  / TBe
                </CardContent>
              </Card>
              <Card size="sm" className="bg-muted/20">
                <CardHeader>
                  <CardDescription>Rack & power efficiency</CardDescription>
                  <CardTitle className="font-mono text-xl">
                    {results.wattsPerEffectiveTB.toFixed(2)} W/TBe
                  </CardTitle>
                </CardHeader>
                <CardContent className="font-mono text-[0.625rem] text-muted-foreground">
                  {formatEffectiveCapacity(
                    results.effectiveCapacityTB / results.rackCount
                  )}{" "}
                  / rack ·{" "}
                  {results.rackLimitingFactor === "power" ? "Power" : "RU"}{" "}
                  limited
                </CardContent>
              </Card>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Cost per effective TB breakdown</CardTitle>
              <CardDescription>
                Hardware CapEx is straight-line depreciated across the
                deployment term, with OpEx and software shown separately.
              </CardDescription>
              <CardAction>
                <Badge variant="secondary">
                  {formatCurrency(results.tcoPerEffectiveTBMonth, 2)} / TBe / mo
                </Badge>
              </CardAction>
            </CardHeader>
            <CardContent className="grid gap-3 lg:grid-cols-3">
              {costPerEffectiveTbBreakdown.map((category) => {
                const totalBasis =
                  residualValuePercent > 0 ? results.netTco : results.tco
                const share = totalBasis
                  ? (category.total / totalBasis) * 100
                  : 0
                const termCostPerEffectiveTb = results.effectiveCapacityTB
                  ? category.total / results.effectiveCapacityTB
                  : 0

                return (
                  <Card size="sm" key={category.key}>
                    <CardHeader>
                      <CardTitle>{category.label}</CardTitle>
                      <CardDescription>{category.description}</CardDescription>
                      <CardAction>
                        <Badge variant="outline">{share.toFixed(0)}%</Badge>
                      </CardAction>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-3">
                      <div className="flex items-end justify-between gap-3">
                        <span className="font-mono text-2xl font-semibold tracking-tight">
                          {formatCurrency(category.perEffectiveTbMonth, 2)}
                        </span>
                        <span className="pb-1 text-[0.625rem] text-muted-foreground">
                          / TBe / month
                        </span>
                      </div>
                      <Progress
                        value={share}
                        aria-label={`${category.label} share of total cost`}
                      />
                    </CardContent>
                    <CardFooter className="flex-wrap justify-between gap-2 border-t text-[0.625rem] text-muted-foreground">
                      <span>
                        {formatCurrency(termCostPerEffectiveTb, 2)} / TBe over
                        term
                      </span>
                      <span className="font-mono">
                        {formatCompactCurrency(category.total)} total
                      </span>
                    </CardFooter>
                  </Card>
                )
              })}
            </CardContent>
            <CardFooter className="flex-wrap justify-between gap-2 border-t">
              <span className="text-muted-foreground">
                {residualValuePercent > 0
                  ? "Net depreciated hardware CapEx + OpEx + software"
                  : "Depreciated hardware CapEx + OpEx + software"}
              </span>
              <span className="font-mono font-semibold">
                {formatCurrency(
                  effectiveCapexPerTbMonth +
                    results.operationsPerEffectiveTBMonth +
                    results.softwarePerEffectiveTBMonth,
                  2
                )}{" "}
                / TBe / month
              </span>
            </CardFooter>
          </Card>
        </>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(18rem,0.6fr)]">
        <Card>
          <CardHeader>
            <CardTitle>Total-term TCO by section</CardTitle>
            <CardDescription>
              Every acquisition and recurring cost across the full{" "}
              {model.workload.termYears}-year term.
            </CardDescription>
            <CardAction>
              <Badge variant="secondary">
                {formatCompactCurrency(results.tco)} total
              </Badge>
            </CardAction>
          </CardHeader>
          <CardContent>
            <ChartContainer config={chartConfig} className="h-72 w-full">
              <PieChart accessibilityLayer>
                <ChartTooltip
                  cursor={false}
                  content={
                    <ChartTooltipContent
                      hideLabel
                      nameKey="key"
                      formatter={(value, _name, item) => {
                        const payload = item.payload as {
                          name?: string
                          fill?: string
                        }
                        const amount = Number(value)
                        const share = results.tco
                          ? (amount / results.tco) * 100
                          : 0

                        return (
                          <>
                            <span
                              className="size-2.5 shrink-0 rounded-[2px]"
                              style={{ backgroundColor: payload.fill }}
                            />
                            <span className="flex flex-1 items-center justify-between gap-4">
                              <span className="text-muted-foreground">
                                {payload.name}
                              </span>
                              <span className="font-mono font-medium tabular-nums">
                                {formatCompactCurrency(amount)} ·{" "}
                                {share.toFixed(0)}%
                              </span>
                            </span>
                          </>
                        )
                      }}
                    />
                  }
                />
                <Pie
                  data={tcoMixData}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={72}
                  outerRadius={112}
                  paddingAngle={2}
                  stroke="var(--card)"
                  strokeWidth={3}
                >
                  <Label
                    content={({ viewBox }) => {
                      if (!viewBox || !("cx" in viewBox) || !("cy" in viewBox))
                        return null

                      const centerX = Number(viewBox.cx)
                      const centerY = Number(viewBox.cy)

                      return (
                        <text
                          x={centerX}
                          y={centerY}
                          textAnchor="middle"
                          dominantBaseline="middle"
                        >
                          <tspan
                            x={centerX}
                            y={centerY - 5}
                            className="fill-foreground font-mono text-xl font-semibold"
                          >
                            {formatCompactCurrency(results.tco)}
                          </tspan>
                          <tspan
                            x={centerX}
                            y={centerY + 17}
                            className="fill-muted-foreground text-[0.625rem]"
                          >
                            {model.workload.termYears}-year TCO
                          </tspan>
                        </text>
                      )
                    }}
                  />
                </Pie>
              </PieChart>
            </ChartContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Cost mix</CardTitle>
            <CardDescription>
              Share of total cost by economic category.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {results.categories.map((category) => {
              const share = results.tco
                ? (category.value / results.tco) * 100
                : 0

              return (
                <div className="flex flex-col gap-2" key={category.key}>
                  <div className="flex items-center justify-between gap-3 text-xs font-medium">
                    <span>{category.name}</span>
                    <span className="font-mono text-muted-foreground">
                      {share.toFixed(0)}% ·{" "}
                      {formatCompactCurrency(category.value)}
                    </span>
                  </div>
                  <Progress
                    value={share}
                    aria-label={`${category.name} share of total cost`}
                  />
                </div>
              )
            })}
          </CardContent>
        </Card>
      </div>

      {sensitivityData.length ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <SlidersHorizontalIcon />
              ±20% TCO sensitivity analysis (Tornado chart)
            </CardTitle>
            <CardDescription>
              Change in $/TBe/month when each assumption shifts ±20% around the
              current baseline (
              {formatCurrency(results.tcoPerEffectiveTBMonth, 2)}
              /TBe/mo), ranked by largest impact.
            </CardDescription>
            <CardAction>
              <Badge variant="outline" className="font-mono">
                Top driver: {sensitivityData[0]!.label}
              </Badge>
            </CardAction>
          </CardHeader>
          <CardContent>
            <ChartContainer
              config={sensitivityChartConfig}
              className="h-64 w-full"
            >
              <BarChart
                data={sensitivityData}
                layout="vertical"
                margin={{ left: 24, right: 24 }}
                accessibilityLayer
              >
                <CartesianGrid horizontal={false} />
                <XAxis
                  type="number"
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(value) => {
                    const num = Number(value)
                    return `${num > 0 ? "+" : ""}${formatCurrency(num, 2)}`
                  }}
                />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={140}
                  tickLine={false}
                  axisLine={false}
                />
                <ReferenceLine x={0} stroke="var(--border)" />
                <ChartTooltip
                  content={
                    <ChartTooltipContent
                      formatter={(value, name) => {
                        const num = Number(value)
                        return (
                          <span className="flex flex-1 items-center justify-between gap-4">
                            <span className="text-muted-foreground">
                              {name === "lowDelta"
                                ? "Favorable swing"
                                : "Unfavorable swing"}
                            </span>
                            <span className="font-mono font-medium tabular-nums">
                              {num > 0 ? "+" : ""}
                              {formatCurrency(num, 2)} / TBe / mo
                            </span>
                          </span>
                        )
                      }}
                    />
                  }
                />
                <Bar
                  dataKey="lowDelta"
                  fill="var(--color-lowDelta)"
                  radius={[4, 0, 0, 4]}
                />
                <Bar
                  dataKey="highDelta"
                  fill="var(--color-highDelta)"
                  radius={[0, 4, 4, 0]}
                />
              </BarChart>
            </ChartContainer>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Annual cash-flow & NPV schedule</CardTitle>
          <CardDescription>
            Acquisition outlay followed by annual recurring software, operating
            expense, and optional end-of-term salvage credit.
          </CardDescription>
          <CardAction>
            <Badge variant="outline" className="font-mono">
              NPV: {formatCompactCurrency(results.npvTco)} (
              {discountRatePercent.toFixed(1)}% WACC)
            </Badge>
          </CardAction>
        </CardHeader>
        <CardContent className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <ChartContainer config={annualChartConfig} className="h-64 w-full">
            <BarChart
              data={results.annualCosts}
              stackOffset="sign"
              accessibilityLayer
            >
              <CartesianGrid vertical={false} />
              <XAxis
                dataKey="period"
                tickLine={false}
                axisLine={false}
                tickMargin={8}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                tickFormatter={(value) => formatCompactCurrency(Number(value))}
              />
              <ReferenceLine y={0} stroke="var(--border)" />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    formatter={(value, name) => (
                      <span className="flex flex-1 items-center justify-between gap-4">
                        <span className="text-muted-foreground capitalize">
                          {name === "residualCreditBar"
                            ? "Salvage credit"
                            : String(name)}
                        </span>
                        <span className="font-mono font-medium tabular-nums">
                          {formatCurrency(Number(value))}
                        </span>
                      </span>
                    )}
                  />
                }
              />
              <Bar
                dataKey="hardware"
                stackId="a"
                fill="var(--color-hardware)"
                radius={[0, 0, 0, 0]}
              />
              <Bar
                dataKey="software"
                stackId="a"
                fill="var(--color-software)"
                radius={[0, 0, 0, 0]}
              />
              <Bar
                dataKey="operations"
                stackId="a"
                fill="var(--color-operations)"
                radius={[4, 4, 0, 0]}
              />
              {results.residualValueCredit > 0 ? (
                <Bar
                  dataKey="residualCreditBar"
                  stackId="a"
                  fill="var(--color-residualCreditBar)"
                  radius={[0, 0, 4, 4]}
                />
              ) : null}
            </BarChart>
          </ChartContainer>

          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Period</TableHead>
                  <TableHead className="text-right">Hardware</TableHead>
                  <TableHead className="text-right">Software</TableHead>
                  <TableHead className="text-right">OpEx</TableHead>
                  <TableHead className="text-right">Discounted PV</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {results.annualCosts.map((item) => (
                  <TableRow key={item.period}>
                    <TableCell className="font-medium">{item.period}</TableCell>
                    <TableCell className="text-right font-mono">
                      {formatCompactCurrency(
                        item.hardware - item.residualCredit
                      )}
                    </TableCell>
                    <TableCell className="text-right font-mono">
                      {formatCompactCurrency(item.software)}
                    </TableCell>
                    <TableCell className="text-right font-mono">
                      {formatCompactCurrency(item.operations)}
                    </TableCell>
                    <TableCell className="text-right font-mono font-semibold">
                      {formatCompactCurrency(item.discountedTotal)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={4}>
                    Total present value (NPV TCO)
                  </TableCell>
                  <TableCell className="text-right font-mono">
                    {formatCurrency(results.npvTco)}
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <Card>
          <CardHeader>
            <CardTitle>Auditable cost ledger</CardTitle>
            <CardDescription>
              Every output is traceable to a visible configuration input.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Cost line</TableHead>
                  <TableHead>Basis</TableHead>
                  <TableHead className="text-right">Term total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[
                  [
                    "Drive acquisition",
                    `${results.totalDrives.toLocaleString()} drives (${results.nvmeDriveCount} NVMe, ${results.hddDriveCount} HDD${results.cacheDriveCount > 0 ? ` · ${results.cacheDriveCount} cache` : ""})`,
                    results.driveCapex,
                  ],
                  [
                    "Server acquisition",
                    `${model.cluster.serverCount} nodes`,
                    results.serverCapex,
                  ],
                  [
                    "Network acquisition",
                    `${model.cluster.switchCount} × ${results.switchPortsPerSwitch}-port ${results.switchSpeedGbps}G switches + interconnects`,
                    results.networkCapex,
                  ],
                  [
                    "Software licenses",
                    "Upfront + recurring",
                    results.softwareTotal,
                  ],
                  [
                    "Electricity",
                    `${Math.round(results.annualEnergyKwh).toLocaleString()} kWh / year`,
                    results.electricityTotal,
                  ],
                  [
                    "Colocation",
                    `${results.provisionedPowerKw.toFixed(2)} MAX kW × ${formatCurrency(model.opex.coloPerKwMonth)} / kW / mo`,
                    results.coloSpaceTotal,
                  ],
                  [
                    "Internet bandwidth",
                    `${model.opex.internetBandwidthGbps.toLocaleString()} Gb/s / rack × ${results.rackCount} ${results.rackCount === 1 ? "rack" : "racks"}`,
                    results.networkOpexTotal,
                  ],
                  [
                    "Support & operations",
                    "Replacement + support + admin",
                    results.replacementTotal +
                      results.supportTotal +
                      results.adminTotal,
                  ],
                  ...(results.residualValueCredit > 0
                    ? [
                        [
                          "Hardware residual / salvage credit",
                          `${residualValuePercent}% of hardware CapEx recovered at end of term`,
                          -results.residualValueCredit,
                        ] as const,
                      ]
                    : []),
                ].map(([name, basis, value]) => (
                  <TableRow key={String(name)}>
                    <TableCell className="font-medium">{name}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {basis}
                    </TableCell>
                    <TableCell className="text-right font-mono">
                      {formatCurrency(Number(value))}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={2}>
                    Gross total cost of ownership
                  </TableCell>
                  <TableCell className="text-right font-mono">
                    {formatCurrency(results.tco)}
                  </TableCell>
                </TableRow>
                {results.residualValueCredit > 0 || discountRatePercent > 0 ? (
                  <TableRow>
                    <TableCell colSpan={2}>
                      {discountRatePercent > 0
                        ? `Discounted NPV TCO (${discountRatePercent.toFixed(1)}% WACC${results.residualValueCredit > 0 ? `, ${residualValuePercent}% salvage` : ""})`
                        : `Net TCO after ${residualValuePercent}% hardware residual credit`}
                    </TableCell>
                    <TableCell className="text-right font-mono">
                      {formatCurrency(
                        discountRatePercent > 0
                          ? results.npvTco
                          : results.netTco
                      )}
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableFooter>
            </Table>
          </CardContent>
        </Card>

        <Card className="print:hidden">
          <CardHeader>
            <CardTitle>Configuration path</CardTitle>
            <CardDescription>
              Your model, from media to decision.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {[
              {
                id: "drive" as const,
                icon: HardDriveIcon,
                label: model.drives.length
                  ? `${model.drives.length} drive ${model.drives.length === 1 ? "profile" : "profiles"}`
                  : "No drive profiles",
                value: `${results.totalDrives} drives deployed`,
              },
              {
                id: "server" as const,
                icon: ServerIcon,
                label: model.server.name,
                value: `${results.drivesPerServer} drives · ${results.hostPortsPerServer} × ${results.negotiatedNicSpeedGbps}G / node`,
              },
              {
                id: "cluster" as const,
                icon: NetworkIcon,
                label: "Cluster & fabric",
                value: `${model.cluster.serverCount} nodes · ${model.cluster.switchCount} × ${results.switchPortsPerSwitch}p ${results.switchSpeedGbps}G`,
              },
              {
                id: "software" as const,
                icon: CircuitBoardIcon,
                label: "Software & license",
                value: results.softwareTotal
                  ? `${formatCompactCurrency(results.softwareTotal)} over term`
                  : "No license load",
              },
              {
                id: "workload" as const,
                icon: Layers3Icon,
                label: "Workload efficiency",
                value: `${model.workload.dataReductionRatio}× reduction`,
              },
              {
                id: "opex" as const,
                icon: ZapIcon,
                label: "Operations",
                value: `${formatCurrency(model.opex.coloPerKwMonth)} / kW / mo colo`,
              },
            ].map((item) => {
              const Icon = item.icon

              return (
                <Button
                  key={item.id}
                  variant="ghost"
                  className="h-auto justify-start py-2 text-left"
                  onClick={() => onSectionChange(item.id)}
                >
                  <Icon data-icon="inline-start" />
                  <span className="flex min-w-0 flex-1 flex-col items-start">
                    <span className="truncate">{item.label}</span>
                    <span className="font-mono text-[0.625rem] font-normal text-muted-foreground">
                      {item.value}
                    </span>
                  </span>
                  <ArrowRightIcon data-icon="inline-end" />
                </Button>
              )
            })}
          </CardContent>
          <CardFooter className="border-t">
            <div className="flex items-center gap-2 text-[0.625rem] text-muted-foreground">
              <Clock3Icon />
              Recalculates instantly as assumptions change.
            </div>
          </CardFooter>
        </Card>
      </div>
    </div>
  )
}
