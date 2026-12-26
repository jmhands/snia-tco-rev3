import type { TcoModel } from "./tco-types"

export function capacityAllocations(model: TcoModel) {
  return model.server.driveAllocations.filter(
    (a) =>
      a.role !== "cache" &&
      a.count > 0 &&
      model.drives.some((d) => d.id === a.driveId)
  )
}

export function lastCapacity(model: TcoModel, id: string) {
  const pool = capacityAllocations(model)
  return pool.length > 0 && pool.every((a) => a.driveId === id)
}

// The allocation editor addresses rows by drive ID. A separate editable
// profile keeps capacity and cache quantities independent after the split.
export function splitCache(
  model: TcoModel,
  id: string,
  quantity: number
): TcoModel {
  const drive = model.drives.find((d) => d.id === id)
  const matches = model.server.driveAllocations.filter((a) => a.driveId === id)
  const source = matches[0]
  if (
    !drive ||
    matches.length !== 1 ||
    source.role === "cache" ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity >= source.count
  )
    throw Error("Leave at least one drive in the capacity pool")
  const cache = {
    ...drive,
    id: crypto.randomUUID(),
    name: drive.name + " · cache",
  }
  const driveAllocations = model.server.driveAllocations.map((a) =>
    a === source ? { ...a, count: source.count - quantity } : a
  )
  driveAllocations.push({ driveId: cache.id, count: quantity, role: "cache" })
  return {
    ...model,
    drives: [...model.drives, cache],
    server: { ...model.server, driveAllocations },
  }
}
