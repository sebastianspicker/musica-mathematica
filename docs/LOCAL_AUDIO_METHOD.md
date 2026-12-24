# Local audio guide

Audio input lets students examine short recordings in Recorded-Onset
Hypotheses, Chord Hypotheses, and Time-Varying Timbre. This guide explains what
the browser processes, which results it produces, and what those results mean.

## Scope

The audio path describes short recordings through signal features and ranked
musical hypotheses. It does not archive recordings, produce calibrated
measurements or scores, assess performers, or provide low-latency monitoring.
Synthetic input remains the default. A learner must explicitly choose
microphone or file input in one of the three lessons that supports audio.

## Data flow

```text
synthetic fixture
  -> deterministic lesson evaluator
  -> displayed result / optional normalized trial snapshot

microphone, after user action and browser permission
  -> MediaStream track
  -> all input channels mixed down to one by the browser
  -> AudioWorklet 2,048- or 4,096-sample ring frame, at most about 48 kHz
  -> credit-bounded MessagePort
  -> local Web Worker: Hann window + FFT, features of every frame collected
  -> live preview, never recordable
  -> at the end: one summary of the whole capture
  -> stop tracks, disconnect graph, terminate worker
  -> onset, tempo, and metre step on the summary
  -> displayed result / optional normalized trial snapshot

browser-decodable audio file
  -> local ArrayBuffer and AudioBuffer decode
  -> all channels averaged to one bounded mono Float32Array
  -> ownership transferred to a local Web Worker
  -> the same frames, features, and summary as for the microphone
  -> terminate worker and discard transient samples
  -> onset, tempo, and metre step on the summary
  -> displayed result / optional normalized trial snapshot
```

Application code makes no network request during this flow. Browser and
operating-system media services are still part of the learner's local platform
and remain outside the repository's control.

## Input limits and lifecycle

### Microphone

Capture starts only after a click or keyboard action, in a secure browser
context. A segment lasts from 5 through 20 seconds, with an 8-second default.
The media request sets `autoGainControl`, `echoCancellation`, and
`noiseSuppression` to `false` and requests no video. Browsers treat these as
requested constraints and may not honor them.

The UI reports a limited set of applied settings: sample rate, sample size,
channel count, the three processing flags, and latency when the browser provides
it as a number. Device ID, group ID, label, device name, and all other track
fields are excluded from analysis provenance and the learning portfolio.

The page checks for a secure context and an available microphone before it sets
anything up. Worker and AudioWorklet resources are then prepared before the app
requests the stream, and the lesson is told that a capture begins. A single
capture deadline starts when the stream is acquired. At the deadline, or when the
learner chooses "Stop and analyse", the app stops the tracks, tells the worklet to
stop accepting input, and sends an end marker over the same port that carried the
frames. The worker then returns the summary of the whole capture. If that takes
longer than one second, the app aborts the remaining resources. If the track ends
before the deadline, for example because the device was unplugged, or the system
interrupts the audio, for example for a phone call, the app finalizes the same way
and reports that the capture stopped early.

While the capture runs, the panel shows a preview of the newest frame. Only the
final summary can be recorded. "Cancel", a failure, a capture without any frame,
and a capture that stays below -60 dBFS leave no result.

Changing input mode, unmounting the component, choosing "Cancel",
encountering an error, or abandoning a request cancels capture immediately. If
permission resolves after cancellation, the returned tracks are stopped without
being attached. These paths, together with the normal deadline, all stop every
acquired track.

The browser remains responsible for the permission prompt and source choice.
Displaying the applied safe settings lets the learner see whether the browser
reported the requested processing configuration.

### Audio file

The selected file must:

- have an `audio/*` media type, or an empty type, `video/mp4`, or `video/ogg`
  together with a known audio file extension;
- have a positive size no greater than 25 MiB;
- expose a finite duration no greater than 90 seconds through the browser's
  metadata reader before full decoding begins;
- have at most 8 channels, which WAV and AIFF headers show before decoding;
- decode through the browser's `decodeAudioData` implementation, using an
  `OfflineAudioContext` at 44.1 kHz so the analysis rate does not depend on the
  output device;
- decode to a positive duration no greater than 90 seconds; and
- provide a positive selected range within the decoded audio, no longer than
  30 seconds.

The app reads the length as soon as a file is chosen, shows it, and limits the
start and length fields to the file. The file name is read only for its extension.

