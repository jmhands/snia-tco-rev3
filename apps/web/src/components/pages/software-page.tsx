import { Badge } from "@workspace/ui/components/badge"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import { FieldGroup } from "@workspace/ui/components/field"

import {
  ImpactCard,
  PageIntro,
  SliderField,
} from "@/components/fields/model-fields"
import {
  formatCapacity,
  formatCompactCurrency,
  formatCurrency,
  type TcoModel,
  type TcoResults,
} from "@/lib/tco-model"

export function SoftwarePage({
  model,
  results,
  onModelChange,
}: {
  model: TcoModel
  results: TcoResults
  onModelChange: (model: TcoModel) => void
}) {
  const updateSoftware = (patch: Partial<TcoModel["software"]>) =>
    onModelChange({ ...model, software: { ...model.software, ...patch } })

  const totalRawTB = results.rawCapacityTB + results.cacheRawCapacityTB
  const upfrontCapacityCost = totalRawTB * model.software.upfrontPerRawTB
  const upfrontServerCost =
    model.cluster.serverCount * model.software.upfrontPerServer
  const monthlyCoreCost = results.totalCores * model.software.monthlyPerCore
  const monthlyCapacityCost = totalRawTB * model.software.monthlyPerRawTB
  const monthlySoftwareRunRate = monthlyCoreCost + monthlyCapacityCost

  return (
    <div className="flex flex-col gap-6">
      <PageIntro
        section="software"
        action={
          <Badge variant={results.softwareTotal ? "default" : "secondary"}>
            {results.softwareTotal ? "License load active" : "No license load"}
          </Badge>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>One-time licensing</CardTitle>
              <CardDescription>
                Acquisition licenses applied once to installed raw capacity and
                server count.
              </CardDescription>
              <CardAction>
                <Badge variant="secondary">Acquisition</Badge>
              </CardAction>
            </CardHeader>
            <CardContent>
              <FieldGroup className="grid grid-cols-1 lg:grid-cols-2">
                <SliderField
                  label="Upfront per raw TB"
                  description={`Applied once to ${formatCapacity(totalRawTB)} of installed raw media.`}
                  value={model.software.upfrontPerRawTB}
                  min={0}
                  max={2000}
                  step={10}
                  formatValue={(value) => `${formatCurrency(value, 0)} / TB`}
                  onChange={(upfrontPerRawTB) =>
                    updateSoftware({ upfrontPerRawTB })
                  }
                />
                <SliderField
                  label="Upfront per server"
                  description={`Applied once to ${model.cluster.serverCount.toLocaleString()} storage servers.`}
                  value={model.software.upfrontPerServer}
                  min={0}
                  max={100000}
                  step={500}
                  formatValue={(value) =>
                    `${formatCurrency(value, 0)} / server`
                  }
                  onChange={(upfrontPerServer) =>
                    updateSoftware({ upfrontPerServer })
                  }
                />
              </FieldGroup>
            </CardContent>
            <CardFooter className="border-t">
              <div className="flex w-full flex-wrap items-center justify-between gap-3">
                <span className="text-muted-foreground">
                  Current one-time total
                </span>
                <span className="font-mono font-semibold tabular-nums">
                  {formatCompactCurrency(
                    upfrontCapacityCost + upfrontServerCost
                  )}
                </span>
              </div>
            </CardFooter>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Recurring subscription</CardTitle>
              <CardDescription>
                Monthly licenses multiplied across the full ownership term.
              </CardDescription>
              <CardAction>
                <Badge variant="secondary">Monthly</Badge>
              </CardAction>
            </CardHeader>
            <CardContent>
              <FieldGroup className="grid grid-cols-1 lg:grid-cols-2">
                <SliderField
                  label="Monthly per core"
                  description={`Applied to ${results.totalCores.toLocaleString()} physical CPU cores each month.`}
                  value={model.software.monthlyPerCore}
                  min={0}
                  max={250}
                  step={1}
                  formatValue={(value) => `${formatCurrency(value, 0)} / core`}
                  onChange={(monthlyPerCore) =>
                    updateSoftware({ monthlyPerCore })
                  }
                />
                <SliderField
                  label="Monthly per raw TB"
                  description={`Applied to ${formatCapacity(totalRawTB)} of installed raw media each month.`}
                  value={model.software.monthlyPerRawTB}
                  min={0}
                  max={30}
                  step={0.5}
                  formatValue={(value) =>
                    `${formatCurrency(value, value % 1 ? 2 : 0)} / TB`
                  }
                  onChange={(monthlyPerRawTB) =>
                    updateSoftware({ monthlyPerRawTB })
                  }
                />
              </FieldGroup>
            </CardContent>
            <CardFooter className="border-t">
              <div className="flex w-full flex-wrap items-center justify-between gap-3">
                <span className="text-muted-foreground">
                  Current monthly run rate
                </span>
                <span className="font-mono font-semibold tabular-nums">
                  {formatCompactCurrency(monthlySoftwareRunRate)}
                </span>
              </div>
            </CardFooter>
          </Card>

          <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-sm">
            <span className="text-muted-foreground">
              License term and billing basis
            </span>
            <span className="font-mono font-semibold">
              {model.workload.termYears} years ·{" "}
              {results.totalCores.toLocaleString()} cores ·{" "}
              {formatCapacity(totalRawTB)} raw
            </span>
          </div>
        </div>

        <ImpactCard
          title="License rollup"
          items={[
            {
              label: "Upfront software",
              value: formatCompactCurrency(results.upfrontSoftware),
            },
            {
              label: "Recurring software",
              value: formatCompactCurrency(results.recurringSoftware),
            },
            {
              label: "Total license cost",
              value: formatCompactCurrency(results.softwareTotal),
            },
            {
              label: "Per raw TB / month",
              value: formatCurrency(
                totalRawTB && model.workload.termYears
                  ? results.softwareTotal /
                      totalRawTB /
                      (model.workload.termYears * 12)
                  : 0,
                2
              ),
            },
          ]}
        />
      </div>
    </div>
  )
}
