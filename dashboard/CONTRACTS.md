# Dashboard interface contract (v4)

The binding interface between all dashboard modules. Spec: `student_coding_progress_dashboard_v4.yaml`.
Work plan: `tasks.yaml`. If something you need is missing here, add it *inside your own module* and
report it; do not change another module's file.

## 1. Build and module pattern

- Source lives in `dashboard/src/`. `node dashboard/build.mjs` inlines `src/styles.css` and every JS
  file listed in `build.mjs` (fixed order) into `dashboard/index.html`, the only deliverable.
- No ES modules, no `import`, no `require` inside `src/`. Every file is a plain script:

```js
(function (DD) {
  'use strict';
  // ... private helpers ...
  DD.moduleName = { /* public API */ };
})(globalThis.DD = globalThis.DD || {});
```

- Node tests (`node --test dashboard/tests/`) load modules with `require('../src/<file>.js')`; after that
  `globalThis.DD` holds the API. Modules that need the DOM (`charts`, `ui-*`) only touch `document`
  inside functions, never at load time.
- Forbidden everywhere: `fetch`, `XMLHttpRequest`, `WebSocket`, `navigator.sendBeacon`, `<link>`/`<script src>`,
  remote fonts/images, `eval`, `new Function`, `innerHTML` with imported data. Imported names, labels, titles
  and code are untrusted text: use `DD.util.h()` / `textContent`, or `DD.util.escapeHtml()` when building HTML strings.
- All user-visible text is Dutch (Belgium). Use the spec's literal labels where given.
- Use "tijdens geplande lessen" / "buiten geplande lesmomenten" / "lescontext onbekend". Never "thuis",
  "huiswerk", "zelfstandig", "studietijd" (except in the negation "geen gemeten studietijd").

Build order: `util, motion, csv, zip, xlsx, planner, importer, calendar, analytics, feedback, pdf, charts, report, ui-import,
ui-settings, ui-analysis, ui-report, ui-method, app`.

## 2. `DD.util` (src/util.js — foundation, already written)

Time (all local = Europe/Brussels, via `Intl`, works offline):
- `localParts(ms) -> {date:'YYYY-MM-DD', time:'HH:MM:SS', weekday:1..7 (1=ma), hour, minute, second}`
- `localDate(ms) -> 'YYYY-MM-DD'`
- `localToEpoch(date, time='00:00') -> ms` (Brussels wall clock to epoch; handles DST)
- `startOfDay(date) -> ms`, `addDays(date, n) -> date`, `daysBetween(a, b) -> int` (b minus a),
  `dateRange(a, b) -> [dates]` (inclusive), `isoWeekday(date) -> 1..7`, `isoWeek(date) -> 'YYYY-Www'`
- `parseTimestamp(str) -> {ms, hasOffset} | null`. Accepts `2026-10-19 11:50:25 +0200`, ISO 8601 with
  `Z`/`±HH:MM`; without an offset, the time is read as Brussels wall clock and `hasOffset:false`.
- `todayDate() -> 'YYYY-MM-DD'`

Formatting (nl-BE): `fmtDate(date)` ("ma 26 okt 2026"), `fmtDateShort(date)` ("26/10"), `fmtTime(ms)`
("11:15"), `fmtDateTime(ms)`, `fmtMinutes(seconds)` ("122 min", rounds once), `fmtSeconds(seconds)`
("122 min 18 s"), `fmtFraction(num, den)` ("43 van 53 (81 %)"; den 0 gives "0 van 0"), `weekdayName(1..7)`,
`statusLabel(status)`, `contextLabel('inside'|'outside'|'unknown')`.

Misc: `h(tag, attrs, ...children)` (safe DOM builder; strings become text nodes; `attrs` may hold `class`,
`on<Event>` functions, `aria-*`, `dataset`), `escapeHtml(s)`, `median(nums)`, `sum(nums)`,
`uniq(arr)`, `sortedDates(arr)`, `hashString(s) -> 8-hex FNV-1a`, `sanitizeFilenamePart(s)`,
`download(filename, Blob|Uint8Array|string, mime)`, `uid(prefix)`, `clone(obj)` (JSON deep copy).

