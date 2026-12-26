import { capacityAllocations } from "@/lib/drive-tiers"
import * as React from "react"
import {
  BookmarkPlusIcon,
  CheckIcon,
  ChevronDownIcon,
  DownloadIcon,
  FileJsonIcon,
  FileSpreadsheetIcon,
  FolderKanbanIcon,
  GitCompareArrowsIcon,
  LinkIcon,
  MoonIcon,
  RotateCcwIcon,
  SparklesIcon,
  SunIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
} from "@workspace/ui/components/breadcrumb"
import { Button } from "@workspace/ui/components/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import { Input } from "@workspace/ui/components/input"
import { Separator } from "@workspace/ui/components/separator"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@workspace/ui/components/sheet"
import { SidebarTrigger } from "@workspace/ui/components/sidebar"

import { useTheme } from "@/components/theme-provider"
import {
  HDD_SECTION_LABELS,
  SECTION_META,
  type SavedScenario,
  type SectionId,
} from "@/lib/tco-model"

export function SiteHeader({
  hdd,
  activeSection,
  scenarios,
  canCompare,
  comparisonScenarioId,
  defaultScenarioName,
  onLoadScenario,
  onSaveScenario,
  onDeleteScenario,
  onCompareScenario,
  planning,
  onModeChange,
  onShareLink,
  onExport,
  onExportJson,
  onImportJson,
  onReset,
}: {
  activeSection: SectionId
  scenarios: SavedScenario[]
  canCompare: boolean
  comparisonScenarioId: string | null
  defaultScenarioName: string
  onLoadScenario: (scenario: SavedScenario) => void
  onSaveScenario: (customName?: string) => void
  onDeleteScenario: (id: string) => void
  onCompareScenario: (id: string | null) => void
  hdd: boolean
  planning: boolean
  onModeChange: (planning: boolean) => void
  onShareLink: () => void
  onExport: () => void
  onExportJson: () => void
  onImportJson: (file: File) => void
  onReset: () => void
}) {
  const { resolvedTheme, setTheme } = useTheme()
  const isDark = resolvedTheme === "dark"
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const [scenarioDraftName, setScenarioDraftName] = React.useState("")
  const [sheetOpen, setSheetOpen] = React.useState(false)
  const activeComparison = scenarios.find(
    (scenario) => scenario.id === comparisonScenarioId
  )

  const submitSaveScenario = (event?: React.FormEvent) => {
    event?.preventDefault()
    const chosenName = scenarioDraftName.trim() || defaultScenarioName
    onSaveScenario(chosenName)
    setScenarioDraftName("")
  }

  return (
    <header className="sticky top-0 z-20 flex h-(--header-height) shrink-0 items-center border-b bg-background/85 backdrop-blur-xl transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-(--header-height) print:hidden">
      <div className="flex w-full items-center gap-1 px-2 sm:gap-2 sm:px-4 lg:px-6 max-[420px]:[&_button]:w-auto max-[420px]:[&_button]:min-w-0 max-[420px]:[&_button]:px-1">
        <SidebarTrigger className="-ml-1" />
        <Separator
          orientation="vertical"
          className="mx-1 h-4 data-vertical:self-auto"
        />
        <nav
          aria-label="Workspace"
          className="flex shrink-0 rounded-lg bg-muted p-0.5"
        >
          {(["Calculator", "Planner"] as const).map((label, i) => {
            const current = planning === Boolean(i)
            return (
              <button
                key={label}
                type="button"
                aria-current={current ? "page" : undefined}
                className="rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground aria-[current=page]:shadow-sm sm:px-3"
                onClick={() => {
                  if (!current) onModeChange(Boolean(i))
                }}
              >
                {label}
              </button>
            )
          })}
        </nav>
        <Breadcrumb className="hidden min-w-0 lg:block">
          <BreadcrumbList className="flex-nowrap">
            <BreadcrumbItem className="min-w-0">
              <BreadcrumbPage className="truncate">
                {hdd
                  ? HDD_SECTION_LABELS[activeSection]
                  : SECTION_META[activeSection].label}
              </BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>

        <div className="ml-auto flex items-center gap-0 sm:gap-1.5">
          {activeComparison && !planning ? (
            <Badge
              variant="secondary"
              className="hidden max-w-52 gap-1 font-mono text-[0.625rem] xl:inline-flex"
            >
              <GitCompareArrowsIcon data-icon="inline-start" />
              <span className="truncate">
                VS {activeComparison.name.toUpperCase()}
              </span>
            </Badge>
          ) : (
            <Badge
              variant="outline"
              className="hidden gap-1 font-mono tracking-wide xl:inline-flex"
            >
              <SparklesIcon data-icon="inline-start" />
              LIVE RECALC
            </Badge>
          )}

          {!planning && (
            <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
              <SheetTrigger
                aria-label="Scenarios"
                render={<Button variant="outline" size="sm" />}
              >
                <FolderKanbanIcon data-icon="inline-start" />
                <span className="hidden lg:inline">Scenarios</span>
                <Badge
                  variant="secondary"
                  className="ml-0.5 hidden px-1.5 font-mono md:inline-flex"
                >
                  {scenarios.length}
                </Badge>
              </SheetTrigger>
              <SheetContent side="right" className="w-full gap-0 sm:max-w-md">
                <SheetHeader className="border-b">
                  <SheetTitle>Scenario Manager</SheetTitle>
                  <SheetDescription>
                    Save or load a calculator configuration. Add SSD snapshots
                    to the Planner from Advanced inputs.
                  </SheetDescription>
                </SheetHeader>

                <form
                  onSubmit={submitSaveScenario}
                  className="flex flex-col gap-2 border-b bg-muted/20 p-4"
                >
                  <label
                    htmlFor="scenario-save-name"
                    className="text-xs font-medium"
                  >
                    Save active configuration
                  </label>
                  <div className="flex items-center gap-2">
                    <Input
                      id="scenario-save-name"
                      value={scenarioDraftName}
                      onChange={(event) =>
                        setScenarioDraftName(event.target.value)
                      }
                      placeholder={defaultScenarioName}
                      className="h-8 text-xs"
                    />
                    <Button type="submit" size="sm">
                      <BookmarkPlusIcon data-icon="inline-start" />
                      Save
                    </Button>
                  </div>
                </form>

                <div className="flex flex-1 flex-col gap-2 overflow-y-auto p-4">
                  {scenarios.map((scenario) => {
                    const isComparing = scenario.id === comparisonScenarioId

                    return (
                      <div
                        key={scenario.id}
                        className="flex flex-col gap-2 rounded-lg border bg-card p-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 text-xs font-semibold">
                              <span className="truncate">{scenario.name}</span>
                              {scenario.isPreset ? (
                                <Badge
                                  variant="outline"
                                  className="shrink-0 text-[0.55rem]"
                                >
                                  Preset
                                </Badge>
                              ) : null}
                            </div>
                            <p className="mt-0.5 text-[0.625rem] leading-relaxed text-muted-foreground">
                              {scenario.description}
                            </p>
                          </div>
                          {!scenario.isPreset ? (
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              title={`Delete ${scenario.name}`}
                              aria-label={`Delete ${scenario.name}`}
                              onClick={() => onDeleteScenario(scenario.id)}
                            >
                              <Trash2Icon data-icon="inline-start" />
                            </Button>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              onLoadScenario(scenario)
                              setSheetOpen(false)
                            }}
                          >
                            Load scenario
                          </Button>
                          <Button
                            size="sm"
                            disabled={
                              !canCompare ||
                              !capacityAllocations(scenario.model).length
                            }
                            variant={isComparing ? "secondary" : "ghost"}
                            onClick={() => {
                              onCompareScenario(
                                isComparing ? null : scenario.id
                              )
                              setSheetOpen(false)
                            }}
                          >
                            {isComparing ? (
                              <>
                                <CheckIcon data-icon="inline-start" />
                                Comparing
                              </>
                            ) : (
                              <>
                                <GitCompareArrowsIcon data-icon="inline-start" />
                                Compare
                              </>
                            )}
                          </Button>
                        </div>
                      </div>
                    )
                  })}
                </div>

                {comparisonScenarioId ? (
                  <div className="border-t p-4">
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full"
                      onClick={() => onCompareScenario(null)}
                    >
                      <GitCompareArrowsIcon data-icon="inline-start" />
                      Clear active comparison baseline
                    </Button>
                  </div>
                ) : null}
              </SheetContent>
            </Sheet>
          )}

          <Button
            variant="ghost"
            size="icon"
            onClick={() => setTheme(isDark ? "light" : "dark")}
            aria-label={`Switch to ${isDark ? "light" : "dark"} mode`}
            title={`Switch to ${isDark ? "light" : "dark"} mode`}
          >
            {isDark ? <SunIcon /> : <MoonIcon />}
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={onShareLink}
            title={
              planning
                ? "Share all plan inputs and designs"
                : "Copy shareable scenario link"
            }
            aria-label="Share"
          >
            <LinkIcon data-icon="inline-start" />
            <span className="hidden xl:inline">Share</span>
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={onReset}
            aria-label={planning ? "Reset plan" : "Reset model"}
          >
            <RotateCcwIcon data-icon="inline-start" />
            <span className="hidden lg:inline">Reset</span>
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="Export"
              render={<Button size="sm" />}
            >
              <DownloadIcon data-icon="inline-start" />
              <span className="hidden sm:inline">Export</span>
              <ChevronDownIcon data-icon="inline-end" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Scenario & ledger I/O</DropdownMenuLabel>
                <DropdownMenuItem onClick={onExport}>
                  <FileSpreadsheetIcon />
                  {planning ? "Export plan ledger CSV" : "Export summary CSV"}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onExportJson}>
                  <FileJsonIcon />
                  {planning ? "Export plan JSON" : "Export scenario JSON"}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => fileInputRef.current?.click()}>
                  <UploadIcon />
                  Import plan or scenario…
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) {
                onImportJson(file)
                event.target.value = ""
              }
            }}
          />
        </div>
      </div>
    </header>
  )
}
