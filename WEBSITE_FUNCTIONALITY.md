# Ontrack (BTP & Cost Ops) — Complete Website Functionality

This document lists all active features and functionalities currently implemented in the website (React frontend in `devF/` and Django REST backend in `src/`).

---

## 1. Global Application Shell & Multi-Tenant Workspace
Source: `devF/src/components/Layout.jsx`, `devF/src/features/core/CompanyContext.jsx`, `devF/src/features/core/CompanyWorkspaceModal.jsx`, `devF/src/router.jsx`

- **Fixed Desktop Sidebar & Mobile Bottom Navigation**:
  - Desktop sticky rail with links to: `Dashboard`, `Projects`, `BOQ & Budget`, `Procurement`, `Deliveries & BL`, `Materials & Stock`, `Progress & Situations`, `Suppliers`, `Equipment`, and `Early Warning` (with live open alert count badge).
  - Mobile bottom navigation (`< 768px`): `Home`, `Projects`, `POs`, `BLs`, `Alerts` (with open alert count badge).
  - Static informational card at bottom of sidebar (`Support BTP & DZD`).
- **Active Project Selector (`Chantier Actif · DZD`)**:
  - Switch between active/planning projects (`?project_id=...` preserved across navigation).
  - **Ajouter un autre chantier**: Opens `ChantierFormModal` to create a new project and immediately set it active.
  - **Terminer ce chantier (Achevé)**: Confirmation modal with closure notes (`PV de réception / Motif de clôture`) that marks the active project as `completed` (100%) and moves it out of the active switcher.
  - **Voir les projets terminés**: Navigates to `/projects?status=completed` with completed project count badge.
- **Global Search (`⌘K` / `Ctrl+K`)**:
  - Search input in the top header (`Search DQE, BC, BL...`) that filters the current searchable page via `?q=...` or navigates to `/projects?q=...`.
- **Company Workspace & Audit (`Entreprise active · Core`)**:
  - Live Core API health indicator (`API Core OK` / `Hors ligne`) and quick company switcher in the header.
  - **Gérer les entreprises & Audit** modal (`CompanyWorkspaceModal`):
    - **Entreprises (Tenant)** tab: Create company, rename active company, switch company, delete company (protected when data is linked).
    - **Journal d'audit** tab: View company-scoped backend `AuditLog` entries with entity filter and manual refresh.

---

## 2. Dashboard (`/dashboard`)
Source: `devF/src/features/dashboard/DashboardPage.jsx`, `devF/src/features/dashboard/dashboardApi.js`

- **Executive Header**:
  - Displays active project wilaya badge (`DZD`), active project name, active company name, and **Quick add** button.
- **4 Portfolio KPI Cards**:
  1. `Active Projects & Progress` (overall progress %, active project count, projects with predicted delays).
  2. `Total Budget` (portfolio budget in DZD and remaining budget).
  3. `Actual Spending & Committed` (actual spend in DZD, committed BC amount, committed %).
  4. `Open & Critical Alerts` (open alert count, critical alert count, overall risk level).
- **Project Health Grid**:
  - Lists all company projects with code, name, wilaya, risk level badge (`low`, `medium`, `high`, `critical`), real vs planned progress %, budget consumed %, and predicted completion date.
  - Clicking a card selects that project in `/dashboard?project_id=...`; **Chantiers** link navigates to `/projects`.
- **Quick Add Workflow Modal**:
  - Direct jump shortcuts to:
    - `New Purchase Request (DA)` → `/procurement`
    - `Record Stock Movement` → `/materials`
    - `Log Gate Delivery (BL)` → `/deliveries`
    - `Certify Situation de Travaux` → `/progress`

---

## 3. Projects (`/projects` and `/completed-projects` redirect)
Source: `devF/src/features/projects/ProjectsPage.jsx`, `devF/src/features/projects/ChantierFormModal.jsx`, `devF/src/features/projects/projectsApi.js`

- **KPI Strip**: `Montant Portefeuille (DZD)`, `Chantiers Actifs`, `Chantiers À Risque`, `Avancement Moyen`.
- **Tabs**: `Active`, `Planning`, `Completed`, `All projects`.
- **Search, Filters & Export**:
  - Text search across project name, code, opportunity, client/MOA, market ref, wilaya, commune, and lead.
  - Health status filter (`All`, `On track`, `At risk`, `Planning`).
  - CSV export (`ontrack-chantiers.csv`).
