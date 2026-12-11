# GeoRoute AI project instructions

GeoRoute AI is an independent GIS and logistics planning product for a Başarsoft internship portfolio. Build it to the standard of a professional operational application. Do not imply affiliation with any reference vendor.

## Engineering execution

- Start every session by reading [the handoff note](docs/HANDOFF.md) and finish it by updating that note and committing. Codex and Claude Code share it; only one agent writes at a time. Claude Code reads these rules through CLAUDE.md and mirrors the agent profiles in .claude/agents/.
- Project owner is Sercan Furkan Gümüşdoğrayan. Read [the engineering skill](.agents/skills/georoute-engineering/SKILL.md), [roadmap](docs/ROADMAP.md), [architecture](docs/ARCHITECTURE.md) and [progress](docs/PROGRESS.md) before assigning or starting a new engineering slice. Preserve the Phase 0 design decisions and use prior evidence without rerunning the research.
- Follow [ownership and agent responsibilities](docs/AGENT_RESPONSIBILITIES.md). The Team Leader assigns exact files and freezes the [API contract](docs/API_CONTRACT.md) before separate frontend and backend work. Use up to four concurrent native subagents. Use verified GPT-6.2 Sol High for architecture, complex solver work and critical review, and Medium for standard implementation when available.
- Every specialist reports completed work, modified files, verification evidence, risks and blockers. The Team Leader independently verifies agent claims against the workspace and executed commands.
- Make routine decisions autonomously, diagnose recoverable failures and continue independent work when another task is blocked. Preserve managed permissions and security boundaries. Keep credentials private. Obtain explicit authorization for paid calls or services, remote pushes and unrelated destructive operations. Keep source changes within the GeoRoute AI project.
- Pin dependency resolution, use isolated local test infrastructure, label synthetic input, and record actual [test evidence](docs/TEST_STRATEGY.md). Preserve source, units and comparability in [GIS](docs/GEOSPATIAL_FEASIBILITY.md) and [optimization](docs/OPTIMIZATION_STRATEGY.md) work. Gate feature development on verified Phase 1 foundation and the next slice's contract.

## Before changing the frontend

- Read [the project design skill](.agents/skills/georoute-product-design/SKILL.md) and the relevant design records below. These instructions apply across sessions and agents. Update the relevant records and acceptance checks when a design decision changes.
- Start new screens or substantial redesigns with relevant public workflow evidence. Cite observations and limitations. Use original layouts and assets. Use installed design, React, browser and verification skills when applicable. Paid services and paid API calls need explicit authorization.
- Keep the map central to planning, with linked delivery, route and exception lists and explicit plan scope. Keep the AI assistant contextual and user-invoked. Make every visible action work in its implemented state. Keep out-of-scope features out of active navigation.
- Use real road-network geometry where available and permitted. Disclose basemap and route provenance separately. Mark synthetic data, schematic geometry, unknown metrics and unavailable traffic explicitly. Do not fabricate tracking, traffic, analytics or solver reasons.
- Apply the GeoRoute tokens, Turkish terminology and WCAG 2.2 AA target. Keep keyboard and single-pointer alternatives, visible focus, non-color status cues and an equivalent list-based path for operational map tasks.
- Use functional hierarchy, compact operational typography, persistent labels and purposeful controls. Avoid card grids, excess pills/shadow/rounding, glass, glow, gradients, ornamental motion, decorative icons, emoji navigation, placeholder charts, promotional copy and generic chat surfaces.
- Before approving a major screen, use a real browser at **1440 × 900, 1920 × 1080, 1280 × 800 and 390 × 844**, visually inspect the screenshots, and exercise representative workflows. Have an independent reviewer cite concrete findings and score all eight categories in the [acceptance criteria](docs/design/UI_ACCEPTANCE_CRITERIA.md). Require evidence-backed scores of at least 8/10 for each category and passing critical criteria. Allow at most three focused review/correction cycles per major screen and document remaining issues. Never claim a screenshot, audit, test or rating without evidence.

## Design records

| Record | Purpose |
| --- | --- |
| [Reference research](docs/design/REFERENCE_RESEARCH.md) | Public sources, evidence and limits |
| [Competitor analysis](docs/design/COMPETITOR_ANALYSIS.md) | Observed product dimensions and GeoRoute implications |
| [Design directions](docs/design/DESIGN_DIRECTIONS.md) | Alternatives, selection and first milestone |
| [Design system](docs/design/DESIGN_SYSTEM.md) | Visual tokens, components and interaction states |
| [UX flows](docs/design/UX_FLOWS.md) | End-to-end behavior, data contract and recovery |
| [Wireframes](docs/design/WIREFRAMES.md) | Layout, responsive behavior and screen anatomy |
| [UI acceptance criteria](docs/design/UI_ACCEPTANCE_CRITERIA.md) | Browser evidence, workflow tests and release gate |
| [Design review](docs/design/DESIGN_REVIEW.md) | Independent findings, dispositions and open validation |