The checks before decoding rely on what the file and the browser say about its
length. A damaged file can state a false one; it is then decoded in full and
refused afterwards, which takes memory for a moment. Browsers offer no way to
decode only a part of a file.

An accepted media type does not guarantee codec support. All channels are averaged
into one mono signal, which discards spatial and
channel-specific phase information and may cancel out-of-phase content. Neither
the file name nor the original encoded bytes enter provenance or the portfolio.
When the app transfers the selected `Float32Array` to the worker, the array is
detached from the UI context.

The metadata check uses a short-lived local object URL, fails closed when the
browser cannot establish a finite duration, and releases the URL before the
encoded bytes are read. The decoded-duration check remains in place so metadata
and decoder results are both constrained. Cancelling the request prevents a
pending metadata or file-read stage from starting the decoder; browser Web Audio
does not expose a way to interrupt a native decode that has already begun. The
learner can cancel at any time, and an analysis that takes longer than 60 seconds
ends with an error.

## Scheduling and bounded work

For microphone input, the browser mixes all channels to one and the AudioWorklet
writes it into a ring buffer. A device running at 88.2 kHz or more would make the
frames shorter in time, so the worklet averages neighbouring samples down to about
48 kHz first. It emits a frame every half frame, so adjacent frames overlap by 50%.
The worklet begins with four worker credits. Without an available credit, it
counts a dropped frame instead of allocating another pending frame.

The worker analyzes each frame as it arrives and returns one credit per frame.
It rejects repeated or stale sequence numbers and counts gaps inferred from the
sequence. Each accepted frame carries the number of worklet drops since the
previous accepted frame, and the end marker carries the drops after the last one. The credits bound the backlog and keep feature
extraction off the UI thread, but an overloaded device can still produce gaps.

Spectral flux compares adjacent frames. If a sequence gap breaks that adjacency,
the streaming calculation resets rather than comparing frames that were not
neighbors in time. The missing frames keep an empty place in the series, so later
times stay right. The UI folds worklet drops, stale frames, and inferred
sequence gaps into the provenance dropped-frame count.

The same collector takes the frames of a file and of a capture, so both sources
return the same kind of summary: means over the sounding frames, an envelope of at
most 64 blocks, centroid and level series of at most 128 points, the level of the
quietest tenth, chord hypotheses, and three onset series with one number per frame.
A capture also publishes a preview after the first frame and after each 250 ms of
audio time.

The onset, tempo, and metre step needs only the onset series. It runs in the page
when the summary arrives, and again when the learner changes the onset threshold or
the candidate family. The audio is not needed for that and is no longer there.

The worker keeps a two-entry cache for FFT, Hann window, and scratch storage, and
returns spectrum arrays with independent ownership.

## Analysis settings

