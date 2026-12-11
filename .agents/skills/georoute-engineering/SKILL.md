---
name: georoute-engineering
description: Plan and verify GeoRoute AI engineering changes spanning road data, optimization, service contracts, infrastructure, or release evidence. Use for GIS, solver, API, persistence, AI integrations or cross-workspace verification. Use georoute-product-design for visual design.
---

# GeoRoute AI engineering

Read AGENTS.md and the matching engineering documents under docs/. Start with API_CONTRACT.md and ROADMAP.md when coordinating independent implementation. Confirm file ownership from AGENT_RESPONSIBILITIES.md before editing a shared boundary.

- Build walking skeletons or scoped feature slices following the roadmap. Keep the public contract explicit and versioned. Commit reproducible package locks when dependency changes are in scope.
- Follow GEOSPATIAL_FEASIBILITY.md for dataset provenance, WGS84 coordinate order, matrix nulls and local road smoke. Pin extract, profile and engine before collecting matrices. Omit unavailable road metrics and record source failures.
- Follow OPTIMIZATION_STRATEGY.md for fixture generation, solver inputs and independent feasibility checks. Keep raw totals visible. Compute distance or time deltas only for comparable methods and identical requested and assigned delivery IDs.
- Keep integration runs isolated and credentials outside source control. Use offline providers for CI. Paid calls, remote publication and unrelated destructive operations require explicit authorization.
- Run the relevant commands in TEST_STRATEGY.md. Record exact outcomes and execution environment in PROGRESS.md. Distinguish compilation, passing tests, measured results and pending manual review.
