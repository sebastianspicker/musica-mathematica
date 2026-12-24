# Architecture

Musica Mathematica is a static React and Vite application. Lessons, learning
records, and optional audio analysis all run in the browser. The workers and
AudioWorklet are browser assets within the application bundle, not separate
services. The application has no server, accounts, database, remote storage,
analytics, or runtime API configuration.

## System context

```mermaid
flowchart LR
  learner[Learner or instructor] --> app[Musica Mathematica browser app]
  host[HTTPS static host] -->|HTML, JavaScript, CSS, fonts| app
  app -->|validated portfolio| storage[Browser localStorage]
  app -->|sanitized JSON| download[Browser download]
  file[Exported portfolio file] -->|validated, then confirmed| app
  media[Optional microphone or audio file] -->|transient local samples| app
```

The host serves the application files. Application code does not send portfolio
or audio data back to it. Portfolio export creates a local download, and an
import reads such a file in the browser. The browser and operating system still control
media permissions and device access.

## Components and dependencies

```mermaid
flowchart TD
  main[src/main.tsx] --> app[src/app]
  app --> ui[src/ui]
  app --> curriculum[src/curriculum]
  app --> learning[src/learning]
  app --> browserAudio[src/audio/browser]
  app -->|result types and limits| analysis[src/audio/analysis]
  curriculum -->|catalog.ts only| domains[src/domains]
  domains --> curriculum
  domains --> support[src/domains/support]
  domains --> shared[src/shared]
  ui --> curriculum
  ui --> learning
  learning -->|contracts| curriculum
  browserAudio --> protocol[src/audio/protocol]
  browserAudio --> analysis
  protocol --> analysis
  analysis --> shared
```

An arrow means that the source may depend on the target. `eslint.config.mjs`
enforces these edges with layer import zones. Sibling-relative imports into
`audio/browser`, and from `audio/analysis` into `audio/protocol`, are covered as
well. Outside `src/app/` and `src/audio/browser/`, production code may not use
`import()` calls or `import()` types, which the zones cannot see. The one edge from `src/curriculum/` to
`src/domains/` is `catalog.ts`, the composition root and the only importer of
domain modules. Domains import only the curriculum contracts and registry,
`domains/support`, `src/shared/`, and their own files, never the catalog.
Learning code imports curriculum contracts and registry ports but not the
catalog. `src/shared/` is a leaf and imports neither the curriculum nor any
application layer. `src/app/` reaches domain content only through the
curriculum registry and does not import `domains`; neither do the files directly
under `src/`. `src/ui/` does not import `app`, `audio`, `domains`, or the
catalog. The audio folders do not import the curriculum, and domain code does not
import `curriculum/evidence`. A new folder under `src/domains/` is covered
without a change to the lint configuration.

| Area | Responsibility |
| --- | --- |
| [`src/shared/`](../src/shared/) | Browser-independent helpers: `numeric/` (validation, seeded random numbers) and `harmony/chroma.ts` (chord templates and scores for the model and for recorded sound). |
| [`src/curriculum/`](../src/curriculum/) | `contracts.ts` (lesson, factor and evaluation contracts, audio-analysis policy helpers, `seedForTrial`), `presentation.ts` (what a lesson looks and sounds like, as plain data), `registry.ts` (validation and `defineDomain`), `catalog.ts` (composition root), `evidence.ts` (claims and research sources), and `__golden__/evaluations.json`. |
| `src/domains/<id>/` | Eight deterministic domains, each with `lessons.ts`, `evaluators.ts`, `presentation.ts`, `model.ts`, and `index.ts`. `ensemble-dynamics` also has `config.ts`. |
| [`src/domains/support/`](../src/domains/support/) | `construction.ts` (definition builders) and `evaluation.ts` (`observable`, `result`, and `readNumber`, `readString`, `readBoolean`), `sound.ts` (helpers for scores). |
| [`src/learning/`](../src/learning/) | `stages.ts` (ordered stages); `inquiry/comparison.ts` (controlled A/B rule) and `inquiry/recording.ts` (recording blockers, factors for an attempt); `portfolio/` with `schema.ts` (persisted version 2 types, `StoragePort`, keys, limits), `aggregate.ts`, `validate.ts`, `compact.ts`, `loss.ts`, `import.ts`, `repository.ts`; and `portfolio/legacy/` (version 1 schema, validation, migration). |
| [`src/audio/analysis/`](../src/audio/analysis/) | Portable windowing, FFT-backed analysis, features, and ranked hypotheses. |
| [`src/audio/protocol/`](../src/audio/protocol/) | Worker and AudioWorklet messages and frame-sequence accounting. |
| [`src/audio/browser/`](../src/audio/browser/) | Media capture, file decoding, workers, AudioWorklet integration, and resource cleanup. |
| [`src/ui/`](../src/ui/) | Presentational React components driven by supplied state and callbacks. `figures/` draws the eight kinds of figure as SVG, `format.ts` holds shared formatters, and `workbench/types.ts` the runtime view contract. `audio/` holds the audio input controls. |
| [`src/app/`](../src/app/) | `App.tsx` (routing, focus, dialogs, layout); `portfolio/` (`portfolioStore.ts` with its hook `usePortfolio.ts`, `browserStorage.ts`, `drafts.ts`, `readImportFile.ts`, `download.ts`); `routing/hashRoute.ts`; `workbench/` (lesson controller, shown runs, and their drawings); `playback/` (player, sound output, and the plan of sounds); `audio/` (audio controllers and mapping of results to evaluations); and `demo/` (Pages-only seed and isolated storage). |