Constants: `DD.util.TZ`, `DD.util.CONTEXTS = ['inside','outside','unknown']`,
`DD.util.STATUSES = ['accepted','incorrect_result','syntax_or_compilation_error','runtime_error','unknown_status']`.

## 3. Import (`DD.csv`, `DD.zip`, `DD.importer`)

```text
DD.csv.parse(text, {delimiter?}) -> {header:[string], rows:[{[col]:string}], delimiter, errors:[{line,message}]}
   RFC 4180, BOM-stripped, CRLF/LF, quoted fields with embedded newlines/quotes, auto-detects , ; \t.

DD.zip.open(arrayBufferOrUint8Array, {maxEntries=200000, maxTotalUncompressed=2 GiB, maxRatio=200})
   -> Promise<ZipArchive>
ZipArchive = {
  entries: [{name, size, compressedSize, method, isDirectory, unsafe:boolean, unsafeReason}],
  has(name) -> bool,
  readBytes(name) -> Promise<Uint8Array>,       // lazy, method 0 (stored) and 8 (deflate)
  readText(name) -> Promise<string>,            // UTF-8
  warnings: [string]
}
   Uses DecompressionStream('deflate-raw') (browser and Node ≥18). Rejects path traversal (`..`, absolute,
   drive letters, backslashes normalised) by marking entries unsafe and refusing to read them; enforces
   size/ratio limits while inflating (ZIP bomb guard). Supports ZIP64 central directory when needed.

DD.importer.fromRows(rows, {memberNames:Set<string>, sourceName}) -> Dataset
DD.importer.fromArchive(zipArchive, {onProgress?}) -> Promise<Dataset>   // finds info.csv (root or one level deep)
DD.importer.fromMappedCsv(rows, columnMapping, {sourceName}) -> Dataset  // secondary CSV source
DD.importer.applyClassMapping(dataset, config) -> void                    // (re)suggests class_ids; keeps manual overrides
DD.importer.setStudentClass(dataset, studentId, classIds, status) -> void // manual override
```

```text
Dataset = {
  sourceName, importedAt: ms,
  attempts: [Attempt],                 // sorted by ms, then submission_id; real events only
  placeholders: [Placeholder],
  students: {[student_id]: Student},
  exercises: {[exercise_id]: Exercise},
  detectedLabels: {[label]: studentCount},
  validation: {
    archiveMembers, pythonMembers, records, attempts, placeholders,
    invalidRows: [{line, reason_nl}], missingFiles: [filename], duplicateSubmissionIds: [id],
    conflictingSubmissionIds: [id], unknownStatuses: {[raw]: count}, timestampsWithoutOffset: n,
    firstEventMs, lastEventMs
  },
  archive: ZipArchive | null           // for lazy source viewing only; never exported
}
Attempt = { submission_id, student_id, exercise_id, ms, submitted_at_original, local_date,
            raw_status, status /* DD.util.STATUSES */, source_filename }
Placeholder = { student_id, exercise_id, source_filename, metadata_origin:'info.csv' }
Student = { student_id, name, first_name, last_name, username, email, labels:[string],
            class_ids:[class_id], mapped_status:'mapped'|'unmapped'|'ambiguous'|'excluded', manual:boolean }
Exercise = { exercise_id, title, course_path, observed_in_catalogue:true }
```

Status dictionary: `correct→accepted`, `wrong→incorrect_result`, `compilation error→syntax_or_compilation_error`,
`runtime error→runtime_error`; any other non-empty value → `unknown_status` (counted in `unknownStatuses`).
A row with empty `submission_id` or empty `status` or empty `created_at` is a placeholder, never an attempt.
`course_path` = directory part of `filename` (context metadata only).
Class suggestion: a student label equal (case-insensitive, trimmed) to a configured `class_code` or `class_id`
maps them; several matches → `ambiguous` (no class used); none → `unmapped`. `excluded` is only set manually.

