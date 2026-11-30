import { useState, type ReactNode } from "react"
import { ActivityIcon, DatabaseIcon } from "lucide-react"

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
  Field,
  FieldDescription,
  FieldLabel,
} from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import { Separator } from "@workspace/ui/components/separator"
import { Slider } from "@workspace/ui/components/slider"

import { SECTION_META, type SectionId } from "@/lib/tco-model"

export function PageIntro({
  section,
  action,
}: {
  section: SectionId
  action?: ReactNode
}) {
  const meta = SECTION_META[section]

  return (
    <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex max-w-3xl flex-col gap-2">
        <div className="font-mono text-[0.625rem] tracking-[0.2em] text-primary uppercase">
          {meta.eyebrow}
        </div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight sm:text-3xl">
          {meta.label}
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
          {meta.description}
        </p>
      </div>
      {action}
    </div>
  )
}

export function SliderField({
  label,
  description,
  value,
  min,
  max,
  step = 1,
  suffix = "%",
  formatValue,
  disabled = false,
  onChange,
}: {
  label: string
  description: string
  value: number
  min: number
  max: number
  step?: number
  suffix?: string
  formatValue?: (value: number) => string
  disabled?: boolean
  onChange: (value: number) => void
}) {
  const [isEditing, setIsEditing] = useState(false)
  const [draftValue, setDraftValue] = useState(String(value))

  const commitDraft = () => {
    setIsEditing(false)
    const parsed = Number(draftValue)
    if (!Number.isFinite(parsed)) return
    const clamped = Math.min(Math.max(parsed, min), max)
    onChange(clamped)
  }

  const displayText = formatValue ? formatValue(value) : `${value}${suffix}`

  return (
    <Field>
      <div className="flex items-center justify-between gap-3">
        <FieldLabel>{label}</FieldLabel>
        {isEditing && !disabled ? (
          <Input
            type="number"
            min={min}
            max={max}
            step={step}
            autoFocus
            value={draftValue}
            onChange={(event) => setDraftValue(event.target.value)}
            onBlur={commitDraft}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                commitDraft()
              } else if (event.key === "Escape") {
                setIsEditing(false)
              }
            }}
            className="h-6 w-28 px-2 py-0 text-right font-mono text-xs"
            aria-label={`Enter exact ${label}`}
          />
        ) : (
          <button
            type="button"
            disabled={disabled}
            aria-label={
              disabled
                ? `${label}: ${displayText}`
                : `Edit ${label} (current value ${displayText})`
            }
            title={disabled ? undefined : "Click or press Enter to type exact value"}
            onClick={() => {
              if (!disabled) {
                setDraftValue(String(value))
                setIsEditing(true)
              }
            }}
            className="inline-flex h-5 items-center justify-center rounded-full border border-border px-2 font-mono text-[0.625rem] font-medium whitespace-nowrap text-foreground transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none enabled:cursor-pointer enabled:hover:border-primary/60 enabled:hover:bg-muted/60 disabled:cursor-default disabled:opacity-70"
          >
            {displayText}
          </button>
        )}
      </div>
      <Slider
        aria-label={label}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        value={[value]}
        onValueChange={(nextValue) =>
          onChange(
            Array.isArray(nextValue) ? (nextValue[0] ?? value) : nextValue
          )
        }
      />
      <FieldDescription>{description}</FieldDescription>
    </Field>
  )
}