Domain logic, learning rules, and portable audio analysis do not use React, the
DOM, storage, Worker, AudioWorklet, or media APIs. Lint rejects a denylist of
browser globals, not every browser API, in these layers and in `src/ui/`, and it
rejects production imports of `*.test-helper` files. The legacy migration may
not import inquiry rules or curriculum evidence. `src/architecture.test.ts`
probes each import zone.

### Where new code goes

- A lesson goes in its domain's `lessons.ts`, with its evaluator in
  `evaluators.ts` and its drawing and sound in `presentation.ts`. The domain's
  `index.ts` registers all three. A new domain is
  added through `src/curriculum/catalog.ts`. There is no central evaluator
  switch.
- Shared curriculum types and registry validation go in `src/curriculum/`.
  Generic numeric helpers go in `src/shared/`.
- Definition and evaluation helpers shared by domains go in
  `src/domains/support/`.
- Rendering goes in `src/ui/`. A new kind of figure is a variant of `FigureSpec` in
  `src/curriculum/presentation.ts` and a drawing in `src/ui/figures/`. Stateful orchestration, routing, and browser
  adapters (storage, downloads, media) go in `src/app/` or
  `src/audio/browser/`.
- Tests are colocated as `*.test.ts(x)`. Shared test fixtures use the
  `*.test-helper.ts` suffix.

### Lesson policy lives in the curriculum

Lesson rules are data in the curriculum, not checks against lesson identifiers.
A factor may declare `audioSetting: "onsetSensitivity" | "meterBias"`. A lesson
with such factors supports controlled comparison of recorded audio, limited to
those factors, and those factors feed the audio analysis. The registry
validates the declarations. Claims and research sources come from
`src/curriculum/evidence.ts`, and the registry can check that every lesson
reference resolves. A lesson's `suggestedChange` names the setting that the task
asks for; the interface shows it first. `seedForTrial` in `contracts.ts` derives a trial's random
seed from the lesson and its factors.

## Application and lesson flow

`index.html` loads `src/main.tsx`, which mounts `src/app/App.tsx` inside React
`StrictMode`. `App` resolves the hash route, selects the lesson, loads the
portfolio through an injected storage port, and composes the Lessons and My
learning dialogs with `LessonWorkbenchController`.

Lesson routes have the form `#/labs/<domain-id>/lessons/<lesson-id>`. When a
fragment does not identify a lesson, `App` replaces it with the current valid
route.

`LessonWorkbenchController` and `useLessonController` manage factor input,
evaluation, stage actions, and optional audio requests. `LessonStageMedia` adds the
drawing and the transport. They pass a
view state to `src/ui/workbench/LessonWorkbench.tsx`. Numeric controls
can retain an invalid draft without passing it to a domain model, and native
form validation runs before a trial is recorded. A displayed audio observation
waits for current analysis instead of falling back to a synthetic result.

### Drawings and sound