## 4. Teacher config (`DD.calendar`) — JSON-exportable, never contains pupil data

```text
Config = {
  version: 4,
  classes:     [{class_id, display_name, class_code, school_year, active:true, archived:false}],
  slots:       [{slot_id, class_id, weekday:1..7, start:'HH:MM', end:'HH:MM', effective_from:'YYYY-MM-DD'|'', effective_until:'YYYY-MM-DD'|''}],
  exceptions:  [{exception_id, class_id, date, type:'cancelled'|'holiday'|'additional_lesson'|'rescheduled',
                 slot_id:''|slot_id /* cancel one slot; '' = all */, replacement_slots:[{start,end}], note:''}],
  evaluations: [{evaluation_id, class_id, title, date, start_time:''|'HH:MM', duration_minutes:null|n,
                 internal_planned_on:'', announcement_date:'', announcement_time:'',
                 status:'upcoming'|'completed'|'cancelled', change_log:[{at:ms, field, from, to}]}],
  preferences: { practice_window_days:28, evaluation_lookback_days:21, suggested_practice_days_per_week:3,
                 minimum_days_for_revisit:2, last_minute_window_days:2, cluster_gap_minutes:30,
                 activity_span_enabled:true, pre_first_submission_allowance_minutes:5,
                 include_activity_span_on_pdf:true },
  preference_limits: { <same keys>: {min, max} }      // from spec, read-only
}
```

```text
DD.calendar.defaultConfig() -> Config (empty lists, spec defaults)
DD.calendar.normaliseConfig(json) -> {config, warnings:[nl]}  // import; strips unknown/personal fields
DD.calendar.validateConfig(config) -> [{level:'error'|'warning', path, message_nl}]
DD.calendar.timetableKnown(config, classId, date) -> bool
   true iff classId is configured and ≥1 slot of that class is effective on `date`
   (effective_from ≤ date ≤ effective_until, blanks open) or an additional_lesson/rescheduled exception exists that date.
DD.calendar.lessonIntervals(config, classId, date) -> {known:bool, intervals:[[startMs,endMs]], exceptions:[Exception]}
   recurring slots effective that date → apply exceptions (holiday/cancelled remove, additional/rescheduled add) →
   union + sort. Date-specific exceptions override the recurring timetable.
DD.calendar.classifyMs(config, classId, ms) -> 'inside'|'outside'|'unknown'   // start inclusive, end exclusive
DD.calendar.allocateInterval(config, classId, startMs, endMs) ->
   {inside, outside, unknown, byDate:{[date]:{inside,outside,unknown}}}   // seconds, unrounded floats; splits at local midnight
DD.calendar.reportWindow({startDate, endDate, label_nl?}) -> ReportWindow
DD.calendar.evaluationWindow(evaluation, preferences) -> EvaluationWindow
DD.calendar.logEvaluationChange(evaluation, field, newValue) -> void   // appends change_log when value differs
```

```text
ReportWindow = { kind:'dates'|'evaluation', startDate, endDate /* last included local date */,
                 startMs, endMs /* exclusive */, label_nl, provisional:boolean,
                 ambiguousDate: date|null,      // date-only announcement day
                 strictStartMs: ms|null,        // strictly-after-announcement start (exclusive bound for exact time)
                 strictExclusive: boolean,      // true: count ms > strictStartMs; false: ms >= strictStartMs
                 evaluation_id: id|null, notes_nl:[string] }

EvaluationWindow = { evaluation_id, dateOnlyEvaluation, cutoffMs /* exclusive */, lastIncludedDate,
                     lookback: ReportWindow,             // lookback days before cutoff
                     announcement: null | { date, time|null, dateOnly, ambiguousDate|null },
                     report: ReportWindow | null,        // inclusive descriptive window from announcement; null without announcement
                     validation: [{level, message_nl}] }
```

