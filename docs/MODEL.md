# Storage TCO model overview

This document describes the calculation model behind Storage TCO Lab. Its purpose is to make every major output traceable to a user-controlled assumption.

## Fixed configuration scope

The model estimates the acquisition and full-term operating cost of a scale-out storage cluster. It connects seven groups of assumptions:

1. Drive profiles
2. Server design
3. Cluster and network fabric
4. Software and licensing
5. Workload, protection, and data reduction
6. Operating expense
7. TCO summary and normalized unit economics

The primary physical capacity unit is decimal terabytes (`TB`). Effective capacity is displayed as `TBe` after protection, data reduction, and utilization are applied.

## Dependency map

```mermaid
flowchart TD
  DR["Drive capacity, $/TB, power, AFR"] --> SV["Server drive allocation"]
  SV --> RC["Raw capacity and media CapEx"]
  SV --> PW["Average and peak drive power"]
  SV --> RP["Rack footprint"]
  NT["NICs, ports, and link speed"] --> FB["Switch ports, breakouts, and optics"]
  CL["Server and switch count"] --> RC
  CL --> FB
  CL --> PW
  CL --> RP
  WP["Protection layout"] --> EC["Protected capacity"]
  RC --> EC
  RD["Reduction and utilization"] --> UE["Utilized TBe"]
  EC --> UE
  PW --> EN["Electricity and colocation"]
  RP --> BW["Per-rack Internet cost"]
  RC --> SW["Raw-capacity software"]
  FB --> HC["Hardware CapEx"]
  RC --> HC
  HC --> TC["Full-term TCO"]
  EN --> TC
  BW --> TC
  SW --> TC
  UE --> UN["TCO per TBe per month"]
  TC --> UN
```

## Notation

| Symbol | Meaning                                          |
| ------ | ------------------------------------------------ |
| `S`    | Server count                                     |
| `Dᵢ`   | Count of drive profile `i` per server            |
| `Cᵢ`   | Raw capacity of drive profile `i` in TB          |
| `Kᵢ`   | Acquisition cost of drive profile `i` per raw TB |
| `d`    | Data shards or copies that hold unique data      |
| `p`    | Parity shards or redundant copies                |
| `U`    | Capacity-utilization fraction                    |
| `R`    | Data-reduction ratio                             |
| `Y`    | Deployment term in years                         |
| `M`    | Deployment term in months, `12 × Y`              |
| `PUE`  | Power usage effectiveness                        |

## Capacity model

### Raw capacity

Capacity-tier raw TB excludes cache. Media cost, power and default raw license charges include cache. For capacity drives,

```text
Raw TB = S × Σ(Dᵢ × Cᵢ)
```

The model treats drive price per TB as a raw acquisition cost:

```text
Drive CapEx = S × Σ(Dᵢ × Cᵢ × Kᵢ)
```

### Protection overhead

For a layout containing `d` data shards and `p` parity shards:

```text
Protection factor = (d + p) / d
Protected TB = raw TB / protection factor
```

The available modes are:

| Mode         | Layout rule                  | Protection factor |
| ------------ | ---------------------------- | ----------------- |
| Mirror       | Fixed 1 data + 1 copy        | 2.0×              |
| RAID 5       | Configurable data + 1 parity | `(d + 1) / d`     |
| RAID 6       | Configurable data + 2 parity | `(d + 2) / d`     |
| Erasure code | Configurable data + parity   | `(d + p) / d`     |

### Data reduction and utilization

Data reduction is applied after protection. Utilization is the fraction of post-reduction effective capacity that the deployment is intended to fill:

```text
Data-reduced TBe = protected TB × R
Utilized TBe = data-reduced TBe × U
```

Therefore:

```text
Utilized TBe = raw TB / protection factor × R × U
```

The application uses utilized TBe as the effective-capacity denominator for unit economics. A higher data-reduction ratio raises effective capacity; a lower utilization target reserves more headroom and lowers utilized capacity.

## Server and network model

### Host connectivity

```text
Host ports per server = NIC count × ports per NIC
Total host ports = host ports per server × S
Host bandwidth per server = host ports per server × NIC speed
```

NIC speed can be 100G, 200G, 400G, or 800G.

### 800G switch breakout

The reference fabric uses 64-port 800G switches. A switch port can serve multiple lower-speed host ports:

```text
Breakout factor = floor(800 / NIC speed in Gb/s)
```

