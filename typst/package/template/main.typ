#import "@preview/presenter-notes:0.1.0": enable-presenter-notes, presenter-config, speaker-note

#show: enable-presenter-notes

#set page(paper: "presentation-16-9", margin: 2cm, numbering: "1")
#set text(size: 20pt)

#presenter-config(
  duration: 10,
  last-minutes: 2,
  qr-url: "https://github.com/tokotoko9981/typst-presenter",
  qr-label: "Slides & Links",
)

= Presentation Title
Subtitle or speaker name

#speaker-note(target: 30)[
  Opening remarks for Slide 1.
]

#pagebreak()

= Main Topic
- Key point A
- Key point B

#speaker-note(target: 90)[
  Elaborate on key points A and B while keeping an eye on the pacing timer.
]
