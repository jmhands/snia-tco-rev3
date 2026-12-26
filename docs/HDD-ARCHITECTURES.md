# HDD system design and S3 economics

## Choose a workload before comparing costs

Start with delivered capacity, growth, read GB/s, random IOPS and write volume. Specify the latency and recovery objectives, acceptable failure domains and restore window. A warm object store needs prompt access across many objects. An archive may be able to queue reads and tolerate disk wake-up or an asynchronous restore. Match those requirements before ranking cost per demanded TB-month.

**Staging experiment.** Select HDD · JBOD and set demand to 4,777.5744 TBe with zero growth, rebuild reserve, peak reads and random IOPS. At that demand, DX-88 Cool needs four hosts and 352 disks. At 80 GB/s it needs eight hosts and 704 disks. Grand Canyon T5 can meet both example loads with ten hosts and 360 disks. The ranking changes because the assumed controller bandwidth limits Cool. Replace the example bandwidth and component costs with measured rates and quotes before drawing purchasing conclusions.

## Published topologies

| System | Purchase unit | Hosts | Disks per host | Total HDDs | Storage and host footprint |
| --- | --- | ---: | ---: | ---: | --- |
| Meta Grand Canyon Type 5 | 1 integrated dual-host chassis | 2 | 36 | 72 | 4 OU |
| Meta Grand Canyon Type 7 | 1 integrated head with 2 external JBODs | 1 | 216 | 216 | 12 OU |
| Microsoft DX-88 Cool | 1 shelf plus 1 external host | 1 | 88 | 88 | 5 U with 1U hosts |
| Microsoft DX-88 Standard | 1 shelf plus 2 external hosts | 2 | 44 | 88 | 6 U with 1U hosts |
| Microsoft DX-88 Hot | 1 shelf plus 4 external hosts | 4 | 22 | 88 | 8 U with 1U hosts |

