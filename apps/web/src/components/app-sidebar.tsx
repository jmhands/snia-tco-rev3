import type { Result } from "@/lib/lifecycle"
import type { ComponentType } from "react"
import {
  BoxesIcon,
  SlidersHorizontal,
  GitCompareArrows,
  ChartSpline,
  FileChartColumn,
  ChartNoAxesCombinedIcon,
  CircuitBoardIcon,
  DatabaseIcon,
  Layers3Icon,
  NetworkIcon,
  ReceiptTextIcon,
  ServerCogIcon,
} from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@workspace/ui/components/sidebar"

import {
  HDD_SECTION_LABELS,
  formatCurrency,
  formatEffectiveCapacity,
  type SectionId,
  type TcoResults,
} from "@/lib/tco-model"

type NavigationItem = {
  id: SectionId
  label: string
  icon: ComponentType
}

const buildItems: NavigationItem[] = [
  { id: "drive", label: "Drive config", icon: DatabaseIcon },
  { id: "server", label: "Server config", icon: ServerCogIcon },
  { id: "cluster", label: "Cluster config", icon: NetworkIcon },
]

const economicsItems: NavigationItem[] = [
  { id: "software", label: "Software & license", icon: CircuitBoardIcon },
  { id: "workload", label: "Workload & reduction", icon: Layers3Icon },
  { id: "opex", label: "OpEx config", icon: ReceiptTextIcon },
  { id: "summary", label: "TCO summary", icon: ChartNoAxesCombinedIcon },
]

function NavigationGroup({
  label,
  items,
  activeSection,
  summaryValue,
  hdd = false,
  onSectionChange,
}: {
  label: string
  items: NavigationItem[]
  activeSection: SectionId
  summaryValue?: number
  hdd?: boolean
  onSectionChange: (section: SectionId) => void
}) {
  return (
    <SidebarGroup>
      <SidebarGroupLabel className="font-mono text-[0.625rem] tracking-[0.18em] uppercase">
        {label}
      </SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {items.map((item) => {
            const Icon = item.icon
            const title = hdd ? HDD_SECTION_LABELS[item.id] : item.label

            return (
              <SidebarMenuItem key={item.id}>
                <SidebarMenuButton
                  isActive={activeSection === item.id}
                  tooltip={title}
                  onClick={() => onSectionChange(item.id)}
                >
                  <Icon />
                  <span>{title}</span>
                </SidebarMenuButton>
                {item.id === "summary" && summaryValue !== undefined ? (
                  <SidebarMenuBadge
                    title={
                      hdd
                        ? "Cost per demanded effective TB per month"
                        : "Cost per utilized effective TB per month"
                    }
                  >
                    {formatCurrency(summaryValue, 2)}/TBe
                  </SidebarMenuBadge>
                ) : null}
              </SidebarMenuItem>
            )
          })}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}

export function AppSidebar({
  planning,
  hddResult,
  activeSection,
  onSectionChange,
  tcoResults,
  ...props
}: Omit<React.ComponentProps<typeof Sidebar>, "results"> & {
  activeSection: SectionId
  onSectionChange: (section: SectionId) => void
  planning: boolean
  hddResult?: Result
  tcoResults: TcoResults
}) {
  const hdd = !!hddResult
  const last = hddResult?.years.at(-1)
  const summaryValue = hddResult
    ? last
      ? hddResult.unit
      : undefined
    : tcoResults.capacityDriveCount
      ? tcoResults.tcoPerEffectiveTBMonth
      : undefined
  const name = hddResult?.design.name ?? "Calculator"
  const racks = last?.racks ?? tcoResults.rackCount
  const detail =
    !hdd && !tcoResults.capacityDriveCount
      ? "Choose capacity drives"
      : hdd && !last
        ? "Check constraints"
        : formatEffectiveCapacity(
            last?.capacity ?? tcoResults.effectiveCapacityTB
          ) +
          " · " +
          racks +
          (racks === 1 ? " rack" : " racks")
  const { isMobile, setOpenMobile } = useSidebar()
  const changeSection = (section: SectionId) => {
    onSectionChange(section)
    if (isMobile) {
      setOpenMobile(false)
    }
  }

  return (
    <Sidebar collapsible="icon" className="print:hidden" {...props}>
      <SidebarHeader className="p-2">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              tooltip="SNIA TCO Lab"
              isActive={activeSection === (planning ? "compare" : "summary")}
              onClick={() => changeSection(planning ? "compare" : "summary")}
              className="h-14 group-data-[collapsible=icon]:h-8"
            >
              <span className="relative flex h-11 w-full min-w-0 items-center overflow-hidden rounded-md bg-sidebar-primary-foreground px-3 shadow-sm ring-1 ring-sidebar-border group-data-[collapsible=icon]:size-8 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:p-1!">
                <img
                  src="/snia-logo.svg"
                  alt="SNIA"
                  className="h-auto w-[8.75rem] max-w-full group-data-[collapsible=icon]:hidden dark:hidden"
                />
                <img
                  src="/snia-logo-dark.svg"
                  alt="SNIA"
                  className="absolute inset-0 hidden size-full object-cover group-data-[collapsible=icon]:hidden dark:block"
                />
                <img
                  src="/snia-mark.svg"
                  alt=""
                  aria-hidden="true"
                  className="hidden size-6 group-data-[collapsible=icon]:block dark:group-data-[collapsible=icon]:hidden"
                />
                <img
                  src="/snia-mark-dark.svg"
                  alt=""
                  aria-hidden="true"
                  className="absolute inset-0 hidden size-full object-cover dark:group-data-[collapsible=icon]:block"
                />
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        {planning && (
          <NavigationGroup
            label={hdd ? "HDD · JBOD planner" : "SSD · NVMe planner"}
            items={[
              {
                id: "compare",
                label: "Compare designs",
                icon: GitCompareArrows,
              },
              {
                id: "plan",
                label: hdd ? "Shelves & hosts" : "Plan inputs",
                icon: SlidersHorizontal,
              },
              { id: "explore", label: "Break-even", icon: ChartSpline },
              { id: "audit", label: "Decision report", icon: FileChartColumn },
            ]}
            activeSection={activeSection}
            onSectionChange={changeSection}
          />
        )}
        <NavigationGroup
          label={
            hdd ? "Design editor" : planning ? "Calculator · Build" : "Build"
          }
          items={buildItems}
          hdd={hdd}
          activeSection={activeSection}
          onSectionChange={changeSection}
        />
        <NavigationGroup
          label={planning && !hdd ? "Calculator · Economics" : "Economics"}
          items={economicsItems}
          hdd={hdd}
          activeSection={activeSection}
          summaryValue={summaryValue}
          onSectionChange={changeSection}
        />
      </SidebarContent>
      <SidebarFooter className="p-2">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              variant="outline"
              tooltip={name + " · " + detail}
              onClick={() => changeSection("summary")}
            >
              <BoxesIcon />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="flex items-center gap-2 font-medium">
                  <span className="truncate">{name}</span>
                  <Badge variant="secondary">{hdd ? "HDD" : "Synced"}</Badge>
                </span>
                <span className="truncate font-mono text-[0.625rem] text-sidebar-foreground/60">
                  {detail}
                </span>
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}
