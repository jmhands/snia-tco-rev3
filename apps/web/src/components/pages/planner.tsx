import { BufferFields } from "./buffer-fields"
import { useMemo, useState } from "react"
import {
  ArrowRight,
  Check,
  Copy,
  FileText,
  Printer,
  SlidersHorizontal,
  ChartSpline,
  Plus,
  CircleAlert,
  CheckCircle2,
  ChevronRight,
} from "lucide-react"
import { toast } from "@workspace/ui/components/sonner"
import { Button } from "@workspace/ui/components/button"
import {
  formatCurrency as usd,
  formatCompactCurrency as short,
  formatEffectiveCapacity as capacity,
  formatIops,
  formatDriveCapacity,
  type TcoModel,
  type SectionId,
  HDD_SECTION_LABELS,
  SECTION_META,
  SSD_PRESETS,
  type SavedScenario,
} from "@/lib/tco-model"
import { getProtectionLayout, dynamicLayout } from "@/lib/durability"
import {
  fields,
  bound,
  groups,
  flags,
  keys,
  demandCurve,
  applyStarterWorkload,
  dimensions,
  makeDesign,
  ssdPresetDesign,
  type Design,
  type Evidence,
  type Flag,
  type Key,
  type Plan,
  type Dimension,
} from "@/lib/planning"
import {
  compareFamilies,
  selectedResult,
  lines,
  lineNames,
  resolvedModel,
  type Result,
} from "@/lib/lifecycle"
import {
  decisionText,
  risks,
  stress,
  stressSummary,
  explore,
  studyPair,
  report,
} from "@/lib/decision"
import { Numeric } from "./planner-number"
import { ShelfFields, AddShelf } from "./shelf-fields"
import { integrated, reference } from "@/lib/jbod"
import { calculatorSsdModel, type Family } from "@/lib/planning"
import "./planner.css"

type Props = {
  other: Plan
  switchFamily: (family: Family) => void
  archive?: () => void
  section: SectionId
  plan: Plan
  onPlan: (p: Plan) => void
  navigate: (s: SectionId) => void
  results: Result[]
  editor: TcoModel
  saved: SavedScenario[]
  edit: (d: Design) => void
}
type Inputs = Pick<Props, "plan" | "onPlan">
const pretty = (v: number) =>
  v.toLocaleString("en-US", { maximumFractionDigits: 3 })
function InputSet({ plan, onPlan, names }: { names: Key[] } & Inputs) {
  const s = plan.settings
  return (
    <>
      {names.map((k) => {
        const [label, , min, max] = fields[k] as [
          string,
          number,
          number?,
          number?,
        ]
        return (
          <Numeric
            key={k}
            label={
              plan.family === "hdd" && k === "batch"
                ? "Systems per order"
                : label
            }
            min={min}
            max={max}
            value={s[k]}
            disabled={!!s.curve.length && (k === "growth" || k === "demand")}
            onChange={(n) =>
              onPlan({
                ...plan,
                settings: {
                  ...s,
                  [k]: bound(k, n),
                  curve:
                    k === "years" && s.years !== bound(k, n) ? [] : s.curve,
                },
              })
            }
          />
        )
      })}
    </>
  )
}
function Basics({ plan, onPlan }: Inputs) {
  const s = plan.settings
  return (
    <div className="inputs basics">
      <InputSet
        plan={plan}
        onPlan={onPlan}
        names={["demand", "growth", "years", "read"]}
      />
      <label>
        Purchase timing
        <select
          value={Number(s.upfront)}
          onChange={(e) =>
            onPlan({
              ...plan,
              settings: { ...s, upfront: e.target.value === "1" },
            })
          }
        >
          <option value={0}>Add each year</option>
          <option value={1}>All upfront</option>
        </select>
      </label>
    </div>
  )
}
function EvidenceInputs({
  item,
  change,
}: {
  item?: Evidence
  change: (e: Evidence) => void
}) {
  const v = item ?? { source: "", date: "", confidence: "Unverified" }
  return (
    <div className="inputs">
      <label>
        Source or quote reference
        <input
          value={v.source}
          maxLength={160}
          placeholder="Source / quote ID"
          onChange={(e) => change({ ...v, source: e.target.value })}
        />
      </label>
      <label>
        As of
        <input
          type="date"
          value={v.date}
          onChange={(e) => change({ ...v, date: e.target.value })}
        />
      </label>
      <label>
        Confidence
        <select
          value={v.confidence}
          onChange={(e) => change({ ...v, confidence: e.target.value })}
        >
          {["Unverified", "Estimate", "Quoted", "Measured", "Confirmed"].map(
            (c) => (
              <option key={c}>{c}</option>
            )
          )}
        </select>
      </label>
    </div>
  )
}
function DemandPreview({ plan }: Pick<Inputs, "plan">) {
  const s = plan.settings
  const curve = demandCurve(s)
  const demandLabel = (tb: number) =>
    tb >= 1000 ? pretty(tb / 1000) + " PBe" : capacity(tb)
  return (
    <div className="fine demand-preview">
      <span>
        <b>{demandLabel(curve[0])}</b>
        {s.years > 1 ? (
          <>
            {" "}
            → <b>{demandLabel(curve.at(-1)!)}</b> over {s.years} years
          </>
        ) : (
          " in year 1"
        )}
      </span>
      <span>
        {s.years > 1 && (
          <>
            {s.curve.length
              ? "Custom yearly demand"
              : s.growth + "% annual growth"}{" "}
            ·{" "}
          </>
        )}
        {s.upfront ? "All upfront" : "Add each year"}
      </span>
      {!!s.iops && (
        <span>
          {pretty(s.iops)} IOPS · {s.block} KiB · {s.writes}% writes
        </span>
      )}
      {(s.reduction > 0 || s.reserve > 0) && (
        <span>
          {!!s.reduction && <>{s.reduction}× data reduction</>}
          {s.reduction > 0 && s.reserve > 0 && " · "}
          {!!s.reserve && <>{s.reserve}% rebuild reserve</>}
        </span>
      )}
    </div>
  )
}
function SimpleInputs({ plan, onPlan }: Inputs) {
  const s = plan.settings
  return (
    <>
      <div className="inputs">
        <Numeric
          label="Year 1 capacity · TBe"
          value={s.curve[0] ?? s.demand}
          min={1}
          max={1e8}
          onChange={(demand) =>
            onPlan({
              ...plan,
              settings: s.curve.length
                ? { ...s, curve: [demand, ...s.curve.slice(1)] }
                : { ...s, demand },
            })
          }
        />
        <InputSet plan={plan} onPlan={onPlan} names={["read", "iops"]} />
      </div>
      <DemandPreview plan={plan} />
      <p>
        Enter effective capacity after protection, reduction and target fill.
        Set either performance target to zero to skip it.
      </p>
      <div className="fine">
        {!!s.daily && <span>{pretty(s.daily)} TB/day host writes</span>}
        {!!s.latency && <span>{pretty(s.latency)} ms p99</span>}
        {s.curve.length > 0 && <span>Edit later years in Advanced.</span>}
        {(keys.some(
          (k) =>
            ![
              "demand",
              "read",
              "iops",
              "growth",
              "years",
              "daily",
              "latency",
              "block",
              "writes",
              "reserve",
              "reduction",
            ].includes(k) && s[k] !== fields[k][1]
        ) ||
          Object.keys(flags).some((k) => k !== "upfront" && s[k as Flag])) && (
          <span>Advanced settings are active.</span>
        )}
      </div>
    </>
  )
}

