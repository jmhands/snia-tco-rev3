import { useState } from "react"
import { lastCapacity, splitCache } from "@/lib/drive-tiers"
import {
  AlertTriangleIcon,
  ChevronDownIcon,
  DiscIcon,
  HardDriveIcon,
  PlusIcon,
  ServerIcon,
  Trash2Icon,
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@workspace/ui/components/empty"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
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
  formatBandwidth,
  formatCapacity,
  formatCurrency,
  formatDriveCapacity,
  formatPower,
  type DriveConfig,
  type DriveTierRole,
  type NicSpeedGbps,
  type SectionId,
  type TcoModel,
  type TcoResults,
} from "@/lib/tco-model"

function AddDriveTypeMenu({
  drives,
  onAdd,
}: {
  drives: DriveConfig[]
  onAdd: (driveId: string) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" />}>
        <PlusIcon data-icon="inline-start" />
        Add drive type
        <ChevronDownIcon data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Configured drive profiles</DropdownMenuLabel>
          {drives.map((drive) => (
            <DropdownMenuItem key={drive.id} onClick={() => onAdd(drive.id)}>
              {drive.medium === "HDD" ? <DiscIcon /> : <HardDriveIcon />}
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate font-medium">{drive.name}</span>
                <span className="font-mono text-[0.625rem] text-muted-foreground">
                  {drive.medium} · {formatDriveCapacity(drive.capacityTB)} ·{" "}
                  {formatCurrency(drive.costPerTB)} / TB
                </span>
              </span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function ServerPage({
  model,
  results,
  onModelChange,
  onSectionChange,
}: {
  model: TcoModel
  results: TcoResults
  onModelChange: (model: TcoModel) => void
  onSectionChange: (section: SectionId) => void
}) {
  const [split, setSplit] = useState<{ id: string; count: string } | null>(null)
  const updateServer = (patch: Partial<TcoModel["server"]>) =>
    onModelChange({ ...model, server: { ...model.server, ...patch } })

  const driveMix = model.server.driveAllocations.flatMap((allocation) => {
    const drive = model.drives.find(
      (candidate) => candidate.id === allocation.driveId
    )
    return drive ? [{ allocation, drive }] : []
  })
  const assignedDriveIds = new Set(driveMix.map(({ drive }) => drive.id))
  const availableDrives = model.drives.filter(
    (drive) => !assignedDriveIds.has(drive.id)
  )

  const addDriveToServer = (driveId: string) => {
    setSplit(null)
    const drive = model.drives.find((candidate) => candidate.id === driveId)
    const defaultCount = model.server.driveAllocations.length
      ? 12
      : drive?.medium === "HDD"
        ? 60
        : 24
    updateServer({
      driveAllocations: [
        ...model.server.driveAllocations,
        {
          driveId,
          count: defaultCount,
          role: "capacity",
        },
      ],
    })
  }

  const updateDriveAllocation = (
    driveId: string,
    patch: { count?: number; role?: DriveTierRole }
  ) => {
    if (patch.role === "cache" && lastCapacity(model, driveId)) {
      const source = driveMix.find((v) => v.drive.id === driveId)!
      setSplit({
        id: driveId,
        count: String(Math.min(2, source.allocation.count - 1)),
      })
      return
    }
    setSplit(null)
    updateServer({
      driveAllocations: model.server.driveAllocations.map((allocation) =>
        allocation.driveId === driveId
          ? { ...allocation, ...patch }
          : allocation
      ),
    })
  }

  const removeDriveFromServer = (driveId: string) => {
    if (lastCapacity(model, driveId)) return
    setSplit(null)
    updateServer({
      driveAllocations: model.server.driveAllocations.filter(
        (allocation) => allocation.driveId !== driveId
      ),
    })
  }

  const hddPerNode =
    results.hddDriveCount / Math.max(1, model.cluster.serverCount)
  const nvmePerNode =
    results.nvmeDriveCount / Math.max(1, model.cluster.serverCount)
  const recommendedMinRu = Math.min(
    8,
    Math.max(1, Math.ceil(hddPerNode / 27 + nvmePerNode / 32))
  )

  return (
    <div className="flex flex-col gap-6">
      <PageIntro
        section="server"
        action={
          <Badge variant="outline" className="font-mono">
            {results.drivesPerServer} DRIVES · {driveMix.length}{" "}
            {driveMix.length === 1 ? "TYPE" : "TYPES"} ·{" "}
            {results.hostPortsPerServer}×{model.server.nicSpeedGbps}G ·{" "}
            {model.server.rackUnits} RU
          </Badge>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Drive mix & tier roles</CardTitle>
              <CardDescription>
                Capacity drives supply usable space and sustained performance.
                Cache and metadata drives still count toward cost and power.
                Keep at least one capacity drive per server.
              </CardDescription>
              {availableDrives.length ? (
                <CardAction>
                  <AddDriveTypeMenu
                    drives={availableDrives}
                    onAdd={addDriveToServer}
                  />
                </CardAction>
              ) : driveMix.length ? (
                <CardAction>
                  <Badge variant="secondary">All profiles added</Badge>
                </CardAction>
              ) : null}
            </CardHeader>
            <CardContent>
              {!model.drives.length ? (
                <Empty className="border">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <HardDriveIcon />
                    </EmptyMedia>
                    <EmptyTitle>No drives available</EmptyTitle>
                    <EmptyDescription>
                      Create one or more drive profiles in Drive Config before
                      assembling this server.
                    </EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent>
                    <Button onClick={() => onSectionChange("drive")}>
                      <PlusIcon data-icon="inline-start" />
                      Create a drive
                    </Button>
                  </EmptyContent>
                </Empty>
              ) : driveMix.length ? (
                <div className="grid gap-4 md:grid-cols-2">
                  {driveMix.map(({ allocation, drive }) => {
                    const unitCost = drive.capacityTB * drive.costPerTB
                    const last = lastCapacity(model, drive.id)
                    const quantity = Number(split?.count)
                    const canSplit =
                      Number.isInteger(quantity) &&
                      quantity >= 1 &&
                      quantity < allocation.count
                    const role: DriveTierRole =
                      allocation.role === "cache" ? "cache" : "capacity"

                    return (
                      <Card size="sm" key={drive.id}>
                        <CardHeader>
                          <CardDescription>
                            {formatDriveCapacity(drive.capacityTB)} ·{" "}
                            {drive.medium} · {drive.interface}
                          </CardDescription>
                          <CardTitle>{drive.name}</CardTitle>
                          <CardAction>
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              aria-label={`Remove ${drive.name} from server`}
                              disabled={last}
                              title={
                                last
                                  ? "Assign another capacity drive first"
                                  : `Remove ${drive.name} from server`
                              }
                              onClick={() => removeDriveFromServer(drive.id)}
                            >
                              <Trash2Icon data-icon="inline-start" />
                            </Button>
                          </CardAction>
                        </CardHeader>
                        <CardContent className="flex flex-col gap-4">
                          <SliderField
                            label="Drives per server"
                            description="Quantity of this media profile installed in every server (up to 108 bays per chassis)."
                            value={allocation.count}
                            min={1}
                            max={108}
                            step={1}
                            formatValue={(value) =>
                              `${value} ${value === 1 ? "drive" : "drives"}`
                            }
                            onChange={(count) =>
                              updateDriveAllocation(drive.id, {
                                count: Math.round(count),
                              })
                            }
                          />
                          <Field>
                            <FieldLabel>Tier role</FieldLabel>
                            <ToggleGroup
                              value={[role]}
                              onValueChange={(values) => {
                                const nextRole = values[0] as
                                  DriveTierRole | undefined
                                if (nextRole) {
                                  updateDriveAllocation(drive.id, {
                                    role: nextRole,
                                  })
                                }
                              }}
                              variant="outline"
                              size="sm"
                              className="grid w-full grid-cols-2"
                              aria-label={`Tier role for ${drive.name}`}
                            >
                              <ToggleGroupItem value="capacity">
                                Capacity pool
                              </ToggleGroupItem>
                              <ToggleGroupItem value="cache">
                                Cache / Metadata
                              </ToggleGroupItem>
                            </ToggleGroup>
                            {last && split?.id === drive.id ? (
                              <div className="rounded-lg border bg-muted/40 p-3 text-sm">
                                {allocation.count > 1 ? (
                                  <>
                                    <label className="flex items-center justify-between gap-3 font-medium">
                                      Cache drives per server
                                      <Input
                                        className="w-20"
                                        type="number"
                                        min={1}
                                        max={allocation.count - 1}
                                        step={1}
                                        value={split.count}
                                        onChange={(e) =>
                                          setSplit({
                                            ...split,
                                            count: e.target.value,
                                          })
                                        }
                                      />
                                    </label>
                                    <p
                                      className="my-2 text-xs text-muted-foreground"
                                      role="status"
                                    >
                                      {canSplit
                                        ? `${allocation.count - quantity} capacity + ${quantity} cache · ${allocation.count} drives total. Edit the new cache profile in Drive config.`
                                        : `Choose 1 to ${allocation.count - 1} cache drives to keep capacity available.`}
                                    </p>
                                  </>
                                ) : (
                                  <p className="mb-2">
                                    This is the only capacity drive. Add another
                                    drive before assigning cache.
                                  </p>
                                )}
                                <div className="flex flex-wrap gap-2">
                                  {allocation.count > 1 && (
                                    <Button
                                      size="sm"
                                      disabled={!canSplit}
                                      onClick={() => {
                                        onModelChange(
                                          splitCache(model, drive.id, quantity)
                                        )
                                        setSplit(null)
                                      }}
                                    >
                                      Split drives
                                    </Button>
                                  )}
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => setSplit(null)}
                                  >
                                    Cancel
                                  </Button>
                                </div>
                              </div>
                            ) : null}
                          </Field>
                        </CardContent>
                        <CardFooter className="flex flex-wrap gap-2 border-t">
                          <Badge variant="outline">
                            {formatCapacity(
                              drive.capacityTB * allocation.count
                            )}{" "}
                            {role === "cache" ? "cache" : "raw"}
                          </Badge>
                          <Badge variant="outline">
                            {formatCurrency(unitCost * allocation.count)} media
                          </Badge>
                          <Badge variant="outline">
                            {formatPower(drive.activeWatts * allocation.count)}{" "}
                            peak
                          </Badge>
                        </CardFooter>
                      </Card>
                    )
                  })}
                </div>
              ) : (
                <Empty className="border">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <ServerIcon />
                    </EmptyMedia>
                    <EmptyTitle>No drives in this server</EmptyTitle>
                    <EmptyDescription>
                      Add a configured drive type to populate this storage
                      server.
                    </EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent>
                    <AddDriveTypeMenu
                      drives={availableDrives}
                      onAdd={addDriveToServer}
                    />
                  </EmptyContent>
                </Empty>
              )}
            </CardContent>
            {driveMix.length ? (
              <CardFooter className="flex flex-wrap items-center justify-between gap-3 border-t">
                <span className="text-muted-foreground">
                  Per-server media total
                </span>
                <span className="font-mono font-semibold">
                  {results.drivesPerServer} drives ·{" "}
                  {formatCapacity(results.rawCapacityPerServerTB)} capacity
                  {results.cacheRawCapacityTB > 0
                    ? ` + ${formatCapacity(results.cacheRawCapacityTB / Math.max(1, model.cluster.serverCount))} cache`
                    : ""}{" "}
                  · {formatCurrency(results.rawMediaCostPerServer)}
                </span>
              </CardFooter>
            ) : null}
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Chassis envelope</CardTitle>
              <CardDescription>
                Set the physical, cost, and non-drive power profile for each
                server.
              </CardDescription>
              <CardAction>
                <Badge variant="secondary">
                  {model.server.rackUnits} RU chassis
                </Badge>
              </CardAction>
            </CardHeader>
            <CardContent>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="server-node-name">
                    Server node label
                  </FieldLabel>
                  <Input
                    id="server-node-name"
                    value={model.server.name}
                    onChange={(event) =>
                      updateServer({ name: event.target.value })
                    }
                    placeholder="Storage server"
                  />
                  <FieldDescription>
                    Descriptive name for the storage node architecture.
                  </FieldDescription>
                </Field>
                <SliderField
                  label="Server chassis cost"
                  description="Raw server cost excluding drives and cluster network overhead."
                  value={model.server.unitCost}
                  min={0}
                  max={100000}
                  step={500}
                  formatValue={(value) => `${formatCurrency(value)} / server`}
                  onChange={(unitCost) => updateServer({ unitCost })}
                />
                <SliderField
                  label="Rack height"
                  description="Physical rack space consumed by each server chassis."
                  value={model.server.rackUnits}
                  min={1}
                  max={8}
                  step={1}
                  suffix=" RU"
                  onChange={(rackUnits) => updateServer({ rackUnits })}
                />
                {model.server.rackUnits < recommendedMinRu ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
                    <span className="flex items-center gap-2">
                      <AlertTriangleIcon className="size-4 shrink-0" />
                      <span>
                        Physical bay density advisory:{" "}
                        <strong>{results.drivesPerServer} drives/node</strong> (
                        {hddPerNode} HDD, {nvmePerNode} NVMe) typically requires
                        at least <strong>{recommendedMinRu} RU</strong> per
                        chassis.
                      </span>
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        updateServer({ rackUnits: recommendedMinRu })
                      }
                    >
                      Set to {recommendedMinRu} RU
                    </Button>
                  </div>
                ) : null}
                <SliderField
                  label="Base server power"
                  description="CPU, DRAM, fans, and motherboard power before drives and network overhead."
                  value={model.server.basePowerWatts}
                  min={100}
                  max={2000}
                  step={25}
                  suffix=" W"
                  onChange={(basePowerWatts) =>
                    updateServer({ basePowerWatts })
                  }
                />
              </FieldGroup>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Compute & memory</CardTitle>
              <CardDescription>
                Set the resources that drive software licensing and node
                performance.
              </CardDescription>
              <CardAction>
                <Badge variant="secondary">
                  {(
                    model.server.sockets * model.server.coresPerSocket
                  ).toLocaleString()}{" "}
                  cores
                </Badge>
              </CardAction>
            </CardHeader>
            <CardContent>
              <FieldGroup>
                <SliderField
                  label="CPU sockets"
                  description="Physical processor sockets installed per server."
                  value={model.server.sockets}
                  min={1}
                  max={4}
                  step={1}
                  formatValue={(value) =>
                    `${value} ${value === 1 ? "socket" : "sockets"}`
                  }
                  onChange={(sockets) => updateServer({ sockets })}
                />
                <SliderField
                  label="Cores per socket"
                  description="Physical CPU cores available in each socket."
                  value={model.server.coresPerSocket}
                  min={8}
                  max={128}
                  step={8}
                  suffix=" cores"
                  onChange={(coresPerSocket) =>
                    updateServer({ coresPerSocket })
                  }
                />
                <SliderField
                  label="Installed DRAM"
                  description="Total memory installed in each server."
                  value={model.server.dramGB}
                  min={64}
                  max={4096}
                  step={64}
                  formatValue={(value) =>
                    value >= 1024
                      ? `${(value / 1024).toFixed(value % 1024 ? 2 : 0)} TB`
                      : `${value} GB`
                  }
                  onChange={(dramGB) => updateServer({ dramGB })}
                />
              </FieldGroup>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Host network</CardTitle>
              <CardDescription>
                Define the physical NIC layout. Cluster Config converts these
                host ports into switch and optics/cabling demand.
              </CardDescription>
              <CardAction>
                <Badge variant="secondary">
                  {formatBandwidth(results.hostBandwidthPerServerGbps)} / node
                </Badge>
              </CardAction>
            </CardHeader>
            <CardContent>
              <FieldGroup>
                <Field>
                  <div className="flex items-center justify-between gap-3">
                    <FieldLabel>NIC port speed</FieldLabel>
                    <Badge variant="outline" className="font-mono">
                      {model.server.nicSpeedGbps}G
                    </Badge>
                  </div>
                  <ToggleGroup
                    value={[String(model.server.nicSpeedGbps)]}
                    onValueChange={(values) => {
                      const nextSpeed = Number(values[0]) as NicSpeedGbps
                      if ([100, 200, 400, 800].includes(nextSpeed)) {
                        updateServer({ nicSpeedGbps: nextSpeed })
                      }
                    }}
                    variant="outline"
                    size="lg"
                    className="grid w-full grid-cols-2 sm:grid-cols-4"
                    aria-label="NIC port speed"
                  >
                    {[100, 200, 400, 800].map((speed) => (
                      <ToggleGroupItem key={speed} value={String(speed)}>
                        {speed}G
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                  <FieldDescription>
                    Select the line rate for every physical port in this server
                    design.
                  </FieldDescription>
                </Field>
                <SliderField
                  label="Number of NICs"
                  description="Physical network interface cards installed in each server."
                  value={model.server.nicCount}
                  min={1}
                  max={8}
                  step={1}
                  formatValue={(value) =>
                    `${value} ${value === 1 ? "NIC" : "NICs"}`
                  }
                  onChange={(nicCount) => updateServer({ nicCount })}
                />
                <SliderField
                  label="Ports per NIC"
                  description="Active physical fabric ports on each network card."
                  value={model.server.portsPerNic}
                  min={1}
                  max={4}
                  step={1}
                  formatValue={(value) =>
                    `${value} ${value === 1 ? "port" : "ports"}`
                  }
                  onChange={(portsPerNic) => updateServer({ portsPerNic })}
                />
              </FieldGroup>
            </CardContent>
            <CardFooter className="flex flex-wrap items-center justify-between gap-3 border-t">
              <span className="text-muted-foreground">Per-server topology</span>
              <span className="font-mono font-semibold">
                {model.server.nicCount} NICs × {model.server.portsPerNic}{" "}
                {model.server.portsPerNic === 1 ? "port" : "ports"} ×{" "}
                {results.negotiatedNicSpeedGbps}G ={" "}
                {formatBandwidth(results.hostBandwidthPerServerGbps)}
              </span>
            </CardFooter>
          </Card>
        </div>

        <ImpactCard
          title="Server at a glance"
          description="Per-server totals from the selected controls"
          items={[
            {
              label: "Drive types / node",
              value: driveMix.length.toLocaleString(),
            },
            {
              label: "Drives / node",
              value: results.drivesPerServer.toLocaleString(),
            },
            {
              label: "Capacity pool / node",
              value: formatCapacity(results.rawCapacityPerServerTB),
            },
            ...(results.cacheRawCapacityTB > 0
              ? [
                  {
                    label: "Cache / metadata / node",
                    value: formatCapacity(
                      results.cacheRawCapacityTB /
                        Math.max(1, model.cluster.serverCount)
                    ),
                  },
                ]
              : []),
            {
              label: "Raw media cost / node",
              value: formatCurrency(results.rawMediaCostPerServer),
            },
            {
              label: "Node acquisition",
              value: formatCurrency(
                results.rawMediaCostPerServer + model.server.unitCost
              ),
              hint: "Raw media plus server chassis. NIC cards are included in chassis cost; optics and switches are modeled in Cluster Config.",
            },
            {
              label: "Cores / node",
              value: `${model.server.sockets * model.server.coresPerSocket}`,
            },
            {
              label: "DRAM / node",
              value: `${model.server.dramGB.toLocaleString()} GB`,
            },
            {
              label: "NIC layout",
              value: `${model.server.nicCount} × ${model.server.portsPerNic}-port ${model.server.nicSpeedGbps}G`,
            },
            {
              label: "Host ports / node",
              value: results.hostPortsPerServer.toLocaleString(),
            },
            {
              label: "Host bandwidth / node",
              value: formatBandwidth(results.hostBandwidthPerServerGbps),
            },
            {
              label: "Peak power / node",
              value: formatPower(
                model.server.basePowerWatts +
                  results.peakDrivePowerPerServerWatts +
                  model.cluster.networkOverheadWattsPerServer
              ),
            },
          ]}
          footer={
            <span className="text-[0.625rem] leading-relaxed text-muted-foreground">
              All controls are per server. Cluster Config multiplies these
              values by the server count.
            </span>
          }
        />
      </div>
    </div>
  )
}
