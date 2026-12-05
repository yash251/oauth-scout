# Design System: OAuth Scout ("Ledger")

The interface is a ledger: figures in ruled rows, one accent, nothing decorative. The reader is a developer deciding whether an integration is an afternoon or a quarter, so the numbers and the evidence behind them carry the page.

## 1. Visual Theme & Atmosphere

Restrained, dense and exact, like a printed accounts ledger or a lab notebook. Density is high (about 7 of 10) on the library and audit tables, and lower on report prose. Layout variance is moderate (about 5 of 10): an offset 7/5 hero, a narrow rail beside a wide column, never a row of equal cards. Motion is minimal (about 2 of 10) and only confirms an action. The page should still read correctly in greyscale and on paper.

## 2. Color Palette & Roles

- **Near-white surface** (`#FAFAFA`): the page background. No texture, no gradient.
- **White well** (`#FFFFFF`): inputs, hovered rows, opened receipts. Used to lift, never to box.
- **Ink** (`#18181B`): primary text, section rules, filled tags, the hands-on bar. Never pure black.
- **Ink, second** (`#3F3F46`): body copy and secondary values.
- **Ink, third** (`#6B6B73`): labels, metadata, units. Passes 4.5:1 on the surface.
- **Hairline** (`#E4E4E7`) and **rule** (`#D4D4D8`): row separators and control borders.
- **Ink blue** (`#1D4ED8`): the single accent. It marks the primary action, a link under the pointer, the keyboard focus ring, and what an agent can do for you. Hover shade `#1E40AF`.
- **Alert red** (`#B42318`): errors only (a failed run, a wrong spot check). It is a state, never a decoration.

Evidence tiers are not colour coded. They are told apart by the shape of their mark (see section 4), so the meaning survives greyscale and colour blindness. Where tiers must be compared by area (the audit bar), a grey ramp is used and darker means stronger evidence.

## 3. Typography Rules

- **Display and body:** Geist. Headlines are weight 600 with tracking of `-0.04em` and a line height of 1 to 1.05. Hierarchy comes from weight and size, not colour.
- **Body:** Geist at 14 to 16px, relaxed leading, lines capped near 68 characters.
- **Mono:** Geist Mono for every figure, timestamp, endpoint, finding id and small label. Figures use tabular numerals so columns align.
- **Small label ("stamp"):** Geist Mono, 11px, uppercase, `0.05em` tracking, third ink. Used for column heads, tags and metadata.
- **Scale:** hero `2.6rem` to `3.75rem`; report title `2.25rem` to `3rem`; clock figures `2rem`; section titles `1.25rem` to `1.4rem`; body `0.875rem` to `1rem`.
- **Banned:** any serif, Inter, system-default stacks as a first choice, gradient text, italics for emphasis.

## 4. Component Stylings

- **Section opener:** a full-width 1px ink rule, then a stamp, then the title. Sections are separated by rules and space, not by cards.
- **Header:** a 3px ink rule across the top of the page, the wordmark in weight 600, text links at 13px. Sticky, with a hairline below.
- **Primary button:** ink blue fill, white label, 2px radius, 44px tall, a mono hint on the right ("1–2 min"). Darker on hover, moves 1px down on press. No glow, no shadow.
- **Input:** label above, 44px tall, 1px ink border, white well, 2px radius. Helper text below in third ink. Errors below in alert red.
- **Tag:** stamp text in a 1px ink box with a 2px radius. Filled ink means a fact about you or a reached milestone; outlined means the provider; dashed means conditional or unverified; ink blue fill means the agent.
- **Evidence mark:** a 9px circle. Filled is tested by our own request. Half filled is documented by the provider and the quote was found on the page. An open ring is reported by a third party. A dashed ring is a named source whose quote could not be matched. A dotted ring is the editor's own inference.
- **Time bars:** your own effort is always solid ink. Waiting on someone else is always hatched at 135 degrees. In the library the darker hatch runs to the shortest wait found and the lighter hatch to the longest. Hatching is used for nothing else.
- **Table row:** hairline below, 12px vertical padding, the whole row is the link, white well and an ink blue name on hover.
- **Receipt:** a 2px left border, white well, the quote set behind a 1px ink rule, then host, source type and what the code check found.
- **Code block:** near-black (`#18181B`) with zinc text and a stamp title bar. The only dark surface.
- **Loading:** a 1px track with a sweeping ink blue segment, and the current stage outlined in ink blue. No spinners.
- **Empty and unknown states:** a dashed left rule with a sentence that says what is missing and how to find out.

## 5. Layout Principles

- One container, `max-width: 72rem`, 16px gutters on phones and 24px from 640px.
- Home: a 12 column hero split 7/5 (statement left, form right, baselines aligned), then the library table at full width directly under it.
- Report: a 280px rail (path switch, the two clocks, evidence counts, exports) that stays in view, beside a wide column with the path, the handoff, the steps and the receipts.
- Below 1024px the rail stacks above the column; below 768px table rows fold into name and wait, then pattern and first token, then the bar. No horizontal page scroll at any width.
- Inputs, primary buttons and the path switch are 44px tall; secondary controls (copy, filters, receipt toggles) are at least 36px. Three equal cards in a row are not used anywhere.

## 6. Motion & Interaction

- Colour, border and underline transitions of 180ms ease on links, buttons and summaries.
- Opened receipts and answers rise 4px over 220ms.
- The live run shows one sweeping 1px segment and a pulsing stage dot; both stop under `prefers-reduced-motion`, as do all transitions.
- Only `transform` and `opacity` are animated. Nothing loops except the live-run indicator while a run is in progress.

## 7. Anti-Patterns (Banned)

- No emoji and no icon used as decoration.
- No serif, no Inter, no gradient text.
- No pure black, no neon, no outer glow, no drop shadows on content.
- No second accent colour. No colour-coded evidence tiers.
- No pill-shaped chips; radii stay at 2px. Circles are reserved for evidence marks.
- No row of three equal cards, no boxed card around every section.
- No hatching except for waiting time.
- No invented figures: every number on screen is computed from the stored reports.
- No filler copy such as "Scroll to explore", "Seamless", "Unleash" or "Next-gen".
