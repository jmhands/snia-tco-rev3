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
  ChoiceSliderField,
  ImpactCard,
  PageIntro,
  SliderField,
} from "@/components/fields/model-fields"
import {
  formatCompactCurrency,
  formatCurrency,
  formatPower,
  type TcoModel,
  type TcoResults,
} from "@/lib/tco-model"

export function OpexPage({
  model,
  results,
  onModelChange,
}: {
  model: TcoModel
  results: TcoResults
  onModelChange: (model: TcoModel) => void
}) {
  const updateOpex = (patch: Partial<TcoModel["opex"]>) =>
    onModelChange({ ...model, opex: { ...model.opex, ...patch } })

  const facilityPowerKw = (results.averageItPowerWatts / 1000) * model.opex.pue
  const monthlyInternetCost =
    model.opex.internetBandwidthGbps *
    results.rackCount *
    model.opex.internetPerGbpsMonth
  const termMonths = model.workload.termYears * 12
  const discountRatePercent = model.opex.discountRatePercent ?? 0
  const residualValuePercent = model.opex.residualValuePercent ?? 0

  return (
    <div className="flex flex-col gap-6">
      <PageIntro
        section="opex"
        action={
          <Badge variant="secondary">
            {results.provisionedPowerKw.toFixed(2)} kW MAX provisioned
          </Badge>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Peak-power colocation</CardTitle>
              <CardDescription>
                Colo is billed against provisioned maximum IT power, independent
                of average energy use.
              </CardDescription>
              <CardAction>
                <Badge variant="secondary">MAX power contract</Badge>
              </CardAction>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              <FieldGroup>
                <SliderField
                  label="Colo rate for provisioned MAX power"
                  description={`Applied to the model's exact ${results.provisionedPowerKw.toFixed(2)} kW maximum IT load every month.`}
                  value={model.opex.coloPerKwMonth}
                  min={0}
                  max={500}
                  step={5}
                  formatValue={(value) => `${formatCurrency(value)} / kW / mo`}
                  onChange={(coloPerKwMonth) => updateOpex({ coloPerKwMonth })}
                />
              </FieldGroup>
              <div className="grid gap-3 sm:grid-cols-3">
                <Card size="sm">
                  <CardHeader>
                    <CardDescription>Provisioned MAX IT</CardDescription>
                    <CardTitle className="font-mono text-lg tabular-nums">
                      {results.provisionedPowerKw.toFixed(2)} kW
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-[0.625rem] text-muted-foreground">
                    Peak server, drive, NIC, and switch draw
                  </CardContent>
                </Card>
                <Card size="sm">
                  <CardHeader>
                    <CardDescription>Contract rate</CardDescription>
                    <CardTitle className="font-mono text-lg tabular-nums">
                      {formatCurrency(model.opex.coloPerKwMonth)}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-[0.625rem] text-muted-foreground">
                    Per provisioned kW each month
                  </CardContent>
                </Card>
                <Card size="sm">
                  <CardHeader>
                    <CardDescription>Monthly colo</CardDescription>
                    <CardTitle className="font-mono text-lg tabular-nums">
                      {formatCurrency(results.monthlyColoCost, 2)}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-[0.625rem] text-muted-foreground">
                    Before usage-based electricity
                  </CardContent>
                </Card>
              </div>
            </CardContent>
            <CardFooter className="flex-col items-stretch gap-2 border-t">
              <div className="flex flex-wrap items-center justify-between gap-3 font-mono text-xs tabular-nums">
                <span>
                  {results.provisionedPowerKw.toFixed(2)} kW ×{" "}
                  {formatCurrency(model.opex.coloPerKwMonth)} / kW / mo
                </span>
                <span className="font-semibold">
                  = {formatCurrency(results.monthlyColoCost, 2)} / month
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 text-[0.625rem] text-muted-foreground">
                <span>{termMonths} contract months</span>
                <span>
                  {formatCurrency(results.coloSpaceTotal)} term colocation
                </span>
              </div>
            </CardFooter>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Internet bandwidth</CardTitle>
              <CardDescription>
                Committed Internet service per rack, separate from storage
                fabric and colocation power.
              </CardDescription>
              <CardAction>
                <Badge variant="secondary">Per rack · monthly</Badge>
              </CardAction>
            </CardHeader>
            <CardContent>
              <FieldGroup className="grid grid-cols-1 lg:grid-cols-2">
                <ChoiceSliderField
                  label="Provisioned Internet bandwidth per rack"
                  description={`Applied independently to each of the deployment's ${results.rackCount} ${results.rackCount === 1 ? "rack" : "racks"}.`}
                  value={model.opex.internetBandwidthGbps}
                  choices={[0, 1, 10, 25, 40, 50, 100, 200, 400, 800, 1000]}
                  customMin={0}
                  customMax={10000}
                  customStep={1}
                  formatValue={(value) => `${value.toLocaleString()} Gb/s`}
                  onChange={(internetBandwidthGbps) =>
                    updateOpex({ internetBandwidthGbps })
                  }
                />
                <SliderField
                  label="Internet bandwidth rate"
                  description="Monthly carrier or blended-transit cost per committed gigabit."
                  value={model.opex.internetPerGbpsMonth}
                  min={0}
                  max={1000}
                  step={10}
                  formatValue={(value) =>
                    `${formatCurrency(value)} / Gb/s / mo`
                  }
                  onChange={(internetPerGbpsMonth) =>
                    updateOpex({ internetPerGbpsMonth })
                  }
                />
              </FieldGroup>
            </CardContent>
            <CardFooter className="border-t">
              <div className="flex w-full flex-wrap items-center justify-between gap-3">
                <span className="text-muted-foreground">
                  {model.opex.internetBandwidthGbps.toLocaleString()} Gb/s /
                  rack × {results.rackCount}{" "}
                  {results.rackCount === 1 ? "rack" : "racks"}
                </span>
                <span className="font-mono font-semibold tabular-nums">
                  {formatCompactCurrency(monthlyInternetCost)} / month
                </span>
              </div>
            </CardFooter>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Metered power</CardTitle>
              <CardDescription>
                Average IT usage is converted to facility energy using the PUE
                multiplier.
              </CardDescription>
              <CardAction>
                <Badge variant="secondary">Usage based</Badge>
              </CardAction>
            </CardHeader>
            <CardContent>
              <FieldGroup className="grid grid-cols-1 lg:grid-cols-2">
                <SliderField
                  label="Electricity rate"
                  description="Blended utility rate applied to PUE-adjusted facility energy."
                  value={model.opex.electricityPerKwh}
                  min={0}
                  max={1}
                  step={0.01}
                  formatValue={(value) => `${formatCurrency(value, 2)} / kWh`}
                  onChange={(electricityPerKwh) =>
                    updateOpex({ electricityPerKwh })
                  }
                />
                <SliderField
                  label="Power usage effectiveness"
                  description={`${formatPower(results.averageItPowerWatts)} average IT load becomes ${facilityPowerKw.toFixed(1)} kW at the facility meter.`}
                  value={model.opex.pue}
                  min={1}
                  max={2.5}
                  step={0.01}
                  formatValue={(value) => `${value.toFixed(2)} PUE`}
                  onChange={(pue) => updateOpex({ pue })}
                />
              </FieldGroup>
            </CardContent>
            <CardFooter className="border-t">
              <div className="flex w-full flex-wrap items-center justify-between gap-3">
                <span className="text-muted-foreground">
                  Annual facility energy
                </span>
                <span className="font-mono font-semibold tabular-nums">
                  {Math.round(results.annualEnergyKwh).toLocaleString()} kWh
                </span>
              </div>
            </CardFooter>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Support & operations</CardTitle>
              <CardDescription>
                Use loaded estimates for staffing, support, and replacement
                handling.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <FieldGroup className="grid grid-cols-1 md:grid-cols-2">
                <SliderField
                  label="Storage administration"
                  description="Annual loaded staffing and operational ownership cost."
                  value={model.opex.annualAdminCost}
                  min={0}
                  max={500000}
                  step={1000}
                  formatValue={(value) =>
                    `${formatCompactCurrency(value)} / year`
                  }
                  onChange={(annualAdminCost) =>
                    updateOpex({ annualAdminCost })
                  }
                />
                <SliderField
                  label="Annual hardware support"
                  description="Annual support contract as a percentage of hardware acquisition."
                  value={model.opex.annualHardwareSupportPercent}
                  min={0}
                  max={25}
                  step={0.5}
                  onChange={(annualHardwareSupportPercent) =>
                    updateOpex({ annualHardwareSupportPercent })
                  }
                />
                <SliderField
                  label="Replacement labor per drive"
                  description="Hands-on handling cost added to each AFR-driven drive replacement."
                  value={model.opex.driveReplacementLabor}
                  min={0}
                  max={1000}
                  step={25}
                  formatValue={(value) => `${formatCurrency(value)} / drive`}
                  onChange={(driveReplacementLabor) =>
                    updateOpex({ driveReplacementLabor })
                  }
                />
              </FieldGroup>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Financial & NPV parameters</CardTitle>
              <CardDescription>
                Optional discount rate (WACC) and end-of-term hardware residual
                value for discounted cash-flow (NPV) analysis.
              </CardDescription>
              <CardAction>
                <Badge variant="outline">
                  {discountRatePercent > 0 || residualValuePercent > 0
                    ? "NPV active"
                    : "Nominal (0% WACC)"}
                </Badge>
              </CardAction>
            </CardHeader>
            <CardContent>
              <FieldGroup className="grid grid-cols-1 md:grid-cols-2">
                <SliderField
                  label="Annual discount rate (WACC)"
                  description="Discounts future annual software and OpEx cash flows to present value."
                  value={discountRatePercent}
                  min={0}
                  max={15}
                  step={0.5}
                  formatValue={(value) => `${value.toFixed(1)}%`}
                  onChange={(nextDiscount) =>
                    updateOpex({ discountRatePercent: nextDiscount })
                  }
                />
                <SliderField
                  label="Hardware residual / salvage value"
                  description="Percentage of hardware CapEx recovered at the end of the deployment term."
                  value={residualValuePercent}
                  min={0}
                  max={30}
                  step={1}
                  formatValue={(value) => `${value}%`}
                  onChange={(nextResidual) =>
                    updateOpex({ residualValuePercent: nextResidual })
                  }
                />
              </FieldGroup>
            </CardContent>
            <CardFooter className="flex flex-wrap items-center justify-between gap-3 border-t text-xs">
              <span className="text-muted-foreground">
                Discounted NPV TCO ({model.workload.termYears} yrs)
              </span>
              <span className="font-mono font-semibold">
                {formatCompactCurrency(results.npvTco)}
                {results.capacityDriveCount > 0 &&
                  ` · ${formatCurrency(results.npvPerEffectiveTBMonth, 2)} / TBe / mo`}
              </span>
            </CardFooter>
          </Card>
        </div>

        <ImpactCard
          title="OpEx rollup"
          items={[
            {
              label: "Colo rate",
              value: `${formatCurrency(model.opex.coloPerKwMonth)} / kW / mo`,
            },
            {
              label: "Provisioned MAX IT",
              value: `${results.provisionedPowerKw.toFixed(2)} kW`,
            },
            {
              label: "Monthly colocation",
              value: formatCurrency(results.monthlyColoCost, 2),
            },
            {
              label: "Energy",
              value: formatCompactCurrency(results.electricityTotal),
            },
            {
              label: "Term colocation",
              value: formatCompactCurrency(results.coloSpaceTotal),
            },
            {
              label: "Internet bandwidth",
              value: formatCompactCurrency(results.networkOpexTotal),
            },
            {
              label: "Drive replacements",
              value: formatCompactCurrency(results.replacementTotal),
            },
            {
              label: "Hardware support",
              value: formatCompactCurrency(results.supportTotal),
            },
            {
              label: "Administration",
              value: formatCompactCurrency(results.adminTotal),
            },
            {
              label: "Total OpEx",
              value: formatCompactCurrency(results.operationsTotal),
            },
            ...(discountRatePercent > 0 || residualValuePercent > 0
              ? [
                  {
                    label: "Discounted NPV TCO",
                    value: formatCompactCurrency(results.npvTco),
                  },
                ]
              : []),
          ]}
          footer={
            <span className="text-[0.625rem] leading-relaxed text-muted-foreground">
              Colocation = exact MAX provisioned IT kW × monthly contract rate.
              Electricity remains average IT load × PUE × metered $/kWh.
            </span>
          }
        />
      </div>
    </div>
  )
}
