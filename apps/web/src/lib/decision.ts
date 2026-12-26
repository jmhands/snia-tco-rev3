import { integrated, reference } from "./jbod"
import { project, lines, lineNames, type Result } from "./lifecycle"
import {
  dimensions,
  fields,
  keys,
  flags,
  type Plan,
  type Design,
  type Dimension,
  type Flag,
} from "./planning"
import { escapeCsv, formatCurrency, formatCompactCurrency } from "./tco-model"

export function studyPair(plan: Plan) {
  const a =
    plan.designs.find((d) => d.id === plan.study.first) ?? plan.designs[0]
  const b =
    plan.designs.find((d) => d.id === plan.study.second && d !== a) ??
    plan.designs.find((d) => d !== a)
  return { a, b }
}
function change(d: Design, axis: Dimension, value: number, first: boolean) {
  const m = d.model
  if (axis === "media" && first) {
    const ids = new Set(
      m.server.driveAllocations
        .filter((a) => a.role !== "cache")
        .map((a) => a.driveId)
    )
    return {
      ...d,
      model: {
        ...m,
        drives: m.drives.map((v) =>
          d.jbod || ids.has(v.id) ? { ...v, costPerTB: value } : v
        ),
      },
    }
  }
  if (axis === "license" && first)
    return {
      ...d,
      model: { ...m, software: { ...m.software, monthlyPerRawTB: value } },
    }
  if (axis === "power" || axis === "internet")
    return {
      ...d,
      model: {
        ...m,
        opex: {
          ...m.opex,
          [axis === "power" ? "electricityPerKwh" : "internetPerGbpsMonth"]:
            value,
        },
      },
    }
  return d
}
export function explore(plan: Plan) {
  const { a, b } = studyPair(plan)
  const { dimension: axis, low, high } = plan.study
  if (!b || low >= high || (axis === "growth" && high > 200)) return null
  const sample = (x: number) => {
    const settings =
      axis === "growth"
        ? { ...plan.settings, growth: x, curve: [] }
        : axis === "read"
          ? { ...plan.settings, read: x }
          : plan.settings
    const site = change(plan.designs[0], axis, x, false).model
    const left = project(change(a, axis, x, true), settings, site)
    const right = project(change(b, axis, x, false), settings, site)
    const delta = left.gross - right.gross
    const winner =
      left.reason || right.reason
        ? "excluded"
        : Math.abs(delta) < 0.000001
          ? "tie"
          : delta < 0
            ? "a"
            : "b"
    return {
      x,
      left: left.gross,
      right: right.gross,
      delta,
      winner,
      nodes: [left.years.at(-1)?.nodes, right.years.at(-1)?.nodes],
      reason: left.reason || right.reason,
    }
  }
  const samples = Array.from({ length: 101 }, (_, i) =>
    sample(low + ((high - low) * i) / 100)
  )
  const crossings = []
  for (let i = 1; i < samples.length; i++) {
    let before = samples[i - 1],
      after = samples[i]
    if (
      before.winner === after.winner ||
      before.reason ||
      after.reason ||
      before.winner === "tie"
    )
      continue
    for (let k = 0; k < 24; k++) {
      const mid = sample((before.x + after.x) / 2)
      if (mid.winner === before.winner) before = mid
      else after = mid
    }
    if (!after.reason) crossings.push({ before, after })
  }
  return { a, b, samples, crossings }
}
export function risks(plan: Plan, results: Result[]) {
  const unchecked = plan.designs.filter(
    (d) =>
      !d.evidence.source ||
      !d.evidence.date ||
      d.evidence.confidence === "Unverified"
  )
  return [
    unchecked.length
      ? "Check pricing and performance sources for " +
        unchecked.map((d) => d.name).join(", ")
      : "",
    plan.designs.some((d) => d.model.workload.protectionScheme === "dynamic")
      ? "Dynamic EC assumes one failure domain per node and full rebalancing. Validate stripe widths, reserved space and drive endurance with the actual workload."
      : "",
    plan.designs.some((d) => d.buffer && d.buffer.destagePercent !== 100)
      ? "Validate forwarded writes against measured traffic before protection. Check both SSD endurance ratings."
      : "",
    !plan.settings.latency ? "No latency target specified." : "",
    plan.family !== "hdd" && !plan.settings.daily
      ? "Daily write endurance has not been tested."
      : "",
    new Set(
      plan.designs.map(
        (d) => plan.settings.reduction || d.model.workload.dataReductionRatio
      )
    ).size > 1
      ? "Reduction ratios differ by design."
      : "",
    new Set(plan.designs.map((d) => d.model.software.monthlyPerRawTB)).size > 1
      ? "Raw capacity license rates differ by design."
      : "",
    results.some((r) => r.reason)
      ? "Excluded designs do not meet every constraint."
      : "",
    "Verify zero-cost assumptions and modelled ceilings before procurement.",
  ].filter(Boolean)
}
export function decisionText(results: Result[]) {
  const [first, second] = results.filter((r) => !r.reason)
  if (!first) return "No design meets all constraints."
  if (!second) return first.design.name + " is the only eligible design."
  if (Math.abs(second.gross - first.gross) < 0.005)
    return "The lowest gross cost is shared by multiple designs."
  return (
    first.design.name +
    " costs " +
    formatCompactCurrency(second.gross - first.gross) +
    " less than " +
    second.design.name +
    " over the term."
  )
}
export function stressSummary(plan: Plan) {
  const { stats, misses } = stress(plan)
  const leaders = stats
    .filter((v) => v.wins)
    .map((v) => v.name + " " + v.wins + "/16")
  return (
    "Lowest cost in ±" +
    plan.settings.spread +
    "% stress cases · " +
    [
      ...leaders,
      ...(misses ? ["no eligible design " + misses + "/16"] : []),
    ].join(" · ") +
    ". Includes ties."
  )
}
export function report(
  plan: Plan,
  results: Result[],
  study: ReturnType<typeof explore>
) {
  const text = [
    "# SNIA Storage TCO Lab · " + familyName(plan),
    decisionText(results),
    stressSummary(plan),
    "USD · " +
      plan.settings.years +
      " years · gross cost per demanded TBe-month",
    ...results.map(
      (r) =>
        "- " +
        r.design.name +
        " — " +
        (r.reason
          ? "Excluded · " + r.reason
          : [
              formatCurrency(r.gross) + " gross",
              formatCurrency(r.net) + " net",
              formatCurrency(r.npv) + " NPV",
              formatCurrency(r.unit, 2) + "/TBe/mo",
              (r.design.jbod ? "hosts " : "nodes ") +
                r.years.map((y) => y.nodes).join(" → "),
              ...(r.years[0]?.capacityEc
                ? [
                    "dynamic capacity EC " +
                      r.years.map((y) => y.capacityEc).join(" → "),
                  ]
                : []),
              ...(r.design.buffer
                ? [
                    (r.design.buffer.ec
                      ? "buffer EC " +
                        r.years.map((y) => y.bufferEc).join(" → ")
                      : "buffer copies " + r.design.buffer.copies) +
                      ", " +
                      r.design.buffer.destagePercent +
                      "% forwarded before protection",
                  ]
                : []),
              ...(r.years[0]?.endurance
                ? [
                    "year 1 capacity DWPD " +
                      r.years[0].endurance.capacityDwpd.toFixed(4) +
                      " / " +
                      r.design.dwpd,
                    ...(r.design.buffer
                      ? [
                          "buffer DWPD " +
                            r.years[0].endurance.bufferDwpd.toFixed(4) +
                            " / " +
                            r.design.buffer.dwpd,
                        ]
                      : []),
                  ]
                : []),
              ...(r.design.jbod
                ? ["chassis " + r.years.map((y) => y.jbod?.shelves).join(" → ")]
                : []),
            ].join(" · "))
    ),
    "## Review",
    ...keys
      .filter((k) => plan.notes[k]?.source)
      .map(
        (k) =>
          "- " +
          fields[k][0] +
          " · " +
          plan.notes[k]?.source +
          " · " +
          plan.notes[k]?.date
      ),
    ...risks(plan, results).map((s) => "- " + s),
  ]
  if (study) {
    text.push(
      "## " +
        study.a.name +
        " vs " +
        study.b.name +
        " · " +
        dimensions[plan.study.dimension],
      "Tested " + plan.study.low + " to " + plan.study.high + " at 101 points",
      ...study.crossings.map(
        (c) => "Estimated crossover near " + Number(c.after.x.toFixed(4))
      )
    )
  }
  return text.join("\n\n")
}
export function familyName(plan: Plan) {
  return plan.family === "hdd"
    ? "HDD · JBOD"
    : plan.family === "ssd"
      ? "SSD · NVMe"
      : "Legacy v1"
}
export function planCsv(plan: Plan, results: Result[]) {
  const rows: (string | number)[][] = [
    ["SNIA Storage TCO Lab", familyName(plan), "USD"],
    [
      "Design",
      "Exclusion",
      "Gross",
      "Net",
      "NPV",
      "$/demand TBe/mo",
      "$/sized TBe/mo",
      "Outage exposure",
    ],
    ...results.map((r) =>
      r.reason
        ? [r.design.name, r.reason]
        : [
            r.design.name,
            "",
            r.gross,
            r.net,
            r.npv,
            r.unit,
            r.sizedUnit,
            r.exposure,
          ]
    ),
    [],
    [
      "Design",
      "Year",
      "Demand TBe",
      "Sized TBe",
      plan.family === "hdd" ? "Hosts" : "Nodes",
      "Added",
      "Refreshed",
      ...(plan.family === "hdd"
        ? [
            "Chassis",
            "External JBODs",
            "Added shelves",
            "Refreshed shelves",
            "Installed disks",
            "Hot spares",
            "Spinning data HDDs",
            "External adapters",
            "SAS cables",
            "Rack unit",
            "Occupied units",
            "Shelf inventory $",
            "Attachment inventory $",
            "Disk inventory $",
            "Host inventory $",
            "Network inventory $",
          ]
        : []),
      "Switches",
      "Racks",
      "Peak kW",
      "Read GB/s",
      "IOPS",
      ...(plan.family === "ssd"
        ? [
            "Dynamic capacity EC",
            "Buffer EC",
            "Capacity writes TB/day",
            "Capacity DWPD required",
            "Buffer writes TB/day",
            "Buffer DWPD required",
          ]
        : []),
      "Limiting factor",
      "Order month (start = 0)",
      ...lines.map((k) => lineNames[k]),
      "Gross",
      "Credit",
      "Net",
      "PV",
    ],
    ...results.flatMap((r) =>
      r.years.map((y) => [
        r.design.name,
        y.year,
        y.demand,
        y.capacity,
        y.nodes,
        y.added,
        y.refreshed,
        ...(y.jbod
          ? [
              y.jbod.shelves,
              y.jbod.external,
              y.jbod.added,
              y.jbod.refreshed,
              y.jbod.disks,
              y.jbod.hotSpares,
              y.jbod.spinning,
              y.jbod.adapters,
              y.jbod.cables,
              integrated(r.design.jbod!) ? "OU" : "RU",
              y.jbod.ru,
              y.jbod.enclosureCost,
              y.jbod.attachmentCost,
              y.jbod.diskCost,
              y.jbod.hostCost,
              y.jbod.networkCost,
            ]
          : []),
        y.switches,
        y.racks,
        y.kw,
        y.read,
        y.iops,
        ...(plan.family === "ssd"
          ? [
              y.capacityEc ?? "",
              y.bufferEc ?? "",
              y.endurance?.capacityTB ?? "",
              y.endurance?.capacityDwpd ?? "",
              y.endurance?.bufferTB ?? "",
              y.endurance?.bufferDwpd ?? "",
            ]
          : []),
        y.limit,
        y.added + y.refreshed + (y.jbod?.added ?? 0) + (y.jbod?.refreshed ?? 0)
          ? y.orderMonth
          : "",
        ...lines.map((k) => y.ledger[k]),
        y.gross,
        y.credit,
        y.gross - y.credit,
        y.pv,
      ])
    ),
    [],
    ["Assumption", "Value", "Source", "Date", "Confidence"],
    ...keys.map((k) => [
      fields[k][0],
      plan.settings[k],
      plan.notes[k]?.source || "",
      plan.notes[k]?.date || "",
      plan.notes[k]?.confidence || "Unverified",
    ]),
    ...(Object.keys(flags) as Flag[]).map((k) => [
      flags[k],
      String(plan.settings[k]),
    ]),
    ["Custom TBe", ...plan.settings.curve],
    [],
    [
      "Design",
      "Source",
      "Date",
      "Confidence",
      "Measured p99 ms",
      plan.family === "hdd" ? "JBOD JSON" : "DWPD",
      ...(plan.family === "hdd" ? ["Topology reference"] : []),
      ...(plan.family === "ssd"
        ? ["Buffer copies or EC", "Buffer DWPD rating", "Forwarded writes %"]
        : []),
      "Measured GB/s/node",
      "Model JSON",
    ],
    ...plan.designs.map((d) => [
      d.name,
      d.evidence.source,
      d.evidence.date,
      d.evidence.confidence,
      d.p99,
      d.jbod ? JSON.stringify(d.jbod) : d.dwpd,
      ...(d.jbod ? [reference(d.jbod)?.source ?? "Custom"] : []),
      ...(plan.family === "ssd"
        ? [
            d.buffer?.ec ? "Dynamic EC" : (d.buffer?.copies ?? ""),
            d.buffer?.dwpd ?? "",
            d.buffer?.destagePercent ?? "",
          ]
        : []),
      d.measuredRead,
      JSON.stringify(d.model),
    ]),
    ["Break-even settings", JSON.stringify(plan.study)],
  ]
  return rows.map((row) => row.map(escapeCsv).join(",")).join("\r\n")
}