- **Create / Edit Chantier Modal (`ChantierFormModal`)**:
  - Opportunity & contract fields (`opportunityName`, `clientName`, `marketRef`, `contractType`).
  - Site & location fields (`name`, Algerian `wilaya` selector, `commune`, `startDate`, `endDate`, `budget` in DZD, `lead`, `status`, `notes`).
  - Auto-provisions default `Site` and `Magasin Central` `StockLocation` on project creation.
- **Project Details Modal & Row Actions (`ActionMenu`)**:
  - Click row or `Voir fiche opportunité` to inspect contract info, location, site/activity counts, financial summary, closure details, and notes.
  - `Modifier les informations` (edit project), `Open BOQ & Budget`, `Update health status` (`on_track`, `at_risk`, `planning`, `completed` with audit reason), and `Terminer le chantier`.

---

## 4. BOQ & Budget (`/boq-budget`)
Source: `devF/src/features/projects/BoqBudgetPage.jsx`, `devF/src/features/projects/projectsApi.js`

- **KPI Strip**: `Approved Baseline Budget`, `Committed POs`, `Actual Certified Cost`, `Forecast Variance (Budget - EAC)`.
- **Tabs**:
  - `Budget`: Cost code lines showing Budget, Committed, Actual, EAC (highlighted red when over budget).
  - `BOQ items`: PO line items linked to invoices and 3-way match status (`Matched`, `Variance`, `Pending approval`) with `Resolve match` action.
  - `Cost codes`: Cost code summary with BOQ quantity and `Budget - EAC` variance.
  - `Import history`: Ledger entries (`CostEntry` audit records).
- **Actions & Modals**:
  - **Add budget line**: Create a new `BudgetLine` (`POST /budgets/budget-lines/create/`).
  - Row actions (`ActionMenu`): `Approve budget revision` (`PATCH /budgets/budget-lines/<id>/` to revise budget amount with audit notes) and `Inspect BOQ quantities`.
  - Search, ledger status filter (`All lines`, `Approved`, `Over budget`, `Review required`), CSV export, and `Preview State` switcher (`List / Loading / Empty / Error`).

---

## 5. Procurement (`/procurement`)
Source: `devF/src/features/procurement/ProcurementPage.jsx`, `devF/src/features/procurement/procurementApi.js`

- **KPI Strip**: `Source-to-Pay Pipeline`, `Awaiting Approval`, `Part Received POs`, `3-Way Match Variance`.
- **Tabs**:
  - `Purchase requests`: View DA requests; approve commitment or reject (`awaiting_approval` / `draft` rows).
  - `Purchase orders`: View BC orders, ordered vs received quantities, status; `Approve PO` (`pending` / `draft`) or `Log receipt` (`approved` / `sent` / `part_received`).
  - `Approvals`: Unified pending approvals queue for submitted PRs and pending-approval POs with `Approve` / `Reject` buttons.
  - `Receipts`: Verified Goods Receipt Notes (GRN / BR) from deliveries.
  - `Invoices`: Supplier invoices with billed amount, PO variance, 3-way match status (`3-Way Matched`, `Price variance`, `Pending`), and `Resolve match` action (`POST /procurement/invoices/<id>/match/`).
- **Actions & Modals**:
  - **Create request**: Create and auto-submit a Purchase Request (DA) (`POST /procurement/purchase-requests/create/` + `/submit/`).
  - Human confirmation modal for approvals, rejections, receipt logging, and 3-way match resolution.
  - Search, workflow status filter, CSV export, and `Preview State` switcher.

---

## 6. Deliveries & Gate Logistics (BL) (`/deliveries`)
Source: `devF/src/features/deliveries/DeliveriesPage.jsx`, `devF/src/features/deliveries/deliveriesApi.js`