| Item | Implemented method | Test |
| --- | --- | --- |
| Frame size | 2,048 or 4,096 samples, always 2,048 for a microphone below 16 kHz; 8,192 samples for chords, whatever the learner chooses | `analysis.test.ts`, signals: chords |
| Hop size | Half the frame size (50% overlap) | `analysis.test.ts` |
| Window | Symmetric Hann window | signals: silence and summaries |
| Spectrum | Real FFT; single-sided magnitude and power arrays through the isolated `fft.js` adapter; a sine of amplitude 0.5 reads 0.5 | signals: silence and summaries |
| Waveform | At most 64 min/max/RMS blocks; raw PCM is not retained | `analysis.test.ts` |
| Silence limit | Frames below `-60 dBFS` RMS get no pitch, and they and silent chord frames are left out of every mean, range, and chord. Centroid, flatness, roll-off, periodicity, and pitch use only frames within 30 dB of the loudest. The result shows how many frames lie above the limit | signals: silence and summaries |
| Level | RMS averaged as power over the sounding frames, `10 log10`, in dBFS | signals: silence and summaries |
| Clipping | Percentage of samples with absolute value at least `0.999` | signals: silence and summaries |
| Level of the quietest tenth | Tenth percentile of 256-sample block RMS levels, in dBFS | `mapAudioEvaluation.test.ts` |
| Spectral centroid | Magnitude-weighted mean frequency; mean, range, and time of the highest value over frames within 30 dB of the loudest | signals: silence and summaries |
| Spectral flatness | Geometric-to-arithmetic mean ratio of power | signals: silence and summaries |
| Spectral roll-off | Frequency containing 85% of spectral power | signals: silence and summaries |
| Periodicity | How closely a frame repeats after one period of its pitch, 0 to 1; averaged over the frames with a pitch, within 30 dB of the loudest | signals: pitch and periodicity |
| Chroma | Spectral peaks between 60 and 5,000 Hz that exceed 1% of the strongest, frequency refined between bins, magnitude added to the nearest equal-tempered pitch class at A4 = 440 Hz; frames count by their level | signals: chords |
| Pitch | Monophonic YIN-style estimate from 50 Hz to 4,000 Hz, or to 45% of the sample rate if that is lower; the median over the frames within 30 dB of the loudest; no value when the frame is not periodic enough or the tone lies outside the range | signals: pitch and periodicity |
| Onset strength | Summed rise in magnitude from one frame to the next. It gives the position of an onset | signals: onsets |
| Onsets | Local maxima of the onset strength, at least 60 ms apart, whose accent reaches the threshold times the strongest accent. At least 40% of the magnitude must be new, or at least 10% when the rise is four times the mean of the half second on either side, as for a note over others that ring on. The time is the middle of the frame; the resolution is one hop | signals: onsets |
| Tempo hypotheses | Up to three autocorrelation peaks between 40 and 240 BPM, refined between frames, with a preference for moderate tempi: a Gaussian around 120 BPM with a width of 0.9 octaves; none with fewer than three onsets at a threshold of 0.05 | signals: tempo and metre |
| Metre hypotheses | Bars of 2, 3, 4, or 6 beats, ranked by how far the downbeats stand out from the other beats, for the best of all downbeat positions; none below 0.15. A bar of 6 belongs to the triple family | signals: tempo and metre |
| Chord hypotheses | Up to three cosine similarities ("template match") over major, minor, and no-chord templates; "No chord" when fewer than three pitch classes hold 10% of the chroma each, not counting peaks that are whole multiples of a lower peak at least 0.8 times as strong | signals: chords |

"Signals" is `src/audio/analysis/analysis.signals.test.ts`.

The accent of an onset, and with it tempo and metre, comes from a second series: the
rise since the frame before last, which does not overlap the current one, summed over
three neighbouring frames. The strength of a click in the first series depends on
where in a frame it falls, by up to a factor of two. That looks like an accent, drops
equal clicks at a strict threshold, and gives unaccented clicks a metre.

### Measured ranges

All values come from generated signals at 44.1 kHz. Recorded music is harder.

| Signal | Result |
| --- | --- |
| 19 clicks at 120 BPM, every fourth 2.5 times as strong, with and without faint hiss | 19 onsets at thresholds 0.05 and 0.35, 5 at 0.5 and 0.95 (2,048 samples) |
| Equal clicks at 80, 120, and 133 BPM | All of them at every threshold from 0.05 to 0.95 |
| Four notes of an arpeggio that ring on, ten notes over a held bass | All 4 and all 10 onsets |
| Steady tone, white noise, vibrato, tremolo of 40% | No onsets, tempo, or metre |
| Click at 0.5 s | Reported at 0.488 s (2,048 samples) and 0.511 s (4,096 samples) |
| Clicks from 60 to 164 BPM, 10 s | Error of the first tempo below 1% |
| Clicks from 172 to 200 BPM | Half the tempo comes first; at 184 BPM the test finds the full tempo second |
| Bars of 2, 3, and 4 beats, 80 to 140 BPM, downbeat 2.5 times as strong, with and without pickup, 10 s | 40 of 42 right with 2,048 samples and 38 of 42 with 4,096. The misses are bars of 2 at 130 and 140 BPM, where the bar is taken for the beat |
| Unaccented clicks from 60 to 200 BPM | No metre |
| Five kinds of tone, every semitone from 55 to 2,349 Hz; sines at 51, 3,900, and 3,951 Hz | Pitch within 20 cents |
| Sines at 46, 48, 4,200, 5,000, and 9,000 Hz | No pitch |
| All major and minor triads with roots from C2 to B5, six partials per note | Right label for all 24 in each octave |
| One bright note; C with E, E flat, G, or C sharp, six partials per note | "No chord" |
| Audio shorter than 8,192 samples, 0.19 s at 44.1 kHz | No chord hypothesis |

Known limits:

- A tone that is cut off instead of fading makes a click, which counts as an onset.
- A note that starts with the recording is not counted, because nothing comes before it
  to compare it with. Leave a moment of silence first.
- Two equal tones a few hertz apart fade to silence and back; each swell counts as an onset.
- A chord whose upper notes are exact multiples of a louder bass note, as in just
  intonation, can be read as overtones of that note and give "No chord".