// All corners of four independent shared shocks. Frequencies are counts,
// never probability estimates. Demand and service requirements stay fixed.
export function stress(plan: Plan) {
  const stats = plan.designs.map((d) => ({
    name: d.name,
    low: Infinity,
    high: 0,
    wins: 0,
    eligible: 0,
  }))
  let misses = 0
  for (let mask = 0; mask < 16; mask++) {
    const factor = (bit: number) =>
      1 + ((mask & bit ? 1 : -1) * plan.settings.spread) / 100
    const designs = plan.designs.map((d) => {
      const m = d.model
      return {
        ...d,
        model: {
          ...m,
          drives: m.drives.map((v) => ({
            ...v,
            costPerTB: v.costPerTB * factor(1),
          })),
          software: {
            ...m.software,
            monthlyPerRawTB: m.software.monthlyPerRawTB * factor(2),
          },
          opex: {
            ...m.opex,
            electricityPerKwh: m.opex.electricityPerKwh * factor(4),
          },
          workload: {
            ...m.workload,
            dataReductionRatio: Math.max(
              1,
              (plan.settings.reduction || m.workload.dataReductionRatio) *
                factor(8)
            ),
          },
        },
      }
    })
    const results = designs.map((d) =>
      project(d, { ...plan.settings, reduction: 0 }, designs[0].model)
    )
    const min = Math.min(
      ...results.filter((r) => !r.reason).map((r) => r.gross)
    )
    if (!Number.isFinite(min)) misses++
    results.forEach((r, i) => {
      if (r.reason) return
      const stat = stats[i]
      stat.low = Math.min(stat.low, r.unit)
      stat.high = Math.max(stat.high, r.unit)
      stat.eligible++
      if (r.gross - min < 0.005) stat.wins++
    })
  }
  return { stats, misses }
}
