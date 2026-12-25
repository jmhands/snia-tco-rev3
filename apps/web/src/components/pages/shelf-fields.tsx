import { useState } from "react"
import { Button } from "@workspace/ui/components/button"
import {
  DRIVE_PRESETS,
  sanitizeModel,
  type SectionId,
  type TcoModel,
  type NicSpeedGbps,
} from "@/lib/tco-model"
import {
  referenceDesign,
  jbodDesign,
  type Plan,
  type Design,
} from "@/lib/planning"
import {
  integrated,
  reference,
  referenceKeys,
  layouts,
  shelfSpec,
  shelfKeys,
  shelfInputs,
  type Reference,
  type Shelf,
  type ShelfKey,
} from "@/lib/jbod"
import { Numeric } from "./planner-number"

export function AddShelf({
  plan,
  onPlan,
}: {
  plan: Plan
  onPlan: (plan: Plan) => void
}) {
  const [value, setValue] = useState("60")
  return (
    <>
      <p>
        Each reference fixes the chassis and host layout. Prices, drives, usable
        bandwidth, power and protection are editable examples. Measurements
        apply per host. Zero means unknown.
      </p>
      <div className="actions">
        <label>
          System layout
          <select value={value} onChange={(e) => setValue(e.target.value)}>
            {[60, 90].map((b) => (
              <option key={b} value={b}>
                Custom · {b}-bay JBOD
              </option>
            ))}
            {referenceKeys.map((k) => (
              <option key={k} value={k}>
                {layouts[k].name}
              </option>
            ))}
          </select>
        </label>
        <Button
          disabled={plan.designs.length >= 12}
          onClick={() => {
            const d = Number(value)
              ? jbodDesign(Number(value), 3)
              : referenceDesign(value as Reference)
            const id = crypto.randomUUID()
            onPlan({
              ...plan,
              selectedDesign: id,
              designs: [...plan.designs, { ...d, id }],
            })
          }}
        >
          Add system
        </Button>
      </div>
      <p>
        Orders count complete reference systems or individual hosts for custom
        JBODs. Use the same disk profile and protection to isolate the effect of
        chassis layout.
      </p>
    </>
  )
}
export function ShelfFields({
  design: d,
  shelf: j,
  patch,
  section,
}: {
  section?: SectionId
  design: Design
  shelf: Shelf
  patch: (d: Design) => void
}) {
  const m = d.model
  const ref = reference(j)
  const ou = integrated(j)
  const unit = ou ? "OU" : "RU"
  const update = (model: TcoModel) =>
    patch({ ...d, model: sanitizeModel(model) })
  const change = (data: Partial<Shelf>) =>
    patch({ ...d, jbod: shelfInputs({ ...j, ...data }) })
  const customOnly: ShelfKey[] = [
    "bays",
    "filled",
    "shelfRU",
    "fanout",
    "links",
    "ports",
    "hbas",
  ]
  const drive = m.drives[0]
  const numeric = <K extends Exclude<keyof TcoModel, "drives">>(
    group: K,
    key: keyof TcoModel[K],
    label: string,
    min = 0,
    max = 1e8
  ) => (
    <Numeric
      label={label}
      value={Number(m[group][key] ?? 0)}
      min={min}
      max={max}
      onChange={(v) => update({ ...m, [group]: { ...m[group], [key]: v } })}
    />
  )
  const topology = (
    <>
      {ref ? (
        <p>
          {ref.note}{" "}
          <a
            className="underline"
            href={ref.source}
            target="_blank"
            rel="noreferrer"
          >
            OCP specification ↗
          </a>
        </p>
      ) : (
        <p>
          Each shelf connects to one host. Ports, rack space and rack power can
          lower the number of shelves per host.
        </p>
      )}
    </>
  )
  const disks = (
    <>
      <h3>Disks</h3>
      <div className="inputs">
        <label>
          Load disk profile
          <select
            value=""
            onChange={(e) => {
              const preset = DRIVE_PRESETS.find(
                (v) => v.presetKey === e.target.value
              )
              if (preset)
                update({ ...m, drives: [{ ...preset, id: preset.presetKey }] })
            }}
          >
            <option value="">
              {drive.capacityTB} TB · {drive.interface}
            </option>
            {DRIVE_PRESETS.filter((v) => v.medium === "HDD").map((v) => (
              <option key={v.presetKey} value={v.presetKey}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
        {(
          [
            ["capacityTB", "TB / HDD", 0.1],
            ["costPerTB", "$ / raw TB", 0],
            ["activeWatts", "Active W", 0],
            ["idleWatts", "Idle W", 0],
            ["afrPercent", "Annual failure · %", 0],
            ["readMBps", "Read MB/s", 1],
            ["writeMBps", "Write MB/s", 1],
            ["randomIops", "Random IOPS / HDD", 1],
          ] as const
        ).map(([key, label, min]) => (
          <Numeric
            key={key}
            label={label}
            value={drive[key] ?? min}
            min={min}
            max={key === "afrPercent" ? 100 : 1e7}
            onChange={(v) => update({ ...m, drives: [{ ...drive, [key]: v }] })}
          />
        ))}
      </div>
    </>
  )
  const chassis = (
    <>
      <h3>Chassis and connections</h3>
      <p>
        Leave spinning disks at zero for always-on storage. A lower simultaneous
        disk count models a scheduled cold pool. It reduces average power and
        throughput. Peak power still covers every disk. Include wake-up delays
        in measured latency.
      </p>
      <div className="inputs">
        {shelfKeys
          .filter(
            (k) =>
              !(ref && customOnly.includes(k)) &&
              !(k === "standby" && !j.awake) &&
              !(
                j.layout === "meta5" &&
                ["hbaPrice", "hbaW", "hbaRate", "cable", "linkRate"].includes(k)
              )
          )
          .map((k) => {
            const [label, , min, max] = shelfSpec[k]
            return (
              <Numeric
                key={k}
                label={label}
                value={j[k]}
                min={min}
                max={max}
                onChange={(v) => change({ [k]: v })}
              />
            )
          })}
      </div>
      <label className="tick">
        <input
          type="checkbox"
          checked={j.separateShelves}
          onChange={() => change({ separateShelves: !j.separateShelves })}
        />
        Place shards on separate physical chassis
      </label>
    </>
  )
  const host = (
    <>
      <h3>Host</h3>
      <p>
        Host price includes compute, NICs and internal components. Price
        external attachments separately.{" "}
        {ou ? "Use available Open Rack units after power shelves." : ""}
      </p>
      <div className="inputs">
        {numeric("server", "unitCost", "$ / host")}
        {numeric("server", "basePowerWatts", "W / host")}
        {!ou && numeric("server", "rackUnits", "RU / host", 1, 60)}
        {numeric("server", "sockets", "Sockets", 1, 8)}
        {numeric("server", "coresPerSocket", "Cores / socket", 1, 1024)}
        {numeric("server", "nicCount", "NICs / host", 1, 32)}
        {numeric("server", "portsPerNic", "Ports / NIC", 1, 32)}
        <label>
          Gb/s per port
          <select
            value={m.server.nicSpeedGbps}
            onChange={(e) =>
              update({
                ...m,
                server: {
                  ...m.server,
                  nicSpeedGbps: Number(e.target.value) as NicSpeedGbps,
                },
              })
            }
          >
            {[100, 200, 400, 800].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        {numeric(
          "cluster",
          "networkOverheadWattsPerServer",
          "Network W / host"
        )}
      </div>
    </>
  )
  const cluster = (
    <>
      <h3>Racks and switches</h3>
      <div className="inputs">
        {numeric(
          "cluster",
          "rackCapacityRU",
          "Available " + unit + " / rack",
          1,
          100
        )}
        {numeric("cluster", "maxPowerKwPerRack", "kW / rack", 0, 100)}
        {numeric("cluster", "switchCount", "Minimum switches", 1, 4096)}
        {numeric("cluster", "switchRackUnits", unit + " / switch", 1, 60)}
        {numeric("cluster", "switchPowerWatts", "W / switch")}
        {numeric("cluster", "switchCostPerPort", "$ / switch port")}
        {numeric("cluster", "hostOpticCost", "$ / host optic")}
        {numeric("cluster", "switchOpticCost", "$ / switch optic")}
      </div>
    </>
  )
  const workload = (
    <>
      <h3>Protection and utilization</h3>
      <div className="inputs">
        {numeric("workload", "dataShards", "EC data shards", 2, 20)}
        {numeric("workload", "parityShards", "EC parity shards", 1, 10)}
        {numeric(
          "workload",
          "capacityUtilizationPercent",
          "Target fill · %",
          1,
          100
        )}
        {numeric(
          "workload",
          "dataReductionRatio",
          "Data reduction · ×",
          1,
          100
        )}
        {numeric(
          "workload",
          "activeDutyCyclePercent",
          "Active duty · %",
          0,
          100
        )}
      </div>
    </>
  )
  const software = (
    <>
      <h3>License rates</h3>
      <div className="inputs">
        {numeric("software", "upfrontPerRawTB", "Upfront $ / raw TB")}
        {numeric("software", "upfrontPerServer", "Upfront $ / host")}
        {numeric("software", "monthlyPerCore", "Monthly $ / core")}
        {numeric("software", "monthlyPerRawTB", "Monthly $ / raw TB")}
      </div>
    </>
  )
  const opex = (
    <>
      <h3>Facility and operations</h3>
      <div className="inputs">
        {numeric("opex", "electricityPerKwh", "$ / kWh")}
        {numeric("opex", "pue", "PUE", 1)}
        {numeric("opex", "coloPerKwMonth", "$ / kW-month")}
        {numeric("opex", "internetBandwidthGbps", "Internet Gb/s")}
        {numeric("opex", "internetPerGbpsMonth", "$ / Gb/s-month")}
        {numeric("opex", "annualAdminCost", "Annual admin · $")}
        {numeric(
          "opex",
          "annualHardwareSupportPercent",
          "Annual support · %",
          0,
          100
        )}
        {numeric("opex", "driveReplacementLabor", "Labor $ / HDD swap")}
      </div>
    </>
  )
  switch (section) {
    case "drive":
      return disks
    case "server":
      return (
        <>
          {topology}
          {chassis}
          {host}
        </>
      )
    case "cluster":
      return cluster
    case "workload":
      return workload
    case "software":
      return software
    case "opex":
      return opex
    default:
      return (
        <>
          {topology}
          {disks}
          {chassis}
          <details>
            <summary>Hosts, fabric and racks</summary>
            {host}
            {cluster}
          </details>
          <details>
            <summary>Protection, software and operations</summary>
            {workload}
            {software}
            {opex}
          </details>
        </>
      )
  }
}
