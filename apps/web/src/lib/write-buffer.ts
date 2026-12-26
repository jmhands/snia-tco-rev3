import type { Design } from "./planning"
import type { TcoModel } from "./tco-model"

export type WriteBuffer = {
  ec?: boolean
  copies: number
  dwpd: number
  destagePercent: number
}

export function bufferInputs(raw: Partial<WriteBuffer> = {}): WriteBuffer {
  const bounded = (
    v: number | undefined,
    fallback: number,
    min: number,
    max: number
  ) =>
    v !== undefined && Number.isFinite(v)
      ? Math.max(min, Math.min(max, v))
      : fallback
  return {
    ...(raw.ec === true ? { ec: true } : {}),
    copies: Math.round(bounded(raw.copies, 2, 1, 3)),
    dwpd: bounded(raw.dwpd, 0, 0, 1000),
    destagePercent: bounded(raw.destagePercent, 100, 1, 1000),
  }
}

// Require a dedicated homogeneous tier. Existing metadata devices are never
// assumed to be available for writes without explicit opt-in.
export function bufferTier(model: TcoModel) {
  const allocations = model.server.driveAllocations
  const cache = allocations.filter((a) => a.role === "cache")
  if (cache.length !== 1) return
  const allocation = cache[0]
  const drive = model.drives.find((v) => v.id === allocation.driveId)
  if (
    !drive ||
    drive.medium !== "NVMe SSD" ||
    allocations.some((a) => a !== allocation && a.driveId === drive.id)
  )
    return
  return { drive, count: allocation.count }
}

export function canAddBuffer(d: Design) {
  const slots = d.model.server.driveAllocations
  return (
    !d.jbod &&
    !d.buffer &&
    slots.length === 1 &&
    slots[0].role !== "cache" &&
    slots[0].count > 2 &&
    d.model.drives.some(
      (v) => v.id === slots[0].driveId && v.medium === "NVMe SSD"
    )
  )
}

// An illustrative, bay-neutral variant. Costs and power flow through the
// existing cache allocation once. Revalidate measurements for the new layout.
export function bufferedCopy(d: Design): Design {
  if (!canAddBuffer(d))
    throw Error("Choose a single SSD capacity tier with at least three drives")
  const model = structuredClone(d.model)
  const id = crypto.randomUUID()
  const driveId = "slc-" + id
  model.drives.push({
    id: driveId,
    name: "SLC write buffer",
    medium: "NVMe SSD",
    interface: "PCIe Gen4",
    capacityTB: 1.6,
    activeWatts: 18,
    idleWatts: 5,
    afrPercent: 0.5,
    costPerTB: 1000,
    readMBps: 6000,
    writeMBps: 3000,
    randomIops: 500000,
  })
  model.server.driveAllocations[0].count -= 2
  model.server.driveAllocations.push({ driveId, count: 2, role: "cache" })
  return {
    ...d,
    id,
    model,
    name: d.name + " + SLC",
    buffer: bufferInputs(),
    measuredRead: 0,
    p99: 0,
    evidence: { source: "", date: "", confidence: "Unverified" },
  }
}

// Both quantities are bytes written at the drive interface. DWPD ratings
// already describe device writes. Do not multiply by internal NAND wear.
export function bufferDataShards(nodes: number) {
  return nodes >= 12 ? 10 : nodes >= 10 ? 8 : 6
}
export function bufferOverhead(buffer: WriteBuffer, nodes: number) {
  return buffer.ec ? 1 + 2 / bufferDataShards(nodes) : buffer.copies
}
export function writeLoad(
  d: Design,
  daily: number,
  protection: number,
  nodes = d.model.cluster.serverCount
) {
  return {
    bufferTB: d.buffer ? daily * bufferOverhead(d.buffer, nodes) : 0,
    capacityTB: daily * protection * ((d.buffer?.destagePercent ?? 100) / 100),
  }
}
