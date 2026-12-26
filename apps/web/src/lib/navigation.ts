import { SECTION_META, type SectionId, type PlannerSection } from "./tco-types"
import type { Family } from "./planning"

export function planningSection(id: SectionId): id is PlannerSection {
  return id === "compare" || id === "plan" || id === "explore" || id === "audit"
}

// The calculator owns plain editor hashes. HDD planner editors have the same
// section names, so keep their family in the URL, independent of saved drafts.
export function readRoute(url: URL) {
  const [hash, query] = url.hash.slice(1).split("?")
  const shared = new URLSearchParams(query).has("plan")
  const family = url.searchParams.get("family")
  const specified = family === "hdd" || family === "ssd"
  const section: SectionId = Object.hasOwn(SECTION_META, hash)
    ? (hash as SectionId)
    : (shared || specified) && !url.searchParams.has("s")
      ? "compare"
      : "summary"
  return {
    section,
    planning:
      planningSection(section) ||
      shared ||
      (family === "hdd" && !url.searchParams.has("s")),
  }
}

export function routeUrl(url: URL, section: SectionId, family?: Family) {
  const next = new URL(url)
  next.hash = section
  if (family) next.searchParams.set("family", family)
  else next.searchParams.delete("family")
  return next
}
