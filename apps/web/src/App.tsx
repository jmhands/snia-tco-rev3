import { capacityAllocations } from "@/lib/drive-tiers"
import { planningSection, readRoute, routeUrl } from "@/lib/navigation"
import * as React from "react"

import { SidebarInset, SidebarProvider } from "@workspace/ui/components/sidebar"
import { Toaster, toast } from "@workspace/ui/components/sonner"

import { Planner } from "@/components/pages/planner"
import {
  defaultPlan,
  parsePlan,
  encodePlan,
  decodePlan,
  type Plan,
  type Family,
  calculatorSsdModel,
  splitLegacy,
} from "@/lib/planning"
import { compare, selectedResult } from "@/lib/lifecycle"
import { planCsv } from "@/lib/decision"
import { AppSidebar } from "@/components/app-sidebar"
import { ModelPages } from "@/components/model-pages"
import { SiteHeader } from "@/components/site-header"
import { useTheme } from "@/components/theme-provider"
import {
  DEFAULT_MODEL,
  REFERENCE_SCENARIOS,
  calculateTco,
  decodeModelFromUrlParam,
  encodeModelToUrlParam,
  escapeCsv,
  formatCapacity,
  sanitizeModel,
  type SavedScenario,
  type SectionId,
  type TcoModel,
} from "@/lib/tco-model"

const urlAtStart = new URL(location.href)
const sharedPlan = urlAtStart.hash.split("?plan=")[1]
const sharedModel = urlAtStart.searchParams.get("s")
const copyId =
  sharedPlan || sharedModel
    ? crypto.randomUUID()
    : urlAtStart.searchParams.get("copy")
const storage = () => (copyId ? sessionStorage : localStorage)
const STORAGE_KEY = "snia-tco-model-v20" + (copyId ? ":" + copyId : "")
const OLD_KEY = "snia-planner-v1" + (copyId ? ":" + copyId : "")
const PLAN_KEY = OLD_KEY.replace("v1", "v2")
function download(content: string, type: string, name: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const link = document.createElement("a")
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}
type Workspace = { active: Family; ssd: Plan; hdd: Plan; archive?: Plan }
function openPlan(work: Workspace, p: Plan): Workspace {
  if (p.version === 1) {
    return { ...work, archive: p, active: "ssd", ssd: splitLegacy(p) }
  }
  const active = p.family!
  return { ...work, active, [active]: p }
}
function loadWorkspace(): Workspace {
  const defaults: Workspace = {
    active: "ssd",
    ssd: defaultPlan(),
    hdd: defaultPlan("hdd"),
  }
  try {
    if (sharedPlan) return openPlan(defaults, decodePlan(sharedPlan))
    const input = storage().getItem(PLAN_KEY)
    if (input) {
      const raw = JSON.parse(input)
      const ssd = parsePlan(raw.ssd),
        hdd = parsePlan(raw.hdd)
      if (ssd.family !== "ssd" || hdd.family !== "hdd") throw Error()
      return {
        ssd,
        hdd,
        archive: raw.archive ? parsePlan(raw.archive) : undefined,
        active: raw.active === "hdd" ? "hdd" : "ssd",
      }
    }
    const old = storage().getItem(OLD_KEY)
    if (old) return openPlan(defaults, parsePlan(JSON.parse(old)))
  } catch {
    setTimeout(
      () => toast.error("Plan unreadable. Showing reference designs."),
      0
    )
  }
  return defaults
}
const SCENARIOS_STORAGE_KEY = "snia-tco-saved-scenarios-v1"

function cloneDefaultModel() {
  return structuredClone(DEFAULT_MODEL)
}

function loadInitialModel(): TcoModel {
  try {
    const params = new URLSearchParams(window.location.search)
    const sharedParam = params.get("s")
    if (sharedParam) {
      const decoded = decodeModelFromUrlParam(sharedParam)
      if (decoded) {
        return decoded
      }
    }

    const storedModel = storage().getItem(STORAGE_KEY)
    return storedModel
      ? sanitizeModel(JSON.parse(storedModel))
      : cloneDefaultModel()
  } catch {
    return cloneDefaultModel()
  }
}

