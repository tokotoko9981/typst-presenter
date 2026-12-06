// Typst Presenter — Plain Typst Starter (zero external packages, offline-ready)
// Compile from repository root:
//   typst compile --root . examples/starters/plain-starter.typ plain-starter.pdf

#import "../../typst/presenter-notes.typ": enable-presenter-notes, presenter-config, speaker-note

#show: enable-presenter-notes

#set page(paper: "presentation-16-9", margin: 2cm, numbering: "1")
#set text(size: 20pt)

#presenter-config(
  duration: 10,
  last-minutes: 2,
  qr-url: "https://github.com/tokotoko9981/typst-presenter",
  qr-label: "Slides & Repository",
)

= Plain Typst Starter
Single-file presentation with embedded speaker notes and pacing targets.

#speaker-note(target: 30)[
  Welcome everyone. This starter uses only standard Typst with zero external packages, so it compiles completely offline.
]

#pagebreak()

= Key Points
- Write slides and speaker notes in a single `.typ` file
- Embed per-slide target durations with `#speaker-note(target: 90)`
- Open the compiled PDF or `.typ` file directly in Typst Presenter

#speaker-note(target: 90)[
  Highlight that `#presenter-config` sets the global 10-minute timer and Q&A QR code automatically.
]

#pagebreak()

= Summary & Q&A
Press `Q` in Typst Presenter to display the embedded QR code on the audience screen.

#speaker-note(target: 60)[
  Wrap up and open the floor for questions. Press Q to show the QR overlay.
]
