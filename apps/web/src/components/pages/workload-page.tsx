import {
  AlertTriangleIcon,
  ArrowRightIcon,
  Clock3Icon,
  ShieldCheckIcon,
} from "lucide-react"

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
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@workspace/ui/components/field"
import { Progress } from "@workspace/ui/components/progress"
import { Separator } from "@workspace/ui/components/separator"
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@workspace/ui/components/toggle-group"

import {
  ImpactCard,
  PageIntro,
  SliderField,
} from "@/components/fields/model-fields"
import {
  calculateDurability,
  getProtectionLayout,
  MIN_EC_NODES,
  type FailureDomain,
  type ProtectionScheme,
} from "@/lib/durability"
import {
  formatCapacity,
  formatCurrency,
  formatDriveCapacity,
  formatEffectiveCapacity,
  formatPower,
  type TcoModel,
  type TcoResults,
} from "@/lib/tco-model"

export function WorkloadPage({
  model,
  results,
  onModelChange,
}: {
  model: TcoModel
  results: TcoResults
  onModelChange: (model: TcoModel) => void
}) {
  const updateWorkload = (patch: Partial<TcoModel["workload"]>) =>
    onModelChange({ ...model, workload: { ...model.workload, ...patch } })

  const protectionLayout = getProtectionLayout(
    model.workload.protectionScheme,
    model.workload.dataShards,
    model.workload.parityShards,
    model.cluster.serverCount
  )
  const dynamic = model.workload.protectionScheme === "dynamic"
  const isMirror = model.workload.protectionScheme === "mirror"
  const durabilityDrives = results.capacityDriveCount
  const hasDriveMix = durabilityDrives > 0
  const failureDomain = model.workload.failureDomain ?? "drive"
  const durability = calculateDurability(
    protectionLayout,
    results.weightedAfrPercent / 100,
    model.workload.rebuildTimeHours,
    {
      totalDrives: durabilityDrives,
      serverCount: model.cluster.serverCount,
      failureDomain,
    }
  )
  const durabilityLabel = !hasDriveMix
    ? "Not modeled"
    : durability.nines >= 15
      ? "15+ nines"
      : `${durability.nines} nines`
  const clusterDurabilityLabel = !hasDriveMix
    ? "Not modeled"
    : durability.clusterNines >= 15
      ? "15+ nines"
      : `${durability.clusterNines} nines`

  const tbePerRawTb =
    (1 / results.protectionFactor) *
    model.workload.dataReductionRatio *
    (model.workload.capacityUtilizationPercent / 100)

  const selectProtectionScheme = (scheme: ProtectionScheme) => {
    const presets: Record<
      ProtectionScheme,
      { dataShards: number; parityShards: number }
    > = {
      mirror: { dataShards: 1, parityShards: 1 },
      raid5: { dataShards: 4, parityShards: 1 },
      raid6: { dataShards: 8, parityShards: 2 },
      erasure: { dataShards: 10, parityShards: 4 },
      dynamic: { dataShards: 10, parityShards: 4 },
    }
    updateWorkload({
      protectionScheme: scheme,
      ...presets[scheme],
      ...(scheme === "dynamic" ? { failureDomain: "server" } : {}),
    })
  }

  const capacityTierItems = results.driveBreakdown.filter(
    (item) => item.role === "capacity"
  )
  const rebuildBasisItems = capacityTierItems.length
    ? capacityTierItems
    : results.driveBreakdown
  const hasHddInPool = rebuildBasisItems.some(
    (item) => item.drive.medium === "HDD"
  )
  const largestDriveTB = rebuildBasisItems.reduce(
    (maxCap, item) => Math.max(maxCap, item.drive.capacityTB),
    0
  )
  const impliedMbps =
    largestDriveTB > 0
      ? (largestDriveTB * 1_000_000) /
        (Math.max(1, model.workload.rebuildTimeHours) * 3600)
      : 0
  const referenceNetMbps = hasHddInPool ? 150 : 1200
  const estimatedRebuildHours =
    largestDriveTB > 0
      ? Math.min(
          240,
          Math.max(
            1,
            Math.round((largestDriveTB * 1_000_000) / (referenceNetMbps * 3600))
          )
        )
      : model.workload.rebuildTimeHours
  const isHddSpeedExceeded = hasHddInPool && impliedMbps > 280

  return (
    <div className="flex flex-col gap-6">
      <PageIntro
        section="workload"
        action={
          <Badge variant="outline" className="font-mono">
            {protectionLayout.label.toUpperCase()} ·{" "}
            {durabilityLabel.toUpperCase()}
          </Badge>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheckIcon /> Data protection
              </CardTitle>
              <CardDescription>
                Choose a common protection profile, failure domain, and rebuild
                window.
              </CardDescription>
              <CardAction>
                <Badge>
                  {protectionLayout.protectionFactor.toFixed(2)}× overhead
                </Badge>
              </CardAction>
            </CardHeader>
            <CardContent className="flex flex-col gap-6">
              <Field>
                <FieldLabel>Protection profile</FieldLabel>
                <ToggleGroup
                  value={[
                    dynamic ? "erasure" : model.workload.protectionScheme,
                  ]}
                  onValueChange={(values) => {
                    const nextScheme = values[0] as ProtectionScheme | undefined
                    if (nextScheme) selectProtectionScheme(nextScheme)
                  }}
                  variant="outline"
                  size="lg"
                  className="grid w-full grid-cols-1 sm:grid-cols-2 xl:grid-cols-4"
                  aria-label="Protection profile"
                >
                  <ToggleGroupItem
                    value="mirror"
                    className="h-auto min-w-0 flex-col items-start gap-1 px-3 py-3 text-left"
                  >
                    <span className="font-semibold">Mirror</span>
                    <span className="text-[0.625rem] font-normal text-muted-foreground">
                      Two copies · 2:1 overhead
                    </span>
                  </ToggleGroupItem>
                  <ToggleGroupItem
                    value="raid5"
                    className="h-auto min-w-0 flex-col items-start gap-1 px-3 py-3 text-left"
                  >
                    <span className="font-semibold">RAID 5</span>
                    <span className="text-[0.625rem] font-normal text-muted-foreground">
                      Single parity · 4+1 preset
                    </span>
                  </ToggleGroupItem>
                  <ToggleGroupItem
                    value="raid6"
                    className="h-auto min-w-0 flex-col items-start gap-1 px-3 py-3 text-left"
                  >
                    <span className="font-semibold">RAID 6</span>
                    <span className="text-[0.625rem] font-normal text-muted-foreground">
                      Double parity · 8+2 preset
                    </span>
                  </ToggleGroupItem>
                  <ToggleGroupItem
                    value="erasure"
                    className="h-auto min-w-0 flex-col items-start gap-1 px-3 py-3 text-left"
                  >
                    <span className="font-semibold">Erasure code</span>
                    <span className="text-[0.625rem] font-normal text-muted-foreground">
                      Flexible parity · 10+4 preset
                    </span>
                  </ToggleGroupItem>
                </ToggleGroup>
                <FieldDescription>
                  Mirror and RAID use fixed parity. Erasure coding supports
                  fixed or dynamic stripes.
                </FieldDescription>
                {(dynamic || model.workload.protectionScheme === "erasure") && (
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={dynamic}
                      disabled={
                        !dynamic &&
                        (model.cluster.serverCount < MIN_EC_NODES ||
                          results.capacityDriveCount <
                            2 * model.cluster.serverCount)
                      }
                      onChange={(e) =>
                        selectProtectionScheme(
                          e.target.checked ? "dynamic" : "erasure"
                        )
                      }
                    />
                    Dynamic EC · 8+ nodes with at least 2 capacity drives each
                  </label>
                )}
              </Field>

              {dynamic ? (
                <p className="text-sm text-muted-foreground">
                  Each node is one failure domain. A stripe uses two drives per
                  participating node, skips one node for recovery and caps at
                  150 shards. Four parity shards take{" "}
                  {((4 / protectionLayout.totalShards) * 100).toFixed(2)}% of
                  raw capacity. Durability below models independent drive
                  failures only.
                </p>
              ) : (
                <Field>
                  <div className="flex items-center justify-between gap-3">
                    <FieldLabel>Protection failure domain</FieldLabel>
                    <Badge variant="outline" className="font-mono">
                      {failureDomain === "server"
                        ? "Node / Server"
                        : "Drive / Media"}
                    </Badge>
                  </div>
                  <ToggleGroup
                    value={[failureDomain]}
                    onValueChange={(values) => {
                      const nextDomain = values[0] as FailureDomain | undefined
                      if (nextDomain) {
                        updateWorkload({ failureDomain: nextDomain })
                      }
                    }}
                    variant="outline"
                    size="lg"
                    className="grid w-full grid-cols-1 sm:grid-cols-2"
                    aria-label="Protection failure domain"
                  >
                    <ToggleGroupItem value="drive">
                      Drive-level (requires ≥ {protectionLayout.totalShards}{" "}
                      drives)
                    </ToggleGroupItem>
                    <ToggleGroupItem value="server">
                      Node-level (requires ≥ {protectionLayout.totalShards}{" "}
                      servers)
                    </ToggleGroupItem>
                  </ToggleGroup>
                  <FieldDescription>
                    Node-level placement stripes each shard across a distinct
                    physical server so the cluster survives full host outages.
                  </FieldDescription>
                </Field>
              )}
              {!durability.isTopologyValid && durability.topologyWarning ? (
                <div className="flex items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                  <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
                  <span>{durability.topologyWarning}</span>
                </div>
              ) : null}

              <div className="rounded-lg border bg-muted/20 p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium">Protection set</div>
                    <div className="font-mono text-[0.625rem] text-muted-foreground">
                      {dynamic
                        ? "Dynamic EC · 4 parity shards across node domains"
                        : isMirror
                          ? "2 copies · survives 1 copy failure"
                          : `${protectionLayout.totalShards} total shards · survives ${protectionLayout.parityShards} simultaneous ${protectionLayout.parityShards === 1 ? "failure" : "failures"}`}
                    </div>
                  </div>
                  <Badge variant="secondary" className="font-mono">
                    {protectionLayout.dataShards}+
                    {protectionLayout.parityShards}
                  </Badge>
                </div>
                <div
                  className="flex flex-wrap gap-1.5"
                  aria-label={
                    isMirror
                      ? "Two mirrored copies"
                      : `${protectionLayout.dataShards} data shards and ${protectionLayout.parityShards} parity ${protectionLayout.parityShards === 1 ? "shard" : "shards"}`
                  }
                >
                  {Array.from(
                    { length: protectionLayout.totalShards },
                    (_, index) => {
                      const isDataShard = index < protectionLayout.dataShards

                      return (
                        <div
                          key={`shard-${index}`}
                          aria-hidden="true"
                          className={
                            isDataShard
                              ? "flex size-8 items-center justify-center rounded-md border border-primary/30 bg-primary/10 font-mono text-[0.625rem] font-semibold text-primary"
                              : "flex size-8 items-center justify-center rounded-md border border-amber-500/40 bg-amber-500/10 font-mono text-[0.625rem] font-semibold text-amber-600 dark:text-amber-400"
                          }
                        >
                          {isDataShard ? "D" : isMirror ? "M" : "P"}
                        </div>
                      )
                    }
                  )}
                </div>
                <div className="mt-3 flex flex-wrap gap-4 text-[0.625rem] text-muted-foreground">
                  <span className="flex items-center gap-1.5">
                    <span className="size-2 rounded-sm bg-primary/60" /> Data
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="size-2 rounded-sm bg-amber-500/70" />{" "}
                    {isMirror ? "Mirror copy" : "Parity"}
                  </span>
                </div>
              </div>

              <FieldGroup className="grid grid-cols-1 md:grid-cols-2">
                {!dynamic && (
                  <>
                    <SliderField
                      label="Data shards"
                      description={
                        isMirror
                          ? "Mirror fixes the layout at one data copy plus one mirror copy."
                          : "Minimum number of shards required to reconstruct the data (2 to 20)."
                      }
                      value={protectionLayout.dataShards}
                      min={isMirror ? 1 : 2}
                      max={20}
                      step={1}
                      suffix=" data"
                      disabled={isMirror}
                      onChange={(dataShards) => updateWorkload({ dataShards })}
                    />
                    <SliderField
                      label={isMirror ? "Mirror copies" : "Parity shards"}
                      description={
                        isMirror
                          ? "One additional copy provides fixed 2:1 protection overhead."
                          : model.workload.protectionScheme === "erasure"
                            ? "Failures the protection set can tolerate before data loss."
                            : `${model.workload.protectionScheme === "raid5" ? "RAID 5" : "RAID 6"} fixes this value at ${protectionLayout.parityShards}.`
                      }
                      value={protectionLayout.parityShards}
                      min={1}
                      max={10}
                      step={1}
                      suffix={isMirror ? " mirror" : " parity"}
                      disabled={model.workload.protectionScheme !== "erasure"}
                      onChange={(parityShards) =>
                        updateWorkload({ parityShards })
                      }
                    />
                  </>
                )}
                <SliderField
                  label="Rebuild window"
                  description={`Time a degraded protection set remains exposed while a ${isMirror ? "copy" : "shard"} is replaced (up to 240h for high-capacity HDDs).`}
                  value={model.workload.rebuildTimeHours}
                  min={1}
                  max={240}
                  step={1}
                  suffix=" hours"
                  onChange={(rebuildTimeHours) =>
                    updateWorkload({ rebuildTimeHours })
                  }
                />
                <SliderField
                  label="Deployment term"
                  description="Economic analysis period used for acquisition and operating costs."
                  value={model.workload.termYears}
                  min={1}
                  max={7}
                  step={1}
                  suffix=" years"
                  onChange={(termYears) => updateWorkload({ termYears })}
                />
              </FieldGroup>

              {largestDriveTB > 0 ? (
                <div
                  className={
                    isHddSpeedExceeded
                      ? "flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300"
                      : "flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/20 p-3 text-xs text-muted-foreground"
                  }
                >
                  <span className="flex items-center gap-2">
                    {isHddSpeedExceeded ? (
                      <AlertTriangleIcon className="size-4 shrink-0" />
                    ) : (
                      <Clock3Icon className="size-4 shrink-0" />
                    )}
                    <span>
                      Implied rebuild throughput for{" "}
                      <strong>{formatDriveCapacity(largestDriveTB)}</strong>{" "}
                      shard:{" "}
                      <strong className="font-mono">
                        {Math.round(impliedMbps).toLocaleString()} MB/s
                      </strong>
                      {isHddSpeedExceeded
                        ? " (exceeds typical ~150–250 MB/s 7.2K RPM Nearline HDD sustained rebuild write rate)."
                        : ` (reference ${hasHddInPool ? "HDD ~150 MB/s" : "NVMe ~1,200 MB/s"} ≈ ${estimatedRebuildHours}h).`}
                    </span>
                  </span>
                  {model.workload.rebuildTimeHours !== estimatedRebuildHours ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        updateWorkload({
                          rebuildTimeHours: estimatedRebuildHours,
                        })
                      }
                    >
                      Estimate from media ({estimatedRebuildHours}h)
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Annual durability</CardTitle>
              <CardDescription>
                Probability of retaining data through one year—shown per
                protection set and across the {durabilityDrives} capacity-tier
                drives ({durability.protectionSetCount.toFixed(1)} protection
                sets).
              </CardDescription>
              <CardAction>
                <Badge
                  variant={
                    hasDriveMix && durability.nines >= 6
                      ? "default"
                      : "secondary"
                  }
                >
                  {durabilityLabel}
                </Badge>
              </CardAction>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                <Card size="sm" className="bg-muted/20">
                  <CardHeader>
                    <CardDescription>Single protection set</CardDescription>
                    <CardTitle className="font-mono text-xl">
                      {durabilityLabel}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="font-mono text-[0.625rem] text-muted-foreground">
                    {hasDriveMix
                      ? durability.formattedPercentage
                      : "Add drives to a server"}
                  </CardContent>
                </Card>
                <Card size="sm" className="bg-muted/20">
                  <CardHeader>
                    <CardDescription>Fleet-wide cluster</CardDescription>
                    <CardTitle className="font-mono text-xl">
                      {clusterDurabilityLabel}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="font-mono text-[0.625rem] text-muted-foreground">
                    {hasDriveMix
                      ? `${durability.clusterFormattedPercentage} (${durability.protectionSetCount.toFixed(1)} sets)`
                      : "No server drive mix"}
                  </CardContent>
                </Card>
                <Card size="sm" className="bg-muted/20">
                  <CardHeader>
                    <CardDescription>Annual loss odds (set)</CardDescription>
                    <CardTitle className="font-mono text-xl">
                      {hasDriveMix ? durability.annualOdds : "—"}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="font-mono text-[0.625rem] text-muted-foreground">
                    {hasDriveMix
                      ? `${durability.annualLossRate.toExponential(2)} / year`
                      : "No server drive mix"}
                  </CardContent>
                </Card>
                <Card size="sm" className="bg-muted/20">
                  <CardHeader>
                    <CardDescription>Loss threshold</CardDescription>
                    <CardTitle className="font-mono text-xl">
                      {durability.failureThreshold} failed{" "}
                      {isMirror ? "copies" : "shards"}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="font-mono text-[0.625rem] text-muted-foreground">
                    Within one {model.workload.rebuildTimeHours}-hour rebuild
                    window
                  </CardContent>
                </Card>
              </div>
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-3 text-xs font-medium">
                  <span>Durability scale (single set vs. fleet)</span>
                  <span className="font-mono text-muted-foreground">
                    {hasDriveMix
                      ? `Set: ${durability.nines} nines · Fleet: ${durability.clusterNines} nines`
                      : "—"}
                  </span>
                </div>
                <Progress
                  value={hasDriveMix ? (durability.nines / 15) * 100 : 0}
                  aria-label="Annual durability nines"
                />
              </div>
            </CardContent>
            <CardFooter className="border-t">
              <span className="text-[0.625rem] leading-relaxed text-muted-foreground">
                {hasDriveMix
                  ? `Binomial rebuild-window model using the capacity pool's count-weighted ${results.weightedAfrPercent.toFixed(2)}% AFR, independent ${isMirror ? "copy" : "shard"} failures, and a ${model.workload.rebuildTimeHours}-hour rebuild across ${durability.protectionSetCount.toFixed(1)} protection sets.${results.cacheDriveCount > 0 ? ` Excludes ${results.cacheDriveCount} cache/metadata drives from pool AFR.` : ""}`
                  : "Assign a capacity drive in Server config to calculate durability."}
              </span>
            </CardFooter>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Capacity & activity profile</CardTitle>
              <CardDescription>
                Use workload-aware values to calculate usable capacity and
                energy.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <FieldGroup>
                <SliderField
                  label="Capacity utilization"
                  description="Share of post-protection, data-reduced capacity occupied by the workload."
                  value={model.workload.capacityUtilizationPercent}
                  min={10}
                  max={100}
                  onChange={(capacityUtilizationPercent) =>
                    updateWorkload({ capacityUtilizationPercent })
                  }
                />
                <SliderField
                  label="Active duty cycle"
                  description="Blends drive active and idle power for the average IT load."
                  value={model.workload.activeDutyCyclePercent}
                  min={0}
                  max={100}
                  onChange={(activeDutyCyclePercent) =>
                    updateWorkload({ activeDutyCyclePercent })
                  }
                />
                <SliderField
                  label="Data reduction ratio"
                  description="Compression and deduplication multiplier applied after protection."
                  value={model.workload.dataReductionRatio}
                  min={1}
                  max={5}
                  step={0.1}
                  suffix="×"
                  onChange={(dataReductionRatio) =>
                    updateWorkload({ dataReductionRatio })
                  }
                />
              </FieldGroup>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Capacity bridge</CardTitle>
              <CardDescription>
                The complete calculation from installed capacity-pool raw TB to
                utilized effective TBe.
              </CardDescription>
              <CardAction>
                <Badge variant="secondary">TB → TBe</Badge>
              </CardAction>
            </CardHeader>
            <CardContent>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                {[
                  {
                    label: "Raw pool TB",
                    value: formatCapacity(results.rawCapacityTB),
                    hint:
                      results.cacheRawCapacityTB > 0
                        ? `+ ${formatCapacity(results.cacheRawCapacityTB)} cache tier`
                        : "Installed media capacity",
                  },
                  {
                    label: "Protected TB",
                    value: formatCapacity(results.protectedCapacityTB),
                    hint: `÷ ${results.protectionFactor.toFixed(2)} protection factor`,
                  },
                  {
                    label: "Data-reduced TBe",
                    value: formatEffectiveCapacity(
                      results.dataReducedCapacityTB
                    ),
                    hint: `× ${model.workload.dataReductionRatio} data reduction`,
                  },
                  {
                    label: "Utilized TBe",
                    value: formatEffectiveCapacity(results.utilizedCapacityTB),
                    hint: `× ${model.workload.capacityUtilizationPercent}% utilization`,
                  },
                ].map((stage, index) => (
                  <div
                    className="flex min-w-0 items-center gap-3"
                    key={stage.label}
                  >
                    <Card size="sm" className="min-w-0 flex-1">
                      <CardHeader>
                        <CardDescription>{stage.label}</CardDescription>
                        <CardTitle className="font-mono text-xl tabular-nums">
                          {stage.value}
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="font-mono text-[0.625rem] text-muted-foreground">
                        {stage.hint}
                      </CardContent>
                    </Card>
                    {index < 3 ? (
                      <ArrowRightIcon className="hidden shrink-0 text-muted-foreground xl:block" />
                    ) : null}
                  </div>
                ))}
              </div>
            </CardContent>
            <CardFooter className="flex-col items-stretch gap-3 border-t">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-col gap-1">
                  <span className="text-xs font-medium">TB → TBe summary</span>
                  <span className="font-mono text-[0.625rem] text-muted-foreground">
                    Raw pool TB ÷ protection factor × data reduction ×
                    utilization
                  </span>
                </div>
                <Badge className="font-mono">
                  1 raw TB = {tbePerRawTb.toFixed(2)} TBe
                </Badge>
              </div>
              <Separator />
              <div className="flex flex-wrap items-center justify-between gap-3 font-mono text-xs tabular-nums">
                <span>
                  {formatCapacity(results.rawCapacityTB)} ÷{" "}
                  {results.protectionFactor.toFixed(2)} ×{" "}
                  {model.workload.dataReductionRatio} ×{" "}
                  {model.workload.capacityUtilizationPercent}%
                </span>
                <span className="font-semibold">
                  = {formatEffectiveCapacity(results.effectiveCapacityTB)}
                </span>
              </div>
            </CardFooter>
          </Card>
        </div>

        <ImpactCard
          items={[
            { label: "Protection", value: protectionLayout.label },
            { label: "Set durability", value: durabilityLabel },
            { label: "Fleet durability", value: clusterDurabilityLabel },
            {
              label: "Raw pool capacity",
              value: formatCapacity(results.rawCapacityTB),
            },
            {
              label: "Utilized effective capacity",
              value: formatEffectiveCapacity(results.effectiveCapacityTB),
            },
            {
              label: "Average IT load",
              value: formatPower(results.averageItPowerWatts),
            },
            {
              label: "Annual energy",
              value: `${Math.round(results.annualEnergyKwh).toLocaleString()} kWh`,
            },
            {
              label: "TCO / effective TB",
              value: hasDriveMix
                ? formatCurrency(results.tcoPerEffectiveTB, 2)
                : "—",
            },
          ]}
        />
      </div>
    </div>
  )
}