Examples are 8:1 for 100G, 4:1 for 200G, 2:1 for 400G, and 1:1 for 800G. Used switch ports are rounded separately across the configured switches, so host connections are not incorrectly combined across physical switch boundaries.

```text
Minimum switch count = ceil(total host ports / (64 × breakout factor))
```

The interface surfaces capacity and utilization for the configured fabric.

### Optics and switching CapEx

One host optic is counted for each physical host port. One switch-side optic is counted for each used 800G switch port after breakout.

```text
Switch hardware = switch count × 64 × average cost per switch port
Host optics = total host ports × host optic unit cost
Switch optics = used switch ports × switch optic unit cost
Network CapEx = switch hardware + host optics + switch optics
```

The Rev 1 reference uses $50,000 for a 64-port 800G switch, represented as $781.25 per port.

## Rack footprint

```text
Total RU = S × server RU + switch count × switch RU
Rack count = max(1, ceil(total RU / rack capacity RU), ceil(peak IT kW / enabled kW limit))
```

Internet bandwidth is configured per rack, so adding enough equipment to cross a rack boundary increases network OpEx by one full rack allocation.

## Power model

### Drive power

For each drive profile, average power blends active and idle power using the workload duty cycle:

```text
Average drive watts = active watts × duty cycle
                    + idle watts × (1 − duty cycle)
```

Average drive power per server sums that result across all installed drives. Peak drive power assumes every drive is active.

### Cluster IT power

```text
Average IT watts = S × (server base watts
                        + average drive watts per server
                        + network overhead watts per server)
                   + switch count × switch watts

Peak IT watts = S × (server base watts
                     + peak drive watts per server
                     + network overhead watts per server)
                + switch count × switch watts
```

Peak IT power is the provisioned maximum used for colocation pricing. Average IT power is the metered workload basis used for energy:

```text
Provisioned kW = peak IT watts / 1,000
Annual facility kWh = average IT kW × 8,760 × PUE
```

## Hardware CapEx

```text
Server CapEx = S × server chassis cost
Hardware CapEx = drive CapEx + server CapEx + network CapEx
```

The server chassis cost is separate from raw media cost, preventing double counting and making mixed-drive configurations possible.

## Software model

Capacity-based software is always charged on installed raw TB, not effective TBe:

```text
Upfront software = raw TB × upfront $/raw TB
                 + S × upfront $/server

Recurring software = (physical cores × monthly $/core
                      + raw TB × monthly $/raw TB)
                     × M

Software total = upfront software + recurring software
```

Physical cores are server count × sockets × cores per socket. The reference scenario uses a recurring $3 per raw TB per month and zeroes for the other license dimensions.

## Operating-expense model

### Electricity

```text
Electricity = annual facility kWh × $/kWh × Y
```

Because annual facility kWh already includes PUE, the electricity cost includes the modeled facility overhead.

### Colocation

```text
Monthly colocation = provisioned peak kW × $/kW/month
Term colocation = monthly colocation × M
```

Colocation is based on provisioned maximum power, not average draw and not rack count.

### Internet bandwidth

```text
Term Internet cost = Gb/s per rack × rack count × $/Gb/s/month × M
```

The bandwidth input is deliberately per rack rather than per server.

### Drive replacement

Expected replacements use each drive profile’s annual failure rate:

```text
Replacement cost = Σ(total drivesᵢ × AFRᵢ × Y
                     × (drive unit costᵢ + replacement labor))
```

This is an expected-value calculation. It does not schedule replacements or model spare inventory.

### Support and administration

```text
Hardware support = hardware CapEx × annual support percentage × Y
Administration = annual administration cost × Y
```

```text
Operating expense = electricity
                  + colocation
                  + Internet bandwidth
                  + drive replacement
                  + hardware support
                  + administration
```

## Total cost of ownership

```text
TCO = hardware CapEx + software total + operating expense
```

The primary normalized result is:

```text
TCO per TBe per month = TCO / utilized TBe / M
```

The summary also reports the corresponding hardware, software, and operating contributions per TBe per month, along with total TCO per raw TB and per utilized TBe.

### Full-term cost categories

