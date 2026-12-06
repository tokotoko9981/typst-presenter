// Typst Presenter — Polylux Starter (@preview/polylux:0.4.0)
// Compile from repository root:
//   typst compile --root . examples/starters/polylux-starter.typ polylux-starter.pdf

#import "@preview/polylux:0.4.0": *
#import "../../typst/presenter-notes.typ": enable-presenter-notes, presenter-config, speaker-note

#show: enable-presenter-notes

#set page(paper: "presentation-16-9", margin: 2cm)
#set text(size: 20pt)

#presenter-config(
  duration: 10,
  last-minutes: 2,
)

#slide[
  = Polylux Starter
  Single-file Polylux deck with subslide pauses and embedded presenter notes.

  #speaker-note(target: 30)[
    Introduce the talk. Typst Presenter embeds speaker notes directly into the PDF without a separate sidecar file.
  ]
]

#slide[
  = Step-by-Step Reveal
  - First point appears immediately
  #pause
  - Second point appears on the next subslide
  #uncover("3-")[
    - Third point appears on subslide 3
  ]

  #speaker-note(target: 90)[
    Walk through each bullet point one step at a time using `#pause` and `#uncover`.
  ]
]

#slide[
  = Closing
  Questions and discussion.

  #speaker-note(target: 60)[
    Summarize the key takeaways and invite questions.
  ]
]