[Meta's OCP Grand Canyon specification, sections 5 and 7](https://www.opencompute.org/documents/grand-canyon-storage-system-specification-v1-0-pdf/#page=33) describes a 4 OU Open Rack v2 chassis. In Type 5 the two host domains own distinct disks. Both share chassis infrastructure. Include internal controllers, boot media and each host's two 2 TB E1.S devices in the host quote and power budget. The capacity model counts HDDs only. Type 7 uses an expansion IOC in place of the front SSDs. The host owns 72 local disks and 144 additional disks through the two external shelves. The reference rack diagrams show eight Type 5 chassis or three Type 7 systems. The example allows 35 or 38 OU respectively after power shelves, before network gear. OU and conventional rack units are distinct.

[Microsoft's Project Olympus DX-88 specification, sections 1.1–1.2](https://www.opencompute.org/documents/project-olympus-dx-88-expansion-chassis/#page=9) divides the 4U enclosure into four disjoint 22-drive groups. Each has a SAS expander and a four-lane connection. Cool connects all four to one host, Standard gives two to each host and Hot gives one to each host. The spec describes Cool as an enabled design option. These configurations provide separate ownership rather than redundant access to the same disks. 1U head nodes are the example here. Adjust the host size for 2U variants.

The published names describe hardware layouts. Treat Type 5 and Standard as candidates for warmer workloads and Type 7 and Cool as candidates for capacity-oriented workloads. No specific deployment, production disk SKU, operating tier or service guarantee is implied.

## Model boundaries and inputs

- Each fixed order rounds up to complete systems. Custom layouts use dedicated hosts with one or more external shelves. The planner buys another host when port count, fan-out, bandwidth, rack space or peak power requires it. Rack placement keeps connected groups intact and packs switches separately. It can repack equipment between years. It does not price relocation or require a switch in every rack.
- A chassis is counted once. Empty chassis quotes exclude disks, hosts and separately priced adapters. Include enclosure fans, power conversion and expanders in shelf overhead. Adapter and link rates are usable payload assumptions. Type 7 adds the local media ceiling to the lower of external disk, link and IOC bandwidth, then applies host network and measured read ceilings. This assumes balanced access. Measure tail latency, controller saturation and degraded rebuild behavior on real hardware.
- Capacity uses installed HDDs less hot spares, divided by protection overhead, multiplied by reduction and target fill. Raw TB licenses include installed spares. Shelf additions, refreshes, installation, disposal and disk sanitization can occur independently of new host purchases. Inventory columns use input prices. Annual cash flows apply purchase-year trends and taxes.
- Drive, host and optional chassis separation are minimum placement checks. A 216-drive host failure can interrupt three chassis. A chassis failure can interrupt several hosts. Confirm stripe placement, rack-level redundancy, restore bandwidth and the size of the correlated outage separately.
- All commercial and performance inputs are examples. HDD references start with 24 TB disks at $18/TB, EC 8+3, 90% fill, 1× reduction and zero Internet bandwidth and raw TB license charges. Check the software, network, support and operations contracts. The explicit cross-family comparison reuses one plan's workload, finance settings and first design's site rates. Each candidate keeps its own hardware, licenses, support, target fill and reduction unless shared overrides apply.

## Cold storage adds a scheduling constraint

[Meta's earlier Open Vault cold system](https://engineering.fb.com/2015/05/04/core-infra/under-the-hood-facebook-s-cold-storage-system/) enforced a limit of one powered drive per tray. [Microsoft Research's Pelican prototype](https://www.microsoft.com/en-us/research/publication/pelican-a-building-block-for-exascale-cold-data-storage/) could spin about 8% of its disks at once. Both needed data placement and request scheduling. Those limits should not be attributed to Grand Canyon or DX-88.

To test a similar operating policy, duplicate a design and change **Spinning data HDDs / shelf**. Zero keeps all data disks spinning. Otherwise, the concurrent count must fit the non-spare population and divide evenly across host segments. Remaining data drives use standby watts, hot spares use idle watts and spinning drives use the active/idle duty cycle. Only spinning drives supply bandwidth and IOPS. Peak provisioning conservatively allows all drives active. The model omits spin-up surges and queue simulation. Supply measured p99 including wake-up delays and check the actual recovery window.

## AWS S3 as a service benchmark

[AWS's S3 architecture description](https://www.allthingsdistributed.com/2023/07/building-and-operating-a-pretty-big-storage-system.html) describes a disk fleet, erasure coding, placement, load balancing and background work. [AWS's ShardStore article](https://aws.amazon.com/blogs/storage/how-automated-reasoning-helps-us-innovate-at-s3-scale/) explains storage-node software. These sources do not establish a fixed disk count, controller, code width or bill of materials per commercial storage class. The planner therefore has no AWS hardware preset.

Use [S3 storage class characteristics](https://docs.aws.amazon.com/AmazonS3/latest/userguide/storage-class-intro.html) and [regional S3 pricing](https://aws.amazon.com/s3/pricing/) for a separate customer bill. Record region, rate date, volume tiers, currency and contracted discounts.

| Workload | Candidate | Cost and service checks |
| --- | --- | --- |
| Frequent reads | Standard | Storage, requests, transfer, replication and multi-zone requirements |
| Infrequent, immediate reads | Standard-IA | 128 KB minimum object charge, 30-day minimum, retrieval fees |
| Unpredictable access | Intelligent-Tiering | Tier residence, monitoring and optional archive access. Objects under 128 KB remain in frequent access |
| Rare, immediate reads | Glacier Instant Retrieval | 128 KB minimum, 90-day minimum, retrieval charges |
| Restore on demand | Glacier Flexible Retrieval | 90-day minimum, retrieval mode, restore delay, temporary copy and metadata |
| Long retention | Glacier Deep Archive | 180-day minimum, restore delay, temporary copy and metadata |

1. Start with logical object bytes and versions by creation month, size bucket and retention. Use actual stored bytes after client-side transformations. One decimal TB represents about 931.32 S3 billing GB (2³⁰ bytes each). AWS already accounts for internal redundancy in its rates.
2. Compute monthly billable storage per class after object minima, early deletion and lifecycle transitions. Glacier Flexible Retrieval and Deep Archive add 40 KB per archived object, billed as 8 KB at Standard and 32 KB at the archive class rate. A billion objects add roughly 41 decimal TB of metadata assuming 1,024 bytes per KB.
3. Add PUT, GET, LIST, transition and restore requests, monitoring, retrieved GB, restored-copy storage, replication, transfer out, applicable network services, support and operating labor. Price a full recovery drill as well as routine access. Exclude options that miss the recovery objective or required zone resilience.
4. Divide term spend by the same logical TB-months as the hardware plan. Compare like-for-like durability and service scope. The app currently models owned hardware. This checklist describes a separate S3 estimate, with no live rate feed or cloud cost included in the rankings.
