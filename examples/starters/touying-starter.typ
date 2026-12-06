// Typst Presenter — Touying Starter (@preview/touying:0.6.1)
// Note: Alias `speaker-note as tp-note` to avoid collision with Touying's own `#speaker-note`.
// Compile from repository root:
//   typst compile --root . examples/starters/touying-starter.typ touying-starter.pdf

#import "@preview/touying:0.6.1": *
#import themes.simple: *
#import "../../typst/presenter-notes.typ": (
  enable-presenter-notes,
  presenter-config,
  speaker-note as tp-note,
)

#show: enable-presenter-notes
#show: simple-theme.with(aspect-ratio: "16-9")

#presenter-config(
  duration: 10,
  last-minutes: 2,
)

#title-slide[
  = Touying Starter
  Single-file Touying deck with embedded Typst Presenter notes.

  #tp-note(target: 30)[
    Welcome everyone. Aliasing `speaker-note as tp-note` avoids any conflict with Touying's built-in `speaker-note`.
  ]
]

== Step-by-Step Content

First point shown on entry.

#pause

Second point revealed after `#pause`.

#tp-note(target: 90)[
  Explain the transition between the first and second point while monitoring the pacing timer.
]

== Wrap-Up

Thank you for listening.

#tp-note(target: 60)[
  Close the presentation and transition into Q&A.
]
