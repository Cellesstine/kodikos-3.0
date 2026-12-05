# Ontrack --- Problem & Solution

## 1. The Problem

Construction contractors often manage several operational activities
across separate tools and communication channels: spreadsheets, paper
records, phone calls and messaging apps.

This makes it difficult for management to get a reliable, up-to-date
view of what is happening across projects and sites. In particular:

-   **Project progress:** delays and changes in site progress may be
    identified too late, making completion dates difficult to predict.
-   **Materials and procurement:** teams may discover shortages late,
    while purchase orders, deliveries, stock and invoices are difficult
    to reconcile.
-   **Equipment and rentals:** rented equipment can remain on site or be
    assigned when it is no longer needed, creating avoidable rental
    costs.
-   **Budget control:** baseline budgets, committed costs and actual
    expenditure may be tracked separately, hiding cost deviations.
-   **Operational coordination:** information is fragmented between site
    teams, procurement, equipment managers and management.

The result is limited operational visibility, reactive decisions,
avoidable costs and a higher risk of project delays and budget overruns.

## 2. The Solution

**Ontrack is a construction operations intelligence and optimization
platform for BTP contractors.**

It brings key project information into one workspace and turns
operational records into actionable alerts, forecasts and
recommendations. The goal is not simply to digitize paperwork: it is to
help teams identify problems earlier and decide what action to take.

Ontrack supports the following areas:

-   **Project and progress monitoring:** track projects, site
    activities, reported progress and estimated completion.
-   **Materials and inventory:** monitor stock, consumption, expected
    demand and potential shortages; support procurement planning.
-   **Procurement and deliveries:** follow requests, purchase orders,
    approvals, receipts and invoices; highlight discrepancies.
-   **Equipment and rentals:** track equipment assignments, usage and
    status; identify idle rental periods and potential off-hire actions.
-   **Budget and cost control:** compare budget, committed costs and
    actual costs to highlight deviations.
-   **Operational insights:** generate rule-based alerts and forecasts
    to help teams prioritize corrective actions.

## 3. Intended Users

-   Company owners and general management
-   Operations and project directors
-   Project managers and site managers
-   Procurement and purchasing teams
-   Equipment and fleet managers
-   Finance and cost-control teams

The initial target is medium-sized and larger construction contractors
managing multiple active projects, especially where equipment rentals,
material coordination and cost control are significant operational
concerns.

## 4. Expected Value

Ontrack is designed to help contractors:

-   Detect material shortages and delivery problems earlier.
-   Reduce unnecessary equipment rental time.
-   Improve visibility into project progress and expected completion.
-   Identify budget deviations before they become harder to control.
-   Reconcile procurement, delivery and invoice information more
    consistently.
-   Make operational decisions using shared, traceable information.

Any financial savings or performance improvement must be measured during
real contractor pilots; they should not be treated as guaranteed
outcomes.

## 5. Product & Technical Direction

The product should prioritize **clear operational data, reliable
calculations and useful recommendations**.

-   Start with deterministic business rules and transparent
    calculations; do not introduce machine learning where simple rules
    are sufficient.
-   Make alerts explainable: show the underlying data, rule and
    recommended action.
-   Preserve traceability for important operational changes.
-   Keep workflows practical for teams working across offices and
    construction sites.
-   Treat data quality and consistency as essential to the reliability
    of forecasts and insights.

**Current development scope:** local development with a React frontend,
Django REST Framework backend and SQLite database. This document
describes the product problem and direction; implementation details and
exact API contracts should be maintained in the technical documentation
and source code.

## 6. What Ontrack Is Not

-   It is not intended to be only a task-management or generic
    project-management tool.
-   It is not positioned as a replacement for every accounting or ERP
    system.
-   It does not rely on cameras or computer vision.
-   It should not present forecasts or recommendations as certain facts;
    users need to see the data and assumptions behind them.

------------------------------------------------------------------------

**Product principle:** Help construction teams move from fragmented,
reactive site management to measurable, proactive operational control.