function InputMode({
  advanced,
  setAdvanced,
}: {
  advanced: boolean
  setAdvanced: (mode: boolean) => void
}) {
  return (
    <div className="actions" role="group" aria-label="Input mode">
      {[false, true].map((mode) => (
        <Button
          size="sm"
          key={String(mode)}
          variant={advanced === mode ? "default" : "outline"}
          aria-pressed={advanced === mode}
          onClick={() => setAdvanced(mode)}
        >
          {mode ? "Advanced" : "Simple"}
        </Button>
      ))}
    </div>
  )
}

function Configuration({ plan, onPlan, editor, saved, edit }: Props) {
  const hdd = plan.family === "hdd"
  const [note, setNote] = useState<Key>("demand")
  const [source, setSource] = useState("")
  const [mediaOnly, setMediaOnly] = useState(false)
  const [newBuffer, setNewBuffer] = useState("")
  const s = plan.settings
  const preset = SSD_PRESETS.find((p) => p.id === source)
  const selected = preset ?? saved.find((v) => v.id === source)
  const model = calculatorSsdModel(selected?.model ?? editor)
  const template = plan.designs[0].model
  const mediaDrive = model?.drives.find((d) =>
    model.server.driveAllocations.some(
      (a) => a.driveId === d.id && a.role !== "cache"
    )
  )
  const add = () => {
    if (!model) return
    const copy = structuredClone(mediaOnly ? template : model)
    if (mediaOnly && mediaDrive) {
      const id = crypto.randomUUID()
      copy.drives.push({ ...mediaDrive, id })
      const allocations = copy.server.driveAllocations
      const count = allocations.reduce(
        (sum, a) => sum + (a.role === "cache" ? 0 : a.count),
        0
      )
      copy.server.driveAllocations = [
        { driveId: id, count, role: "capacity" },
        ...allocations.filter((a) => a.role === "cache"),
      ]
    }
    const name = mediaOnly
      ? "Media · " + mediaDrive?.name
      : selected?.name || model.server.name
    onPlan({
      ...plan,
      designs: [
        ...plan.designs,
        preset && !mediaOnly
          ? ssdPresetDesign(preset, crypto.randomUUID())
          : makeDesign(crypto.randomUUID(), name, copy),
      ],
    })
  }
  const patch = (d: Design) =>
    onPlan({
      ...plan,
      ...(hdd ? { selectedDesign: d.id } : {}),
      designs: plan.designs.map((v) => (d.id === v.id ? d : v)),
    })
  const toggle = (k: Flag) =>
    onPlan({ ...plan, settings: { ...s, [k]: !s[k] } })
  return (
    <>
      <section className="panel inset">
        <div className="split">
          <h2>Demand and growth</h2>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              onPlan(applyStarterWorkload(plan))
              toast.success("Applied 10 PB example workload", {
                action: { label: "Undo", onClick: () => onPlan(plan) },
              })
            }}
          >
            Use 10 PB example
          </Button>
        </div>
        <Basics plan={plan} onPlan={onPlan} />
        <DemandPreview plan={plan} />
        <label className="tick">
          <input
            type="checkbox"
            checked={!!s.curve.length}
            onChange={() =>
              onPlan({
                ...plan,
                settings: {
                  ...s,
                  curve: s.curve.length
                    ? []
                    : demandCurve(s).map((n) => Math.min(1e8, +n.toFixed(5))),
                },
              })
            }
          />
          Enter demand by year
        </label>
        {s.curve.length > 0 && (
          <>
            <p>
              Changing the term clears the custom curve. Installed nodes stay in
              service if demand falls.
            </p>
            <div className="inputs">
              {s.curve.map((n, i) => (
                <Numeric
                  label={"Year " + (i + 1) + " · TBe"}
                  key={i}
                  value={n}
                  min={1}
                  max={1e8}
                  onChange={(v) =>
                    onPlan({
                      ...plan,
                      settings: {
                        ...s,
                        curve: s.curve.map((prev, j) => (i === j ? v : prev)),
                      },
                    })
                  }
                />
              ))}
            </div>
          </>
        )}
      </section>
      <section className="panel inset">
        <h2>Designs in this plan</h2>
        {hdd ? (
          <AddShelf plan={plan} onPlan={onPlan} />
        ) : (
          <>
            <p>
              Choose a system preset or import a snapshot from Calculator.
              System presets include endurance and buffer settings. Calculator
              snapshots include hardware only. Measurements apply per node. Zero
              means unknown.
            </p>
            <p>
              To test write buffering, expand an SSD design and choose{" "}
              <b>Compare with SLC buffer</b>. Set host writes under Workload and
              placement. The new hardware values are examples.
            </p>
            <div className="actions">
              <label>
                Import from
                <select
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                >
                  <option value="">
                    {calculatorSsdModel(editor)
                      ? "Current calculator model"
                      : "Select an SSD model"}
                  </option>
                  <optgroup label="SSD system presets">
                    {SSD_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </optgroup>
                  {saved.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
              <Button
                disabled={
                  !model ||
                  plan.designs.length >= 12 ||
                  (mediaOnly && !mediaDrive)
                }
                onClick={add}
              >
                <Plus />
                Add design
              </Button>
            </div>
            {preset && !mediaOnly && <p>{preset.description}</p>}
            {!model && (
              <p>
                Select a saved SSD design or configure an SSD capacity pool in
                Calculator before importing.
              </p>
            )}
            <label className="tick">
              <input
                type="checkbox"
                checked={mediaOnly}
                onChange={() => setMediaOnly(!mediaOnly)}
              />
              Media-only comparison · use{" "}
              {mediaDrive?.name || "a capacity drive"} in {plan.designs[0].name}
            </label>
            {mediaOnly && (
              <p>
                New design uses this drive in every capacity bay. Other
                assumptions stay fixed. Verify physical interface and bay
                compatibility.
              </p>
            )}
          </>
        )}
        {plan.designs.map((d) => (
          <details key={d.id} open={newBuffer === d.id || undefined}>
            <summary>
              {d.name || "Unnamed design"} · {d.model.server.name}
            </summary>
            <div className="inputs">
              <label>
                Design name
                <input
                  maxLength={80}
                  value={d.name}
                  onChange={(e) => patch({ ...d, name: e.target.value })}
                  onBlur={() => {
                    if (!d.name.trim()) patch({ ...d, name: "Custom design" })
                  }}
                />
              </label>
              <Numeric
                label="Measured p99 · ms"
                value={d.p99}
                onChange={(p99) => patch({ ...d, p99 })}
              />
              {!hdd && (
                <Numeric
                  label="Capacity SSD · DWPD"
                  value={d.dwpd}
                  onChange={(dwpd) => patch({ ...d, dwpd })}
                />
              )}
              <Numeric
                label="Measured reads · GB/s"
                value={d.measuredRead}
                onChange={(measuredRead) => patch({ ...d, measuredRead })}
              />
            </div>
            {d.model.workload.protectionScheme === "dynamic" && (
              <p>
                Dynamic EC · two capacity shards per node, one node omitted per
                stripe, four parity shards and a 150-shard ceiling. The estimate
                assumes one failure domain per node and full rebalancing.
              </p>
            )}
            {d.jbod && <ShelfFields design={d} shelf={d.jbod} patch={patch} />}
            {!hdd && (
              <BufferFields
                design={d}
                patch={patch}
                full={plan.designs.length >= 12}
                add={(copy) => {
                  const designs = [...plan.designs]
                  designs.splice(designs.indexOf(d) + 1, 0, copy)
                  onPlan({ ...plan, designs })
                  setNewBuffer(copy.id)
                  toast.success("Added a buffered copy below this design")
                }}
              />
            )}
            <EvidenceInputs
              item={d.evidence}
              change={(evidence) => patch({ ...d, evidence })}
            />
            <div className="actions">
              {hdd ? (
                <Button
                  variant="outline"
                  disabled={plan.designs.length >= 12}
                  onClick={() => {
                    const id = crypto.randomUUID()
                    onPlan({
                      ...plan,
                      selectedDesign: id,
                      designs: [
                        ...plan.designs,
                        { ...structuredClone(d), id, name: d.name + " copy" },
                      ],
                    })
                  }}
                >
                  Duplicate design
                </Button>
              ) : (
                <>
                  <Button variant="outline" onClick={() => edit(d)}>
                    Edit a copy
                  </Button>
                  <Button
                    variant="outline"
                    disabled={!model}
                    onClick={() => {
                      if (!model) return
                      patch(
                        preset
                          ? ssdPresetDesign(preset, d.id)
                          : makeDesign(d.id, d.name, structuredClone(model))
                      )
                      toast.success("Design replaced, measurements cleared", {
                        action: { label: "Undo", onClick: () => onPlan(plan) },
                      })
                    }}
                  >
                    Replace from{" "}
                    {preset
                      ? "preset"
                      : selected
                        ? "saved model"
                        : "calculator"}
                  </Button>
                </>
              )}
              <Button
                variant="ghost"
                disabled={plan.designs.length === 1}
                onClick={() => {
                  onPlan({
                    ...plan,
                    selectedDesign:
                      plan.selectedDesign === d.id
                        ? undefined
                        : plan.selectedDesign,
                    designs: plan.designs.filter((v) => v !== d),
                  })
                  toast.info("Design removed", {
                    action: { label: "Undo", onClick: () => onPlan(plan) },
                  })
                }}
              >
                Remove
              </Button>
            </div>
          </details>
        ))}
      </section>
      <section className="panel inset">
        <h2>Constraints and lifecycle</h2>
        <p>
          Zero disables an optional constraint or charge. Set shared reduction
          or fill to zero to use each design’s value. The plan sets the term,
          discount rate and resale for all designs.
        </p>
        {groups.map(([name, names], i) => (
          <details key={name} open={i === 0}>
            <summary>{name}</summary>
            <div className="inputs">
              <InputSet plan={plan} onPlan={onPlan} names={names} />
            </div>
            {i === 0 && (
              <p>
                Sequential reads and mixed random I/O are separate targets.
                Capacity-tier ceilings exclude cache hits. Rebuild reserve
                reduces available throughput and IOPS. A p99 target requires a
                measurement.
                {!hdd &&
                  " To check endurance, set host TB/day and enter DWPD for each SSD tier. A buffer only reduces capacity writes when you set a forwarded share below 100%."}
              </p>
            )}
            {i === 1 && (
              <p>
                Lead time shifts order dates. Equipment is paid for when
                installed. Price changes apply to later purchases.
              </p>
            )}
            {i === 2 && (
              <p>
                Labor rate also applies to on-call hours. Spares are held
                outside the active pool.
              </p>
            )}
            {i === 4 && (
              <p>
                Retirement charges apply to each refresh and to the final fleet
                at exit.
              </p>
            )}
            {i === 5 && (
              <p>
                Use your own incident frequency, including any correlated
                events. Exposure stays separate unless enabled.
              </p>
            )}
            {(
              [
                ["nodes", "site"],
                [],
                [],
                ["bundled", "covered", "flat", "excludeCache"],
                [],
                ["risk"],
              ] as Flag[][]
            )[i]
              .filter((k) => !hdd || k !== "excludeCache")
              .map((k) => (
                <label key={k} className="tick">
                  <input
                    type="checkbox"
                    checked={s[k]}
                    onChange={() => toggle(k)}
                  />
                  {flags[k]}
                </label>
              ))}
          </details>
        ))}
      </section>
      <section className="panel inset">
        <h2>Assumption sources</h2>
        <p>
          Record decisions here, including confirmed zero costs. Plan links
          contain all inputs and notes.
        </p>
        <label>
          Assumption
          <select value={note} onChange={(e) => setNote(e.target.value as Key)}>
            {keys.map((k) => (
              <option key={k} value={k}>
                {fields[k][0]} · {s[k]} {plan.notes[k]?.source ? "✓" : ""}
              </option>
            ))}
          </select>
        </label>
        <EvidenceInputs
          item={plan.notes[note]}
          change={(v) =>
            onPlan({ ...plan, notes: { ...plan.notes, [note]: v } })
          }
        />
      </section>
    </>
  )
}