| Summary category     | Included costs                                                   |
| -------------------- | ---------------------------------------------------------------- |
| Hardware             | Drives, server chassis, switches, host optics, and switch optics |
| Energy               | PUE-adjusted electricity                                         |
| Colocation           | Peak-power colocation commitment                                 |
| Internet bandwidth   | Per-rack Internet service                                        |
| Software             | Upfront and recurring licenses                                   |
| Support & operations | Drive replacement, annual hardware support, and administration   |

The annual ledger records hardware and upfront software in the acquisition period. Recurring software and operating expense are spread evenly across the configured term for visualization.

## Durability model

The durability estimate evaluates one protection set using a binomial rebuild-window model.

For annual shard failure rate `AFR` and rebuild window in days:

```text
Rebuild periods per year = 365 / rebuild-window days
Failure probability per shard per period = 1 − exp(−AFR / periods per year)
```

If a layout has `n = d + p` total shards, loss begins at `p + 1` failures. The loss probability for one rebuild period is the binomial tail:

```text
Period loss probability = Σ C(n, k) × qᵏ × (1 − q)ⁿ⁻ᵏ
                          for k = p + 1 through n
```

That probability is converted to an annual loss probability over all rebuild periods:

```text
Annual loss probability = 1 − (1 − period loss probability)^(periods per year)
Annual durability = 1 − annual loss probability
```

The interface presents annual durability, durability nines, approximate annual odds, and the number of failures needed to lose the protection set, alongside **fleet-wide cluster durability** scaled across all deployed protection sets (`totalDrives / totalShards`) and **failure-domain topology validation** (`Drive-level` vs. `Node-level` placement).

### Durability assumptions

- Shard failures are statistically independent.
- AFR is constant and is distributed across rebuild windows.
- Rebuild time is deterministic (1 to 240 hours to cover both NVMe SSD and high-capacity Nearline HDD rebuilds).
- Every shard in the protection set has the weighted average AFR of the installed server drive mix.
- Both single protection-set durability and fleet-wide cluster loss probability are reported.
- Node-level failure domain placement verifies that the configured server count is at least `d + p` shards.

The estimate is useful for comparing protection layouts under the same assumptions. It is not a durability guarantee.

## Discounted cash flow (NPV) and residual value

Optional financial parameters in OpEx Config allow discounting recurring annual cash flows by an annual discount rate `r` (WACC) and applying a hardware residual/salvage value percentage at the end of year `Y`:

```text
Residual value credit = hardware CapEx × residual value %
Year t net cash flow = annual recurring software + annual OpEx − (residual value credit if t = Y)
Discounted year t PV = year t net cash flow / (1 + r)^t
NPV TCO = hardware CapEx + upfront software + Σ (Discounted year t PV for t = 1..Y)
```

When the discount rate and residual value are set to their `0%` defaults, `NPV TCO` equals nominal `TCO`.

## Rev 1 defaults

The defaults are defined in `apps/web/src/lib/tco-presets.ts`. Highlights include:

- Five-year deployment term
- 12 storage servers
- 24 × 15.36 TB NVMe drives per server
- $350 per raw TB media cost
- RAID 6 with an 8+2 layout
- 90% utilization and 1.5× data reduction
- 2 dual-port 200G NICs per server
- 2 × 64-port 800G switches at $50,000 each
- 2,500 W and 2 RU per switch
- $3 per raw TB per month software subscription
- $135 per provisioned peak kW per month colocation
- 100 Gb/s Internet per rack at $100/Gb/s/month
- 3% annual hardware support

Use **Reset model** in the fixed design editor to return to this baseline.

## Persistence, scenarios, and export

The application stores the active model and user-saved scenarios as validated JSON in browser local storage. Fixed configurations can still load legacy HDD and hybrid scenarios. The header supports:

- **Shareable URL (`?s=...`)** — encodes the complete scenario state into a URL query parameter
- **Export / Import scenario JSON** — saves or loads the complete input assumption set as `.json`
- **Export summary CSV** — exports the cost ledger, media breakdown, and annual cash-flow schedule

## Planner v2

The SSD planner starts with five NVMe designs. The HDD planner starts with five [OCP layouts](HDD-ARCHITECTURES.md) and supports custom expandable shelves. Rankings, settings, links, reports and exports are scoped to one family. **Compare SSD and HDD** is a temporary view that reruns both families with the selected plan's requirements and first design's facility rates. V1 imports keep SSD snapshots in the SSD planner and preserve a downloadable version of the legacy plan. Integrated HDD nodes cannot be automatically mapped to external shelves.

