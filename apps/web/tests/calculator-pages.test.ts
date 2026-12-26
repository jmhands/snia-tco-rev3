import { describe, expect, it } from "bun:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { ModelPages } from "../src/components/model-pages"
import {
  DEFAULT_MODEL,
  calculateTco,
  type SectionId,
  type TcoModel,
} from "../src/lib/tco-model"

function render(model: TcoModel, activeSection: SectionId) {
  return renderToStaticMarkup(
    createElement(ModelPages, {
      activeSection,
      model,
      results: calculateTco(model),
      onModelChange: () => {},
      onSectionChange: () => {},
    })
  )
}
describe("Capacity guidance", () => {
  for (const mode of ["cache only", "unassigned", "empty library"]) {
    it("keeps the warning in the drive library for " + mode, () => {
      const m = structuredClone(DEFAULT_MODEL)
      if (mode === "cache only") m.server.driveAllocations[0].role = "cache"
      else m.server.driveAllocations = []
      if (mode === "empty library") m.drives = []
      const drive = render(m, "drive")
      expect(drive).toContain("Capacity drives required")
      expect(drive.includes("Open Server config")).toBe(
        mode !== "empty library"
      )
      for (const section of [
        "server",
        "workload",
        "opex",
        "software",
        "cluster",
        "summary",
      ] as const) {
        const page = render(m, section)
        expect(page).not.toContain("Capacity drives required")
        expect(page).not.toContain("$0.00 / TBe")
        if (section === "summary") {
          expect(page).toContain("Configure drives")
          expect(page).toContain("Auditable cost ledger")
          expect(page).not.toContain("Cost per effective TB breakdown")
          expect(page).not.toContain("TCO sensitivity analysis")
        }
      }
    })
  }
  it("keeps unit costs and analysis for a populated pool", () => {
    expect(render(DEFAULT_MODEL, "drive")).not.toContain(
      "Capacity drives required"
    )
    const summary = render(DEFAULT_MODEL, "summary")
    expect(summary).toContain("$14.86")
    expect(summary).toContain("Cost per effective TB breakdown")
    expect(summary).toContain("TCO sensitivity analysis")
  })
})