function loadSavedScenarios(): SavedScenario[] {
  try {
    const raw = localStorage.getItem(SCENARIOS_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []

    return parsed.flatMap((item) => {
      if (!item || typeof item !== "object") return []
      const candidate = item as Partial<SavedScenario>
      if (
        typeof candidate.id !== "string" ||
        typeof candidate.name !== "string"
      )
        return []
      return [
        {
          id: candidate.id,
          name: candidate.name,
          description:
            typeof candidate.description === "string"
              ? candidate.description
              : "Custom saved scenario",
          isPreset: false,
          updatedAt:
            typeof candidate.updatedAt === "string"
              ? candidate.updatedAt
              : new Date().toISOString(),
          model: sanitizeModel(candidate.model),
        },
      ]
    })
  } catch {
    return []
  }
}

export function App() {
  const { resolvedTheme } = useTheme()
  const [route, setRoute] = React.useState(() => readRoute(urlAtStart))
  const activeSection = route.section
  const [model, setModel] = React.useState<TcoModel>(loadInitialModel)
  const [work, setWork] = React.useState<Workspace>(() => {
    const initial = loadWorkspace()
    const family = urlAtStart.searchParams.get("family")
    if (!sharedPlan && (family === "hdd" || family === "ssd"))
      initial.active = family
    return initial
  })
  const plan = work[work.active]
  const setPlan = (value: Plan) =>
    setWork((prev) => ({ ...prev, [value.family!]: value }))
  const planning =
    planningSection(activeSection) || (route.planning && work.active === "hdd")
  const hdd = planning && work.active === "hdd"
  const plans = React.useMemo(
    () => (planning ? compare(plan) : []),
    [plan, planning]
  )
  const [customScenarios, setCustomScenarios] =
    React.useState<SavedScenario[]>(loadSavedScenarios)
  const [comparisonScenarioId, setComparisonScenarioId] = React.useState<
    string | null
  >(null)

  const results = React.useMemo(() => calculateTco(model), [model])
  const allScenarios = React.useMemo(
    () => [...REFERENCE_SCENARIOS, ...customScenarios],
    [customScenarios]
  )
  const comparableScenarios = React.useMemo(
    () => allScenarios.filter((s) => capacityAllocations(s.model).length > 0),
    [allScenarios]
  )
  const comparisonScenario = React.useMemo(
    () =>
      comparableScenarios.find(
        (scenario) => scenario.id === comparisonScenarioId
      ) ?? null,
    [comparableScenarios, comparisonScenarioId]
  )

  const setActiveSection = React.useCallback(
    (section: SectionId, inPlanner = planningSection(section)) => {
      setRoute({ section, planning: inPlanner })
    },
    []
  )
  const navigate = (section: SectionId) =>
    setActiveSection(section, hdd || planningSection(section))

  React.useEffect(() => {
    const handleHashChange = () => {
      if (location.hash.includes("?plan=")) {
        location.reload()
        return
      }
      const url = new URL(location.href)
      const active = url.searchParams.get("family")
      if (active === "ssd" || active === "hdd")
        setWork((prev) => ({ ...prev, active }))
      setRoute(readRoute(url))
    }
    window.addEventListener("hashchange", handleHashChange)
    window.addEventListener("popstate", handleHashChange)
    return () => {
      window.removeEventListener("hashchange", handleHashChange)
      window.removeEventListener("popstate", handleHashChange)
    }
  }, [])

  React.useEffect(() => {
    try {
      storage().setItem(STORAGE_KEY, JSON.stringify(model))
    } catch {
      toast.error("Browser storage full. Export a copy.")
    }
    if (copyId) {
      const url = new URL(location.href)
      url.searchParams.delete("s")
      url.searchParams.set("copy", copyId)
      url.hash = url.hash.split("?")[0] || (sharedModel ? "summary" : "compare")
      history.replaceState(null, "", url)
    }
  }, [model])

  React.useEffect(() => {
    try {
      storage().setItem(PLAN_KEY, JSON.stringify(work))
    } catch {
      toast.error("Cannot save plan. Export JSON to keep your edits.")
    }
  }, [work])

  React.useEffect(() => {
    const url = routeUrl(
      new URL(location.href),
      activeSection,
      planning ? work.active : undefined
    )
    if (url.href !== location.href) history.replaceState(null, "", url)
  }, [activeSection, planning, work.active])

  React.useEffect(() => {
    try {
      localStorage.setItem(
        SCENARIOS_STORAGE_KEY,
        JSON.stringify(customScenarios)
      )
    } catch {
      toast.error("Cannot save scenarios")
    }
  }, [customScenarios])

  React.useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" })
  }, [activeSection, planning])

  const resetModel = React.useCallback(() => {
    const previousModel = structuredClone(model)
    setModel(cloneDefaultModel())
    setActiveSection("summary")
    toast.success("Model reset to SNIA Rev 1 baseline", {
      action: {
        label: "Undo",
        onClick: () => setModel(previousModel),
      },
    })
  }, [model, setActiveSection])

  const handleLoadScenario = React.useCallback(
    (scenario: SavedScenario) => {
      const previousModel = structuredClone(model)
      setModel(structuredClone(scenario.model))
      toast.success(`Loaded scenario: ${scenario.name}`, {
        action: {
          label: "Undo",
          onClick: () => setModel(previousModel),
        },
      })
    },
    [model]
  )

  const defaultScenarioName = React.useMemo(() => {
    const mediaTag =
      results.nvmeDriveCount > 0 && results.hddDriveCount > 0
        ? "Hybrid NVMe+HDD"
        : results.hddDriveCount > 0
          ? "HDD"
          : "NVMe"
    return `${model.cluster.serverCount}-node ${mediaTag} (${formatCapacity(results.rawCapacityTB)} raw)`
  }, [
    model.cluster.serverCount,
    results.hddDriveCount,
    results.nvmeDriveCount,
    results.rawCapacityTB,
  ])

  const handleSaveScenario = React.useCallback(
    (customName?: string) => {
      const resolvedName = customName?.trim() || defaultScenarioName
      const id = `scenario-${Date.now()}`
      const description = `${model.cluster.serverCount} servers · ${results.totalDrives} drives · ${formatCapacity(results.rawCapacityTB)} raw · ${model.workload.termYears}y`
      const nextScenario: SavedScenario = {
        id,
        name: resolvedName,
        description,
        isPreset: false,
        updatedAt: new Date().toISOString(),
        model: structuredClone(model),
      }

      setCustomScenarios((prev) => [nextScenario, ...prev])
      toast.success(`Saved scenario "${nextScenario.name}"`)
    },
    [defaultScenarioName, model, results]
  )

  const handleDeleteScenario = React.useCallback(
    (id: string) => {
      setCustomScenarios((prev) =>
        prev.filter((scenario) => scenario.id !== id)
      )
      if (comparisonScenarioId === id) {
        setComparisonScenarioId(null)
      }
      toast.info("Deleted saved scenario")
    },
    [comparisonScenarioId]
  )

  const handleShareLink = React.useCallback(() => {
    const encoded = planning ? encodePlan(plan) : encodeModelToUrlParam(model)
    const url = new URL(window.location.href)
    url.search = ""
    if (!planning) url.searchParams.set("s", encoded)
    url.hash = planning ? activeSection + "?plan=" + encoded : activeSection
    if (url.href.length > 64000) {
      toast.info("Large plan. Share the exported JSON file instead.")
      return
    }
    const fallback = () => window.prompt("Copy link", url.toString())

    if (navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(url.toString())
        .then(
          () => toast.success("Shareable scenario URL copied to clipboard"),
          fallback
        )
    } else {
      fallback()
    }
  }, [activeSection, model, planning, plan])

  const handleExportJson = React.useCallback(() => {
    const payload = JSON.stringify(model, null, 2)
    const blob = new Blob([payload], {
      type: "application/json;charset=utf-8",
    })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = "snia-tco-scenario.json"
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    toast.success("Exported scenario JSON")
  }, [model])

  const handleImportJson = React.useCallback(
    (file: File) => {
      const reader = new FileReader()
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result))
          if (parsed?.version !== undefined) {
            setWork(openPlan(work, parsePlan(parsed)))
            setActiveSection("compare")
            toast.success("Imported plan", {
              action: { label: "Undo", onClick: () => setWork(work) },
            })
            return
          }
          if (!Array.isArray(parsed?.drives) || !parsed.server) throw Error()
          setActiveSection("summary")
          const sanitized = sanitizeModel(parsed)
          const previousModel = structuredClone(model)
          setModel(sanitized)
          toast.success(`Imported scenario from ${file.name}`, {
            action: {
              label: "Undo",
              onClick: () => {
                setModel(previousModel)
                setRoute(route)
              },
            },
          })
        } catch {
          toast.error("Invalid scenario JSON file")
        }
      }
      reader.readAsText(file)
    },
    [model, work, setActiveSection, route]
  )

  const exportSummary = React.useCallback(() => {
    if (!results.capacityDriveCount) {
      toast.error(
        "Assign capacity drives in Server config before exporting unit costs."
      )
      return
    }
    const rows: Array<[string, string | number]> = [
      ["SNIA Storage TCO Lab", "Enhanced SNIA 2.0 model"],
      [
        "Drive profiles",
        model.drives.length
          ? model.drives
              .map((drive) => `${drive.name} (${drive.medium})`)
              .join("; ")
          : "None",
      ],
      [
        "Server drive mix",
        results.driveBreakdown.length
          ? results.driveBreakdown
              .map(
                (item) =>
                  `${item.drive.name} [${item.drive.medium}] × ${item.drivesPerServer}`
              )
              .join("; ")
          : "None",
      ],
      ["Servers", model.cluster.serverCount],
      ["NICs per server", model.server.nicCount],
      ["Ports per NIC", model.server.portsPerNic],
      ["NIC port speed (Gbps)", model.server.nicSpeedGbps],
      ["Host ports per server", results.hostPortsPerServer],
      ["Total host ports", results.totalHostPorts],
      ["Aggregate host bandwidth (Gbps)", results.aggregateHostBandwidthGbps],
      [
        `${results.switchPortsPerSwitch}-port ${results.switchSpeedGbps}G switches`,
        model.cluster.switchCount,
      ],
      [
        `${results.switchSpeedGbps}G switch-port breakout factor`,
        results.switchBreakoutFactor,
      ],
      [
        `${results.switchSpeedGbps}G switch ports used`,
        results.usedSwitchPorts,
      ],
      [
        `${results.switchSpeedGbps}G switch ports installed`,
        results.availableSwitchPorts,
      ],
      [
        `Average switch cost per ${results.switchSpeedGbps}G port ($)`,
        model.cluster.switchCostPerPort,
      ],
      ["Switch hardware ($)", results.switchHardwareCost],
      ["Host optics / links", results.hostOpticCount],
      ["Host optics ($)", results.hostOpticsTotal],
      [
        `Switch-side ${results.switchSpeedGbps}G optics`,
        results.switchOpticCount,
      ],
      ["Switch-side optics ($)", results.switchOpticsTotal],
      ["Network acquisition ($)", results.networkCapex],
      ["Drives per server", results.drivesPerServer],
      ["Total drives", results.totalDrives],
      ["NVMe SSD drives deployed", results.nvmeDriveCount],
      ["HDD drives deployed", results.hddDriveCount],
      ["Capacity-tier drives", results.capacityDriveCount],
      ["Cache / metadata-tier drives", results.cacheDriveCount],
      ["NVMe raw capacity (TB)", results.nvmeRawCapacityTB],
      ["HDD raw capacity (TB)", results.hddRawCapacityTB],
      ["Cache / metadata raw capacity (TB)", results.cacheRawCapacityTB],
      ["Negotiated host NIC speed (Gbps)", results.negotiatedNicSpeedGbps],
      [
        "Effective cluster read bandwidth (GB/s)",
        results.effectiveClusterBandwidthGBps,
      ],
      ["Aggregate media read bandwidth (GB/s)", results.aggregateMediaReadGBps],
      [
        "Aggregate media write bandwidth (GB/s)",
        results.aggregateMediaWriteGBps,
      ],
      ["Cluster random IOPS", results.aggregateRandomIops],
      ["Random IOPS per effective TB", results.iopsPerEffectiveTB],
      ["Watts per effective TB", results.wattsPerEffectiveTB],
      [
        "Max IT power per rack ceiling (kW)",
        model.cluster.maxPowerKwPerRack ?? 0,
      ],
      ["Rack limiting factor", results.rackLimitingFactor],
      ["Weighted drive AFR (%)", results.weightedAfrPercent],
      ["Deployment term (years)", model.workload.termYears],
      [
        "Protection layout",
        `${results.protectionDataShards}+${results.protectionParityShards}`,
      ],
      ["Protection failure domain", model.workload.failureDomain ?? "drive"],
      ["Protection overhead factor", results.protectionFactor],
      ["Raw capacity (TB)", results.rawCapacityTB],
      ["Capacity after protection (TB)", results.protectedCapacityTB],
      ["Capacity after data reduction (TBe)", results.dataReducedCapacityTB],
      ["Utilized effective capacity (TBe)", results.utilizedCapacityTB],
      ["Rack count", results.rackCount],
      ["Average IT power (W)", results.averageItPowerWatts],
      ["Peak provisioned IT power (kW)", results.provisionedPowerKw],
      ["Colocation ($ / kW / month)", model.opex.coloPerKwMonth],
      ["Colocation monthly total ($)", results.monthlyColoCost],
      ["Colocation term total ($)", results.coloSpaceTotal],
      ["PUE", model.opex.pue],
      ["Electricity ($ / kWh)", model.opex.electricityPerKwh],
      ["Annual energy (kWh)", results.annualEnergyKwh],
      ["Electricity term total ($)", results.electricityTotal],
      ["Internet bandwidth per rack (Gbps)", model.opex.internetBandwidthGbps],
      ["Internet bandwidth rack count", results.rackCount],
      [
        "Internet bandwidth ($ / Gbps / month)",
        model.opex.internetPerGbpsMonth,
      ],
      ["Internet bandwidth term total ($)", results.networkOpexTotal],
      ["Hardware CapEx ($)", results.hardwareCapex],
      ["Hardware residual value (%)", model.opex.residualValuePercent ?? 0],
      ["Hardware residual credit ($)", results.residualValueCredit],
      ["Software capacity basis", "Raw TB"],
      ["Upfront software ($ / raw TB)", model.software.upfrontPerRawTB],
      ["Upfront software ($ / server)", model.software.upfrontPerServer],
      ["Monthly software ($ / raw TB)", model.software.monthlyPerRawTB],
      ["Monthly software ($ / core)", model.software.monthlyPerCore],
      ["Software total ($)", results.softwareTotal],
      ["Operating cost ($)", results.operationsTotal],
      ["Total cost of ownership ($)", results.tco],
      ["Discount rate / WACC (%)", model.opex.discountRatePercent ?? 0],
      ["Net present value TCO ($)", results.npvTco],
      ["TCO / raw TB ($)", results.tcoPerRawTB],
      ["TCO / effective TB ($)", results.tcoPerEffectiveTB],
      ["TCO / effective TB / month ($)", results.tcoPerEffectiveTBMonth],
      ["NPV / effective TB / month ($)", results.npvPerEffectiveTBMonth],
      [
        "Depreciated hardware CapEx / effective TB / month ($)",
        results.hardwareCapexPerEffectiveTBMonth,
      ],
      [
        "Operating cost / effective TB / month ($)",
        results.operationsPerEffectiveTBMonth,
      ],
      [
        "Software / effective TB / month ($)",
        results.softwarePerEffectiveTBMonth,
      ],
      ...results.annualCosts.map((period): [string, number] => [
        `Cash flow - ${period.period} Nominal ($)`,
        period.total,
      ]),
      ...results.annualCosts.map((period): [string, number] => [
        `Cash flow - ${period.period} Discounted PV ($)`,
        period.discountedTotal,
      ]),
    ]
    const csv = [
      "Metric,Value",
      ...rows.map((row) => row.map(escapeCsv).join(",")),
    ].join("\n")
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = "snia-tco-summary.csv"
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    toast.success("Exported TCO summary CSV")
  }, [model, results])

  return (
    <SidebarProvider
      style={
        {
          "--sidebar-width": "calc(var(--spacing) * 64)",
          "--header-height": "calc(var(--spacing) * 12)",
        } as React.CSSProperties
      }
    >
      <AppSidebar
        hddResult={hdd ? selectedResult(plan, plans) : undefined}
        activeSection={activeSection}
        planning={planning}
        onSectionChange={navigate}
        tcoResults={results}
        variant="inset"
      />
      <SidebarInset className="min-w-0 overflow-hidden">
        <SiteHeader
          hdd={hdd}
          activeSection={activeSection}
          scenarios={allScenarios}
          comparisonScenarioId={comparisonScenarioId}
          defaultScenarioName={defaultScenarioName}
          planning={planning}
          onModeChange={(next) =>
            setActiveSection(next ? "compare" : "summary")
          }
          onLoadScenario={(scenario) => {
            handleLoadScenario(scenario)
            if (planning) setActiveSection("summary")
          }}
          onSaveScenario={handleSaveScenario}
          onDeleteScenario={handleDeleteScenario}
          onCompareScenario={(id) => {
            setComparisonScenarioId(id)
            if (id) setActiveSection("summary")
          }}
          onShareLink={handleShareLink}
          onExport={
            planning
              ? () =>
                  download(
                    planCsv(plan, plans),
                    "text/csv;charset=utf-8",
                    work.active + "-plan.csv"
                  )
              : exportSummary
          }
          onExportJson={
            planning
              ? () =>
                  download(
                    JSON.stringify(plan, null, 2),
                    "application/json",
                    work.active + "-plan.json"
                  )
              : handleExportJson
          }
          onImportJson={handleImportJson}
          onReset={
            planning
              ? () => {
                  setPlan(defaultPlan(work.active))
                  toast.success("Plan reset", {
                    action: { label: "Undo", onClick: () => setWork(work) },
                  })
                }
              : resetModel
          }
        />
        <main
          className={planning ? "min-w-0 flex-1" : "tco-grid min-w-0 flex-1"}
        >
          {copyId && (
            <div className="bg-accent p-2 text-center text-xs print:hidden">
              Shared copy · Edits stay in this tab. Export JSON to keep them.{" "}
              <a className="underline" href="/">
                Return to local draft
              </a>
            </div>
          )}
          <div className="mx-auto w-full max-w-[96rem] p-4 sm:p-6 lg:p-8">
            {!planning && !results.capacityDriveCount && (
              <div
                role="alert"
                className="mb-4 rounded-xl border border-amber-500/50 bg-amber-500/10 p-4 text-sm"
              >
                <strong>Capacity drives required</strong>
                <p className="my-1">
                  Cache and metadata drives add cost without providing usable
                  capacity. Assign a drive to the capacity pool to see unit
                  costs.
                </p>
                {activeSection !== "server" && (
                  <button
                    className="font-medium underline"
                    onClick={() => setActiveSection("server")}
                  >
                    Open Server config
                  </button>
                )}
              </div>
            )}
            {planning ? (
              <Planner
                key={work.active}
                other={work[work.active === "ssd" ? "hdd" : "ssd"]}
                switchFamily={(active) => {
                  if (active !== work.active && !planningSection(activeSection))
                    setActiveSection("compare")
                  setWork({ ...work, active })
                }}
                archive={
                  work.archive
                    ? () =>
                        download(
                          JSON.stringify(work.archive, null, 2),
                          "application/json",
                          "legacy-plan.json"
                        )
                    : undefined
                }
                section={activeSection}
                navigate={navigate}
                plan={plan}
                onPlan={setPlan}
                results={plans}
                editor={model}
                saved={customScenarios.filter((v) =>
                  calculatorSsdModel(v.model)
                )}
                edit={(design) => {
                  handleLoadScenario({
                    id: design.id,
                    name: design.name,
                    model: design.model,
                    description: "",
                    updatedAt: "",
                  })
                  setActiveSection("drive")
                }}
              />
            ) : (
              (results.capacityDriveCount > 0 ||
                activeSection === "drive" ||
                activeSection === "server") && (
                <ModelPages
                  activeSection={activeSection}
                  model={model}
                  results={results}
                  scenarios={comparableScenarios}
                  comparisonScenario={comparisonScenario}
                  onCompareScenario={setComparisonScenarioId}
                  onLoadScenario={handleLoadScenario}
                  onSaveScenario={handleSaveScenario}
                  onModelChange={setModel}
                  onSectionChange={setActiveSection}
                />
              )
            )}
          </div>
        </main>
      </SidebarInset>
      <Toaster theme={resolvedTheme} position="bottom-right" />
    </SidebarProvider>
  )
}
