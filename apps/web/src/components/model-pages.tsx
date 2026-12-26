import { ClusterPage } from "@/components/pages/cluster-page"
import { DrivePage } from "@/components/pages/drive-page"
import { OpexPage } from "@/components/pages/opex-page"
import { ServerPage } from "@/components/pages/server-page"
import { SoftwarePage } from "@/components/pages/software-page"
import { SummaryPage } from "@/components/pages/summary-page"
import { WorkloadPage } from "@/components/pages/workload-page"
import type {
  SavedScenario,
  SectionId,
  TcoModel,
  TcoResults,
} from "@/lib/tco-model"

export type ModelPagesProps = {
  activeSection: SectionId
  model: TcoModel
  results: TcoResults
  scenarios?: SavedScenario[]
  comparisonScenario?: SavedScenario | null
  onCompareScenario?: (id: string | null) => void
  onLoadScenario?: (scenario: SavedScenario) => void
  onSaveScenario?: (customName?: string) => void
  onModelChange: (model: TcoModel) => void
  onSectionChange: (section: SectionId) => void
}

export function ModelPages(props: ModelPagesProps) {
  const shared = {
    model: props.model,
    results: props.results,
    onModelChange: props.onModelChange,
  }

  switch (props.activeSection) {
    case "drive":
      return (
        <DrivePage
          {...shared}
          onOpenServer={() => props.onSectionChange("server")}
        />
      )
    case "server":
      return <ServerPage {...shared} onSectionChange={props.onSectionChange} />
    case "cluster":
      return <ClusterPage {...shared} />
    case "software":
      return <SoftwarePage {...shared} />
    case "workload":
      return <WorkloadPage {...shared} />
    case "opex":
      return <OpexPage {...shared} />
    case "summary":
      return (
        <SummaryPage
          model={props.model}
          results={props.results}
          scenarios={props.scenarios}
          comparisonScenario={props.comparisonScenario}
          onCompareScenario={props.onCompareScenario}
          onLoadScenario={props.onLoadScenario}
          onSaveScenario={props.onSaveScenario}
          onModelChange={props.onModelChange}
          onSectionChange={props.onSectionChange}
        />
      )
  }
}