- **KPI Strip**: `Active Deliveries`, `Total Delivery Value`, `BL Verified`, `Quantity Discrepancies`.
- **Tabs**: `Scheduled`, `Gate check-ins`, `BL verification`, `Discrepancies`.
- **Actions & Modals**:
  - **Schedule delivery**: Register expected supplier delivery (creates/links supplier, material, budget line, and approved/sent PO).
  - Row actions (`ActionMenu`): `Verify BL & Accept` or `Flag quantity variance` (opens modal to enter actual weighed/counted quantity and gate controller notes, posting delivery receipt + stock movement).
  - Search, BL status filter (`Planifié`, `En transit`, `Écart quantité`, `BL Vérifié`), CSV export, and `Preview State` switcher.

---

## 7. Materials & Stock (`/materials`)
Source: `devF/src/features/materials/MaterialsPage.jsx`, `devF/src/features/materials/materialsApi.js`

- **KPI Strip**: `Tracked Site SKUs`, `On-Hand Stock Valuation`, `Reorder / Action Items`, `Critical Shortages (<10d)`.
- **Tabs**:
  - `Stock by site`: On-hand, allocated, available quantities, and forecast status (`Disponible`, `Réappro recommandée`, `Sous le seuil critique`, or projected shortage date).
  - `Movements`: Stock receipts, site issues, and inter-site transfers log.
  - `Materials`: Material catalog with SKU/category, standard rate, and on-hand valuation.
  - `Forecast`: Daily burn rate, days of cover, recommended reorder quantity, estimated reorder value, and quick `Draft PR` button.
- **Actions & Modals**:
  - **Record movement**: Log site receipt (`+`), zone issue (`-`), or inter-site transfer (`-`).
  - **Draft reorder PR** (from row `ActionMenu` or Forecast tab): Create and submit a reorder Purchase Request for the material.
  - Search, forecast health filter, CSV export, and `Preview State` switcher.

---

## 8. Progress & Situations de Travaux (`/progress`)
Source: `devF/src/features/progress/ProgressPage.jsx`, `devF/src/features/progress/progressApi.js`

- **KPI Strip**: `Total Contract Scope`, `Cumulative Executed Value`, `Average Lot Completion`, `Pending Situation Certification`.
- **Tabs**:
  - `Lot progress`: WBS activities/lots with executed vs planned quantities, executed value (DZD), physical % progress bar, and status (`En cours · Normal`, `Retard signalé`).
  - `Situations de travaux`: Monthly billing summary calculating `Montant HT`, `Retenue 10%`, `TVA 19%`, and `Net à payer (TTC 19%)`, with `Certify` / `Reject` actions (persisted locally + triggers backend rules evaluation).
  - `Daily site log`: Historical progress update entries (`ProgressUpdate`).
- **Actions & Modals**:
  - **Log daily progress**: Select WBS lot, enter executed quantity, crew size, and site observation note (`POST /progress/activities/<id>/progress/`).
  - Search, lot status filter, CSV export, and `Preview State` switcher.

---

## 9. Suppliers (`/suppliers`)
Source: `devF/src/features/suppliers/SuppliersPage.jsx`, `devF/src/features/suppliers/suppliersApi.js`

- **KPI Strip**: `Approved Vendors`, `Avg. OTIF Delivery`, `Expiring Compliance Docs`, `Open Supplier Exposure`.
- **Tabs**:
  - `Directory`: Supplier list with status (`Approved`, `Review due`), OTIF % bar (computed from backend supplier scorecard), and open orders count/value.
  - `Preferred`: Filtered view of approved/preferred suppliers.
  - `Expiring documents`: Compliance documents with expiry countdown (`Expiring soon`, `Review due`, `Verified`) and `Verify renewal` button (extends expiry by 1 year via `PATCH /suppliers/supplier-documents/<id>/`).
  - `Reviews`: Suppliers flagged for review or with OTIF < 93%.
- **Actions & Modals**:
  - **Add supplier**: Onboard vendor with legal name, trade category, and payment terms.
  - Row actions (`ActionMenu`): `Approve vendor status` and `Flag review due`.
  - Search, status filter, CSV export, and `Preview State` switcher.

---

## 10. Equipment (`/equipment`)
Source: `devF/src/features/equipment/EquipmentPage.jsx`, `devF/src/features/equipment/equipmentApi.js`