Rules: date-only evaluation → `cutoffMs = startOfDay(date)`, `lastIncludedDate = date-1`. Known start →
`cutoffMs = localToEpoch(date,start_time)`. Date-only announcement → report window from `startOfDay(annDate)`,
`provisional:true`, `ambiguousDate:annDate`, `strictStartMs = startOfDay(annDate+1)`, `strictExclusive:false`.
Known announcement time → report from exact ms, `provisional:false`, `strictStartMs = annMs`, `strictExclusive:true`.
Report label for date-only: "Rapportperiode vanaf aankondigingsdatum (inclusief, tijdstip onbekend)".

## 5. Analytics (`DD.analytics`, `DD.feedback`)

```text
DD.analytics.createEngine(dataset, config) -> Engine          // caches; rebuild after data/config change
Engine = {
  config, dataset,
  classOf(studentId) -> class_id|null                         // only when mapped_status==='mapped'
  studentIds(classId) -> [id]                                 // mapped to class, not excluded; sorted by display name
  attempts(studentId) -> [ContextAttempt]                     // full history, chronological
  outcomes(studentId) -> {[exercise_id]: ExerciseOutcome}     // full history, before any window
  clusters(studentId, {gapMinutes?, allowanceMinutes?}) -> [Cluster]   // full history
  summary(studentId, ReportWindow) -> StudentSummary
  classSummary(classId, ReportWindow) -> ClassSummary
  evaluationAnalysis(classId, evaluation) -> EvaluationAnalysis
  sensitivity(studentId, ReportWindow, gaps=[15,30,45]) -> [{gapMinutes, clusters, modelledSeconds:{total,inside,outside,unknown}}]
  dataCoverage() -> {firstDate, lastDate}
}
ContextAttempt = Attempt & { context:'inside'|'outside'|'unknown', isFirstCorrect:boolean }
ExerciseOutcome = { exercise_id, firstAttemptMs, firstAttemptContext, firstAcceptedMs|null,
                    firstAcceptedSubmissionId|null, firstAcceptedContext|null, dates:[date], attemptCount }
Cluster = { student_id, local_date, index, firstMs, lastMs, count, observedSeconds,
            assumedStartMs /* firstMs - allowance */, modelledSeconds,
            alloc:{inside,outside,unknown}, singleSubmission:boolean }
```

Algorithm guarantees (spec `analytics.computations`):
- Context per attempt: `classifyMs(config, classOf(student), ms)`; unmapped/ambiguous → `unknown`.
- First observed correct = earliest `accepted` attempt per (student, exercise) over the **whole** history.
- Clusters per student per local date over all attempts (no context split); new cluster when gap > gapMinutes
  (equal stays). Modelled interval `[firstMs - allowance, lastMs]`, allocated once via `allocateInterval`;
  in a summary, clip the interval to `[window.startMs, window.endMs)`. Sum seconds; round only for display.
- `activity_span_enabled:false` → `summary.activity.enabled=false` and all modelled values `null`.