- The centroid weights bins by magnitude, so broadband noise pulls it up. It leaves
  out bins more than 40 dB below the strongest one of a frame, and centroid,
  flatness and roll-off use only frames at most 30 dB below the loudest one. Room
  noise nearer to the sound than that still counts. Record close to the instrument.

The number after a tempo is its share of the listed candidates' scores, the number
after a metre is the contrast between downbeats and other beats, and the number
after a chord is the template match. None of them is a probability or an assurance
of accuracy, and they cannot be compared with each other. Chord analysis does not
recover inversion, voicing, harmonic function, non-triadic sonorities, or a
complete score. Pitch analysis is monophonic. Tempo and metre estimates can
confuse octaves, subdivisions, and metrical groupings.

## What the portfolio stores

The portfolio accepts only a normalized `TrialSnapshotV2`. Recorded-Onset
Hypotheses is the only lesson that may record an audio-derived snapshot for a
controlled comparison. In that lesson, the onset threshold or the candidate family
may change between two runs that use the same recording. Each capture and each
analysed part of a file gets a random segment id, which says nothing about the
audio or its file. A changed threshold or family keeps the id, because the step is
repeated on the same onset series. A new capture, another file or part, or another
frame size gets a new id, so a difference between two recordings can be told apart
from the effect of a setting. Chord Hypotheses and Time-Varying Timbre show microphone and
file results as additional observations; their controlled A/B trials use the
synthetic model.

An allowed audio-derived snapshot can contain:

- lesson and protocol identifiers;
- selected factor values;
- derived observables and bounded display traces;
- source kind (`microphone` or `file`), sample rate, frame size, hop size,
  calibration status, method text, a dropped-frame count, and the random segment
  id; and
- an optional learner note.

It cannot contain raw PCM, encoded audio, a `MediaStream`, an `AudioBuffer`,
device identifiers, device labels, file names, or object URLs. Sanitization
limits each lesson to 12 trials and each trial to 256 trace points. Export writes
the same sanitized derived records, never the source audio. Microphone and file
snapshots are non-deterministic and do not carry a synthetic seed. Changing the
source, file, part, frame size, or capture length discards the previous analysis.

The app does not offer raw audio as a download. Copies created separately by a
learner through another recording, upload, print, or export path are outside the
app's control.

## Calibration and interpretation

Every local audio result has calibration status `uncalibrated`.

- dBFS is measured relative to digital full scale. Converting it to SPL requires
  a calibrated acquisition chain and procedure.
- Browser-reported latency is a media setting. It is not measured acoustic,
  round-trip, network, or performer-response latency.
- The level of the quietest tenth describes the analysed samples. It is
  not a sound-level survey.
- Feature values depend on microphone placement, device processing, codec,
  channel mixing, sample rate, frame size, window, threshold, repertoire,
  articulation, and background sound.
- Tempo, metre, pitch, onset, and chord outputs carry
  `transcription-hypothesis` claims. Learners should check them by ear, against
  a score, through tapping or playing, and with alternative settings.
- Event-alignment median and IQR describe signed differences. They do not become
  a quality score, accuracy class, grade, or better-or-worse judgment.

## Browser standards and FFT dependency

The browser integration follows the interface contracts in the
[W3C Web Audio API](https://www.w3.org/TR/webaudio/) and
[W3C Media Capture and Streams](https://www.w3.org/TR/mediacapture-streams/).
Web Audio defines AudioWorklet processing and message-based coordination. Media
Capture defines permissioned `getUserMedia`, audio constraints, tracks, and
reported settings. Neither standard establishes the scientific validity of the
feature algorithms.

The production worker uses the isolated `fft.js` adapter. `package.json` and
`pnpm-lock.yaml` resolve `fft.js@4.0.4`, under the MIT license, and the production
build includes the adapter.

## What verification covers

Generated signals with known answers run through the real FFT and cover onsets,
tempo, metre, pitch, periodicity, chords, and silence. Focused tests cover queue
accounting, sample-rate reduction, input limits, sanitization, early stop, cancel,
track stopping, worker transfer and failure, and portfolio privacy. These
checks run in Node. The repository has no automated browser suite, so the
AudioWorklet, browser decoding, and worker path is not exercised in a real
browser by the automated checks.

Microphone hardware, codec availability, permission UI, applied constraints,
overload behavior, and acoustic validity vary across browsers and devices. They
require observation in the target runtime.
