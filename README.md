<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./apps/web/public/snia-logo-dark.svg">
    <img src="./apps/web/public/snia-logo.svg" alt="SNIA" width="280">
  </picture>
</p>

<h1 align="center">Storage TCO Lab</h1>

<p align="center">
  A transparent, interactive model for designing storage infrastructure and understanding its full-term economics.
</p>

<p align="center">
  <code>Planner v2</code> · <code>React 19</code> · <code>TypeScript</code> · <code>Vite</code> · <code>shadcn/ui</code> · <code>Tailwind CSS</code>
</p>

<p align="center">
  <a href="https://snia-tco-rev3.pages.dev/"><strong>Launch the live model →</strong></a>
</p>

## Overview

Storage TCO Lab turns drive, server, cluster, protection, software, and operating assumptions into a single auditable total cost of ownership model. It is based on the structure of the SNIA Storage TCO 2.0 model and extends it with modern NVMe, 800G fabric, colocation, licensing, data-reduction, and durability controls.

**Calculator** opens on **TCO summary**. Use **Build** and **Economics** in the sidebar to edit one fixed configuration. The calculator supports NVMe, HDD and hybrid scenarios. In **Server config**, choose **Cache / Metadata** on the last capacity profile to split its drives between tiers. Keep at least one capacity drive. If an older scenario has only cache drives, select **Capacity pool** on one profile to restore unit costs.

Open **Planner** to compare designs. Select **SSD · NVMe** or **HDD · JBOD**. Each planner keeps its own workload, designs and report. **Compare SSD and HDD** temporarily ranks both sets under one workload and site. **Simple** starts with year-one effective TB, peak read GB/s and random IOPS. Use zero for either performance target to skip it. **Advanced inputs** opens the complete model, including growth, contract term and writes. Switching modes preserves the same assumptions. Select a design to see its annual purchases. **Plan inputs** covers constraints, contracts, migration, refresh, risk and source notes. **Break-even** tests a pair of designs and stresses the entire field. **Decision report** includes a printable summary and an expandable cost ledger.

In **Shelves & hosts → Advanced**, edit the HDD hardware in place, duplicate an OCP configuration or add a custom JBOD. See [HDD architectures and S3 economics](docs/HDD-ARCHITECTURES.md) for the reference layouts, costs, cold drive scheduling and cloud comparison method.

