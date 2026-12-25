import { useState } from "react"
export function Numeric({
  label,
  value,
  onChange,
  min = 0,
  max = 1e10,
  disabled = false,
}: {
  label: string
  value: number
  onChange: (n: number) => void
  min?: number
  max?: number
  disabled?: boolean
}) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <label>
      {label}
      <input
        type="number"
        min={min}
        max={max}
        step="any"
        disabled={disabled}
        value={draft ?? value}
        onChange={(e) => {
          const v = e.target.value
          setDraft(v)
          if (v !== "" && +v >= min && +v <= max) onChange(+v)
        }}
        onBlur={() => {
          if (draft !== null && draft !== "" && Number.isFinite(+draft))
            onChange(Math.min(max, Math.max(min, +draft)))
          setDraft(null)
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur()
        }}
      />
    </label>
  )
}