- **KPI Strip**: `Registered Fleet Assets`, `Average Utilization`, `Daily Fleet Run Rate`, `Idle Plant Cost / Day`.
- **Tabs**:
  - `Register`: Owned and rented equipment with site, status (`In use`, `Idle`, `Maintenance`, `Returned`), utilization %, and daily cost.
  - `Rentals`: Filtered view of rented equipment.
  - `Usage log`: Daily shift hours logged per asset.
  - `Utilization`: Fleet sorted by lowest utilization first.
  - `Proposals`: Idle-rental cost-saving alerts with `Approve` (resolve alert) / `Reject` (dismiss alert) actions.
- **Actions & Modals**:
  - **Add equipment**: Register asset, assign to project site, and optionally create an active rental contract.
  - Row actions (`ActionMenu`): `Log shift hours` (`POST/PATCH /equipment/equipment-usage/`) and `Off-hire / Return plant` (`POST /equipment/rentals/<id>/return/`, shown for active rented assets).
  - Search, asset status filter, CSV export, and `Preview State` switcher.

---

## 11. Early Warning / Alert Center (`/alerts`)
Source: `devF/src/features/alerts/AlertsPage.jsx`, `devF/src/features/alerts/alertsApi.js`

- **KPI Strip**: `Unresolved Alerts`, `Critical Severity`, `Total Cost Exposure`, `Schedule Days At Risk`.
- **Tabs**: `Open`, `Critical / High`, `Acknowledged`, `Resolved`, `Dismissed`, `Alert History` (`AuditLog` timeline).
- **Deterministic Rules & Actions**:
  - **Run Project Analysis**: Triggers `POST /insights/run/` to evaluate deterministic rules (material shortages, construction delays, budget overruns, delivery risks, supplier risks, idle equipment rentals, invoice mismatches, data quality warnings).
  - **Inspect Alert Modal**: Displays severity, status, delay impact (days), financial impact (DZD), deterministic reason, deterministic recommended action, backend payload details, and per-alert audit history.
  - Row actions (`ActionMenu`): `Acknowledge risk`, `Confirm & resolve`, `Dismiss alert` (with confirmation modal and audit notes).
  - Search, project/category/severity filters, and CSV export (`ontrack-alert-center.csv`).

---

## 12. Backend API Modules (`src/config/router.py`, served at `/` and `/api/`)
- **Core (`src/apps/core`)**: Multi-tenant companies CRUD (`/companies/`) and company-scoped audit logs (`/audit-logs/`).
- **Projects (`src/apps/projects`)**: Projects CRUD, status transitions, portfolio summary (`/projects/projects/`), and sites (`/projects/sites/`).
- **Budgets (`src/apps/budgets`)**: Budget lines CRUD + summary (`/budgets/budget-lines/`) and read-only cost ledger (`/budgets/cost-entries/`).
- **Suppliers (`src/apps/suppliers`)**: Suppliers CRUD (`/suppliers/suppliers/`) and compliance documents (`/suppliers/supplier-documents/`).
- **Inventory (`src/apps/inventory`)**: Materials CRUD (`/inventory/materials/`), stock locations (`/inventory/stock-locations/`), stock movements & balances (`/inventory/stock-movements/`).
- **Procurement (`src/apps/procurement`)**: Purchase requests (`/procurement/purchase-requests/`), purchase orders + submit/approve/reject/send/deliveries (`/procurement/purchase-orders/`), invoices + 3-way match (`/procurement/invoices/`), deliveries (`/procurement/deliveries/`), approvals (`/procurement/approvals/`), and quotations (`/procurement/quotations/`).
- **Progress (`src/apps/progress`)**: Activities + progress reporting & forecast (`/progress/activities/`), activity materials, activity dependencies, and progress updates.
- **Equipment (`src/apps/equipment`)**: Equipment registry (`/equipment/`), rentals + utilization & early return (`/equipment/rentals/`), assignments, needs, and usage logs.
- **Insights (`src/apps/insights`)**: Deterministic alerts lifecycle & history (`/insights/alerts/`), manual rules runner (`/insights/run/`), portfolio & project metrics (`/insights/portfolio/intelligence/`, `/insights/projects/<id>/intelligence/`), material shortage forecast (`/insights/projects/<id>/forecast/materials/`), and supplier OTIF scorecard (`/insights/suppliers/<id>/scorecard/`).