**VAST-like EBox · QLC + SLC** and **Performance TLC · AI cache** are available in Calculator → Scenarios and in the default SSD plan. To add either to a custom plan, choose **Advanced inputs → Designs in this plan → Import from → SSD system presets**. Use the system preset to include [endurance settings and erasure coding](docs/MODEL.md#ssd-system-presets). All pricing is illustrative.

To test an SSD write buffer, select **Advanced inputs**, expand a QLC design and choose **Compare with SLC buffer**. See [write endurance](docs/MODEL.md#solid-state-write-endurance) for assumptions.

The SSD planner works with snapshots. Use **Edit a copy** to customize hardware in the design editor. Return to **Plan inputs** to add the editor model or replace a snapshot. Only installed SSD configurations can be added to this planner. Unused HDD library profiles stay in Calculator. Reset, Share and Export act on the current workspace. Plan JSON includes every design and assumption. Anyone who receives a share link can read its contents. Shared edits live in the current browser tab, so export JSON to keep them.

This model makes the capacity journey explicit:

```text
Raw TB → Protected TB → Data-reduced TBe → Utilized TBe
```

`Utilized TBe` is the effective capacity remaining after data protection, data reduction, and the configured utilization target. Fixed TCO uses this denominator. Planner rankings instead use the total TBe-months of shared demand, so overbuying does not improve rank. See [planner methodology](docs/MODEL.md#planner-v2).

## What the model covers

| Area                 | What you can model                                                                                                                                    |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Drive config         | NVMe SSD and HDD profiles, $/TB, power, performance and AFR               |
| Server config        | Up to 108 bays per server, capacity and cache tiers, sockets, cores, DRAM, rack units, base power, NIC count, ports, link speed, and chassis cost       |
| Cluster config       | Server count, rack density, host network overhead, 32/64-port 400G/800G switches, breakouts, Optics/AOC/DAC presets, switch power, and fabric cost    |
| Software & license   | Upfront raw-TB and per-server licenses plus recurring per-core and per-raw-TB subscriptions                                                           |
| Workload & reduction | Deployment term, mirror, RAID 5, RAID 6, flexible erasure coding, drive/node failure domains, up to 240h rebuild, fleet durability, and reduction     |
| OpEx & NPV config    | PUE-adjusted electricity, peak-power colocation, Internet per rack, administration, hardware support, replacement labor, WACC discount rate, salvage  |
| TCO summary          | Full-term & NPV TCO, per-TBe-month economics, annual cash-flow timeline, side-by-side scenario comparison, shareable links, and CSV / JSON export     |

## Rev 1 baseline

Reset in Calculator restores the five-year reference scenario below. Planner starts at 10,000 TBe of usable demand with 10% annual growth. Choose **Use 10 PB example** under Advanced inputs to apply the [sample workload](docs/MODEL.md#planner-v2) to existing designs. Reset in Planner also restores the reference designs for the active family.

| Assumption      | Default                                                                                   |
| --------------- | ----------------------------------------------------------------------------------------- |
| Drive           | 15.36 TB NVMe, $350/raw TB, 3 W idle, 15 W active, 0.44% AFR                              |
| Storage server  | 24 drives, 1 × 64-core socket, 512 GB DRAM, 2 RU, 650 W base power, $35,000 chassis       |
| Host network    | 2 NICs, 2 ports per NIC, 200 Gb/s per port                                                |
| Cluster         | 12 servers, 42 RU racks, 90 W network overhead per server                                 |
| Fabric          | 2 × 64-port 800G switches, $781.25/port ($50,000/switch), 2,500 W and 2 RU per switch     |
| Optics          | $400 per host optic and $800 per switch-side optic, with 800G breakout accounting         |
| Protection      | RAID 6, 8 data + 2 parity, 24-hour rebuild                                                |
| Capacity        | 90% utilization and 1.5× data reduction                                                   |
| Activity        | 20% active drive duty cycle                                                               |
| Software        | $3 per raw TB per month recurring subscription                                            |
| Electricity     | $0.24/kWh at 1.3 PUE                                                                      |
| Colocation      | $135 per provisioned peak kW per month                                                    |
| Internet        | 100 Gb/s per rack at $100/Gb/s/month                                                      |
| Operations      | $12,000/year administration, 3% annual hardware support, $100 replacement labor per drive |
| Deployment term | 5 years                                                                                   |

Defaults are starting points, not market quotes. Every scenario should be adjusted to match the intended deployment, commercial terms, and facility.

## Calculation flow

```mermaid
flowchart LR
  D["Drive profiles"] --> S["Server design"]
  S --> C["Cluster and fabric"]
  C --> W["Protection and workload"]
  W --> E["Effective capacity"]
  C --> P["Power and rack footprint"]
  E --> T["Normalized TCO"]
  P --> O["Operating expense"]
  L["Software and licensing"] --> T
  O --> T
  C --> H["Hardware CapEx"]
  H --> T
```

At a high level:

```text
Protection factor = (data shards + parity shards) / data shards

Utilized TBe = (raw TB / protection factor)
               × data-reduction ratio
               × utilization

Total TCO = hardware CapEx + software + operating expense

TCO per TBe per month = total TCO / utilized TBe / deployment months
```

Software charged by capacity is intentionally calculated on installed **raw TB**, while normalized outcomes use **utilized TBe**. Colocation is calculated from peak provisioned IT power. Electricity uses average IT load, PUE, time, and the electricity rate. Internet bandwidth is charged once per calculated rack.

The complete formulas, cost-category mapping, network breakout rules, and durability assumptions are documented in [Model overview](./docs/MODEL.md).

## Durability estimate

Mirror, RAID, and erasure-code configurations show an annual durability estimate for one protection set. The implementation uses a binomial rebuild-window model: data loss occurs when failures during a rebuild window exceed the available redundancy.

This is a comparative planning signal, not a durability guarantee. The current model assumes independent failures and does not yet account for correlated failures, failure domains, latent sector errors, rebuild contention, or vendor-specific behavior.

## Getting started

### Prerequisites

- [Bun](https://bun.sh/) 1.5.0
- Node.js 22.19 or newer

### Run locally

```bash
git clone https://github.com/jmhands/snia-tco-rev3.git
cd snia-tco-rev3
bun install
bun run dev
```

Open the local URL printed by Vite. It is normally [http://localhost:5173](http://localhost:5173); Vite will choose another free port if that one is occupied.

### Production check

```bash
bun run verify
```

The build runs TypeScript 7.1. The web and UI workspaces use [Microsoft’s compatibility package](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/#running-side-by-side-with-typescript-6.0) to supply the TypeScript 6 API required by typescript-eslint. The production bundle is written to `apps/web/dist`.

### Deploy to Cloudflare Pages

Cloudflare Pages uses manual Wrangler uploads. GitHub Actions verifies pushes and pull requests on both branches. The Pages project has no Git provider attached. Authenticate with `bun run wrangler login` if needed. Run commands from the repository root.

1. Push `develop` and verify the branch and CI run. Build a clean checkout of that revision and upload the **preview**.

   ```sh
   git switch develop
   git pull --ff-only
   git status --short --branch
   bun install --frozen-lockfile
   bun run verify
   bun run wrangler pages deploy apps/web/dist --project-name snia-tco-rev3 --branch develop
   ```

2. Test [staging](https://develop.snia-tco-rev3.pages.dev/) and record the unique deployment URL and commit. Check the [release cases](docs/MODEL.md#staging-checklist) before merging a PR from `develop` into `main`.
3. After approval and a green merge build, deploy **production** manually from the merged `main` checkout.

   ```sh
   git switch main
   git pull --ff-only
   git status --short --branch
   bun install --frozen-lockfile
   bun run verify
   bun run wrangler pages deploy apps/web/dist --project-name snia-tco-rev3 --branch main
   ```

4. Check [sniatco.org](https://sniatco.org/) and [the production Pages domain](https://snia-tco-rev3.pages.dev/). Verify the commit and environment with `bun run wrangler pages deployment list --project-name snia-tco-rev3`. For rollback, select the previous known-good production deployment in Cloudflare Pages and verify both domains again.

## Useful commands

| Command             | Purpose                                     |
| ------------------- | ------------------------------------------- |
| `bun run dev`       | Start the application in development mode   |
| `bun run test`      | Run the unit test suite (`bun test`)        |
| `bun run typecheck` | Validate TypeScript across the workspace    |
| `bun run lint`      | Run ESLint across the workspace             |
| `bun run build`     | Create the production bundle                |
| `bun run format`    | Format workspace source files with Prettier |

## Repository structure

```text
.
├── apps/
│   └── web/                 # Vite + React application
│       ├── public/          # SNIA light and dark brand assets
│       └── src/
│           ├── components/  # Configuration pages and navigation
│           └── lib/         # TCO and durability calculations
├── docs/
│   └── MODEL.md             # Detailed methodology and assumptions
├── packages/
│   └── ui/                  # Shared shadcn components and design tokens
├── LICENSE                  # MIT license for the source code
├── package.json             # Workspace scripts and tool versions
└── turbo.json               # Monorepo task orchestration
```

The calculation engine lives in `apps/web/src/lib/tco-model.ts`; the durability implementation lives in `apps/web/src/lib/durability.ts`. Shared shadcn components are exported from `packages/ui`.

## Working with scenarios

- Changes are saved automatically in local browser storage.
- **Reset model** restores the Rev 1 baseline shown above.
- The drive library supports multiple profiles, which can be mixed within the server design.
- The summary page exports the current cost ledger as CSV.
- Light and dark themes use their corresponding SNIA brand assets.

Browser storage is local to the current browser and device. It is not a shared database, and clearing site data removes the saved scenario.

## Cost interpretation

The summary groups full-term cost into six decision-friendly sections:

1. Hardware — drives, server chassis, switches, and optics
2. Energy — PUE-adjusted electricity consumption
3. Colocation — provisioned peak kW over the deployment term
4. Internet bandwidth — configured bandwidth multiplied by rack count
5. Software — upfront and recurring license charges
6. Support & operations — hardware support, drive replacement, and administration

Hardware is shown as acquisition CapEx and can be compared as a term-depreciated per-TBe-month contribution. Software and operating costs are accumulated across the configured deployment term.

## Validation

The Rev 1 candidate is checked with TypeScript, ESLint, a production Vite build, and a whitespace/error scan of the Git diff. The primary flows have also been exercised in both light and dark themes, including:

- Capacity conversion from raw TB through utilized TBe
- RAID, erasure-code, and mirror protection modes
- 800G switch breakout and optics accounting
- Peak-power colocation and PUE-adjusted energy
- Per-rack Internet bandwidth charges
- Raw-capacity software subscriptions
- Annual hardware support
- TCO category visualization and CSV export

## Scope and limitations

Storage TCO Lab is an estimation and scenario-comparison tool. It does not replace a bill of materials, vendor quote, facility power study, tax analysis, accounting policy, or availability engineering review. Unless explicitly entered, the model does not include financing, taxes, residual value, capacity growth schedules, migration cost, staffing tiers, correlated failure domains, or downtime cost.

## Attribution

This project builds on concepts from the SNIA Storage TCO 2.0 model and uses SNIA branding assets supplied for the project. SNIA brand assets should be used in accordance with the applicable SNIA brand guidance.

The interface is built from shadcn/ui components while retaining the project’s SNIA color system and light/dark theme treatment.

## License

The source code is available under the [MIT License](./LICENSE). SNIA names, marks, and logo assets are excluded from that grant and remain subject to the applicable SNIA brand guidance.
