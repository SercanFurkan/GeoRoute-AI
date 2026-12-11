---
name: georoute-product-design
description: Design and review GeoRoute AI planning, logistics and GIS screens, workflows, states and accessibility. Use for project frontend changes or visual acceptance, including map, queue, optimization, reports and contextual AI. Skip unrelated backend changes.
---

# GeoRoute AI product design

Read the root AGENTS.md and use docs/design/ as the design source of truth. Start with DESIGN_DIRECTIONS.md, DESIGN_SYSTEM.md, UX_FLOWS.md and WIREFRAMES.md. Use REFERENCE_RESEARCH.md and COMPETITOR_ANALYSIS.md for public evidence. Use UI_ACCEPTANCE_CRITERIA.md and DESIGN_REVIEW.md for proof and review history. Resolve these paths from the repository root.

## Prepare

- For major screen changes, look at actual workflow evidence from public documentation, application views or demos. Record links, access limits and observed behavior. Derive original decisions and check them against operator jobs.
- Reuse installed frontend-design and ui-ux-pro-max skills. For React implementation, apply react-ui-patterns and vercel-react-best-practices. Use agent-browser or Playwright for real browser checks, web-design-guidelines for UI review and verification-before-completion before claiming success.
- Make the interactive map the planning center. Bind list, map and detail by identity. Keep plan scope, run revision and exceptions easy to trace. Show the assistant on user request for a selected record, with a visible source and no silent mutations.
- Use Turkish labels, tokenized typography and density, accessible alternatives for operational map interactions and separate provenance for basemap, geocoding, road geometry, optimization and traffic. Label synthetic data where it affects decisions. Request explicit authorization for paid services or paid API calls.

## Verify

- Capture and visually inspect 1440 × 900, 1920 × 1080, 1280 × 800 and 390 × 844 in a real browser. Check focus, overflow and map visibility. Exercise the screen's success and recovery workflows.
- Use an independent native reviewer when supported, with up to four concurrent helpers for project design research/review. Give the reviewer the spec, screenshots and workflow evidence. Require concrete findings and at most three focused review and correction cycles per major screen.
- Record each of the eight internal scores with evidence. Each must reach 8/10 and critical acceptance criteria must pass. Record unresolved issues and unverified states. Refer to the acceptance criteria for artifacts and anchors.