```text
StudentSummary = {
  student_id, class_id, window: ReportWindow, timetableKnown:boolean /* false if any attempt unknown */,
  attempts: {total, inside, outside, unknown, byStatus:{[status]:n}},
  announcement: null | {ambiguousDayAttempts, strictPostAttempts, firstStrictPostMs|null, firstInclusiveMs|null},
  practiceDays: {total:[date], inside:[date], outside:[date], unknown:[date]},   // a date is in a context if ≥1 attempt there
  isoWeeks: [{week, practiceDays, attempts}], gapsBetweenPracticeDays:[days], firstPracticeDate, lastPracticeDate,
  attempted: {total:[id], inside:[id], outside:[id], unknown:[id], overlapInsideOutside:[id]},  // sets; total = union
  newlyAccepted: {total:[id], inside:[id], outside:[id], unknown:[id]},                         // disjoint; first correct in window
  acceptedBeforeWindow: [id], unresolved: [id] /* attempted in window, no accepted by window end */,
  revisited: [id]                /* attempted on ≥ minimum_days_for_revisit distinct dates in window */,
  laterReviewAfterSuccess: [id]  /* submitted on a later date than its first accepted date, in window */,
  resumedWhileUnfinished: [id]   /* attempted on ≥2 dates before first acceptance or never accepted */,
  errorToAccepted: [id]          /* ≥1 non-accepted attempt before the first correct */,
  crossContext: [{exercise_id, firstAttemptContext, firstAcceptedContext|null,
                  kind:'outside_then_accepted_inside'|'inside_then_accepted_outside'|'both_contexts_not_accepted'|'both_contexts_accepted_same'}],
  dailyRows: [{date, attempts, byContext:{inside,outside,unknown}, newlyAccepted, newlyAcceptedIds:[id],
               clusters, modelledSeconds|null, modelledByContext:{inside,outside,unknown}|null, ambiguousOrder:boolean,
               isHoliday:boolean, isLessonDay:boolean}],
  activity: {enabled, gapMinutes, allowanceMinutes, clusters, singleSubmissionClusters, observedSeconds,
             modelledSeconds:{total,inside,outside,unknown}, displayMinutes:{total,inside,outside,unknown}} 
}
ClassSummary = { class_id, window, studentCount, activeStudents, students:[{student_id, summary}],
  medianPracticeDays, medianAttempted, medianNewlyAccepted, studentsWithRevisit,
  attemptsByContext:{inside,outside,unknown}, practiceDaysByContext:{inside,outside,unknown} /* student-days */,
  newlyAcceptedByContext:{inside,outside,unknown}, overlapExercises /* student-exercise pairs in both */,
  weeks:[{week, activeStudents, attempts, practiceDays}], days:[{date, activeStudents, attempts, byContext, newlyAccepted}],
  exerciseTable:[{exercise_id, title, attemptedStudents, newlyAcceptedStudents, inside, outside, unknown}],
  practiceDayDistribution:[n] /* one value per student, unsorted by identity */ }
EvaluationAnalysis = { evaluation, window: EvaluationWindow, future:boolean, elapsedDays, remainingDays,
  daysSinceAnnouncement|null, leftCensored:boolean, generalPracticeOnly:true,
  class: ClassSummary /* over lookback or report window */, strictClass: ClassSummary|null,
  thirds:[{label_nl, startDate, endDate, attempts, practiceDays}], lastMinute:{startDate, attempts, activeStudents},
  calendar:[{date, isLessonDay, isHoliday, isFuture, attempts, activeStudents, ambiguousOrder}] }

DD.feedback.select(summary, {evaluationAnalysis?, config}) -> [{rule_id, text_nl, evidence_nl}]   // max 2
```
Feedback rule ids and texts: spec `feedback.example_rules` (literal Dutch text). Never based on attempt volume or minutes.

## 6. PDF and report (`DD.pdf`, `DD.report`)

```text
const doc = new DD.pdf.Document({title:'Leerlingkaart'})   // A4 portrait; units mm; origin top-left
const p = doc.addPage()
p.text(x, y, str, {size=9, bold=false, color='#000', align='left'|'center'|'right'}) // y = baseline
p.measure(str, size, bold) -> mm;  p.wrap(str, size, bold, maxWidthMm) -> [lines];  p.fit(str,size,bold,maxW) -> truncated with '…'
p.rect(x, y, w, h, {fill, stroke, lineWidth}); p.line(x1,y1,x2,y2,{stroke,lineWidth,dash}); p.circle(cx,cy,r,{fill,stroke})
doc.toBytes() -> Uint8Array (PDF 1.4, Helvetica/Helvetica-Bold, WinAnsiEncoding, real searchable text,
                no remote resources, metadata without personal data)

DD.report.buildCardModel(engine, {studentId, window, evaluation|null, showName, pseudonym, includeActivitySpan,
                                  lens:{inside:true, outside:true}}) -> CardModel  // plain data for ONE student only
DD.report.renderPdf(cardModel) -> Uint8Array   // always exactly one page
DD.report.renderPrintHtml(cardModel) -> string // standalone A4 print document (inline CSS, no scripts)
DD.report.filename(cardModel) -> 'leerlingkaart_<classcode>_<token>_<YYYY-MM-DD>.pdf'
```