A domain's `presentation.ts` holds two pure functions per lesson: `figure(factors)`
returns a `FigureSpec`, and `sound(factors, seconds)` returns a list of tones or the
reason why there is nothing to play. Neither is stored. A recorded run is drawn
again from its stored factors, so old portfolios gain the drawing without a
migration. `src/ui/figures/` turns one or two specs of the same kind into one
drawing with a shared scale. Before the prediction is committed it draws the axes
only.

The player in `src/app/playback/` schedules the tones on the audio clock and reads
the playhead from the same clock while sound is on. Tones are planned one second
ahead from animation frames; levels and frequencies are limited in `soundPlan.ts`.
Sound is off until the learner turns it on, and a hidden page pauses.

A run measured from a recording has no model figure. It shows the measured curve, and
it cannot be played back, because the sound itself is not kept.

### Stages and trials

The workbench keeps an unrecorded preview separate from recorded evidence. A
learner must commit a prediction before experimenting, and comparison requires
two compatible trials. The ordered sequence of eight stages comes from
`src/learning/stages.ts`.

### What happens when a learner changes a factor and records a run

This is the central interaction. It shows which layer each click reaches.

```mermaid
sequenceDiagram
  autonumber
  actor L as Learner
  participant ui as LessonWorkbench
  participant ctrl as useLessonController
  participant dom as Domain evaluator
  participant learn as learning/
  participant port as usePortfolio
  participant ls as localStorage
  L->>ui: Change a factor
  ui->>ctrl: updateFactor(id, value)
  ctrl->>dom: re-render: evaluatorFor(...)(factors)
  dom-->>ctrl: EvaluationOutput
  ctrl-->>ui: Unrecorded preview
  L->>ui: Click "Record Run B"
  ui->>ctrl: recordCurrentRun()
  ctrl->>learn: recordingBlocker, createTrialSnapshot, recordTrial
  learn-->>ctrl: Next LessonAttemptV2
  ctrl->>port: onAttemptChange = replaceAttempt
  port->>learn: savePortfolioDetailed (validate, compact)
  learn->>ls: setItem musicaMathematica.learning.v2
  ls--)port: storage event in other open tabs
```

Steps 2–5 run on every factor change: the new factors trigger a re-render, and
a `useMemo` calls the domain evaluator. That evaluator is a pure function looked
up through the registry, so the preview never touches storage.
At step 8, `recordingBlocker` refuses a run outside the experiment stage, or
an audio run without a fresh analysis. `recordTrial` then enforces the
12-trial cap. Saving (steps 11–12) is a React effect in `usePortfolio` that
runs whenever the portfolio object changes, not a call from the controller.
Step 13 is how a second tab learns about the write and reloads the record.

Where in the code:

- [src/ui/workbench/InquiryStage.tsx](../src/ui/workbench/InquiryStage.tsx): renders each stage with its controls, drawing, and readings.
- [src/app/workbench/useLessonController.ts](../src/app/workbench/useLessonController.ts): `updateFactor`, `recordCurrentRun`, and the other stage actions.
- [src/curriculum/registry.ts](../src/curriculum/registry.ts): `evaluatorFor`; evaluators live in `src/domains/<id>/evaluators.ts`.
- [src/learning/inquiry/recording.ts](../src/learning/inquiry/recording.ts) and [src/learning/portfolio/aggregate.ts](../src/learning/portfolio/aggregate.ts): recording rules and immutable attempt updates.
- [src/app/portfolio/usePortfolio.ts](../src/app/portfolio/usePortfolio.ts) and [src/learning/portfolio/repository.ts](../src/learning/portfolio/repository.ts): autosave, cross-tab reload, load, save, and export.

Playback advances with animation frames. Only the transport and the moving line
subscribe to it: the line follows every frame, and the transport renders when its
displayed tenth of a second changes. The drawing, comparison, and evidence are not
rendered again. If lesson rendering
fails, its error boundary can retry with the default factors without discarding
saved attempts. `App` also manages focus after lesson and stage navigation;
native dialogs restore focus when dismissed with Escape.

`src/curriculum/catalog.ts` assembles the eight domains. The registry in
`src/curriculum/registry.ts` checks identifier uniqueness, exactly three lessons
per domain, evaluator coverage, factor definitions, and evaluator output. Each
domain maps its own lesson identifiers to evaluators.

