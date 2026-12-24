# Musica Mathematica

> **Archived research example.** This repository is no longer maintained and is provided "as is", without warranty or support. It addresses the research question of how the mathematics of music can be taught through interactive, browser-local experiments (24 lessons). **Alternatives:** [Chrome Music Lab](https://musiclab.chromeexperiments.com/), [music21](https://music21.org/). See [Alternatives](#alternatives).

Explore the mathematics of music through 24 interactive lessons. Change a tempo,
compare tuning systems, build a rhythm, or test how a model ensemble responds
to delay. Make a prediction, change one factor, and compare what happens.

> _Claude was used to polish and proof-read the code and documentation of this repository._

<details>
<summary>Status and limitations</summary>

**Project status: archived research example.** Musica Mathematica addresses the research
question of how the mathematics of music can be taught through interactive, browser-local
experiments (24 lessons). It is no longer maintained and is provided "as is". Review the
scientific basis and test any changes before reuse. Responsibility for adapting it lies
with you; classroom effectiveness has not been established.

**Disclaimer.** Mathematical model outputs and uncalibrated audio
observations are not student assessments or measures of performer quality.
They do not establish learning outcomes or musical ability. You are
responsible for interpretation, lesson suitability and permission to use
recordings.

</details>

Musica Mathematica is designed for music students and teachers, with synthetic
examples in every lesson and optional microphone or audio-file analysis in
three lessons. It runs in your browser, without an account or backend. Your
learning record stays in that browser unless you export it.

This is a teaching tool. Its results describe mathematical models and
uncalibrated audio observations; they do not grade musical performance.

[Run locally](#run-locally) · [Screenshot tour](#screenshot-tour) ·
[Pages demo](#github-pages-demo) · [Contribute](CONTRIBUTING.md)

```mermaid
flowchart LR
  Question[Choose a musical question] --> Prediction[Write a prediction]
  Prediction --> Model[Change one model factor]
  Model --> Compare[Compare results and reflect]
  Compare --> Portfolio[Keep or export a browser-local record]
```

## Screenshot tour

The tour uses the Pages demo with synthetic example data.

### 1. Start with a question

Each lesson starts with a musical question and a model to explore it.
Write a prediction before revealing the model results.

![From BPM to Period lesson introduction, showing the inquiry stages and the button to start a prediction](docs/assets/screenshots/workbench-overview.png)

### 2. Change one thing

Record a baseline, then adjust a factor. Here, Run A uses 90 BPM and the
unrecorded preview uses 120 BPM. The beat period changes from about 0.667 to
0.500 seconds while beats per bar stays at four.

![Experiment stage with the locked prediction, the beats of recorded Run A at 90 BPM drawn above a dashed preview at 120 BPM, and the tempo setting beside them](docs/assets/screenshots/experiment.png)

### 3. Compare and explain

The comparison keeps both recorded runs and their units visible. Each lesson
draws its own model, and both runs share one scale. Red marks only what
changed and its effect. Most lessons can also be heard. Continue
with an explanation, a listening or performance activity, and a reflection on
what the model can tell you.

![Controlled comparison of 90 and 120 BPM, showing beats of 0.667 and 0.500 seconds and unchanged beats per bar](docs/assets/screenshots/controlled-comparison.png)

### 4. Explore another idea

Open **Lessons** to browse all eight domains. **My learning** lets you return
to saved inquiries and export or import your portfolio. **Present** in the
header fits one stage to a projector screen; Escape ends it.

![Lesson index with one row per domain, its foundation, model, and critique lessons, and the stage reached in each](docs/assets/screenshots/curriculum.png)

## What you can explore

Each domain has a foundation lesson, a model lesson, and a critique lesson.

| Domain | Foundation | Model | Critique |
| --- | --- | --- | --- |
| Phase & Proportion | From BPM to Period | Polyrhythm Return Times | Phase on the Circle |
| Ensemble Dynamics | Lock-In and Order | Delay, Jitter, and Topology | External Pulse or Peer Adaptation |
| Rhythm & Metre | Cycles and Euclidean Rhythm | Autocorrelation, Spectrum, and Metre | Recorded-Onset Hypotheses |
| Pitch & Tuning | Ratios, Logs, and Cents | Temperaments and Commas | Timbre Changes Consonance |
| Harmony & Geometry | Pitch-Class Symmetry | Tonnetz and Voice-Leading | Chord Hypotheses |
| Timbre & Acoustics | Resonance, Modes, and Partials | Fourier, Windows, and Aliasing | Time-Varying Timbre |
| Probability & Form | Seeded Chance | Markov Memory | Entropy, Surprisal, and Form |
| Measurement & Inference | Provenance and Uncertainty | Recovering Parameters | Compare Without Grading |


The [curriculum guide](docs/MUSICA_MATHEMATICA_CURRICULUM.md) describes the
activities, prerequisites, and teaching limits. Every lesson follows eight
stages: orient, predict, experiment, compare, explain, perform, transfer, and
debrief.

## Run locally

Use Node.js `^22.13.0` or `>=24` and pnpm `11.6.0`.
If `pnpm` is not on your path, install it with
`npm install --global pnpm@11.6.0`. Node.js 25 and later no longer bundle
Corepack, so `corepack enable` works only on older Node.js releases.

```sh
git clone https://github.com/sebastianspicker/musica-mathematica.git
cd musica-mathematica
pnpm install --frozen-lockfile
pnpm dev
```

Open the address Vite prints, normally <http://127.0.0.1:5173/>.
No environment file, API key, database, or external service is needed.

To build for a static host at the origin root:

```sh
pnpm build
```

Serve the contents of `dist/` over HTTPS. Lesson URLs use fragments such as
`#/labs/phase-proportion/lessons/from-bpm-to-period`, so lesson navigation
does not need server-side route handling.

## GitHub Pages demo

The interactive demo is built for
[the project's Pages address](https://sebastianspicker.github.io/musica-mathematica/).
Publishing is manual. If the site is unavailable, use the local preview or
follow the [deployment guide](docs/DEPLOYMENT.md).

The demo opens **From BPM to Period** with a prediction and two recorded runs
at 90 and 120 BPM. You can change factors, try other lessons, and reset the
example through **My learning**. The note **demo data only** at the foot of the page
identifies this mode. Demo changes use separate browser storage from ordinary
learner records.

To preview the demo locally, see
[Contributing](CONTRIBUTING.md#preview-the-pages-demo). The
[deployment guide](docs/DEPLOYMENT.md) covers the manual Pages workflow and
forks.

## Your data and audio

The portfolio saves your predictions, notes, inputs, and results in browser
storage. It keeps up to 12 trials per lesson and 256 chart points per trial.
**My learning** offers JSON export, import, and clearing. An import lists the
lessons in the file and changes nothing until you confirm. A lesson that would
replace different work of yours is not selected, and the version it replaces is
kept in the browser. Answers you have not saved yet stay in the open
tab, also after a reload. If saving fails, the app continues in
memory and displays a notice. Export before leaving to keep that work. Open tabs
stay in sync: when one tab saves, the others reload the record. If two tabs
change the same lesson, the app keeps one version, stores the other as a copy,
and says so. If saved data
cannot be read, the app keeps a copy in the browser, says so, and starts a new
portfolio; clearing local work removes that copy.

Recorded-Onset Hypotheses, Chord Hypotheses, and Time-Varying Timbre accept
optional microphone or file input. Audio is processed locally. Raw audio, file
names, and device identifiers are excluded from portfolio storage and export.

Microphone capture requires browser permission and a secure context, and lasts
5–20 seconds. Files must have an `audio/*` media type, be at most 25 MiB, and
decode to at most 90 seconds; an analysis selection can cover at most 30 seconds.
Codec support depends on the browser. See the [audio method](docs/LOCAL_AUDIO_METHOD.md)
for processing details and interpretation limits.

## Limits

- This is a teaching notebook, with no accounts, course administration,
  automatic grading, or remote collaboration.
- Audio estimates can be ambiguous or wrong. Pitch estimation is monophonic;
  dBFS is not sound pressure level, and chord labels are hypotheses. The
  [audio method](docs/LOCAL_AUDIO_METHOD.md) lists the measured error ranges.
- Support for particular browser versions, codecs, and microphone devices has
  not been established.
- Formal accessibility conformance and classroom effectiveness have not been
  established.

The [scientific basis](docs/SCIENTIFIC_BASIS.md) explains how the models work
and how to interpret their results.

## Development and documentation

[Contributing](CONTRIBUTING.md) lists the commands, verification steps, and the
browser and screenshot workflow. `pnpm verify` is the check to run before a
change.

- [Architecture](docs/ARCHITECTURE.md): module layout, what happens when a
  learner records a run, the stored data model, browser audio, and the build
  and deploy pipeline, with diagrams.
- [Product guide](PRODUCT.md): audience, lesson workflow, and design choices.
- [Performance checks](docs/PERFORMANCE.md): workloads and benchmark commands.
- [Security policy](SECURITY.md): data handling and vulnerability reporting.
- [Changelog](CHANGELOG.md): user-visible changes.

## Alternatives

These projects are maintained and cover similar ground.

| Project | What it is | Type | Link |
| --- | --- | --- | --- |
| Chrome Music Lab | Browser music experiments by Google | free web | <https://musiclab.chromeexperiments.com/> |
| music21 | Python toolkit for computational musicology | open source | <https://music21.org/> |

## License

No project license has been selected; the package is marked `UNLICENSED`.
See [third-party notices](THIRD_PARTY_NOTICES.md) for dependency and font
attribution. The build includes these notices in `third-party-licenses.txt`.
