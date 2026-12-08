# Multi-Constraint Production Batch & Shift Conflict Resolver

**Theme:** Industries | Build Smarter Ecosystems

An interactive, deterministic manufacturing production scheduling and bottleneck simulation studio built with React 19, TypeScript (Strict Mode), Tailwind CSS, and Vite.

---

## 1. Problem Statement

Discrete and batch manufacturing floors face daily scheduling conflicts across competing constraints:
- Multiple production orders with varying batch sizes, setup/changeover penalties, unit runtimes, priorities, and strict customer due windows.
- Heterogeneous machine lines with distinct speed factors, shift durations, and permissible overtime caps.
- Raw material inventory limits, reorder thresholds, and delayed supplier restock ETAs.
- Unplanned disruptions such as machine breakdowns, sudden rush orders, or shortened shifts.

Static spreadsheets cannot reveal downstream cascade delays or identify which line or material is acting as the true bottleneck when constraints interact.

## 2. Chosen Vertical

**Industries | Build Smarter Ecosystems** — Smart Factory & Operational Scheduling Intelligence.

## 3. Solution

The **Multi-Constraint Production Batch & Shift Conflict Resolver** provides a high-contrast operational console that recalculates production schedules immediately and deterministically whenever any plant parameter or What-If scenario changes:

- **Pre-Populated Plant Dataset:** Loads a realistic precision-manufacturing dataset on first startup (`4` machine lines, `4` raw materials with restock ETAs, `4` multi-day shift windows, and `8` production orders) so schedules and conflicts are visible immediately.
- **Interactive Timeline & Cascade Analysis:** Visualizes regular shift segments, overtime bands, machine downtime windows, late deliveries, and human-readable delay explanations per order.
- **What-If Simulation Controls:** Test shift-hour overrides, overtime caps, machine breakdown windows, raw material delays/shortages, rush order injections, and dispatching rule switches in real time.
- **Actionable Conflict Resolutions:** Detects the primary bottleneck line and material, then generates one-click mitigations (split batches, authorize overtime, rebalance to underutilized lines, expedite material restocks, or switch sequencing rules).
- **Safe Persistence & Input Safeguards:** Validates and clamps invalid/negative/NaN inputs inline without crashing, and persists scenarios in `localStorage` with a one-click **Reset to Default Dataset**.

## 4. Approach & Scheduling Logic

### Deterministic Event-Driven List Scheduler (`src/engine/schedulerEngine.ts`)
1. **Calendar & Interval Construction:**
   - Each machine's regular shift windows and overtime allowances are merged with plant shift definitions and any active `MachineDowntimeWindow` intervals via interval subtraction (`subtractBlockedIntervals`).
2. **Causal Material Inventory Ledger:**
   - Tracks opening on-hand stock (`availableQty`) and scheduled restock arrivals (`restockQty` at `effectiveRestockEtaHour`).
   - Orders whose required stock exceeds opening balance wait until `restockEtaHour` (emitting a `MATERIAL_RESTOCK_WAIT` note). Orders whose demand exceeds total supply even after restock are flagged as `BLOCKED_MATERIAL`.
3. **Selectable Dispatching Heuristics:**
   - **EDD (Earliest Due Date):** Dispatches ready orders by ascending `dueHour`, breaking ties by priority (`5 -> 1`) and `orderCode`.
   - **CR_SLACK (Critical Ratio & Min Slack):** Dynamically computes `(dueHour - currentTime) / remainingDuration` and projected slack at each dispatch decision.
   - **SETUP_MIN (Setup-Minimizing Grouping):** Eliminates changeover (`0m`) for consecutive identical products and halves setup (`50%`) within the same product family, while enforcing an urgency safeguard (`slack <= 2.5h` or `priority 5 && slack <= 4.5h`) so urgent deadlines are never starved.
4. **Complexity:**
   - Time Complexity: `O(N^2 * (M + S))` where `N` = orders, `M` = machines, and `S` = shift segments per machine.
   - Space Complexity: `O(N * S + M + R)` where `R` = raw materials.

## 5. Tech Stack

- **Frontend:** React 19, TypeScript 5.8 (Strict Mode, zero `any` types)
- **Styling:** Tailwind CSS v4 (`@tailwindcss/vite`)
- **Icons:** Lucide React
- **Build & Test Tooling:** Vite 6, Vitest 3

## 6. Assumptions

- Processing is non-preemptive per machine assignment, except across scheduled off-shift gaps or downtime windows where an active job pauses and resumes in the next available working interval.
- Raw material quantities for an order are reserved in full at the order's start hour.
- Identical consecutive products on the same machine require `0` changeover minutes; products sharing a `productFamily` require `50%` of nominal `setupMinutes`.
- Priority scale ranges from `1` (lowest) to `5` (critical rush).

## 7. Local Setup, Build & Deployment

```bash
# Clone repository
git clone https://github.com/shalakakhandbhor/production-batch-shift-resolver.git
cd production-batch-shift-resolver

# Install dependencies
npm install

# Typecheck, run unit tests & start development server
npm run typecheck
npm test
npm run dev

# Production build & preview
npm run build
npm run preview
```

### Vercel Deployment & Git Check
- Repository uses a single `main` branch with minimal dependencies (well under `10 MB` tracked source size).
- Deploy directly via Vercel with the **Vite** framework preset (`Build Command: npm run build`, `Output Directory: dist`).