function Schedule({ r }: { r: Result }) {
  if (r.reason) return <p role="status">{r.reason}</p>
  const first = r.years[0]
  return (
    <section className="panel inset">
      <div className="split">
        <h2>{r.design.name} · annual plan</h2>
        <span className="muted">
          {first.read.toFixed(1)} GB/s read ceiling · {formatIops(first.iops)}{" "}
          in year one
        </span>
      </div>
      {!r.design.jbod && (
        <p>
          Per node ·{" "}
          {r.design.model.server.driveAllocations
            .map((a) => {
              const drive = r.design.model.drives.find(
                (v) => v.id === a.driveId
              )
              return (
                a.count +
                " × " +
                (drive?.name ?? a.driveId) +
                (a.role === "cache"
                  ? r.design.buffer
                    ? " buffer"
                    : " cache"
                  : "")
              )
            })
            .join(" · ")}{" "}
          · {r.design.model.server.nicCount * r.design.model.server.portsPerNic}{" "}
          × {r.design.model.server.nicSpeedGbps}G
        </p>
      )}
      {r.design.evidence.confidence === "Estimate" &&
        r.design.evidence.source && (
          <p>Estimate · {r.design.evidence.source}</p>
        )}
      {first.capacityEc && (
        <p>
          Dynamic EC estimate using one failure domain per node. Each year
          assumes data has rebalanced across the installed nodes.
        </p>
      )}
      {r.design.jbod && (
        <p>
          {reference(r.design.jbod)?.note ?? "Hosts have dedicated shelves."}{" "}
          Inventory shows installed equipment at input prices. Annual spend
          includes purchases, refreshes and operating costs.
        </p>
      )}
      {r.design.buffer && (
        <p>
          Buffer ·{" "}
          {first.bufferEc ? "dynamic EC" : r.design.buffer.copies + " copies"} ·{" "}
          {r.design.buffer.destagePercent}% of writes reach capacity before
          protection.{" "}
          {first.endurance
            ? "Rated for " +
              r.design.buffer.dwpd +
              " buffer DWPD and " +
              r.design.dwpd +
              " capacity DWPD."
            : r.design.dwpd && r.design.buffer.dwpd
              ? "Set daily host writes in Advanced to check endurance."
              : "Set host writes and both DWPD ratings in Advanced to check endurance."}
        </p>
      )}
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Year</th>
              {r.years.map((y) => (
                <th key={y.year}>{y.year}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(
              [
                "demand",
                "capacity",
                "nodes",
                "added",
                "refreshed",
                "racks",
                "kw",
                "gross",
              ] as const
            ).map((k, i) => (
              <tr key={k}>
                <th>
                  {
                    [
                      "Demand · TBe",
                      "Sized · TBe",
                      r.design.jbod ? "Hosts" : "Nodes",
                      r.design.jbod ? "New hosts" : "New nodes",
                      "Refreshes",
                      "Racks",
                      "Peak kW",
                      "Gross spend",
                    ][i]
                  }
                </th>
                {r.years.map((y) => (
                  <td key={y.year}>
                    {k === "gross" ? short(y.gross) : pretty(y[k])}
                  </td>
                ))}
              </tr>
            ))}
            {first.capacityEc && (
              <>
                <tr>
                  <th>Capacity EC</th>
                  {r.years.map((y) => (
                    <td key={y.year}>{y.capacityEc}</td>
                  ))}
                </tr>
                <tr>
                  <th>Parity · % raw</th>
                  {r.years.map((y) => (
                    <td key={y.year}>
                      {(400 / dynamicLayout(y.nodes).totalShards).toFixed(2)}%
                    </td>
                  ))}
                </tr>
              </>
            )}
            {first.bufferEc && (
              <tr>
                <th>Buffer EC</th>
                {r.years.map((y) => (
                  <td key={y.year}>{y.bufferEc}</td>
                ))}
              </tr>
            )}
            {first.endurance &&
              (
                [
                  ["capacityTB", "Capacity writes · TB/day"],
                  ["capacityDwpd", "Capacity DWPD"],
                  ["bufferTB", "Buffer writes · TB/day"],
                  ["bufferDwpd", "Buffer DWPD"],
                ] as const
              )
                .filter(([k]) => r.design.buffer || !k.startsWith("buffer"))
                .map(([key, label]) => (
                  <tr key={key}>
                    <th>{label}</th>
                    {r.years.map((y) => (
                      <td key={y.year}>{pretty(y.endurance![key])}</td>
                    ))}
                  </tr>
                ))}
            {r.design.jbod &&
              (
                [
                  ["shelves", "Chassis incl. bases"],
                  ["external", "External JBODs"],
                  ["added", "New chassis"],
                  ["refreshed", "Refreshed chassis"],
                  ["disks", "Installed HDDs"],
                  ["hotSpares", "Hot spares"],
                  ["spinning", "Spinning data HDDs"],
                  ["adapters", "External adapters"],
                  ["cables", "SAS cables"],
                  [
                    "ru",
                    integrated(r.design.jbod) ? "Occupied OU" : "Occupied RU",
                  ],
                  ["diskCost", "HDD inventory"],
                  ["enclosureCost", "Chassis inventory"],
                  ["attachmentCost", "Adapters & cables"],
                  ["hostCost", "Host inventory"],
                  ["networkCost", "Fabric inventory"],
                ] as const
              ).map(([key, label]) => (
                <tr key={key}>
                  <th>{label}</th>
                  {r.years.map((y) => (
                    <td key={y.year}>
                      {key.endsWith("Cost")
                        ? short(y.jbod![key])
                        : pretty(y.jbod![key])}
                    </td>
                  ))}
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      <div className="split fine">
        <span>
          Per sized TBe / mo <b>{usd(r.sizedUnit, 2)}</b>
        </span>
        <span>
          Net after resale <b>{short(r.net)}</b>
        </span>
        <span>
          NPV <b>{short(r.npv)}</b>
        </span>
      </div>
    </section>
  )
}
function FamilyComparison({ plan, other }: Pick<Props, "plan" | "other">) {
  const [swap, setSwap] = useState(false)
  const source = swap ? other : plan
  const rows = compareFamilies(source, swap ? plan : other)
  const s = source.settings
  const curve = demandCurve(s)
  return (
    <section className="panel inset">
      <div className="split">
        <h2>SSD and HDD · shared requirements</h2>
        <label>
          Use workload and site from
          <select
            value={source.family}
            onChange={(e) => setSwap(e.target.value !== plan.family)}
          >
            <option value="ssd">SSD planner</option>
            <option value="hdd">HDD planner</option>
          </select>
        </label>
      </div>
      <p>
        {capacity(curve[0])} → {capacity(curve.at(-1)!)} over {s.years} years ·{" "}
        {pretty(s.read)} GB/s · {pretty(s.iops)} random IOPS ·{" "}
        {s.latency ? s.latency + " ms p99" : "No latency target"}
      </p>
      <p>
        Both families use the selected plan’s constraints, lifecycle and the
        facility and Internet rates of {source.designs[0].name}. Check license
        rates, reduction, target fill and performance evidence before choosing.
        An order counts whole systems for fixed HDD layouts.
      </p>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {[
                "Family",
                "Design",
                "$/TBe/mo",
                "Gross TCO",
                "Year 1 GB/s",
                "Year 1 IOPS",
                "Reduction",
                "License $/TB/mo",
                "Final racks",
              ].map((label) => (
                <th key={label}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const d = r.design
              const family = d.jbod ? "HDD" : "SSD"
              const y = r.years[0]
              return (
                <tr key={family + d.id}>
                  <th>{family}</th>
                  <td>{d.name}</td>
                  {r.reason ? (
                    <td colSpan={7}>{r.reason}</td>
                  ) : (
                    <>
                      <td>
                        <b>{usd(r.unit, 2)}</b>
                      </td>
                      <td>{short(r.gross)}</td>
                      <td>{pretty(y.read)}</td>
                      <td>{formatIops(y.iops)}</td>
                      <td>
                        {s.reduction || d.model.workload.dataReductionRatio}×
                      </td>
                      <td>{usd(d.model.software.monthlyPerRawTB, 3)}</td>
                      <td>{r.years.at(-1)!.racks}</td>
                    </>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p>
        This comparison is temporary. Share, export and reports use only the
        active planner.
      </p>
    </section>
  )
}
function Comparison({
  plan,
  other,
  onPlan,
  results,
  navigate,
  openAdvanced,
}: Props & { openAdvanced: () => void }) {
  const [cross, setCross] = useState(false)
  const [selected, setSelected] = useState("")
  const chosen =
    plan.family === "hdd"
      ? selectedResult(plan, results)
      : (results.find((r) => r.design.id === selected && !r.reason) ??
        results[0])
  const max = Math.max(1, ...results.map((r) => r.gross))
  return (
    <>
      <section className="panel inset">
        <div className="split">
          <h2>Capacity and performance</h2>
          <div className="actions">
            <Button
              size="sm"
              variant="outline"
              aria-expanded={cross}
              onClick={() => setCross(!cross)}
            >
              {cross ? "Close SSD and HDD comparison" : "Compare SSD and HDD"}
            </Button>
            <Button size="sm" variant="outline" onClick={openAdvanced}>
              <SlidersHorizontal />
              Advanced inputs
            </Button>
          </div>
        </div>
        <SimpleInputs plan={plan} onPlan={onPlan} />
      </section>
      {cross && <FamilyComparison plan={plan} other={other} />}
      <section className="panel rankings">
        <div className="split heading">
          <h2>{plan.family?.toUpperCase()} cost per demanded TBe / month</h2>
          <div className="legend">
            {["Acquisition", "Software", "Operations"].map((v, i) => (
              <span key={v}>
                <i className={"part" + i} />
                {v}
              </span>
            ))}
          </div>
        </div>
        <div className="rank columns">
          <span>Design</span>
          <span className="bar">Gross cost mix</span>
          <span>Final capacity</span>
          <span>Gross TCO</span>
          <span>$/TBe/mo</span>
        </div>
        {results.map((r) => {
          const d = r.design
          const last = r.years.at(-1)
          const media = d.jbod
            ? d.model.drives
            : d.model.server.driveAllocations
                .filter((a) => a.role !== "cache")
                .map((a) => d.model.drives.find((v) => v.id === a.driveId))
                .filter((v) => !!v)
          const gap = results[0].gross
            ? (r.gross / results[0].gross - 1) * 100
            : 0
          return (
            <button
              key={d.id}
              className="rank choice"
              aria-pressed={r === chosen}
              onClick={() => {
                if (d.jbod) onPlan({ ...plan, selectedDesign: d.id })
                else setSelected(d.id)
                if (r.reason) {
                  if (d.jbod) navigate("summary")
                  else openAdvanced()
                }
              }}
            >
              <span className="design">
                <b>{d.name}</b>
                <small>
                  {media
                    .map(
                      (v) => formatDriveCapacity(v.capacityTB) + " " + v.medium
                    )
                    .join(" + ") || "No capacity"}
                  {d.model.server.driveAllocations.some(
                    (a) => a.role === "cache"
                  )
                    ? d.buffer
                      ? " + write buffer"
                      : " + cache"
                    : ""}
                </small>
              </span>
              {last ? (
                <>
                  <span className="bar">
                    <span className="segments">
                      {r.parts.map((v, i) => (
                        <i
                          className={"part" + i}
                          key={i}
                          style={{ width: (v / max) * 100 + "%" }}
                        />
                      ))}
                    </span>
                  </span>
                  <span className="sized">
                    {capacity(last.capacity)}
                    <small>
                      +
                      {Math.max(
                        0,
                        (last.capacity / last.demand - 1) * 100
                      ).toFixed(1)}
                      % vs need
                    </small>
                  </span>
                  <span>
                    {short(r.gross)}
                    <small>
                      {last.jbod ? (
                        <>
                          {last.nodes} hosts · {last.jbod.shelves} chassis
                        </>
                      ) : (
                        <>
                          {last.nodes} {last.nodes === 1 ? "node" : "nodes"}
                        </>
                      )}{" "}
                      · {last.racks} {last.racks === 1 ? "rack" : "racks"}
                    </small>
                  </span>
                  <span>
                    <b className="price">{usd(r.unit, 2)}</b>
                    {r.gross - results[0].gross < 0.005 ? (
                      <small className="best">
                        <Check size={12} />
                        Lowest cost
                      </small>
                    ) : (
                      <small>
                        {gap
                          ? "+" + gap.toFixed(1) + "%"
                          : short(r.gross) + " more"}
                      </small>
                    )}
                  </span>
                </>
              ) : (
                <span className="excluded">
                  <CircleAlert size={15} />
                  Excluded · {r.reason} <ChevronRight size={14} />
                </span>
              )}
            </button>
          )
        })}
        <div className="foot" aria-live="polite">
          {decisionText(results)}{" "}
          <button onClick={() => navigate("explore")}>
            Find break-even <ArrowRight size={14} />
          </button>
        </div>
      </section>
      {(!chosen.reason || chosen.design.jbod) && <Schedule r={chosen} />}
      <section className="panel inset">
        <h2>What differs between designs</h2>
        {plan.family === "hdd" && (
          <p>
            These are illustrative costs for physical layouts. More disks per
            host reduce compute overhead but concentrate failures and can limit
            bandwidth. Set a read or IOPS target to see when another system is
            needed.
          </p>
        )}
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Design",
                  ...(plan.family === "hdd"
                    ? ["HDDs / host", "Chassis / system"]
                    : []),
                  "Protection",
                  "Reduction",
                  "Fill",
                  "$/raw TB/mo",
                  "$/kWh",
                  "Read source",
                ].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {results.map(({ design: d, years }) => {
                const m = resolvedModel(d, plan.settings, plan.designs[0].model)
                const w = m.workload
                const layout = getProtectionLayout(
                  w.protectionScheme,
                  w.dataShards,
                  w.parityShards,
                  years[0]?.nodes ?? m.cluster.serverCount
                )
                return (
                  <tr key={d.id}>
                    <th>{d.name}</th>
                    {d.jbod && (
                      <>
                        <td>
                          {reference(d.jbod)
                            ? (d.jbod.filled * reference(d.jbod)!.shelves) /
                              reference(d.jbod)!.hosts
                            : "≤ " + d.jbod.filled * d.jbod.fanout}
                        </td>
                        <td>
                          {reference(d.jbod)?.shelves ?? "≤ " + d.jbod.fanout}
                        </td>
                      </>
                    )}
                    <td>
                      {years[0]?.capacityEc
                        ? "Dynamic EC " +
                          years[0].capacityEc +
                          " → " +
                          years.at(-1)?.capacityEc
                        : layout.label}
                    </td>
                    <td>{w.dataReductionRatio}×</td>
                    <td>{w.capacityUtilizationPercent}%</td>
                    <td>{usd(m.software.monthlyPerRawTB, 3)}</td>
                    <td>{usd(m.opex.electricityPerKwh, 4)}</td>
                    <td>{d.measuredRead ? "Measured" : "Theoretical"}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p>
          Gross cost uses the same demand each year across designs. Spare
          capacity earns no credit. Check quoted prices and workload
          measurements before purchase.
        </p>
        {plan.family === "hdd" && (
          <details>
            <summary>How do these systems compare with Amazon S3?</summary>
            <p>
              Start with the same logical bytes and recovery window. One decimal
              TB is about 931.32 S3 billing GB. Add requests, retrievals,
              transfers, replicas and early deletion fees. For archives, include
              restore time and the cost of a temporary copy.
            </p>
            <p>
              These rankings cover owned equipment. AWS describes a storage
              fleet with erasure coding but publishes no per-class bill of
              materials in the cited sources. See{" "}
              <a
                className="underline"
                href="https://docs.aws.amazon.com/AmazonS3/latest/userguide/storage-class-intro.html"
                target="_blank"
                rel="noreferrer"
              >
                S3 storage classes
              </a>
              ,{" "}
              <a
                className="underline"
                href="https://aws.amazon.com/s3/pricing/"
                target="_blank"
                rel="noreferrer"
              >
                regional rates
              </a>{" "}
              and{" "}
              <a
                className="underline"
                href="https://github.com/jmhands/snia-tco-rev3/blob/develop/docs/HDD-ARCHITECTURES.md"
                target="_blank"
                rel="noreferrer"
              >
                hardware and cost assumptions
              </a>
              .
            </p>
          </details>
        )}
      </section>
    </>
  )
}

type Sweep = ReturnType<typeof explore>
function Crossings({ study }: { study: Sweep }) {
  if (!study)
    return (
      <p>Choose two designs and a valid range. Growth is limited to 200%.</p>
    )
  const { a, b, samples, crossings } = study
  const valid = samples.filter((x) => !x.reason)
  if (!valid.length)
    return <p>No jointly feasible sample. {samples[0].reason}</p>
  return (
    <>
      {crossings.length ? (
        crossings.map(({ before, after }) => (
          <div className="crossing" key={after.x}>
            <b>Near {pretty(after.x)}</b> ·{" "}
            {before.winner === "a" ? a.name : b.name} →{" "}
            {after.winner === "tie"
              ? "tie"
              : after.winner === "a"
                ? a.name
                : b.name}
            <small>
              Final nodes · {a.name} {before.nodes[0]} → {after.nodes[0]} /{" "}
              {b.name} {before.nodes[1]} → {after.nodes[1]}
            </small>
          </div>
        ))
      ) : (
        <p>No cost crossover found at the tested points.</p>
      )}
      <p>
        {a.name} ranges from {short(Math.min(...valid.map((v) => v.left)))} to{" "}
        {short(Math.max(...valid.map((v) => v.left)))}. {b.name} ranges from{" "}
        {short(Math.min(...valid.map((v) => v.right)))} to{" "}
        {short(Math.max(...valid.map((v) => v.right)))}. {valid.length} of 101
        samples meet both designs’ constraints.
      </p>
    </>
  )
}
function Stress({ plan, onPlan }: Inputs) {
  const { stats, misses } = useMemo(() => stress(plan), [plan])
  return (
    <section className="panel inset">
      <h2>How stable is the ranking?</h2>
      <p>
        Test all 16 high and low combinations of media prices, monthly raw
        capacity licenses, electricity and data reduction (minimum 1×). Each
        change applies across all designs. Ties count for both.
      </p>
      <Numeric
        label="Stress range · ±%"
        min={0}
        max={90}
        value={plan.settings.spread}
        onChange={(spread) =>
          onPlan({ ...plan, settings: { ...plan.settings, spread } })
        }
      />
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Design</th>
              <th>Low $/TBe/mo</th>
              <th>High $/TBe/mo</th>
              <th>Eligible</th>
              <th>Lowest cost</th>
            </tr>
          </thead>
          <tbody>
            {stats.map((v, i) => (
              <tr key={plan.designs[i].id}>
                <th>{v.name}</th>
                <td>{v.eligible ? usd(v.low, 2) : "—"}</td>
                <td>{v.eligible ? usd(v.high, 2) : "—"}</td>
                <td>{v.eligible}/16</td>
                <td>{v.wins}/16</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        {misses} cases with no eligible design. Counts describe the tested
        combinations only.
      </p>
    </section>
  )
}
function Explorer({ plan, onPlan, study }: Inputs & { study: Sweep }) {
  const s = plan.study
  const { a, b } = studyPair(plan)
  const [index, setIndex] = useState(50)
  const patch = (next: Partial<typeof s>) =>
    onPlan({
      ...plan,
      study: { ...s, first: a.id, second: b?.id ?? "", ...next },
    })
  const options = plan.designs.map((d) => (
    <option key={d.id} value={d.id}>
      {d.name}
    </option>
  ))
  const point = study?.samples[index]
  const max = Math.max(
    1,
    ...(study?.samples.map((v) => (v.reason ? 0 : Math.max(v.left, v.right))) ??
      [])
  )
  return (
    <>
      <section className="panel inset">
        <h2>Test a range</h2>
        <div className="inputs">
          <label>
            First design
            <select
              value={a.id}
              onChange={(e) =>
                patch({
                  first: e.target.value,
                  second: e.target.value === b?.id ? a.id : b?.id,
                })
              }
            >
              {options}
            </select>
          </label>
          <label>
            Second design
            <select
              value={b?.id ?? ""}
              onChange={(e) =>
                patch({
                  second: e.target.value,
                  first: e.target.value === a.id ? b?.id : a.id,
                })
              }
            >
              {options}
            </select>
          </label>
          <label>
            Variable
            <select
              value={s.dimension}
              onChange={(e) => {
                const dimension = e.target.value as Dimension
                patch({
                  dimension,
                  low: 0,
                  high: {
                    read: 600,
                    growth: 50,
                    license: 10,
                    power: 1,
                    internet: 300,
                    media: plan.family === "hdd" ? 40 : 500,
                  }[dimension],
                })
              }}
            >
              {Object.entries(dimensions).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="inputs">
          <Numeric
            label="Low"
            value={s.low}
            onChange={(low) => patch({ low })}
          />
          <Numeric
            label="High"
            value={s.high}
            onChange={(high) => patch({ high })}
          />
        </div>
        <p>
          Each point resizes both designs. Growth tests replace any custom
          demand curve. Ranges describe the tested assumptions.
        </p>
      </section>
      <section className="panel inset">
        <h2>{dimensions[s.dimension]}</h2>
        {study && point && (
          <>
            <div className="legend">
              <span>
                <i className="part0" />
                {a.name} · solid
              </span>
              <span>
                <i className="part1" />
                {b?.name} · dashed
              </span>
            </div>
            <div className="plot">
              <div className="scale">
                {[1, 0.75, 0.5, 0.25, 0].map((v) => (
                  <span key={v}>{short(max * v)}</span>
                ))}
              </div>
              <svg
                viewBox="0 0 1000 230"
                preserveAspectRatio="none"
                role="img"
                aria-label="Gross cost by test point. Inspect values with the slider."
              >
                {[0, 0.25, 0.5, 0.75, 1].map((v) => (
                  <line
                    key={v}
                    x1={0}
                    x2={1000}
                    y1={v * 230}
                    y2={v * 230}
                    stroke="var(--border)"
                  />
                ))}
                {(["left", "right"] as const).map((k, i) => (
                  <path
                    key={k}
                    d={study.samples
                      .map((v, j) =>
                        v.reason
                          ? ""
                          : (j === 0 || study.samples[j - 1].reason
                              ? "M" + j * 10 + " "
                              : ["read", "growth"].includes(s.dimension)
                                ? "H" + j * 10 + "V"
                                : "L" + j * 10 + " ") +
                            230 * (1 - v[k] / max)
                      )
                      .join(" ")}
                    fill="none"
                    stroke={i ? "var(--sw)" : "var(--hw)"}
                    strokeWidth="3"
                    strokeDasharray={i ? "7 4" : undefined}
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
                <line
                  x1={index * 10}
                  x2={index * 10}
                  y1={0}
                  y2={230}
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeDasharray="3 4"
                />
              </svg>
              <input
                aria-label="Inspect test point"
                type="range"
                min={0}
                max={100}
                value={index}
                onChange={(e) => setIndex(+e.target.value)}
              />
              <div className="split">
                <span>{pretty(s.low)}</span>
                <b>{pretty(point.x)}</b>
                <span>{pretty(s.high)}</span>
              </div>
            </div>
            <div className="fine" aria-live="polite">
              {point.reason
                ? "Excluded · " + point.reason
                : a.name +
                  " " +
                  usd(point.left) +
                  "  /  " +
                  b?.name +
                  " " +
                  usd(point.right) +
                  "  ·  difference " +
                  usd(Math.abs(point.delta))}
            </div>
          </>
        )}
        <Crossings study={study} />
        <p>
          101 evenly spaced tests with refinement around detected changes.
          Discrete orders can reverse the ranking without equal prices. Narrow
          the range to inspect small intervals.
        </p>
      </section>
      <Stress plan={plan} onPlan={onPlan} />
    </>
  )
}
function Audit({
  plan,
  results,
  study,
}: {
  plan: Plan
  results: Result[]
  study: Sweep
}) {
  const [first, second] = results.filter((r) => !r.reason)
  const curve = demandCurve(plan.settings)
  return (
    <>
      <section className="panel inset executive">
        <h2>{decisionText(results)}</h2>
        <p>
          SNIA Storage TCO Lab · Plan v{plan.version} · USD · {curve.length}{" "}
          years · {capacity(curve[0])} → {capacity(curve.at(-1)!)} ·{" "}
          {plan.settings.read} GB/s · {plan.settings.discount}% discount rate
        </p>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Design",
                  "Gross TCO",
                  "Net",
                  "NPV",
                  "$/TBe/mo",
                  plan.family === "hdd"
                    ? "Hosts / chassis by year"
                    : "Nodes by year",
                ].map((v) => (
                  <th key={v}>{v}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {results.map((r) => (
                <tr key={r.design.id}>
                  <th>{r.design.name}</th>
                  {r.reason ? (
                    <td colSpan={5}>Excluded · {r.reason}</td>
                  ) : (
                    <>
                      <td>{usd(r.gross)}</td>
                      <td>{usd(r.net)}</td>
                      <td>{usd(r.npv)}</td>
                      <td>{usd(r.unit, 2)}</td>
                      <td>
                        {r.years
                          .map((y) =>
                            y.jbod ? y.nodes + " / " + y.jbod.shelves : y.nodes
                          )
                          .join(" → ")}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {plan.family === "ssd" && !!plan.settings.daily && (
          <>
            <h3>
              Year 1 endurance · {pretty(plan.settings.daily)} TB/day from hosts
            </h3>
            {results.map(({ design, years }) => {
              const e = years[0]?.endurance
              return e ? (
                <p key={design.id}>
                  <b>{design.name}</b> · capacity {pretty(e.capacityDwpd)} of{" "}
                  {design.dwpd} DWPD
                  {design.buffer && (
                    <>
                      {" "}
                      · buffer {pretty(e.bufferDwpd)} of {design.buffer.dwpd}{" "}
                      DWPD ·{" "}
                      {years[0].bufferEc
                        ? years[0].bufferEc + " EC"
                        : design.buffer.copies + " copies"}{" "}
                      · {design.buffer.destagePercent}% forwarded before
                      protection
                    </>
                  )}
                </p>
              ) : null
            })}
          </>
        )}
        {first && second && (
          <>
            <h3>
              Cost difference · {first.design.name} versus {second.design.name}
            </h3>
            <p>
              {["Acquisition", "Software", "Operations"]
                .map(
                  (label, i) =>
                    label + " " + usd(first.parts[i] - second.parts[i])
                )
                .join("  ·  ")}
            </p>
          </>
        )}
        {study && (
          <>
            <h3>
              {study.a.name} vs {study.b.name} ·{" "}
              {dimensions[plan.study.dimension]} ({plan.study.low}–
              {plan.study.high})
            </h3>
            <Crossings study={study} />
          </>
        )}
        <p>{stressSummary(plan)}</p>
        <h3>Before approval</h3>
        {risks(plan, results).map((v) => (
          <p key={v}>• {v}</p>
        ))}
        <p>
          Annual outage exposure ·{" "}
          {usd(
            plan.settings.incidents *
              plan.settings.downtime *
              plan.settings.impact
          )}{" "}
          · {plan.settings.risk ? "included" : "separate"}. Rankings use gross
          cost per demanded TBe-month. Export JSON for reproducible assumptions.
        </p>
        <div className="actions print:hidden">
          <Button onClick={() => window.print()}>
            <Printer />
            Print / PDF
          </Button>
          <Button
            variant="outline"
            onClick={async () => {
              const md = report(plan, results, study)
              try {
                await navigator.clipboard.writeText(md)
                toast.success("Report copied")
              } catch {
                window.prompt("Copy report", md)
              }
            }}
          >
            <Copy />
            Copy Markdown
          </Button>
        </div>
      </section>
      <details className="panel inset print:hidden">
        <summary>Evidence and review status</summary>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Design or input</th>
                <th>Source</th>
                <th>Date</th>
                <th>Confidence</th>
              </tr>
            </thead>
            <tbody>
              {plan.designs.map((v) => (
                <tr key={v.id}>
                  <th>{v.name}</th>
                  <td>{v.evidence.source || "Missing"}</td>
                  <td>{v.evidence.date || "—"}</td>
                  <td>{v.evidence.confidence}</td>
                </tr>
              ))}
              {keys.map((k) => (
                <tr key={k}>
                  <th>
                    {fields[k][0]} · {plan.settings[k]}
                  </th>
                  <td>{plan.notes[k]?.source || "Missing"}</td>
                  <td>{plan.notes[k]?.date || "—"}</td>
                  <td>{plan.notes[k]?.confidence || "Unverified"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <div className="print:hidden">
        <h2>Audit the numbers</h2>
        <p>
          Orders are relative to launch month zero. Negative dates indicate
          pre-launch orders. CSV includes the detailed ledger and source notes.
        </p>
      </div>
      {results
        .filter((r) => !r.reason)
        .map((r) => (
          <details className="panel inset print:hidden" key={r.design.id}>
            <summary>
              {r.design.name} · {usd(r.gross)}
            </summary>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>Line item</th>
                    {r.years.map((y) => (
                      <th key={y.year}>Year {y.year}</th>
                    ))}
                    <th>Term</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th>Order month</th>
                    {r.years.map((y) => (
                      <td key={y.year}>
                        {y.added +
                        y.refreshed +
                        (y.jbod?.added ?? 0) +
                        (y.jbod?.refreshed ?? 0)
                          ? y.orderMonth
                          : "—"}
                      </td>
                    ))}
                    <td />
                  </tr>
                  <tr>
                    <th>Constraint</th>
                    {r.years.map((y) => (
                      <td key={y.year}>{y.limit}</td>
                    ))}
                    <td />
                  </tr>
                  {lines.map((k) => (
                    <tr key={k}>
                      <th>{lineNames[k]}</th>
                      {r.years.map((y) => (
                        <td key={y.year}>{usd(y.ledger[k], 2)}</td>
                      ))}
                      <td>{usd(r.total[k], 2)}</td>
                    </tr>
                  ))}
                  {(["gross", "credit", "pv"] as const).map((k) => (
                    <tr key={k}>
                      <th>
                        {
                          {
                            gross: "Gross",
                            credit: "Resale credit",
                            pv: "Discounted net",
                          }[k]
                        }
                      </th>
                      {r.years.map((y) => (
                        <td key={y.year}>{usd(y[k], 2)}</td>
                      ))}
                      <td>
                        {usd(
                          r.years.reduce((v, y) => v + y[k], 0),
                          2
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        ))}
    </>
  )
}
function HddEditor({
  section,
  plan,
  results,
  onPlan,
  openAdvanced,
}: Props & { openAdvanced: () => void }) {
  const result = selectedResult(plan, results)
  const d = result.design
  const last = result.years.at(-1)
  function patch(next: Design) {
    onPlan({
      ...plan,
      selectedDesign: d.id,
      designs: plan.designs.map((item) => (item.id === d.id ? next : item)),
    })
  }
  if (!d.jbod) return null
  const { settings } = plan
  const siteOverride =
    section === "opex" && settings.site && d !== plan.designs[0]
  return (
    <>
      <section className="panel inset">
        <div className="split">
          <label>
            HDD design
            <select
              value={d.id}
              onChange={(e) =>
                onPlan({ ...plan, selectedDesign: e.target.value })
              }
            >
              {plan.designs.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name || "Unnamed design"}
                </option>
              ))}
            </select>
          </label>
          {last && (
            <div className="fine">
              <span>
                {settings.years}-year TCO <b>{short(result.gross)}</b>
              </span>
              <span>
                Per demanded TBe / mo <b>{usd(result.unit, 2)}</b>
              </span>
              <span>
                Final capacity <b>{capacity(last.capacity)}</b>
              </span>
            </div>
          )}
          <Button size="sm" variant="outline" onClick={openAdvanced}>
            Advanced inputs
          </Button>
        </div>
        {result.reason && <p role="status">{result.reason}</p>}
        {section === "summary" ? (
          last && (
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>Cost category</th>
                    <th>Term spend</th>
                  </tr>
                </thead>
                <tbody>
                  {lines
                    .filter((k) => result.total[k] !== 0)
                    .map((k) => (
                      <tr key={k}>
                        <th>{lineNames[k]}</th>
                        <td>{usd(result.total[k], 2)}</td>
                      </tr>
                    ))}
                  <tr>
                    <th>Gross TCO</th>
                    <td>{usd(result.gross, 2)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )
        ) : (
          <>
            {siteOverride && (
              <p>
                Facility and Internet rates come from {plan.designs[0].name}.
                Change shared pricing in Advanced inputs to use this design’s
                rates.
              </p>
            )}
            {section === "workload" && (
              <>
                <h2>Shared demand</h2>
                <Basics
                  plan={plan}
                  onPlan={(next) => onPlan({ ...next, selectedDesign: d.id })}
                />
                {(settings.reduction > 0 || settings.utilization > 0) && (
                  <p>
                    Shared reduction or target fill overrides the corresponding
                    design inputs. Review overrides in Advanced inputs.
                  </p>
                )}
              </>
            )}
            <ShelfFields
              key={d.id + section}
              design={d}
              shelf={d.jbod}
              patch={patch}
              section={section}
            />
          </>
        )}
      </section>
      {last && <Schedule r={result} />}
    </>
  )
}
export function Planner(props: Props) {
  const { section, plan, navigate, results } = props
  const [advanced, setAdvanced] = useState(true)
  const openAdvanced = () => {
    setAdvanced(true)
    navigate("plan")
  }
  const study = useMemo(
    () => (section === "explore" || section === "audit" ? explore(plan) : null),
    [plan, section]
  )
  return (
    <div className="planner">
      <div
        className="actions print:hidden"
        role="group"
        aria-label="Planner family"
      >
        {(["ssd", "hdd"] as const).map((family) => (
          <Button
            key={family}
            variant={plan.family === family ? "default" : "outline"}
            aria-pressed={plan.family === family}
            onClick={() => props.switchFamily(family)}
          >
            {family === "ssd" ? "SSD · NVMe" : "HDD · JBOD"}
          </Button>
        ))}
        {props.archive && (
          <Button variant="ghost" onClick={props.archive}>
            Download original v1 plan
          </Button>
        )}
      </div>
      <div className="split">
        <div>
          <div className="eyebrow">
            <CheckCircle2 size={13} />
            Storage TCO Lab · {plan.family === "hdd" ? "HDD" : "SSD"} ·{" "}
            {plan.designs.length} designs
          </div>
          <h1>
            {plan.family === "hdd"
              ? HDD_SECTION_LABELS[section]
              : section === "compare"
                ? "Compare SSD systems"
                : SECTION_META[section].label}
          </h1>
        </div>
        <div className="actions hidden-mobile print:hidden">
          {section === "compare" ? (
            <Button variant="outline" onClick={() => navigate("audit")}>
              <FileText />
              Decision report
            </Button>
          ) : (
            <Button variant="outline" onClick={() => navigate("compare")}>
              Compare designs
              <ArrowRight />
            </Button>
          )}
        </div>
      </div>
      <nav className="mobiletabs print:hidden">
        {(["compare", "plan", "explore", "audit"] as const).map((id, i) => (
          <button
            key={id}
            aria-current={id === section ? "page" : undefined}
            onClick={() => navigate(id)}
          >
            {["Compare", "Inputs", "Break-even", "Report"][i]}
          </button>
        ))}
      </nav>
      {section === "compare" ? (
        <Comparison {...props} openAdvanced={openAdvanced} />
      ) : section === "plan" ? (
        <>
          <InputMode advanced={advanced} setAdvanced={setAdvanced} />
          {advanced ? (
            <Configuration {...props} />
          ) : (
            <section className="panel inset">
              <h2>Capacity and performance</h2>
              <SimpleInputs {...props} />
              <p>
                Use Advanced to{" "}
                {plan.family === "hdd"
                  ? "add shelves or edit hosts"
                  : "add designs or model SSD endurance"}
                , change the term or adjust costs.
              </p>
              <div className="fine" role="status">
                {results[0].reason ? (
                  "No design meets the current constraints."
                ) : (
                  <>
                    Lowest estimated cost · {results[0].design.name}{" "}
                    <b>{usd(results[0].unit, 2)} / TBe per month</b>
                  </>
                )}
              </div>
            </section>
          )}
        </>
      ) : section === "explore" ? (
        <Explorer {...props} study={study} />
      ) : section === "audit" ? (
        <Audit plan={plan} results={results} study={study} />
      ) : (
        <HddEditor {...props} openAdvanced={openAdvanced} />
      )}
      {section === "plan" && (
        <div className="actions">
          <Button onClick={() => navigate("compare")}>
            Compare designs
            <ArrowRight />
          </Button>
          <Button variant="outline" onClick={() => navigate("explore")}>
            <ChartSpline />
            Break-even
          </Button>
        </div>
      )}
    </div>
  )
}