**Calculator** opens the fixed configuration summary. The **Planner** tab opens **Compare** with the three Simple inputs. **Plan inputs** opens Advanced by default. Simple and Advanced are views of the same plan. Simple edits only year-one capacity, sequential read GB/s and random IOPS. With a custom demand schedule, changing year one preserves all later years. Hidden lifecycle assumptions, performance constraints and pricing continue to apply.

The 10 PB example starts at 10,000 TBe of utilized effective demand and grows 10% per year for five years, reaching 14,641 TBe in year five. SSD uses 100 GB/s peak reads and 1,000,000 random IOPS. HDD uses 20 GB/s and 25,000 random IOPS. Both use a 4 KiB random workload with 20% writes, a 10% rebuild reserve and 1× data reduction. These editable examples assume no savings from compression or deduplication. Performance targets stay constant as demand grows. Daily writes and latency limits start disabled pending workload measurements and device ratings.

**Use 10 PB example** replaces the starting capacity, custom curve, growth, term, read and random I/O targets, block size, write mix, rebuild reserve and reduction. It clears source notes for replaced inputs. Existing hardware, financial inputs and other constraints stay in place.

Each planner recalculates installed node counts. It uses each design's server, media, switch floor, workload and operating rates. The shared term, discount and resale settings override corresponding editor values. A nonzero shared utilization or data reduction overrides each design. Shared facility pricing uses the first design's power, PUE, colocation and Internet rates. Compare the actual differences before treating results as a media comparison. The media-only option copies the first design and fills its capacity bays with the source's first allocated capacity profile. Check chassis, interface and power compatibility independently.

### Sizing

- Demand grows once at the start of each year or follows the custom TBe schedule. All-upfront uses peak demand for every purchase decision. The recurring calculation uses the fleet in service each year. Purchases are rounded up to the requested batch. Existing nodes remain online during dips. Lead time shifts the order month relative to launch month zero.
- Take the largest node count required for capacity, shard placement, sequential reads, random IOPS, sustained daily writes or SSD endurance. Fixed node-level placement requires at least one server per shard. The one-shard constraint excludes dynamic EC designs. Drive-level placement requires enough capacity drives for a full set. This is a placement screen, not a simulation of individual stripes. Parity is a minimum shard count. The separate editor durability estimate retains its independent-failure assumptions.
- Read GB/s uses the lower of the capacity-tier read sum and negotiated host links. A measured per-node read rate replaces the media estimate, still capped by host links. Writes use capacity-tier media speed divided by the protection factor. Rebuild reserve derates both. Cache bursts are excluded from back-end ceilings. These limits omit controller and protocol overhead, contention, write amplification beyond protection and tail behavior. Validate with benchmarks.
- Mixed IOPS uses the lowest ceiling implied by media IOPS adjusted for write fraction and protection, read and write rates divided by their respective traffic fractions and block size, and host bandwidth. Sequential and random targets are separate tests. A p99 constraint requires measured latency for the candidate. Daily writes test sustained media bandwidth and, for SSD capacity tiers, rated drive writes per day times raw TB divided by the protection factor. A dedicated write buffer enables a second endurance check.
- Increase switches for host ports, then try balanced and packed switch layouts and fit whole hosts to RU and power limits. These layouts are conservative heuristics. No claim of optimal packing, site redundancy or uplink oversubscription is made. Missing required measurements, over-budget power or racks, impossible placement, or needing more than 512 nodes excludes a design from ranking.

### SSD system presets

Both presets start at 10,000 TBe of demand with 90% fill and 1× reduction. Calculator uses fixed node counts. Planner solves for the smallest eligible fleet for each year. Use the preset selector in Plan inputs to include the device ratings and write policy. A plain Calculator import carries the hardware and capacity protection only.

| Per node | VAST-like EBox · QLC + SLC | Performance TLC · AI cache |
| --- | --- | --- |
| Capacity | 9 × 61.44 TB QLC, 552.96 TB raw | 16 × 12.8 TB TLC, 204.8 TB raw |
| Persistent write buffer | 3 × 1.6 TB SLC, outside usable capacity | None. The AI working set occupies the TLC pool |
| Chassis and host links | 1U, 64 cores, 384 GB, 2 × 400G | 2U, 96 cores, 1,024 GB, 4 × 400G |
| Estimated chassis and media prices | $25,000 plus $160/TB QLC and $1,000/TB SLC | $45,000 plus $400/TB TLC |
| Capacity protection | Dynamic EC | Fixed 8+2 across nodes |
| Year-one nodes at example demand | 23 | 68 |

