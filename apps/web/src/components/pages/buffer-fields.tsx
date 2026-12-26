import { Button } from "@workspace/ui/components/button"
import type { Design } from "@/lib/planning"
import {
  bufferedCopy,
  bufferInputs,
  bufferTier,
  canAddBuffer,
  type WriteBuffer,
} from "@/lib/write-buffer"
import { Numeric } from "./planner-number"

type Props = {
  design: Design
  patch: (design: Design) => void
  add: (design: Design) => void
  full: boolean
}

export function BufferFields({ design: d, patch, add, full }: Props) {
  const tier = bufferTier(d.model)
  if (!tier)
    return canAddBuffer(d) ? (
      <>
        <Button
          variant="outline"
          size="sm"
          disabled={full}
          onClick={() => add(bufferedCopy(d))}
        >
          Compare with SLC buffer
        </Button>
        <p>
          Creates a separate example with two capacity bays reassigned to
          mirrored SLC drives. Check prices and endurance before using the
          result.
        </p>
      </>
    ) : null
  const { drive, count } = tier
  const buffer = d.buffer
  const change = (values: Partial<WriteBuffer>) =>
    patch({ ...d, buffer: bufferInputs({ ...buffer, ...values }) })
  return (
    <>
      <label className="tick">
        <input
          type="checkbox"
          checked={!!buffer}
          onChange={() =>
            patch({
              ...d,
              buffer: buffer
                ? undefined
                : bufferInputs({ copies: Math.min(2, count) }),
            })
          }
        />
        Use {count} × {drive.name} per node as a persistent write buffer
      </label>
      {buffer && (
        <>
          <p>
            All host writes reach the buffer. Enter the share forwarded to
            capacity drives before parity. Leave it at 100% unless measurements
            show otherwise. DWPD means full drive writes per day.
          </p>
          <div className="inputs">
            <label>
              Buffer protection
              <select
                value={buffer.ec ? "ec" : "copies"}
                onChange={(e) => change({ ec: e.target.value === "ec" })}
              >
                <option value="copies">Copies</option>
                <option value="ec">Dynamic EC · 6/8/10 + 2</option>
              </select>
            </label>
            {!buffer.ec && (
              <Numeric
                label="Buffer copies"
                value={buffer.copies}
                min={1}
                max={Math.min(count, 3)}
                onChange={(copies) => change({ copies })}
              />
            )}
            <Numeric
              label="Buffer SSD · DWPD"
              value={buffer.dwpd}
              max={1000}
              onChange={(dwpd) => change({ dwpd })}
            />
            <Numeric
              label="Forwarded writes · %"
              value={buffer.destagePercent}
              min={1}
              max={1000}
              onChange={(destagePercent) => change({ destagePercent })}
            />
          </div>
          <details>
            <summary>
              Buffer hardware · {count} × {drive.capacityTB} TB per node
            </summary>
            <div className="inputs">
              {(
                [
                  ["capacityTB", "TB per drive", 0.1],
                  ["costPerTB", "$ / raw TB", 0],
                  ["writeMBps", "Write MB/s", 1],
                  ["randomIops", "Random IOPS", 1],
                  ["activeWatts", "Active W", 0],
                  ["idleWatts", "Idle W", 0],
                  ["afrPercent", "Annual failure · %", 0],
                ] as const
              ).map(([key, label, min]) => (
                <Numeric
                  key={key}
                  label={label}
                  value={drive[key] ?? min}
                  min={min}
                  max={key === "afrPercent" ? 100 : 1e8}
                  onChange={(v) =>
                    patch({
                      ...d,
                      model: {
                        ...d.model,
                        drives: d.model.drives.map((item) =>
                          item === drive ? { ...item, [key]: v } : item
                        ),
                      },
                    })
                  }
                />
              ))}
            </div>
          </details>
        </>
      )}
    </>
  )
}
