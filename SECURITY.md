# Security Policy

## Supported Versions

Security fixes are provided for the latest minor release line of **Typst Presenter**:

| Version | Supported |
| --- | --- |
| `0.7.x` (latest) | Yes |
| `< 0.7.0` | No |

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues.

Instead, report them privately using GitHub Security Advisories:

- <https://github.com/tokotoko9981/typst-presenter/security/advisories/new>

When reporting, please include:
- A description of the vulnerability and its potential impact
- Steps to reproduce (including OS, browser or Tauri desktop version, and sample input if applicable)
- Any suggested mitigation or patch (optional)

### Response Expectations

- **Initial acknowledgement**: Within 7 days
- **Triage & status update**: Within 14 days
- **Disclosure**: Coordinated after a fix is released on GitHub Releases

## Security & Privacy Architecture

- **Local-only execution & update checks**: Typst Presenter processes slides, speaker notes, timer state, and annotations strictly locally in the browser (`IndexedDB` / `BroadcastChannel`) or on the local desktop machine, and never transmits telemetry, usage analytics, personal data, or user presentation content to external servers. On startup (and when manually requested), the desktop app only reads `latest.json` from GitHub Releases to check for updates; downloading, installing, and restarting update binaries occur only after explicit user approval. The Web/PWA build and offline environments make no update network requests.
- **Minimal Tauri permissions**: Desktop capabilities (`src-tauri/capabilities/`) follow least privilege and restrict native dialog and filesystem access to explicit user actions.
- **Code signing policy**: See the [Code signing policy](./README.md#code-signing-policy) section in `README.md` and [docs/SIGNPATH_APPLICATION.md](./docs/SIGNPATH_APPLICATION.md).