export function ChoiceSliderField({
  label,
  description,
  value,
  choices,
  customMin = 0,
  customMax = 10000,
  customStep = 0.01,
  formatValue,
  onChange,
}: {
  label: string
  description: string
  value: number
  choices: number[]
  customMin?: number
  customMax?: number
  customStep?: number
  formatValue: (value: number) => string
  onChange: (value: number) => void
}) {
  const [isEditing, setIsEditing] = useState(false)
  const [draftValue, setDraftValue] = useState(String(value))

  const selectedIndex = choices.reduce((nearestIndex, choice, index) => {
    return Math.abs(choice - value) < Math.abs(choices[nearestIndex]! - value)
      ? index
      : nearestIndex
  }, 0)

  const commitDraft = () => {
    setIsEditing(false)
    const parsed = Number(draftValue)
    if (!Number.isFinite(parsed)) return
    const clamped = Math.min(Math.max(parsed, customMin), customMax)
    onChange(clamped)
  }

  const displayText = formatValue(value)

  return (
    <Field>
      <div className="flex items-center justify-between gap-3">
        <FieldLabel>{label}</FieldLabel>
        {isEditing ? (
          <Input
            type="number"
            min={customMin}
            max={customMax}
            step={customStep}
            autoFocus
            value={draftValue}
            onChange={(event) => setDraftValue(event.target.value)}
            onBlur={commitDraft}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                commitDraft()
              } else if (event.key === "Escape") {
                setIsEditing(false)
              }
            }}
            className="h-6 w-28 px-2 py-0 text-right font-mono text-xs"
            aria-label={`Enter exact ${label}`}
          />
        ) : (
          <button
            type="button"
            aria-label={`Edit ${label} (current value ${displayText})`}
            title="Click or press Enter to type exact value"
            onClick={() => {
              setDraftValue(String(value))
              setIsEditing(true)
            }}
            className="inline-flex h-5 cursor-pointer items-center justify-center rounded-full border border-border px-2 font-mono text-[0.625rem] font-medium whitespace-nowrap text-foreground transition-colors hover:border-primary/60 hover:bg-muted/60 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
          >
            {displayText}
          </button>
        )}
      </div>
      <Slider
        aria-label={label}
        min={0}
        max={choices.length - 1}
        step={1}
        value={[selectedIndex]}
        onValueChange={(nextValue) => {
          const index = Array.isArray(nextValue)
            ? (nextValue[0] ?? selectedIndex)
            : nextValue
          onChange(choices[Math.round(index)] ?? value)
        }}
      />
      <FieldDescription>{description}</FieldDescription>
    </Field>
  )
}

export function ImpactCard({
  title = "Live impact",
  description = "Derived from the current model",
  items,
  footer,
}: {
  title?: string
  description?: string
  items: Array<{ label: string; value: string; hint?: string }>
  footer?: ReactNode
}) {
  return (
    <Card className="h-fit xl:sticky xl:top-20">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ActivityIcon />
          {title}
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {items.map((item, index) => (
          <div className="flex flex-col gap-3" key={item.label}>
            {index ? <Separator /> : null}
            <div className="flex items-start justify-between gap-4">
              <span className="text-muted-foreground">{item.label}</span>
              <span className="text-right font-mono text-sm font-semibold tabular-nums">
                {item.value}
              </span>
            </div>
            {item.hint ? (
              <p className="-mt-2 text-[0.625rem] leading-relaxed text-muted-foreground">
                {item.hint}
              </p>
            ) : null}
          </div>
        ))}
      </CardContent>
      {footer ? <CardFooter className="border-t">{footer}</CardFooter> : null}
    </Card>
  )
}

export function SummaryMetric({
  label,
  value,
  hint,
  deltaBadge,
  icon: Icon,
}: {
  label: string
  value: string
  hint: string
  deltaBadge?: ReactNode
  icon: typeof DatabaseIcon
}) {
  return (
    <Card className="transition-transform duration-200 hover:-translate-y-0.5">
      <CardHeader>
        <CardDescription className="flex items-center gap-2">
          <Icon />
          {label}
        </CardDescription>
        <CardTitle className="font-mono text-xl font-semibold tabular-nums">
          {value}
        </CardTitle>
        {deltaBadge ? <CardAction>{deltaBadge}</CardAction> : null}
      </CardHeader>
      <CardContent>
        <p className="text-[0.625rem] leading-relaxed text-muted-foreground">
          {hint}
        </p>
      </CardContent>
    </Card>
  )
}