## Portfolio state and privacy

`src/learning/portfolio/` defines the version 2 records and the code that
validates, sanitizes, aggregates, and stores them through `StoragePort`. The
production browser implementation is `src/app/portfolio/browserStorage.ts`.

The stored record is one JSON document per browser profile, with this shape:

```mermaid
erDiagram
  LearningPortfolioV2 ||--o{ LessonAttemptV2 : "attempts by domain:lesson"
  LessonAttemptV2 ||--o{ TrialSnapshotV2 : "trials, newest 12"
  TrialSnapshotV2 ||--o{ ObservableRecord : "observables, max 24"
  TrialSnapshotV2 ||--o{ TracePoint : "trace, max 256"
  LearningPortfolioV2 {
    int version "always 2"
    object active "labId and lessonId"
  }
  LessonAttemptV2 {
    string labId "domain id"
    string lessonId
    string stage "one of eight stages"
    string prediction "and three more responses"
    string updatedAt
  }
  TrialSnapshotV2 {
    string id "Run A, Run B, Run 3"
    string protocolId
    string seed "optional"
    object factors "factor id to value"
    object provenance "source, method"
    string note "optional"
  }
  ObservableRecord {
    string id
    string label
    string value "number or text"
  }
  TracePoint {
    float x
    float y
    string series
  }
```

Attempts are keyed by `attemptKey(labId, lessonId)`, so each lesson has at
most one attempt; restarting a lesson replaces it. `labId` is the historical
name for the domain identifier and stays for compatibility. A trial copies its
observables, trace and provenance from the `EvaluationOutput` it was recorded
from (`createTrialSnapshot`). The types are in
[src/learning/portfolio/schema.ts](../src/learning/portfolio/schema.ts) and
[src/curriculum/contracts.ts](../src/curriculum/contracts.ts).

The normal portfolio key is `musicaMathematica.learning.v2`. When no valid
version 2 record exists, the repository can copy one valid
`ensembleCouplingLab.learning.v1` record into the corresponding Ensemble
Dynamics lesson. It leaves the legacy record in place. The `labId` field name,
both storage keys, the migration behavior, and the exported fields are
compatibility contracts.

Validation and sanitization run when records are loaded, saved, and exported.
Each lesson keeps its newest 12 trials. A trial keeps at most 256
endpoint-sampled trace points, 16 factors with required lesson factors first,
and 24 observables. Responses and notes are limited to 16,384 Unicode code
points. Observable values and provenance methods are limited to 1,024 code
points, extension factor keys and values to 512, and display labels and trace
series names to 256. Canonical identifiers are preserved.

A compact serialized portfolio may contain at most 4 MiB of UTF-8 JSON. To meet
that limit, compaction reduces traces only. Removing runs or lessons is the
learner's decision, so a portfolio that is still too large is not saved, and the
UI asks for an export. The UI reports compaction and storage failures.
If stored JSON is larger than 8 MiB, the app leaves the original value untouched,
disables automatic persistence, and displays recovery guidance. If a stored
version 2 record cannot be read, the repository first copies it to
`musicaMathematica.learning.v2.backup` and shows a notice before starting a
new portfolio; when that copy cannot be written and read back, it behaves as
for oversized data. The same one-slot copy is made before a load rewrites a
record, for example to drop attempts for lessons this build does not know; if
that copy cannot be kept and the rewrite would drop anything, the original stays
untouched and automatic saving is turned off. An older version 1 record that
cannot be migrated is left in place, reported, and offered for download. An
unknown active lesson falls back to the default lesson instead of discarding
the other attempts, and an unreadable attempt, active or not, is left out on its
own while the copy keeps the original. Readings, fields and answers this version
does not know count as left out as well. Clearing local work also removes the copy.

Each tab holds the portfolio in memory and saves the whole record. A tab
reloads the record when another tab writes one of the app's keys (the browser
`storage` event), keeping its own current lesson, so a later save does not
discard work saved in another tab. A reload only reads. If a tab cannot open
everything another tab stored, it keeps its own work and turns automatic saving
off. If both tabs changed the same lesson and neither version goes on from the
other, the tab that saves later keeps its version, copies the stored record to
the backup slot first and says so; without room for that copy it stops saving.

