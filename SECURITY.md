# Security policy

> **This repository is archived.** It no longer accepts issues, pull requests or security reports, and no fixes will be released. You are welcome to fork it; see [ARCHIVE.md](ARCHIVE.md).

Musica Mathematica runs in the browser. It has no application backend,
accounts, or remote portfolio storage.

## Report a vulnerability

Use GitHub's private vulnerability reporting option when available. If it is
unavailable, open an issue asking for a private contact channel. Leave
vulnerability details out of that public issue.

In the private report, include the affected version, browser and operating
system, steps to reproduce the problem, expected and actual behavior, and the
potential impact. Reports about data handling, exports, microphone access,
audio processing, dependencies, or static deployment are welcome.

There is no response-time commitment for alpha releases.

## Learning records

The portfolio stores written responses, factor values, derived observations,
and their source information in `localStorage`. Learners can download it as
JSON and import such a file again. An imported file is treated as untrusted: it is
limited to 8 MiB, parsed as JSON only, and passes the same validation as stored
records, so unknown fields, lessons, and out-of-range values are dropped. Its
text is only ever displayed as text. Nothing is replaced before the
learner confirms, and a failed write restores what was there.

Exports may contain personal data; clearing the app's storage does
not delete files that have already been downloaded. Unfinished answers are kept in
`sessionStorage` of the open tab until they are saved or local work is cleared. A stored record that the
app cannot read is copied to a backup key before it is replaced; clearing local
work removes that copy as well.

The Pages demo stores its example and changes under a separate key, and its
storage adapter cannot access the ordinary or legacy records. Changes to the
demo must preserve that separation; see
[Architecture](docs/ARCHITECTURE.md#portfolio-state-and-privacy).

On GitHub Pages, all project sites of one account share browser storage. Do not
enter personal data in the demo; use a separate origin for real learner records.

## Microphone and audio files

Microphone access starts with a user action and requires permission in a secure
browser context. The app requests that the browser disable audio processing,
but browsers and devices may not honor those settings.

Files are decoded in the browser. Local workers process selected samples and
microphone frames. The portfolio and its export exclude raw audio, file names,
media streams, and device identifiers. The
[audio guide](docs/LOCAL_AUDIO_METHOD.md) describes input limits and processing.

## Client code and deployment

Client source and build configuration are visible to anyone who receives the
bundle. Keep secrets, private service credentials, and privileged endpoints
out of both.

[vite.config.ts](vite.config.ts) defines the Content Security Policy of built
pages; [index.html](index.html) holds the development policy. Check the
deployed response headers as well; the HTML policy does not configure every
response. [Deployment](docs/DEPLOYMENT.md#other-static-hosts) describes the
policy and lists the host headers to set.

## Dependencies

[package.json](package.json) declares the dependencies,
[pnpm-lock.yaml](pnpm-lock.yaml) locks their versions, and
[third-party notices](THIRD_PARTY_NOTICES.md) cover the browser bundle.
Run `pnpm audit --prod` to query the registry for production dependency
advisories. Dependency updates should include a review of lockfile and bundle
changes.
