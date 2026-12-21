---
description: Frosted glass CSS, LightningCSS backdrop-filter ordering, and GPU animation blur guardrails for VISIONX frontends
---

# Frosted Glass & GPU Blur Performance Rules

1. **Preserve Standard `backdrop-filter` in Tailwind v4 / LightningCSS**:
   - Whenever writing manual `backdrop-filter` rules in CSS, ALWAYS place `-webkit-backdrop-filter` **before** `backdrop-filter` so `@tailwindcss/vite` (LightningCSS) preserves both properties in the minified production bundle.
2. **Animate Transforms, Not Continuous Blur Filters**:
   - Ambient background orbs must use pre-feathered `radial-gradient` layers animated via `transform: translate3d(...)` (`will-change: transform`) rather than animating `filter: blur(...)` every frame.
   - Restrict `filter: blur(...)` transitions to brief (`<= 280ms`) mount/tab entrances (`.vx-blur-in`, `BlurSection`), and always respect `@media (prefers-reduced-motion: reduce)` and `<MotionConfig reducedMotion="user">`.
3. **Avoid Nested Blur Stacking in Live Feeds**:
   - Apply `backdrop-filter` only to top-level headers, modals, and `.glass-panel` containers.
   - Keep nested rows/wells (`OrderBookPanel`, execution blotters, `.glass-inset`) on translucent backgrounds without nested `backdrop-filter`, and apply `contain: layout paint` (`.vx-contain`) to high-frequency feeds.
4. **Preserve Terminal Column Alignment**:
   - On desktop (`lg:`), keep the Spot Terminal columns (`CandlestickChart` + `Recent Executions`, `OrderBookPanel`, `OrderTicket`) height-aligned (`696px`) and preserve `tabular-nums` on all numeric/price columns.