Unfinished answers and notes are not part of the portfolio. `drafts.ts` keeps them in
`sessionStorage` under `musicaMathematica.drafts.portfolio` or `.demo`, for this tab
only, until they are saved, the lesson is restarted, or local work is cleared.

### Import

An import reads a file in three steps, and the first two store nothing:

1. `readPortfolioFile` limits the file to 8 MiB, parses it, and runs the validation
   used for stored records. It also reads a version 1 record. It reports what the
   file holds that this build cannot keep.
2. `planPortfolioImport` compares each lesson with the one here: new, the same, a
   continuation of the work here, or in conflict with it. Conflicts are never
   selected by default. The learner chooses whole lessons; attempts are not merged.
3. `commitPortfolioImport` writes the result once. When it replaces work, the complete
   current portfolio goes to the backup slot first. If that copy cannot be kept, the
   learner must download it before the import can go on. An import that would exceed the size limit is
   refused instead of shortened, and a failed write leaves everything as it was.

If another tab saves while the list is open, the list is worked out again. In the demo,
an import goes to the demo portfolio only.

Portfolio records never contain raw audio, encoded files, file names, media
streams, object URLs, or device identifiers.

The GitHub Pages build injects the adapter in `src/app/demo/`. It creates a
schema-valid 90 to 120 BPM comparison with the production evaluator and stores
it under `musicaMathematica.demo.learning.v2`. The adapter hides both normal and
legacy keys. Reading, editing, or resetting the demo therefore cannot read,
migrate, overwrite, or clear a learner's normal portfolio.

## Local audio flow

```mermaid
flowchart LR
  mic[Microphone after user action] --> worklet[AudioWorklet ring buffer]
  worklet -->|credit-bounded frames| worker[Web Worker]
  file[Browser-decodable file] -->|bounded mono selection| worker
  worker --> analysis[Portable signal analysis]
  analysis --> derived[Derived features and hypotheses]
  derived --> mapping[App audio-to-evaluation mapping]
  mapping --> result[Display and permitted trial snapshot]
```

A microphone capture lasts from 5 through 20 seconds. An audio file must have
an `audio/*` media type, occupy no more than 25 MiB, and decode to no more than
90 seconds. The selected range may be at most 30 seconds. Analysis uses frames
of 2,048 or 4,096 samples with 50% overlap. Credits on the worklet connection
prevent an unlimited backlog. The provenance dropped-frame total covers stale
frames and sequence gaps, while the expensive analysis stays off the UI thread.

Only Recorded-Onset Hypotheses can save an audio-derived controlled-comparison
snapshot. Chord Hypotheses and Time-Varying Timbre show audio results as an
additional observation; their controlled portfolio trials remain synthetic. Two runs
are comparable only when they carry the same recording identifier, a random value
that says nothing about the file.
The [audio guide](LOCAL_AUDIO_METHOD.md) describes the algorithms, cleanup,
privacy rules, and limits on interpretation.

The mapped result reaches the lesson through `setAudioEvaluation` in
`useLessonController`. While the input mode is microphone or file, it replaces
the synthetic evaluation, and recording then follows the sequence above.

Where in the code:

- [src/app/audio/AudioInputController.tsx](../src/app/audio/AudioInputController.tsx) and [src/app/audio/audioInputAnalysis.ts](../src/app/audio/audioInputAnalysis.ts): `startMicrophoneAnalysis` and `analyzeFileSelection`, request gating, and cleanup.
- [src/audio/browser/fileInput.ts](../src/audio/browser/fileInput.ts): file checks and `decodeAudioSelection`.
- [src/audio/browser/worklets/captureProcessor.ts](../src/audio/browser/worklets/captureProcessor.ts): the AudioWorklet ring buffer.
- [src/audio/browser/workerClient.ts](../src/audio/browser/workerClient.ts) and [src/audio/browser/analysisWorker.ts](../src/audio/browser/analysisWorker.ts): both sides of the Web Worker connection.
- [src/audio/analysis/analysis.ts](../src/audio/analysis/analysis.ts): portable signal analysis and hypotheses.
- [src/app/audio/mapAudioEvaluation.ts](../src/app/audio/mapAudioEvaluation.ts): `localAudioToEvaluation`, for a finished segment and for the preview of a running capture.

## Builds and deployment

