import { MIN_EC_NODES } from "@/lib/durability"
import { useState } from "react"
import {
  AlertTriangleIcon,
  DatabaseIcon,
  Layers3Icon,
  NetworkIcon,
  ServerIcon,
  TargetIcon,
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
import { Input } from "@workspace/ui/components/input"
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
  REFERENCE_SWITCH_PORTS,
  REFERENCE_SWITCH_SPEED_GBPS,
  formatBandwidth,
  formatCapacity,
  formatCompactCurrency,
  formatCurrency,
  formatEffectiveCapacity,
  formatPower,
  solveServerCountForTargetTBe,
  type CableType,
  type SwitchPortCount,
  type SwitchSpeedGbps,
  type TcoModel,
  type TcoResults,
} from "@/lib/tco-model"

export function ClusterPage({
  model,
  results,
  onModelChange,
}: {
  model: TcoModel
  results: TcoResults
  onModelChange: (model: TcoModel) => void
}) {
  const [targetCapacityInput, setTargetCapacityInput] = useState("5000")
  const updateCluster = (patch: Partial<TcoModel["cluster"]>) =>
    onModelChange({ ...model, cluster: { ...model.cluster, ...patch } })

  const rackCapacity = Math.max(model.cluster.rackCapacityRU, 1)
  const maxPowerKwPerRack = model.cluster.maxPowerKwPerRack ?? 20
  const rackFillPercent = Math.min(
    (results.totalRackUnits / (results.rackCount * rackCapacity)) * 100,
    100
  )
  const visibleRackCount = Math.min(results.rackCount, 4)
  const baseRackLoad = Math.floor(results.totalRackUnits / results.rackCount)
  const racksWithExtraRu = results.totalRackUnits % results.rackCount
  const switchPortCapacityPercent = Math.min(
    results.switchPortUtilizationPercent,
    100
  )
  const isUnderprovisioned =
    model.cluster.switchCount < results.minimumSwitchCount
  const switchPortsPerSwitch =
    model.cluster.switchPorts ?? REFERENCE_SWITCH_PORTS
  const switchSpeedGbps =
    model.cluster.switchSpeedGbps ?? REFERENCE_SWITCH_SPEED_GBPS
  const cableType = model.cluster.cableType ?? "optics"
  const switchUnitCost = switchPortsPerSwitch * model.cluster.switchCostPerPort

  const selectCablePreset = (nextCableType: CableType) => {
    const presets: Record<
      CableType,
      {
        hostOpticCost: number
        switchOpticCost: number
        networkOverheadWattsPerServer: number
      }
    > = {
      optics: {
        hostOpticCost: 400,
        switchOpticCost: 800,
        networkOverheadWattsPerServer: 90,
      },
      aoc: {
        hostOpticCost: 225,
        switchOpticCost: 450,
        networkOverheadWattsPerServer: 70,
      },
      dac: {
        hostOpticCost: 75,
        switchOpticCost: 150,
        networkOverheadWattsPerServer: 45,
      },
    }
    updateCluster({
      cableType: nextCableType,
      ...presets[nextCableType],
    })
  }

  const applyTargetCapacity = (targetTBe: number) => {
    const solved = solveServerCountForTargetTBe(model, targetTBe)
    if (!solved.feasible) return
    updateCluster({
      serverCount: solved.serverCount,
      switchCount: Math.max(
        solved.minimumSwitchCount,
        model.cluster.switchCount >= 2 ? 2 : 1
      ),
    })
  }

  const parsedTargetTBe = Number(targetCapacityInput)
  const previewGoalSeek =
    Number.isFinite(parsedTargetTBe) && parsedTargetTBe > 0
      ? solveServerCountForTargetTBe(model, parsedTargetTBe)
      : null

  return (
    <div className="flex flex-col gap-6">
      <PageIntro
        section="cluster"
        action={
          <Badge variant="outline" className="font-mono">
            {results.rackCount} {results.rackCount === 1 ? "RACK" : "RACKS"} ·{" "}
            {results.rackLimitingFactor === "power"
              ? "POWER-LIMITED"
              : `${rackFillPercent.toFixed(0)}% RU FILLED`}
          </Badge>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Cluster scale & rack envelope</CardTitle>
              <CardDescription>
                Scale node count manually or goal-seek to a target effective
                capacity, bounded by both rack height (RU) and rack power
                ceiling (kW/rack).
              </CardDescription>
              <CardAction>
                <Badge>{model.cluster.serverCount} nodes</Badge>
              </CardAction>
            </CardHeader>
            <CardContent className="flex flex-col gap-6">
              <FieldGroup>
                <SliderField
                  label="Server count"
                  description={`Deploys the ${model.server.name.toLowerCase()} configured in Server Config.`}
                  value={model.cluster.serverCount}
                  min={
                    model.workload.protectionScheme === "dynamic"
                      ? MIN_EC_NODES
                      : 1
                  }
                  max={512}
                  step={1}
                  formatValue={(value) =>
                    `${value} ${value === 1 ? "server" : "servers"}`
                  }
                  onChange={(serverCount) => updateCluster({ serverCount })}
                />
                <div className="grid gap-4 md:grid-cols-2">
                  <SliderField
                    label="Usable rack height"
                    description="Rack units available for servers and switches."
                    value={model.cluster.rackCapacityRU}
                    min={12}
                    max={52}
                    step={1}
                    suffix=" RU"
                    onChange={(rackCapacityRU) =>
                      updateCluster({ rackCapacityRU })
                    }
                  />
                  <SliderField
                    label="Max IT power per rack"
                    description={
                      maxPowerKwPerRack > 0
                        ? `Peak IT power ceiling per cabinet (0 = RU-only). Currently requires ${results.powerRackCount} ${results.powerRackCount === 1 ? "rack" : "racks"} by power vs ${results.ruRackCount} by RU.`
                        : "Set to 0 kW — rack count is determined strictly by RU height."
                    }
                    value={maxPowerKwPerRack}
                    min={0}
                    max={60}
                    step={1}
                    formatValue={(value) =>
                      value === 0 ? "No power limit" : `${value} kW / rack`
                    }
                    onChange={(nextKw) =>
                      updateCluster({ maxPowerKwPerRack: nextKw })
                    }
                  />
                </div>
              </FieldGroup>

              <div className="rounded-lg border bg-muted/20 p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-medium">
                    <TargetIcon className="size-4 text-primary" />
                    Size cluster for target effective capacity (Goal Seek)
                  </div>
                  <Badge
                    variant="outline"
                    className="font-mono text-[0.625rem]"
                  >
                    Current:{" "}
                    {formatEffectiveCapacity(results.effectiveCapacityTB)}
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    type="number"
                    min={1}
                    max={500000}
                    step={100}
                    value={targetCapacityInput}
                    onChange={(event) =>
                      setTargetCapacityInput(event.target.value)
                    }
                    className="h-8 w-36 font-mono text-xs"
                    aria-label="Target utilized capacity in TBe"
                  />
                  <span className="font-mono text-xs text-muted-foreground">
                    TBe
                  </span>
                  <Button
                    size="sm"
                    disabled={!previewGoalSeek?.feasible}
                    onClick={() => {
                      if (parsedTargetTBe > 0) {
                        applyTargetCapacity(parsedTargetTBe)
                      }
                    }}
                  >
                    {previewGoalSeek?.feasible
                      ? `Size to ${previewGoalSeek.serverCount} nodes`
                      : previewGoalSeek
                        ? results.effectiveCapacityTB > 0
                          ? "Exceeds 512 nodes"
                          : "No usable capacity"
                        : "Enter target TBe"}
                  </Button>
                  <div className="ml-auto flex flex-wrap gap-1.5">
                    {[
                      { label: "1 PBe", tb: 1000 },
                      { label: "5 PBe", tb: 5000 },
                      { label: "10 PBe", tb: 10000 },
                      { label: "25 PBe", tb: 25000 },
                    ].map((quick) => (
                      <Button
                        key={quick.label}
                        size="sm"
                        variant="outline"
                        disabled={
                          !solveServerCountForTargetTBe(model, quick.tb)
                            .feasible
                        }
                        onClick={() => {
                          setTargetCapacityInput(String(quick.tb))
                          applyTargetCapacity(quick.tb)
                        }}
                      >
                        {quick.label}
                      </Button>
                    ))}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Deployment map</CardTitle>
              <CardDescription>
                A physical view of the nodes, fabric, and rack footprint created
                by the model.
              </CardDescription>
              <CardAction>
                <Badge variant="secondary">
                  {formatCapacity(results.rawCapacityTB)} raw
                </Badge>
              </CardAction>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              {results.isLinkSpeedMismatch ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                  <span className="flex items-center gap-2">
                    <AlertTriangleIcon className="size-4 shrink-0" />
                    <span>
                      Link speed mismatch: host NICs are{" "}
                      <strong>{model.server.nicSpeedGbps}G</strong> but leaf
                      switches are <strong>{switchSpeedGbps}G</strong>. Links
                      are down-negotiated to{" "}
                      <strong>{results.negotiatedNicSpeedGbps}G</strong>.
                    </span>
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => updateCluster({ switchSpeedGbps: 800 })}
                  >
                    Upgrade switches to 800G
                  </Button>
                </div>
              ) : null}

              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                <Card size="sm" className="bg-muted/20">
                  <CardHeader>
                    <CardDescription className="flex items-center gap-2">
                      <ServerIcon /> Storage nodes
                    </CardDescription>
                    <CardTitle className="font-mono text-xl">
                      {model.cluster.serverCount.toLocaleString()}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-[0.625rem] text-muted-foreground">
                    {model.server.rackUnits} RU · {results.drivesPerServer}{" "}
                    drives each
                  </CardContent>
                </Card>
                <Card size="sm" className="bg-muted/20">
                  <CardHeader>
                    <CardDescription className="flex items-center gap-2">
                      <NetworkIcon /> Host links
                    </CardDescription>
                    <CardTitle className="font-mono text-xl">
                      {results.totalHostPorts} ×{" "}
                      {results.negotiatedNicSpeedGbps}G
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-[0.625rem] text-muted-foreground">
                    {results.hostPortsPerServer} ports / node ·{" "}
                    {formatBandwidth(results.aggregateHostBandwidthGbps)}{" "}
                    aggregate
                  </CardContent>
                </Card>
                <Card size="sm" className="bg-muted/20">
                  <CardHeader>
                    <CardDescription className="flex items-center gap-2">
                      <Layers3Icon /> {switchSpeedGbps}G leaf ports
                    </CardDescription>
                    <CardTitle className="font-mono text-xl">
                      {results.usedSwitchPorts} / {results.availableSwitchPorts}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-[0.625rem] text-muted-foreground">
                    {model.cluster.switchCount} × {switchPortsPerSwitch}-port
                    switches · {results.switchBreakoutFactor}:1 breakout
                  </CardContent>
                </Card>
                <Card size="sm" className="bg-muted/20">
                  <CardHeader>
                    <CardDescription className="flex items-center gap-2">
                      <DatabaseIcon /> Physical footprint
                    </CardDescription>
                    <CardTitle className="font-mono text-xl">
                      {results.rackCount}{" "}
                      {results.rackCount === 1 ? "rack" : "racks"}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-[0.625rem] text-muted-foreground">
                    {results.rackLimitingFactor === "power"
                      ? `Power-limited (${(results.provisionedPowerKw / results.rackCount).toFixed(1)} kW/rack)`
                      : `${results.totalRackUnits} of ${(results.rackCount * rackCapacity).toLocaleString()} RU`}
                  </CardContent>
                </Card>
              </div>

              <Separator />

              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <div className="text-xs font-medium">
                      {switchSpeedGbps}G switch-port utilization
                    </div>
                    <div className="text-[0.625rem] text-muted-foreground">
                      Host links are evenly distributed across switches, then
                      packed by breakout factor.
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {isUnderprovisioned ? (
                      <>
                        <Badge variant="destructive">
                          Needs at least {results.minimumSwitchCount} switches
                        </Badge>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            updateCluster({
                              switchCount: results.minimumSwitchCount,
                            })
                          }
                        >
                          Auto-size to {results.minimumSwitchCount}
                        </Button>
                      </>
                    ) : (
                      <Badge variant="outline">Capacity available</Badge>
                    )}
                    <Badge variant="secondary" className="font-mono">
                      {results.switchPortUtilizationPercent.toFixed(1)}%
                    </Badge>
                  </div>
                </div>
                <Progress
                  value={switchPortCapacityPercent}
                  aria-label={`${switchSpeedGbps}G switch-port utilization`}
                />
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[0.625rem] text-muted-foreground">
                  <span>
                    {results.usedSwitchPorts} used {switchSpeedGbps}G ports
                  </span>
                  <span>
                    {results.availableSwitchPorts} installed {switchSpeedGbps}G
                    ports
                  </span>
                </div>
              </div>

              <Separator />

              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-medium">
                      Rack occupancy (RU & power)
                    </div>
                    <div className="text-[0.625rem] text-muted-foreground">
                      Evenly distributed view across {results.rackCount}{" "}
                      {results.rackCount === 1 ? "rack" : "racks"} (
                      {(results.provisionedPowerKw / results.rackCount).toFixed(
                        1
                      )}{" "}
                      kW peak/rack).
                    </div>
                  </div>
                  {results.rackCount > visibleRackCount ? (
                    <Badge variant="outline">
                      Showing {visibleRackCount} of {results.rackCount}
                    </Badge>
                  ) : null}
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {Array.from({ length: visibleRackCount }, (_, index) => {
                    const occupiedRu =
                      baseRackLoad + (index < racksWithExtraRu ? 1 : 0)
                    const utilization = Math.min(
                      (occupiedRu / rackCapacity) * 100,
                      100
                    )
                    const rackKw =
                      results.provisionedPowerKw / results.rackCount

                    return (
                      <Card size="sm" key={`rack-${index + 1}`}>
                        <CardHeader>
                          <CardDescription>
                            Rack {String(index + 1).padStart(2, "0")}
                          </CardDescription>
                          <CardTitle className="font-mono text-base">
                            {occupiedRu} / {rackCapacity} RU
                          </CardTitle>
                        </CardHeader>
                        <CardContent className="flex flex-col gap-2">
                          <Progress
                            value={utilization}
                            aria-label={`Rack ${index + 1} occupancy`}
                          />
                          <span className="font-mono text-[0.625rem] text-muted-foreground">
                            {utilization.toFixed(0)}% RU · {rackKw.toFixed(1)}{" "}
                            kW peak
                          </span>
                        </CardContent>
                      </Card>
                    )
                  })}
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-6 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>{switchSpeedGbps}G switch reference</CardTitle>
                <CardDescription>
                  Price the leaf fabric from a {switchPortsPerSwitch}-port{" "}
                  {switchSpeedGbps}G reference switch.
                </CardDescription>
                <CardAction>
                  <Badge variant="secondary">
                    {formatCurrency(switchUnitCost)} / switch
                  </Badge>
                </CardAction>
              </CardHeader>
              <CardContent>
                <FieldGroup>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field>
                      <FieldLabel>Switch port speed</FieldLabel>
                      <ToggleGroup
                        value={[String(switchSpeedGbps)]}
                        onValueChange={(values) => {
                          const nextSpeed = Number(values[0]) as SwitchSpeedGbps
                          if (nextSpeed === 400 || nextSpeed === 800) {
                            updateCluster({ switchSpeedGbps: nextSpeed })
                          }
                        }}
                        variant="outline"
                        size="lg"
                        className="grid w-full grid-cols-2"
                        aria-label="Switch port speed"
                      >
                        <ToggleGroupItem value="400">400G</ToggleGroupItem>
                        <ToggleGroupItem value="800">800G</ToggleGroupItem>
                      </ToggleGroup>
                    </Field>

                    <Field>
                      <FieldLabel>Ports per switch</FieldLabel>
                      <ToggleGroup
                        value={[String(switchPortsPerSwitch)]}
                        onValueChange={(values) => {
                          const nextPorts = Number(values[0]) as SwitchPortCount
                          if (nextPorts === 32 || nextPorts === 64) {
                            updateCluster({ switchPorts: nextPorts })
                          }
                        }}
                        variant="outline"
                        size="lg"
                        className="grid w-full grid-cols-2"
                        aria-label="Ports per switch"
                      >
                        <ToggleGroupItem value="32">32 ports</ToggleGroupItem>
                        <ToggleGroupItem value="64">64 ports</ToggleGroupItem>
                      </ToggleGroup>
                    </Field>
                  </div>

                  <SliderField
                    label="Switch count"
                    description={`Installed ${switchPortsPerSwitch}-port ${switchSpeedGbps}G switches. Add pairs when modeling redundant fabrics.`}
                    value={model.cluster.switchCount}
                    min={1}
                    max={32}
                    step={1}
                    formatValue={(value) =>
                      `${value} ${value === 1 ? "switch" : "switches"}`
                    }
                    onChange={(switchCount) => updateCluster({ switchCount })}
                  />
                  <SliderField
                    label={`Average cost per ${switchSpeedGbps}G port`}
                    description="A fully priced average across switch hardware; $781.25 per port equals $50,000 for 64 ports."
                    value={model.cluster.switchCostPerPort}
                    min={0}
                    max={2500}
                    step={0.25}
                    formatValue={(value) =>
                      `${formatCurrency(value, 2)} / port`
                    }
                    onChange={(switchCostPerPort) =>
                      updateCluster({ switchCostPerPort })
                    }
                  />
                  <SliderField
                    label="Power per switch"
                    description="Nameplate draw added to the average and peak IT load."
                    value={model.cluster.switchPowerWatts}
                    min={0}
                    max={3000}
                    step={25}
                    suffix=" W"
                    onChange={(switchPowerWatts) =>
                      updateCluster({ switchPowerWatts })
                    }
                  />
                  <SliderField
                    label="Rack height per switch"
                    description="Physical rack units consumed by every reference switch."
                    value={model.cluster.switchRackUnits}
                    min={1}
                    max={8}
                    step={1}
                    suffix=" RU"
                    onChange={(switchRackUnits) =>
                      updateCluster({ switchRackUnits })
                    }
                  />
                </FieldGroup>
              </CardContent>
              <CardFooter className="border-t text-[0.625rem] text-muted-foreground">
                {switchPortsPerSwitch} ports ×{" "}
                {formatCurrency(model.cluster.switchCostPerPort, 2)} ={" "}
                {formatCurrency(switchUnitCost)} per switch.
              </CardFooter>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Optics & host edge</CardTitle>
                <CardDescription>
                  Price every host link and every occupied {switchSpeedGbps}G
                  switch port after breakout.
                </CardDescription>
                <CardAction>
                  <Badge variant="secondary">
                    {results.switchBreakoutFactor}:1 breakout
                  </Badge>
                </CardAction>
              </CardHeader>
              <CardContent>
                <FieldGroup>
                  <Field>
                    <FieldLabel>Interconnect medium preset</FieldLabel>
                    <ToggleGroup
                      value={[cableType]}
                      onValueChange={(values) => {
                        const nextCable = values[0] as CableType | undefined
                        if (nextCable) {
                          selectCablePreset(nextCable)
                        }
                      }}
                      variant="outline"
                      size="lg"
                      className="grid w-full grid-cols-3"
                      aria-label="Interconnect medium preset"
                    >
                      <ToggleGroupItem value="optics">Optics</ToggleGroupItem>
                      <ToggleGroupItem value="aoc">AOC</ToggleGroupItem>
                      <ToggleGroupItem value="dac">Copper DAC</ToggleGroupItem>
                    </ToggleGroup>
                    <FieldDescription>
                      Loads baseline unit costs for optical transceivers, active
                      optical cables, or short-reach passive DACs.
                    </FieldDescription>
                  </Field>

                  <SliderField
                    label="Host optic / cable-end cost"
                    description={`One unit for each of the ${results.totalHostPorts} host ports.`}
                    value={model.cluster.hostOpticCost}
                    min={0}
                    max={5000}
                    step={25}
                    formatValue={(value) =>
                      `${formatCurrency(value)} / host port`
                    }
                    onChange={(hostOpticCost) =>
                      updateCluster({ hostOpticCost })
                    }
                  />
                  <SliderField
                    label={`Switch-side ${switchSpeedGbps}G optic cost`}
                    description={`One ${switchSpeedGbps}G unit for each of the ${results.usedSwitchPorts} occupied switch ports; breakout serves ${results.switchBreakoutFactor} host links.`}
                    value={model.cluster.switchOpticCost}
                    min={0}
                    max={10000}
                    step={50}
                    formatValue={(value) =>
                      `${formatCurrency(value)} / switch port`
                    }
                    onChange={(switchOpticCost) =>
                      updateCluster({ switchOpticCost })
                    }
                  />
                  <SliderField
                    label="Host fabric power per server"
                    description="Incremental NIC and host-optics power added to every storage node."
                    value={model.cluster.networkOverheadWattsPerServer}
                    min={0}
                    max={1000}
                    step={10}
                    suffix=" W"
                    onChange={(networkOverheadWattsPerServer) =>
                      updateCluster({ networkOverheadWattsPerServer })
                    }
                  />
                </FieldGroup>
              </CardContent>
              <CardFooter className="flex flex-wrap gap-2 border-t">
                <Badge variant="outline">
                  {results.hostOpticCount} host links ·{" "}
                  {formatCompactCurrency(results.hostOpticsTotal)}
                </Badge>
                <Badge variant="outline">
                  {results.switchOpticCount} switch ports ·{" "}
                  {formatCompactCurrency(results.switchOpticsTotal)}
                </Badge>
              </CardFooter>
            </Card>
          </div>
        </div>

        <ImpactCard
          title="Cluster at a glance"
          description="Physical and economic rollup"
          items={[
            {
              label: "Cluster raw capacity",
              value: formatCapacity(results.rawCapacityTB),
            },
            {
              label: "Rack footprint",
              value: `${results.rackCount} × rack (${results.rackLimitingFactor === "power" ? "power" : "RU"})`,
            },
            {
              label: "Host links",
              value: `${results.totalHostPorts} × ${results.negotiatedNicSpeedGbps}G`,
            },
            {
              label: `${switchSpeedGbps}G switch ports`,
              value: `${results.usedSwitchPorts} / ${results.availableSwitchPorts}`,
            },
            { label: "Breakout", value: `${results.switchBreakoutFactor}:1` },
            {
              label: "Switch hardware",
              value: formatCompactCurrency(results.switchHardwareCost),
            },
            {
              label: "Optics & cabling",
              value: formatCompactCurrency(
                results.hostOpticsTotal + results.switchOpticsTotal
              ),
            },
            {
              label: "Network CapEx",
              value: formatCompactCurrency(results.networkCapex),
            },
            {
              label: "Peak IT load",
              value: formatPower(results.peakItPowerWatts),
            },
          ]}
          footer={
            <span className="text-[0.625rem] leading-relaxed text-muted-foreground">
              Rack count is the greater of RU space and per-rack power limit.
              Network CapEx includes {switchPortsPerSwitch}-port{" "}
              {switchSpeedGbps}G switches and breakout interconnects.
            </span>
          }
        />
      </div>
    </div>
  )
}
