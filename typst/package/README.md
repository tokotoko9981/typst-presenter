# `presenter-notes`

Embed speaker notes, per-slide pacing targets, timer settings, and Q&A QR metadata directly into compiled Typst PDFs via `pdf.attach` — ready for [Typst Presenter](https://github.com/tokotoko9981/typst-presenter) with no separate sidecar file required.

Requires **Typst 0.14.0+**.

## Quick Start

```typst
#import "@preview/presenter-notes:0.1.0": enable-presenter-notes, presenter-config, speaker-note

#show: enable-presenter-notes

#presenter-config(
  duration: 10,
  last-minutes: 2,
  qr-url: "https://example.com/qa",
  qr-label: "Q&A",
)

= Slide 1
Main slide content.

#speaker-note(target: 45)[
  Opening remarks for the presenter console.
]
```

## Using with Polylux and Touying

- **Polylux (`@preview/polylux:0.4.0`)**: Place `#show: enable-presenter-notes` before your slides and call `#speaker-note(target: 60)[...]` inside `#slide[...]`.
- **Touying (`@preview/touying:0.6.1`)**: Touying defines its own `#speaker-note`, so alias this package's function on import:

```typst
#import "@preview/touying:0.6.1": *
#import themes.simple: *
#import "@preview/presenter-notes:0.1.0": (
  enable-presenter-notes,
  presenter-config,
  speaker-note as tp-note,
)

#show: enable-presenter-notes
#show: simple-theme.with(aspect-ratio: "16-9")
```

## API Reference

- `enable-presenter-notes(doc)`: Show rule that collects all `#speaker-note` and `#presenter-config` entries and attaches `typst-presenter-notes.json` to the compiled PDF without affecting slide page counts.
- `presenter-config(duration: none, last-minutes: none, end-time: none, note-font-size: none, qr-url: none, qr-label: none)`: Sets presentation-wide defaults (duration in minutes, warning threshold in minutes, target end time `"HH:MM"`, note font size in px, and Q&A QR overlay).
- `speaker-note(body, target: none)`: Attaches a Markdown or Typst-content speaker note to the current slide page, with an optional per-slide target duration in seconds (`target`).