## 7. Charts (`DD.charts`, return SVGElement; colours via CSS custom properties)

```text
DD.charts.calendar({days:[{date, inside, outside, unknown, newlyAccepted, isLessonDay, isHoliday, isEvaluation,
                    isAnnouncement, ambiguousOrder, isFuture}], onDayClick?}) -> SVGElement   // weeks as rows, ma..zo
DD.charts.stackedWeeks({weeks:[{label, inside, outside, unknown, secondary?}], unitLabel_nl}) -> SVGElement
DD.charts.contextBar({inside, outside, unknown, label_nl}) -> SVGElement       // one horizontal 100 % bar with counts
DD.charts.distribution({values:[n], unitLabel_nl}) -> SVGElement               // dot histogram, no names, no ranking
DD.charts.dayTimeline({date, lessonIntervals:[[s,e]], attempts:[{ms,status,context}], clusters:[{assumedStartMs,firstMs,lastMs}]}) -> SVGElement
```
CSS variables: `--ctx-inside`, `--ctx-outside`, `--ctx-unknown`, `--st-accepted`, `--st-error`, `--mark-eval`, `--mark-ann`.

## 8. App shell and views (`DD.app`, `DD.views`)

```text
DD.state = { dataset:null, config:Config, engine:null, persistConfig:false,
             ui:{view:'import', classId:null, studentId:null, evaluationId:null, windowMode:'practice'|'evaluation'|'custom',
                 customStart:'', customEnd:'', settingsTab:'classes', filters:{} } }
DD.app.setState(patch)            // shallow-merges into DD.state.ui and re-renders current view
DD.app.updateConfig(fn)           // fn(config) mutates a clone; validates, rebuilds engine, saves if persistConfig, re-renders
DD.app.setDataset(dataset)        // applyClassMapping + rebuild engine
DD.app.navigate(viewId, uiPatch)  // view ids: import, class, student, evaluation, report, method, settings
DD.app.currentWindow() -> ReportWindow   // from ui.windowMode
DD.app.importFile(File, onProgress) -> Promise<Dataset>
DD.app.clearStudentData()  DD.app.resetSettings()  DD.app.toast(message_nl, 'info'|'warn'|'error')
DD.app.exportSettings()  DD.app.importSettings(jsonText) -> warnings  DD.app.setPersistConfig(bool)
DD.app.activeClasses() -> [class]  DD.app.render()  DD.app.rebuildEngine()
// The context bar above <main> (class, period, evaluation selectors) is rendered by app.js for
// class/student/evaluation/report views; views read DD.state.ui and DD.app.currentWindow().
DD.views[viewId] = { label_nl, render(container /* empty <main> region */, ctx /* {state, app, util:DD.util} */) }
```
View-specific CSS goes in your own `src/css/<name>.css` (concatenated after `styles.css`); prefix
selectors with your view (e.g. `.v-settings …`). Views re-render fully on each `setState`. Shared CSS classes (in `src/styles.css`): `.card`, `.cards` (grid),
`.stat` (`.stat-value`, `.stat-label`, `.stat-note`), `.caveat`, `.badge` (`.badge-inside`, `.badge-outside`,
`.badge-unknown`, `.badge-warn`), `.toolbar`, `.table` (wrap in `.table-wrap`), `.tabs`/`.tab[aria-selected]`,
`.form-grid`, `.field`, `.btn`, `.btn-primary`, `.btn-danger`, `.muted`, `.empty`, `.method-note`
(`<details>` with calculation explanation), `.grid-2`.
Every number with a percentage shows numerator, denominator and window. Every signal has a `.method-note`.