The [VAST Gen 2 1U12 configuration](https://docs.vastdata.com/reference/docs/gigabyte-gen2-ebox-1u12drive) supports this drive layout. The [Solidigm P5336 brief](https://www.solidigm.com/content/dam/solidigm/en/site/products/technology/p5336-product-brief/documents/Solidigm-D5P5336-ProductBrief.pdf) gives 0.58 DWPD for aligned 16 KiB writes at 61.44 TB. Verify alignment and actual QLC writes before using that endurance budget. The [P5810](https://www.solidigm.com/products/data-center/d7/p5810.html) example assumes 50 DWPD. The AI node uses [Micron 9550 MAX](https://in.micron.com/content/dam/micron/global/public/products/data-sheet/ssd/9550-nvme-ssd-tech-prod-spec.pdf) figures for 12.8 TB, including 70,080 TBW over five years, equivalent to 3 DWPD. Capacity-drive IOPS use 4 KiB 70/30 mixed figures as estimates. The buffer uses random write IOPS. These ceilings, duty cycles, prices, software fees and power inputs are starting assumptions. No cache hit rate or AI training speedup is credited.

#### Dynamic EC

This model combines the [VAST stripe width limit](https://www.vastdata.com/blog/bringing-rack-level-resilience-to-vast-part-one) and [failure-domain placement and write-buffer layouts](https://www.vastdata.com/blog/bringing-rack-level-resilience-vast-part-two). It assumes one independent domain per node, at least eight nodes, two distinct capacity drives per participating node and one domain omitted per stripe for recovery. The omitted domain rotates across stripes. Its drives still contribute capacity.

- For N nodes the stripe width is min(150, 2 × (N − 1)). Four shards hold parity. The usable fraction before data reduction and fill is (width − 4) / width.
- At 23 nodes the stripe is 40+4. At 32 nodes it is 58+4. At 76 or more it is 146+4. Planner checks capacity and write constraints at each proposed width and uses the actual fleet after batch rounding and earlier purchases.
- SLC data uses the widest modeled double-parity stripe that fits one shard per node. The choices are 6+2 at 8–9 nodes, 8+2 at 10–11 and 10+2 at 12 or more. This approximates full stripes. The buffer receives 1.2 times the host data at 10+2. Forwarding starts at 100%.
- Annual sizing assumes full rebalancing. Grouped rack domains, stripe padding, metadata triplication traffic, distributed spare capacity and transitional rebuild states require site-specific adjustments. The durability estimate considers independent drive failures only. Confirm actual capacity and stripe policy with the vendor.

### Solid-state write endurance

In Advanced, open a single-tier SSD design with three or more drives per node. **Compare with SLC buffer** creates a copy, replacing two capacity bays per node with two illustrative 1.6 TB SLC SSDs. Their hardware inputs are editable estimates. The copy clears measured latency, throughput and source notes. You can also opt in with one dedicated cache allocation in an imported SSD design. Confirm that all its devices are available to absorb writes. Cache capacity stays outside usable capacity and enters hardware, energy, replacement and applicable raw license costs.

The [VAST architecture white paper](https://www.vastdata.com/whitepaper) describes using persistent storage class memory to absorb intermediate updates and assemble stripes. This is a generic two-tier estimate. It assumes no vendor-specific longevity multiplier. Use ratings for your write pattern, applicable service term and hardware, and validate the write ratio with telemetry.

Set host TB/day under Workload and placement. A positive workload requires rated drive writes per day (DWPD) for both active SSD tiers. Zero skips the daily endurance check. For a daily host load H, write copies C, forwarded fraction F and protection factor P, the planner uses these quantities.

- With copies, buffer TB/day = H × C. Copies must fit on distinct buffer devices in each node. With buffer EC, multiply H by the buffer stripe width divided by its data shards instead.
- Capacity TB/day = H × F × P. Forwarded writes default to 100%. Use the ratio before protection, including any measured coalescing or extra rewrites. No additional data reduction or internal NAND multiplier applies.
- Required DWPD for each tier = tier TB/day divided by that tier's installed raw TB. Size to the largest constraint including host bandwidth, each tier's sustained write bandwidth and each tier's endurance. The mixed random IOPS screen also checks the buffer's replicated traffic and retains the capacity-tier ceiling without assuming cache hits.

Example with 400 host TB/day, two copies, 50% forwarding and 6+2 protection gives 800 TB/day to the buffer and 266.67 TB/day to capacity. Those numbers describe drive-interface traffic. The model assumes even wear distribution and steady daily writes. Validate burst duration, occupied buffer space, recovery, parity updates, write amplification and the warranty period separately. The fixed editor stores hardware only. Configure write policy on the planner snapshot and use plan JSON or a plan link to preserve it.

### Annual ledger

Each addition pays the incremental server, fabric and media bill at the current price trend. Each delivery batch refreshes after its own service life. Refresh buys an equivalent batch and retires the prior equipment. The plan assumes transferable perpetual licenses, a common annual hardware price trend, and one shipment per purchase year. Support is based on installed acquisition value. Cold spares are an additional percentage of media cost. Configure support coverage to avoid double-counting paid replacements.

Acquisition includes equipment, cold spares, hardware tax, freight, installation and initial migration. Initial migration includes labor and a charge on starting demand. Parallel operation is spread over the requested months. Optional costs include license minimums and annual renewals, energy escalation, administration and on-call staffing growth, refresh overlap, sanitization and disposal. Internet can be contracted per rack or once per site. Electricity can be bundled. Expected outage exposure is incidents per year times hours per incident times business impact per hour. It stays separate until explicitly enabled.

Gross cost sums all cost lines before resale. Net cost subtracts credits on retired hardware at refresh and on the remaining equipment at term end. The same residual percentage applies to each purchase batch's acquisition price. Purchases, initial licenses, installation, migration and refresh transactions occur at the start of the year. Recurring charges and final retirement occur at year-end. Discount each net cash flow at its own time. The model does not estimate borrowing costs, tax depreciation or depreciation tax shields.

```text
Demand unit cost = gross cost / sum(yearly demand TBe × 12)
Sized unit cost = gross cost / sum(yearly sized TBe × 12)
```

Annual gross, net, NPV and categories use unrounded dollars. The CSV includes annual line items and model inputs. UI amounts are rounded for display. A blank source means the assumption still needs review. Record evidence for known zero costs. Share links include all design snapshots, overrides and source notes. They are encoded, not confidential. Plan JSON is the durable interchange format. The fixed editor also accepts its existing JSON and scenario links.

### Sensitivity and limits

The explorer resizes a pair of designs at 101 points and bisects intervals with a detected change in the cheaper feasible design. A jump may occur at an equipment boundary. Multiple crossings between adjacent samples may be missed. Narrow the range for finer inspection. Media price changes the first candidate's capacity profiles. The license sweep changes its monthly raw TB charge. Power and Internet rates apply to both designs. Growth replaces a custom curve only during the sweep.

The stress table reruns all 16 high/low combinations of media price, recurring raw TB licenses, electricity price and reduction ratio with one common relative range and a reduction floor of 1×. Each shock is shared across designs. Ties count for each least-cost design. Frequencies are descriptive, with no inferred probabilities.

### Staging checklist

1. On a fresh plan verify the Rev 1 TLC total of $4,260,960.81. QLC should show four nodes, 25% extra capacity and $11.56 per demanded TBe-month versus $9.25 per sized TBe-month.
2. Set 20% growth. QLC purchases should reach 4, 4, 5, 6 and 7 nodes. Compare staged ($4,535,898) with upfront ($5,137,556). Limit the site to one rack and check the exclusion years.
3. Reset the HDD plan. Verify that DX-88 Cool leads at zero read demand and Grand Canyon T5 leads at 80 GB/s. Check the explicit cross-family view, then confirm that the SSD plan retained its own settings.
4. Test an imported fixed scenario, media-only copy, an unknown latency measurement, and a refresh with resale. Check report, CSV and JSON. Open a shared copy, edit and reload it, and check that the original local plan remains available.
5. Check both themes, small screens, keyboard navigation and report printing. Compare the staging commit to the tested build.

### Implementation

The fixed engine lives in `apps/web/src/lib/tco-calculate.ts`. Planner inputs and versioned snapshots are in `planning.ts`, annual calculations in `lifecycle.ts`, HDD sizing in `jbod.ts`, and analysis and reports in `decision.ts`. Regression tests run with `bun test`.