`pnpm build` runs `vite build` without a separate type-check, and writes an
origin-root bundle to `dist/`. `pnpm typecheck` covers the type-checking. `pnpm build:pages` runs Vite in `pages` mode, sets the base to
`/musica-mathematica/`, makes application, worker,
worklet, icon, and font assets aware of that base, adds the link preview tags, and enables isolated demo storage.

```mermaid
flowchart LR
  src[Repository]
  subgraph local [Developer machine]
    verify["pnpm verify"]
    dist["dist/ (origin root)"]
  end
  subgraph ci [ci.yml]
    civerify["pnpm verify on Node 22 and 24"]
  end
  subgraph pages [pages.yml, manual]
    checks["lint, typecheck, test:unit"]
    pbuild["pnpm build:pages"]
    deploy[deploy job]
  end
  site[GitHub Pages site]
  host[Any HTTPS static host]
  src --> verify -->|pnpm build| dist -->|copy files| host
  src -.->|pull request, push to main, or dispatch| civerify
  src -.->|workflow_dispatch| checks --> pbuild -->|Pages artifact| deploy --> site
```

On pull requests, pushes to `main`, or manual dispatch, CI installs the frozen
lockfile with Node 22 and Node 24 and runs `pnpm verify`. The GitHub Pages workflow is
manual and restricted to the default branch. It runs `pnpm lint`,
`pnpm typecheck` and `pnpm test:unit`, then builds, uploads and deploys the
Pages artifact. Pushes to other branches start no workflow, so run `pnpm verify`
before a change. Only the
deploy job receives Pages and identity-token write permissions. Repository
settings, the live origin, response headers and cache behavior remain part of
the deployment environment.
`index.html` includes a meta Content Security Policy for Vite development, with
loopback WebSocket access and inline styles. Production builds replace it with a
stricter one (`vite.config.ts`). A deployed host should also send the headers
listed in [DEPLOYMENT.md](DEPLOYMENT.md#other-static-hosts).

Where in the code: [vite.config.ts](../vite.config.ts) (both build modes),
[.github/workflows/ci.yml](../.github/workflows/ci.yml),
[.github/workflows/pages.yml](../.github/workflows/pages.yml), and
[src/main.tsx](../src/main.tsx), which switches to demo storage when
`vite.config.ts` defines `VITE_DEMO_MODE` as `true` for the Pages build.
[DEPLOYMENT.md](DEPLOYMENT.md) covers running the Pages workflow and forks.

## Stable contracts and extension points

Changes to the following values need focused tests and an explicit compatibility
or migration decision:

- route, domain, lesson, protocol, claim, factor, and input-mode identifiers;
- factor bounds, select options, and protocol identifiers, because stored
  trials whose values fall outside the current definitions are dropped on load
  (`src/curriculum/compatibility.test.ts` freezes them);
- `LessonDefinition`, `EvaluationOutput`, storage keys, portfolio version 2,
  trial and trace caps, export fields, and legacy migration behavior;
- audio frame sizes, input limits, queue capacity, and worker and AudioWorklet
  messages; and
- the origin-root and project-subpath asset assumptions of the two build modes.

See "Where new code goes" above for placement. New storage, media, or download
behavior belongs behind a port or browser adapter rather than in domain or
learning code.

## What local verification covers

Tests are colocated with the code they cover and run in Vitest's Node
environment. [CONTRIBUTING.md](../CONTRIBUTING.md) lists the commands and what
each runs. Golden files pin evaluator output
(`src/curriculum/__golden__/evaluations.json`, compared with a relative
tolerance of 1e-6 because floating-point results differ across platforms) and
the exported portfolio JSON (`src/learning/portfolio/golden-json.test.ts`). An
intentional model change regenerates the evaluator golden file with the command
in CONTRIBUTING, and that diff is reviewed as a behavior change. The unit tests
also check asset URLs in the Pages build and the policy in both builds.

Local automated checks cannot establish browser permission behavior, microphone
hardware behavior, codec availability, applied media constraints, deployed
response headers, or the state of the live Pages site. The application also does
not provide accounts, remote storage, course authoring, LMS integration,
grading, calibrated measurement, complete transcription, or validated
assessment. [Scientific Basis](SCIENTIFIC_BASIS.md) explains how its outputs
should be interpreted.
