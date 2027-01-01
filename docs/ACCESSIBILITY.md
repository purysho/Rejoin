# Accessibility

Rejoin targets WCAG 2.2 AA for its teacher and pupil interfaces in this preview.

Implemented:

- Semantic landmarks, skip link, labelled controls, visible focus, `aria-current`/`aria-pressed` states, `role="alert"` for verification errors, and live feedback regions.
- Keyboard-first flows: all pupil actions (answer, hint, reveal, reorder, skip, help, finish) are native buttons/inputs reachable and operable by keyboard; order steps use explicit *Move up/down* buttons.
- Colour is never the only feedback: matched/not-matched is always text.
- Text sizes and targets: body text ≥16px in pupil views, controls ≥44px tall, generous line height, and a reduced-motion-friendly static layout (no animation-dependent content).
- Print styles separate the learner pack from the teacher guide.

Not yet verified (honest status): a full manual screen-reader pass (NVDA/VoiceOver) and automated axe-core run are **pending** (B08/B09) and are not claimed as passed. If assistive technology blocks a flow, the print pathway and teacher-mediated discussion steps remain available.
