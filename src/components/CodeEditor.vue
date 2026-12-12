<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch, handleError } from 'vue'

import { useFileStore } from '@/stores/fileStore'
import { useThemeStore } from '@/stores/themeStore'
import { useEditorSettingsStore } from '@/stores/editorSettingsStore'
import { useProjectSettingsStore } from '@/stores/projectSettingsStore'
import { useEditorStateStore } from '@/stores/editorStateStore'
import { runUserCode, type RunOptions } from '@/sandbox/hostBridge'
import { getExampleCode } from '@/api/examples'
import { themes, buildMonacoThemeData, monacoThemeName } from '@/theme/themes'
import { resolveSpecifierCandidates, listImportSpecifiers } from '@/api/scriptResolution'
import { FILE_TREE_DRAG_MIME, scriptTypeForFile, TEXT_MONACO_LANGUAGE } from '@/utils/fileTypes'
import { releaseButtonFocus } from '@/utils/releaseButtonFocus'
import { configureLanguageServices, installExtraLib, languageSupportFor, type EditorLanguageSupport } from '@/languages/monacoLanguages'
import { installTextMateHighlighting } from '@/languages/textmateHighlighting'
import { installSemanticHighlighting } from '@/languages/semanticHighlighting'
import { installQuickInfoHover } from '@/languages/quickInfoHover'
import { installFloatingWaitMarkers } from '@/languages/floatingWaitMarkers'
import CollapsiblePane from './CollapsiblePane.vue'
import { setColorTable } from '@/assets/code-completion/monaco-colors'
import { setKnownAssets } from '@/assets/code-completion/monaco-assets'
import type { NamedAsset } from '@/api/fileNames'

// CodeMirror
// import { Codemirror } from 'vue-codemirror'
// import { javascript } from '@codemirror/lang-javascript'
// import { completions } from '@/assets/code-completion/codemirror-completions'
// import { wordHover } from '@/assets/code-completion/codemirror-completions'

// import { nord } from '@fsegurai/codemirror-theme-nord'
// import { oneDark } from '@codemirror/theme-one-dark'
// const js = javascript()

// Monaco
// TODO:
//	- Theme
//	- Add commentary next to prop/method suggestions?
//	- Completions for formatting forever/repeat/etc., not just suggestions
//	- Look into disabling wordBasedSuggestions when accessing object properties (just check
//	  if previous char is a dot?)
//	- Move completion setup/logic into its own file
//	- Hover tips, explanation of classes/libs
import { CodeEditor, useCodeEditor, type EditorOptions } from 'monaco-editor-vue3'
import * as monaco from 'monaco-editor'
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker'
import cssWorker from 'monaco-editor/esm/vs/language/css/css.worker?worker'
import htmlWorker from 'monaco-editor/esm/vs/language/html/html.worker?worker'
// Monaco's ts.worker plus semantic classifications (see tsSemantic.worker.ts)
import tsWorker from '@/languages/tsSemantic.worker?worker'

// Instantiated up here rather than beside the other stores below, because
// editorOptions (immediately after) reads from this one and is itself needed
// before the first render.
const editorSettingsStore = useEditorSettingsStore()
const projectSettingsStore = useProjectSettingsStore()

// Whatever the settings panel currently has set, in the shape Monaco wants.
// Kept as one place both the initial mount (via :options below) and the live
// watcher further down read from, so a setting can't apply correctly on
// mount but not on change, or vice versa.
const settingsEditorOptions = computed(() => ({
  fontSize: editorSettingsStore.settings.fontSize,
  wordWrap: (editorSettingsStore.settings.wordWrap ? 'on' : 'off') as 'on' | 'off',
  lineNumbers: (editorSettingsStore.settings.lineNumbers ? 'on' : 'off') as 'on' | 'off',
}))

const editorOptions = computed<EditorOptions>(() => ({
  ...settingsEditorOptions.value,
  minimap: { enabled: false },
  automaticLayout: true,
  // Monaco otherwise re-derives tab width from each model's own content the
  // moment it's attached, which would quietly override the configured tab
  // size for any file whose existing indentation disagrees with it (see
  // applyModelSettings, which is what actually sets it).
  detectIndentation: false,
  // Suggestion/hover/parameter-hint widgets position as `fixed` (viewport-
  // relative) instead of being clipped to the editor's own container. Lets
  // #code-pane use its normal overflow:hidden — needed because Monaco's
  // internal .overflow-guard div never actually shrinks below a few px even
  // when the pane is dragged fully closed, and overflow:visible let that
  // sliver bleed out over the splitter, blocking it.
  fixedOverflowWidgets: true,
  // Monaco's default leaves this to the theme, and standalone themes can't
  // turn it on. See semanticHighlighting.ts.
  'semanticHighlighting.enabled': true,
  // Someone else's public project (see fileStore's readOnly). Monaco's own
  // read-only mode still allows selecting, copying, find and go-to, and shows
  // this message when someone tries to type.
  readOnly: fileStore.readOnly,
  readOnlyMessage: {
    value: authStore.isAuthenticated
      ? "This project belongs to someone else. Use **Duplicate** in the top bar to make a copy you can edit."
      : "This project belongs to someone else. Sign in to duplicate it into a copy you can edit.",
  },
}))

// Define a Monaco theme for every app palette, sourced from the same
// data that drives the app's CSS variables (src/theme/themes.ts).
for (const palette of themes) {
	monaco.editor.defineTheme(monacoThemeName(palette.id), buildMonacoThemeData(palette))
}
// Swaps Monaco's Monarch tokenizer for VSCode's TextMate grammars, which emit
// the token names the themes above color, then layers the TS language
// service's own classifications over them, under the same names.
installTextMateHighlighting()
installSemanticHighlighting()
// Hover docs with the comment text and its tags in separate blocks, so
// main.css can space them (see quickInfoHover.ts).
installQuickInfoHover()
// Warns where a bare `wait(2)` drops its promise (see floatingWaitMarkers.ts).
installFloatingWaitMarkers()

const authStore = useAuthStore()
const themeStore = useThemeStore()
// shallowRef, not ref: a plain ref() deep-reactive-wraps whatever object is
// assigned to it, and Monaco's editor instance leans hard on private/WeakMap-
// keyed internal state that's keyed by the *real* object's identity. Calling
// a method through Vue's reactive Proxy invokes it with `this` bound to the
// proxy instead of the real editor, which silently breaks anything relying
// on that internal state — observed as e.g. editorInstance.value.getModel()
// returning something that isn't === the model actually attached via
// setModel(), and revealLineInCenter() becoming a silent no-op.
const editorInstance = shallowRef<monaco.editor.IStandaloneCodeEditor>()

// A file dragged in from the file tree drops its name as a quoted string
// literal, ready to pass to whatever wants a file name.
//
// Monaco's own text drop can't do this: it inserts drops as a snippet
// (`<text>$0`, $0 marking where the cursor ends up), but the standalone
// editor's bulk-edit service ignores the snippet flag and writes that text
// verbatim, so a literal "$0" landed after every drop. The tree's drags carry
// their name under FILE_TREE_DRAG_MIME instead of text/plain, which none of
// Monaco's built-in drop providers accept, so Monaco still draws the drop
// caret, focuses and clears it, but inserts nothing, and this (bound on the
// editor's container, so it runs after Monaco's own handler) inserts the name.
//
// Several rows dragged at once arrive one name per line, and go in as a
// comma-separated list of literals.
function onEditorDrop(event: DragEvent) {
	const names = event.dataTransfer?.getData(FILE_TREE_DRAG_MIME)
	const editor = editorInstance.value
	if (!names || !editor || editor.getOption(monaco.editor.EditorOption.readOnly)) return
	event.preventDefault()

	const position = editor.getTargetAtClientPoint(event.clientX, event.clientY)?.position
	if (!position) return

	// Escaped so a name holding a quote or backslash still makes a valid literal.
	const text = names.split('\n').map((name) => `'${name.replace(/[\\']/g, '\\$&')}'`).join(', ')
	editor.executeEdits('file-tree-drop', [{ range: monaco.Range.fromPositions(position), text, forceMoveMarkers: true }])
	editor.setPosition({ lineNumber: position.lineNumber, column: position.column + text.length })
	editor.focus()
}

// The parts of Monaco's find controller (an editor contribution with no public
// type) that trackFindWidgetOnBody reads.
interface FindControllerContribution extends monaco.editor.IEditorContribution {
	getState(): { readonly isRevealed: boolean, onFindReplaceStateChange: monaco.IEvent<{ isRevealed: boolean }> }
}

const FIND_OPEN_BODY_CLASS = 'monaco-find-open'

// Mirrors whether the find widget is open onto a class on <body>, for
// main.css's hover-flicker fix, which has to reach the hover container Monaco
// reparents onto <body>. That rule used to find the widget with
// `body:has(.monaco-editor .find-widget.visible)` instead, but Chrome
// re-evaluates a <body>-level :has() on every change to the classes it
// names, and Monaco's scrollbars toggle `visible` on every scroll. Once the
// find widget existed and any workbench hover had shown (its buttons'
// tooltips are enough), each scroll tick paid for a style recalc over the
// whole page: about 38ms a tick measured, against under 1ms with a class.
function trackFindWidgetOnBody(editor: monaco.editor.IStandaloneCodeEditor) {
	const state = editor.getContribution<FindControllerContribution>('editor.contrib.findController')?.getState()
	if (!state) return

	const sync = () => document.body.classList.toggle(FIND_OPEN_BODY_CLASS, state.isRevealed)
	sync()
	state.onFindReplaceStateChange((event) => {
		if (event.isRevealed) sync()
	})
	// Switching files remounts the editor (see the :key on <CodeEditor>), and
	// one disposed with its find widget open would otherwise leave the class on.
	editor.onDidDispose(() => document.body.classList.remove(FIND_OPEN_BODY_CLASS))
}

function handleMount(editor: monaco.editor.IStandaloneCodeEditor) {
	editorInstance.value = editor
	monaco.editor.setTheme(monacoThemeName(themeStore.currentId))

	// Registering this as a Monaco command (rather than a plain window
	// keydown listener) is what stops the browser's own "Save Page As"
	// dialog from appearing — Monaco's keybinding service calls
	// preventDefault() on the triggering keydown once a command claims it.
	// Rebound on every remount since commands live on the editor instance,
	// not the model (see the :key remount below).
	editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
		saveCurrentCode()
	})

	trackFindWidgetOnBody(editor)

	// TODO: Look into setting up CodeLens, maybe for running specific sections of the code..?

	// Add the API lib as a model, this allows peeking definitions, but still needs work.
	// Useful for seeing type definitions but functions have no body.
	// Also, 'go to definiton' still doesn't work bc there's no visible area for the API lib model.

	// Only create api model if it doesn't already exist (on first page load). This is only for dev purposes
	if (!monaco.editor.getModel(monaco.Uri.parse(modelUri))) {
		// Create the editor model. This is the virtual 'file' that all public api definitions exist in.
		monaco.editor.createModel(
			apiModel,
			'typescript',
			monaco.Uri.parse(modelUri)
		)
	}

	// Attach whichever script is (already) active — set synchronously in
	// this component's onMounted, or corrected by EditorView before Monaco
	// finished initializing — regardless of which happened first. Imported
	// scripts' models must exist *before* the active model is attached: the
	// TS worker's first diagnostics pass runs as soon as setModel happens,
	// and nothing re-triggers it later just because an unrelated model got
	// registered — so attaching first left imports permanently flagged as
	// unresolved until the user edited the content (forcing a recheck).
	const activeModel = ensureModel(fileStore.activeFileName)
	if (activeModel) {
		// A text file's model is plaintext — no import graph to pre-warm and no
		// JS/TS worker attached to it at all, so none of the diagnostics dance
		// below applies; just show it.
		if (fileStore.isTextFile(fileStore.activeFileName)) {
			editor.setModel(activeModel)
		} else {
			const importedNames = ensureImportedModels(activeModel.getValue(), fileStore.activeFileName)
			// Hide validation squiggles for the duration of refreshDiagnostics
			// below, rather than touching marker data directly (e.g. clearing
			// markers to suppress them) — monaco.editor.setModelMarkers() fires
			// onDidChangeMarkers itself, which re-enters any listener watching
			// for the real correction and clobbers it with the empty state just
			// written. renderValidationDecorations is a per-editor rendering
			// option, entirely separate from marker data, so there's nothing for
			// our own writes to re-trigger.
			editor.updateOptions({ renderValidationDecorations: 'off' })
			editor.setModel(activeModel)
			refreshDiagnostics(editor, activeModel, importedNames)
		}

		// Back to wherever this file was last left — before any pending reveal
		// below, which is a more specific request and wins.
		const activeId = recordIdForModel(activeModel)
		const viewState = activeId ? editorStateStore.viewState(activeId) : undefined
		if (viewState) editor.restoreViewState(viewState)

		if (pendingReveal && pendingReveal.script === fileStore.activeFileName) {
			editor.revealLineInCenter(pendingReveal.line)
			pendingReveal = null
		}
	}

	// Keeps the stored view state current as the user moves around, so a
	// refresh at any moment comes back to the same spot. Read off whichever
	// model is attached when the event lands rather than the one attached
	// above: a rename swaps in a new model under this same editor (see the
	// rename watcher below), and a disposing editor has none at all.
	const rememberViewState = () => {
		const model = editor.getModel()
		const id = model ? recordIdForModel(model) : undefined
		const state = id ? editor.saveViewState() : null
		if (id && state) editorStateStore.setViewState(id, state)
	}
	editor.onDidScrollChange(rememberViewState)
	editor.onDidChangeCursorSelection(rememberViewState)
	editor.onDidChangeHiddenAreas(rememberViewState)

	// Straight from Monaco rather than through the wrapper's @change, which
	// only emits when the new text differs from its `value` prop. That prop
	// isn't bound here, so it sits at its default of '' — and the one edit the
	// wrapper then swallows is the one that empties the file, leaving a
	// cleared-out file showing as saved.
	editor.onDidChangeModelContent(() => onEditorChange(editor.getValue()))

	editor.updateOptions({
		codeLens: false,
		definitionLinkOpensInPeek: true,
		// fontFamily: 'Fira Code'
	})
}

function handleErr(editor: monaco.editor.IStandaloneCodeEditor) {
	// console.log(editor)
}

import { apiLib, apiModel, buildProjectAssetsLib } from '@/api/apiLib'
import { apiVersionDropdownItems, loadVersionedApiLib, loadVersionedColorTable } from '@/api/versions'
import { useAuthStore } from '@/stores/authStore'
const modelUri = 'file:///node_modules/@types/sunsprite/api.d.ts'
const libUri = 'file:///lib.ts'

// Validation options and compiler options, for every script language at once
// — JavaScript and TypeScript are served by two separate
// LanguageServiceDefaults objects, so anything set on only one of them is
// silently missing from the other. See monacoLanguages.ts.
configureLanguageServices()

// The API declarations are the same TypeScript for both languages (apiLib.ts
// emits `declare global` .d.ts text either way), so nothing about them is
// per-language — only *installing* them is, and installExtraLib fans that out.
installExtraLib(apiModel, modelUri)
// Tracked so selectApiVersion (below) can dispose the previous registration
// before swapping in a different version's declarations at the same URI —
// addExtraLib doesn't replace in place, it layers, so the old one must be
// disposed first or the two would conflict.
let apiLibDisposable: monaco.IDisposable = installExtraLib(apiLib, libUri)

// Add a command to the palette that allows inspecting tokens, for theme debugging
monaco.editor.addEditorAction({
  id: 'inspect-tokens',
  label: 'Inspect Token At Cursor',
  run: function(ed) {
    const position = ed.getPosition();
    const model = ed.getModel();
    
	if (!model || !position) return
    // Force line tokenization evaluation
    const lineTokens = monaco.editor.tokenize(model.getLineContent(position.lineNumber), 'javascript')[0];
    
    console.log("Tokens found on current line:", lineTokens);
  }
});

////////////////////////////////////////////

const fileStore = useFileStore()

const saveStatusText = ref('')
// The timestamp half of a "Saved 10:42:15 AM" status, kept separate from the
// word in front of it rather than baked into one string: the bar is a fixed
// 32px that no longer lets a long label wrap (see main.css's .panel-bar), so
// a narrow code pane drops this part and leaves just "Saved" — a container
// query on #editor-bar hides it, no width measuring here. Empty whenever
// there's no save time to show ("Save", "Unchanged").
const saveStatusTime = ref('')
const saveStatusColor = computed(() => fileStore.activeFileIsSaved ? 'neutral' : 'warning')

const activeMonacoTheme = computed(() => monacoThemeName(themeStore.currentId))
watch(activeMonacoTheme, (name) => monaco.editor.setTheme(name))

// One persistent Monaco model per script or text file (keyed by resolved
// name, e.g. "helper.js"), at a stable file:///name URI — this is what lets
// Monaco's own TS/JS language service resolve imports between project
// scripts (real "cannot find module" errors, real hover types,
// autocomplete on real exports) instead of only ever seeing one file. Text
// files never participate in that graph (see ensureImportedModels/
// onEditorChange/switchToScript below, all guarded on isTextFile) — their
// model just holds plaintext content with no worker attached.
type ModelEntry = { model: monaco.editor.ITextModel, recordId?: string, isText?: boolean }
const modelEntries = new Map<string, ModelEntry>()

// Which file is open and where each one was scrolled to, kept per project
// across visits (see editorStateStore.ts). Opened for this project by
// EditorView, before this component exists.
const editorStateStore = useEditorStateStore()

function recordIdForModel(model: monaco.editor.ITextModel): string | undefined {
	for (const entry of modelEntries.values()) {
		if (entry.model === model) return entry.recordId
	}
	return undefined
}

function recordIdForName(name: string): string | undefined {
	return (fileStore.scripts.find((s) => s.name === name) ?? fileStore.textFiles.find((f) => f.name === name))?.id
}

// By id, so a rename (which changes activeFileName but not the record) is a
// no-op here rather than looking like a switch.
watch(() => fileStore.activeFileName, (name) => {
	const id = recordIdForName(name)
	if (id) editorStateStore.setActiveFileId(id)
})

// Owner id for the marker (see applyErrorDecoration) behind a runtime
// warning's underline — Monaco's marker service namespaces markers by owner,
// so this can be freely set/cleared without touching the TS worker's own
// diagnostics (owner 'typescript') sitting on the same model.
const RUNTIME_MARKER_OWNER = 'sunsprite-runtime'

// Highlight for the line a runtime error was thrown on (see revealErrorLine).
// Decorations live on the model, not the editor instance, so this survives
// the inner <CodeEditor>'s remount on file switch (:key="activeFileName"
// below) — only one is ever live at a time, matching "the current error": an
// error is a showstopper, so a new one replaces whatever was there before.
// Warnings are the opposite — passive, non-blocking, and meant to accumulate
// — so they get their own list-based tracking below instead of sharing this.
let currentErrorDecoration: { model: monaco.editor.ITextModel, ids: string[] } | null = null

// Watches the decorated model for edits that land on the decorated line
// itself, so fixing the offending line clears the highlight (editor and
// FileTree both) without waiting for the next run — see applyErrorDecoration.
let errorDecorationWatcher: monaco.IDisposable | null = null

// Every warning currently underlined, across every open script at once —
// unlike currentErrorDecoration above, this is a list: multiple warnings
// (even several on the same script) all stay visible simultaneously, since
// none of them block anything the way an error does. Each entry's position
// lives on its own margin decoration (marginId), which follows edits.
interface WarningMark { model: monaco.editor.ITextModel, marginId: string, message: string }
const activeWarnings: WarningMark[] = []

// One content-change watcher per model that currently has any warnings on
// it — shared across all of that model's warnings, rather than one watcher
// per warning — so editing a line drops just that line's warning without
// waiting for the next run, same idea as errorDecorationWatcher above.
const warningWatchers = new Map<monaco.editor.ITextModel, monaco.IDisposable>()

// Set when revealErrorLine targets a script that isn't the one currently
// attached to the (possibly not-yet-remounted) editor; handleMount consumes
// it once that script's model actually gets attached.
let pendingReveal: { script: string, line: number } | null = null

// Same content source moduleRunner.ts reads at runtime, so the editor and
// the actual game execution always agree on what a script resolves to. A
// script that genuinely doesn't exist — in the loaded project or the guest
// sandbox alike, both real record-backed file lists now — resolves to
// undefined, so Monaco correctly flags a real typo instead of phantom-
// resolving it to placeholder content.
function ensureModel(name: string): monaco.editor.ITextModel | undefined {
	const existing = modelEntries.get(name)
	if (existing) return existing.model

	const content = fileStore.getLocalCode(name)
	if (content === undefined) return undefined

	const isText = fileStore.isTextFile(name)
	const language = isText ? TEXT_MONACO_LANGUAGE : scriptTypeForFile(name).monacoLanguage
	const model = monaco.editor.createModel(content, language, monaco.Uri.parse('file:///' + name))
	const record = fileStore.scripts.find((s) => s.name === name) ?? fileStore.textFiles.find((f) => f.name === name)
	modelEntries.set(name, { model, recordId: record?.id, isText })
	// Tab size is a *model* option, not an editor one, so a model created
	// after the setting was last applied needs it set here rather than
	// inheriting it from the editor (see applyModelSettings' watcher, which
	// only reaches models that already exist).
	applyModelSettings(model)
	return model
}

// Walks a script's top-level imports and makes sure a model exists for each
// target — recursing into newly-created ones — so a whole import chain
// gets real models even for files the user hasn't opened yet. Returns the
// resolved names so callers can address the exact set of models involved.
function ensureImportedModels(source: string, importerName: string, visited: Set<string> = new Set()): Set<string> {
	// The importer's name is what decides how its own source is parsed — a .ts
	// file's imports are invisible to a JS parse (see scriptKindFor).
	for (const specifier of listImportSpecifiers(source, importerName)) {
		// Probed against the same candidate list the runtime uses (see
		// scriptResolution.ts), so the editor and the running game can't
		// resolve a specifier two different ways.
		for (const name of resolveSpecifierCandidates(specifier)) {
			if (visited.has(name)) break

			const alreadyExisted = modelEntries.has(name)
			const model = ensureModel(name)
			if (!model) continue

			visited.add(name)
			if (!alreadyExisted) ensureImportedModels(model.getValue(), name, visited)
			break
		}
	}
	return visited
}

// NOTE: this only pre-warms the model (content + import graph); actually
// attaching it happens in handleMount, via the :key="fileStore.activeFileName"
// remount below — see the long comment on that binding for why.
function switchToScript(name: string) {
	const model = ensureModel(name)
	if (model && !fileStore.isTextFile(name)) ensureImportedModels(model.getValue(), name)
}

// Column range covering just a line's actual text — trimmed of leading and
// trailing whitespace — for the marker below to underline. Monaco's own
// squiggly rendering is scoped to exactly whatever range a marker names, so
// this is the only thing standing between "underline the whole line's empty
// padding too" and "underline only what's actually there".
function trimmedLineRange(model: monaco.editor.ITextModel, line: number): { startColumn: number, endColumn: number } {
	const content = model.getLineContent(line)
	const startColumn = content.length - content.trimStart().length + 1
	const endColumn = Math.max(startColumn, content.trimEnd().length + 1)
	return { startColumn, endColumn }
}

function applyErrorDecoration(model: monaco.editor.ITextModel, line: number) {
	errorDecorationWatcher?.dispose()
	errorDecorationWatcher = null
	if (currentErrorDecoration) {
		currentErrorDecoration.model.deltaDecorations(currentErrorDecoration.ids, [])
	}
	const clampedLine = Math.min(Math.max(1, line), model.getLineCount())

	const ids = model.deltaDecorations([], [{
		range: new monaco.Range(clampedLine, 1, clampedLine, 1),
		options: { isWholeLine: true, className: 'error-line-highlight', marginClassName: 'error-line-margin' },
	}])
	currentErrorDecoration = { model, ids }

	const decorationId = ids[0]
	if (!decorationId) return

	errorDecorationWatcher = model.onDidChangeContent((event) => {
		if (!currentErrorDecoration || currentErrorDecoration.model !== model) return

		// The decoration's own tracked range, not the line it was created at —
		// edits elsewhere in the file (adding lines above it, say) shift where
		// it actually sits, and this stays correct through all of that.
		const liveRange = model.getDecorationRange(decorationId)
		if (!liveRange) return

		const touchedDecoratedLine = event.changes.some((change) =>
			change.range.startLineNumber <= liveRange.startLineNumber && change.range.endLineNumber >= liveRange.startLineNumber
		)
		if (touchedDecoratedLine) clearErrorDecoration()
	})
}

// Full reset of every bit of "there's a current runtime error" state — the
// Monaco decoration, its edit watcher, a still-pending reveal, and FileTree's
// matching highlight (see fileStore.erroredScriptName) — all of which only
// ever point at one error at a time, so nothing here needs to be selective.
function clearErrorDecoration() {
	errorDecorationWatcher?.dispose()
	errorDecorationWatcher = null
	if (currentErrorDecoration) {
		currentErrorDecoration.model.deltaDecorations(currentErrorDecoration.ids, [])
		currentErrorDecoration = null
	}
	pendingReveal = null
	fileStore.clearErroredScript()
}

// Recomputes every one of `model`'s active warnings' actual hover marker
// from scratch and hands them all to setModelMarkers in one call — that API
// always replaces the *entire* array for an owner, so every warning on a
// model has to be resubmitted together any time even one of them changes.
// Reads each mark's *live* decoration range rather than its stored `line`,
// so a warning still underlines the right line after edits elsewhere in the
// file shift it up or down.
function rebuildWarningMarkers(model: monaco.editor.ITextModel) {
	const markers: monaco.editor.IMarkerData[] = []
	for (const mark of activeWarnings) {
		if (mark.model !== model) continue
		const liveRange = model.getDecorationRange(mark.marginId)
		if (!liveRange) continue
		const { startColumn, endColumn } = trimmedLineRange(model, liveRange.startLineNumber)
		markers.push({
			severity: monaco.MarkerSeverity.Warning,
			startLineNumber: liveRange.startLineNumber,
			startColumn,
			endLineNumber: liveRange.startLineNumber,
			endColumn,
			message: mark.message,
		})
	}
	monaco.editor.setModelMarkers(model, RUNTIME_MARKER_OWNER, markers)
}

// Drops every warning currently sitting on `line` — a re-thrown warning at
// the same spot replaces the old one instead of stacking a duplicate, and
// this is also what the edit watcher below calls once a line's actually
// been touched. Doesn't rebuild markers itself; callers do that once after
// whatever batch of removals they needed.
function removeWarningsOnLine(model: monaco.editor.ITextModel, line: number) {
	for (let i = activeWarnings.length - 1; i >= 0; i--) {
		const mark = activeWarnings[i]!
		if (mark.model !== model) continue
		const liveRange = model.getDecorationRange(mark.marginId)
		if (liveRange && liveRange.startLineNumber === line) {
			model.deltaDecorations([mark.marginId], [])
			activeWarnings.splice(i, 1)
		}
	}
}

// One-time-per-model watcher that drops whichever of that model's warnings an
// edit actually lands on — mirroring errorDecorationWatcher, but shared across
// however many warnings that model currently has instead of one-at-a-time.
function ensureWarningWatcher(model: monaco.editor.ITextModel) {
	if (warningWatchers.has(model)) return
	warningWatchers.set(model, model.onDidChangeContent((event) => {
		let touchedAny = false
		for (const mark of [...activeWarnings]) {
			if (mark.model !== model) continue
			const liveRange = model.getDecorationRange(mark.marginId)
			if (!liveRange) continue

			const touched = event.changes.some((change) =>
				change.range.startLineNumber <= liveRange.startLineNumber && change.range.endLineNumber >= liveRange.startLineNumber
			)
			if (touched) {
				removeWarningsOnLine(model, liveRange.startLineNumber)
				touchedAny = true
			}
		}
		if (touchedAny) rebuildWarningMarkers(model)
	}))
}

/** Adds one more warning underline, alongside any others already showing — see activeWarnings. */
function addWarningHighlight(model: monaco.editor.ITextModel, line: number, message: string) {
	const clampedLine = Math.min(Math.max(1, line), model.getLineCount())
	removeWarningsOnLine(model, clampedLine)

	const ids = model.deltaDecorations([], [{
		range: new monaco.Range(clampedLine, 1, clampedLine, 1),
		options: { isWholeLine: true, marginClassName: 'warning-line-margin' },
	}])
	const marginId = ids[0]
	if (marginId) activeWarnings.push({ model, marginId, message })

	rebuildWarningMarkers(model)
	ensureWarningWatcher(model)
}

/** Clears every active warning, on every script — a fresh run starts with a clean slate (see runNamedScript). */
function clearWarningHighlights() {
	for (const model of new Set(activeWarnings.map((mark) => mark.model))) {
		const ids = activeWarnings.filter((mark) => mark.model === model).map((mark) => mark.marginId)
		model.deltaDecorations(ids, [])
		monaco.editor.setModelMarkers(model, RUNTIME_MARKER_OWNER, [])
	}
	for (const disposable of warningWatchers.values()) disposable.dispose()
	warningWatchers.clear()
	activeWarnings.length = 0
}

// The one way a script model gets torn down. Monaco's marker service keys
// markers by URI, not by model, and only forgets a disposed model's markers
// for in-memory URIs — ours are file:///<name> — so any runtime warning left
// on a model would reappear on the next model created at that same URI (the
// same-named script in another project, or a new file reusing a deleted one's
// name). The model's warning/error bookkeeping goes too, since a later run's
// clear-down would otherwise call deltaDecorations on a disposed model, which
// throws.
function disposeModelEntry(name: string) {
	const entry = modelEntries.get(name)
	if (!entry) return
	const model = entry.model

	if (currentErrorDecoration?.model === model) clearErrorDecoration()

	for (let i = activeWarnings.length - 1; i >= 0; i--) {
		if (activeWarnings[i]!.model === model) activeWarnings.splice(i, 1)
	}
	warningWatchers.get(model)?.dispose()
	warningWatchers.delete(model)
	monaco.editor.setModelMarkers(model, RUNTIME_MARKER_OWNER, [])

	model.dispose()
	modelEntries.delete(name)
}

/**
 * Highlights the line a runtime error/warning was thrown on, in whichever
 * script it happened in — called from EditorView when the user clicks a
 * runtime error/warning's "at script:line" link in the output panel (see
 * output.ts's onJumpToError). The target script may not be the one currently
 * open, so this only scrolls it into view immediately when it already is;
 * otherwise handleMount finishes the job once switchToScript's remount
 * attaches it. `message` is only used for a warning's hover text — an error
 * doesn't carry one natively, matching its existing background-wash treatment.
 */
function revealErrorLine(script: string, line: number, kind: 'error' | 'warn' = 'error', message?: string) {
	const model = ensureModel(script)
	if (!model) return

	if (kind === 'warn') {
		addWarningHighlight(model, line, message || 'A warning was thrown near this line.')
	} else {
		applyErrorDecoration(model, line)
	}

	if (editorInstance.value && editorInstance.value.getModel() === model) {
		editorInstance.value.revealLineInCenter(line)
		pendingReveal = null
	} else {
		pendingReveal = { script, line }
	}
}

// Resolves once no marker-change event has landed for `uri` for `quietMs`,
// or after `timeoutMs` regardless (so a pathological case that never
// settles can't leave a model suppressed forever). Needed because the
// validation pass refreshDiagnostics forces (see its language flip) isn't
// guaranteed to be the last stale one: under a slow-to-start TS worker
// (observed: ~4s in dev, almost certainly Vite cold-building the ts.worker
// chunk), a straggler pass scheduled before the sync landed can still fire
// *after* it and briefly repaint the stale "Cannot find module" marker.
function waitForMarkersToSettle(uri: monaco.Uri, quietMs = 500, timeoutMs = 5000): Promise<void> {
	return new Promise((resolve) => {
		let quietTimer: ReturnType<typeof setTimeout>
		const overallTimeout = setTimeout(finish, timeoutMs)
		const disposable = monaco.editor.onDidChangeMarkers((changedUris) => {
			if (!changedUris.some((u) => u.toString() === uri.toString())) return
			clearTimeout(quietTimer)
			quietTimer = setTimeout(finish, quietMs)
		})
		quietTimer = setTimeout(finish, quietMs)

		function finish() {
			clearTimeout(quietTimer)
			clearTimeout(overallTimeout)
			disposable.dispose()
			resolve()
		}
	})
}

// On the very coldest load in a browser session, the worker accessor (or the
// accessor it returns) can outright throw "JavaScript not registered!"
// — the language mode itself hasn't finished registering with Monaco
// yet, not a permanent failure. A few short retries are enough to ride
// that out once registration completes moments later.
//
// Which worker is asked follows the model's own language: JavaScript and
// TypeScript have separate workers, and syncing a .ts model through the JS one
// would resolve against declarations it can't see. Related URIs are passed
// through whatever that model's worker is even when they're the other
// language — that's exactly what forces a cross-language import (a .ts script
// pulling in a .js helper) to be synced rather than reported as missing.
async function syncWithRetry(support: EditorLanguageSupport, uri: monaco.Uri, relatedUris: monaco.Uri[], attempts = 5, delayMs = 300): Promise<void> {
	if (!support.getWorkerAccessor) return

	for (let attempt = 1; attempt <= attempts; attempt++) {
		try {
			const getWorker = await support.getWorkerAccessor()
			await getWorker(uri, ...relatedUris)
			return
		} catch (err) {
			if (attempt === attempts) throw err
			await new Promise((resolve) => setTimeout(resolve, delayMs))
		}
	}
}

// Model creation is synchronous, but the TS worker's diagnostics scheduling
// still races it: monaco.editor.createModel() fires onDidCreateModel
// synchronously, which — for the very first model created — synchronously
// creates the worker and eagerly snapshots `editor.getModels()` for its
// initial sync, all before this function's own later-created import-target
// models exist. That first validation pass is permanently wrong (nothing
// re-checks later just because an unrelated model appeared), which is why
// only editing the content — the one thing that legitimately re-triggers
// validation — ever cleared it. A fixed setTimeout "fix" here just
// re-races the same problem on a delay; the deterministic fix is to await
// the worker's own getJavaScriptWorker(...uris) call, which resolves only
// once those exact URIs are actually synced, then force a fresh
// validation pass (see below for how) against a worker that's
// genuinely caught up. Even so, the caller (handleMount) already turned
// renderValidationDecorations off before attaching this model, so none of
// the intermediate (wrong) passes this triggers ever reach the screen —
// this function's only remaining job is to turn it back on once things
// have actually settled.
//
// The re-validation is forced by flipping the model's language away and back,
// not by writing its content back with setValue() as it once was: Monaco's
// diagnostics adapter drops and re-adds a model whose language changes, and
// re-adding validates it on the spot. setValue() got the same re-check but
// also cleared the model's undo stack and reset its cursor and scroll — and
// since this runs every time a file is opened, simply switching away from a
// file and back lost its whole undo history. A language change touches none
// of that, nor the content, so there's no change event for auto-run to
// mistake for an edit and no decorations to put back afterward.
async function refreshDiagnostics(editor: monaco.editor.IStandaloneCodeEditor, model: monaco.editor.ITextModel, relatedNames: Iterable<string>) {
	const relatedUris = [...relatedNames]
		.map((name) => modelEntries.get(name)?.model.uri)
		.filter((uri): uri is monaco.Uri => uri !== undefined)
	try {
		await syncWithRetry(languageSupportFor(model.uri.path), model.uri, relatedUris)
		if (!model.isDisposed()) {
			const language = model.getLanguageId()
			monaco.editor.setModelLanguage(model, TEXT_MONACO_LANGUAGE)
			monaco.editor.setModelLanguage(model, language)
		}
	} catch (err) {
		console.error(`Failed to sync ${model.uri} with the TS worker after retries`, err)
	}

	// Wait for settle regardless of whether the sync above succeeded — even
	// on total sync failure, this is what keeps us from showing whatever the
	// *first* thing to paint happens to be, rather than what it settles on.
	await waitForMarkersToSettle(model.uri)

	// editor.getModel() reads null once disposed (e.g. the user switched
	// files again before this resolved, tearing down this editor instance
	// via the :key remount) — updateOptions on a disposed editor is
	// pointless at best, so skip it rather than assume this is still the
	// live instance.
	if (editor.getModel()) editor.updateOptions({ renderValidationDecorations: 'on' })
}

// Scripts *and text files* renamed/deleted via FileTree.vue — in a loaded
// project or the guest sandbox alike — Monaco models can't be renamed in
// place, so a rename carries the live (possibly unsaved) content over to a
// fresh model at the new URI; a deletion just disposes the orphaned one. One
// place owns this instead of threading it through every
// fileStore.renameScript/renameTextFile/delete* call site.
watch(
	() => [...fileStore.scripts.map((s) => ({ id: s.id, name: s.name })), ...fileStore.textFiles.map((f) => ({ id: f.id, name: f.name }))],
	() => {
		for (const [name, entry] of [...modelEntries]) {
			if (!entry.recordId) continue

			const current = fileStore.scripts.find((s) => s.id === entry.recordId) ?? fileStore.textFiles.find((f) => f.id === entry.recordId)
			if (!current) {
				disposeModelEntry(name)
				continue
			}
			if (current.name !== name) {
				const editor = editorInstance.value
				const wasActive = editor?.getModel() === entry.model
				// The fresh model starts at the top, so the open editor's place is
				// carried across by hand. Its undo history can't be — Monaco keeps
				// that on the model, with no way to move it to another.
				const viewState = wasActive ? editor?.saveViewState() : null
				const language = entry.isText ? TEXT_MONACO_LANGUAGE : scriptTypeForFile(current.name).monacoLanguage
				const renamed = monaco.editor.createModel(entry.model.getValue(), language, monaco.Uri.parse('file:///' + current.name))
				disposeModelEntry(name)
				modelEntries.set(current.name, { model: renamed, recordId: entry.recordId, isText: entry.isText })
				if (wasActive && editor) {
					editor.setModel(renamed)
					if (viewState) editor.restoreViewState(viewState)
				}
			}
		}
	},
	{ deep: true },
)

// Switching projects (or leaving one for the guest sandbox): stale models
// from whatever was loaded before must not bleed into whatever comes next.
watch(() => fileStore.projectId, () => {
	for (const [name, entry] of [...modelEntries]) {
		if (!entry.recordId) continue
		disposeModelEntry(name)
	}
})

onBeforeUnmount(() => {
	fileStore.registerSaveAllHandler(null)
	if (autosaveTimer) clearInterval(autosaveTimer)
	if (autoRunTimer) clearTimeout(autoRunTimer)
	for (const name of [...modelEntries.keys()]) disposeModelEntry(name)
	errorDecorationWatcher?.dispose()
})

function getCode(): string {
	return modelEntries.get(fileStore.activeFileName)?.model.getValue() ?? ''
}

// An edit over the whole file rather than setValue(), which would clear the
// undo stack — so a revert or reset can be undone like any other change.
function setCode(newCode: string) {
	const model = modelEntries.get(fileStore.activeFileName)?.model
	if (!model) return
	model.pushStackElement()
	model.pushEditOperations([], [{ range: model.getFullModelRange(), text: newCode }], () => null)
	model.pushStackElement()
}

function resetCode() {
	if (!confirm(`Reset ${fileStore.activeFileName} to default?`)) return
	setCode(getExampleCode(fileStore.activeFileName))
	updateSaveMsg()
}

function revertCode() {
	if (!confirm(`Discard unsaved changes to ${fileStore.activeFileName} and revert to last saved version?`)) return
	const savedCode = fileStore.getLocalCode(fileStore.activeFileName)
	if (savedCode === undefined) return
	setCode(savedCode)
	updateSaveMsg()
}

function saveCurrentCode() {
	if (!fileStore.isDirty(fileStore.activeFileName)) return
	fileStore.saveCode(fileStore.activeFileName, getCode())
	updateSaveMsg(getCode())
}

// Saves every script with an in-memory model that differs from its
// last-saved content — not just the active one — so the NavBar's "Save
// All" button covers edits made before switching away from a file.
async function saveAll() {
	for (const [name, entry] of modelEntries) {
		if (!fileStore.isDirty(name)) continue
		fileStore.saveCode(name, entry.model.getValue())
	}
	updateSaveMsg()
}

// Runs `name` as the entry script regardless of which file is currently
// active/visible — used for the game header's Restart (always the project's
// own main script, see runMainScript) and FileTree's per-script "Run" action, neither of
// which should yank the editor over to a different tab just to run it.
// ensureModel loads a script that's never been opened from its last saved
// content; one that's already open (with live, possibly unsaved edits)
// keeps using that model, same as running the active file always has.
// The same goes for everything else the run touches: every open model's
// live value is handed over too, so the scripts it imports and the text
// files it reads run as edited, not as last saved (see hostBridge's
// runUserCode, which also takes the "changed since run" snapshot from them).
function runNamedScript(name: string, options?: RunOptions) {
	clearErrorDecoration()
	clearWarningHighlights()
	const code = ensureModel(name)?.getValue() ?? ''
	const liveContent: Record<string, string> = {}
	for (const [modelName, entry] of modelEntries) liveContent[modelName] = entry.model.getValue()
	runUserCode(code, name, themeStore.current, { ...options, liveContent })
}

function runActiveUserCode() {
	runNamedScript(fileStore.activeFileName)
}

// The game header's Restart button always runs this — the project's main
// script is its canonical entry point regardless of whichever script happens
// to be open in the editor at the time. Its name comes from the store rather
// than a literal, since in a TypeScript project it's main.ts.
function runMainScript(options?: RunOptions) {
	runNamedScript(fileStore.mainScriptName, options)
}

const runActiveHighlighted = computed(() => fileStore.entryChangedSinceLastRun(fileStore.activeFileName))

function onEditorChange(value: string) {
	updateSaveMsg(value)
	if (!fileStore.isTextFile(fileStore.activeFileName)) ensureImportedModels(value, fileStore.activeFileName)
	scheduleAutoRun()
}

// --- Settings (see SettingsPanel.vue) -------------------------------------

/**
 * Pushes the model-level half of the editor settings onto one model. Tab
 * size can't ride along in the editor's own options the way font size and
 * word wrap do — Monaco tracks it per model, so it has to be set on each one
 * individually, both at creation (ensureModel) and whenever the setting
 * changes (the watcher below).
 */
function applyModelSettings(model: monaco.editor.ITextModel) {
	model.updateOptions({ tabSize: editorSettingsStore.settings.tabSize })
}

// Font size / word wrap / line numbers land on the live editor instance.
// The :options binding already carries them for a *fresh* mount; this is
// what makes a change apply to the editor that's already on screen, without
// waiting for the file-switch remount.
watch(settingsEditorOptions, (options) => {
	editorInstance.value?.updateOptions(options)
})

watch(() => editorSettingsStore.settings.tabSize, () => {
	for (const entry of modelEntries.values()) applyModelSettings(entry.model)
})

// --- Autosave -------------------------------------------------------------

let autosaveTimer: ReturnType<typeof setInterval> | null = null

/**
 * Restarts (or stops) the autosave interval to match the current settings.
 * Watched rather than set up once, so toggling autosave off actually stops
 * the timer instead of leaving it running with a no-op body, and changing
 * the interval takes effect immediately rather than after one more tick at
 * the old spacing.
 */
function syncAutosaveTimer() {
	if (autosaveTimer) clearInterval(autosaveTimer)
	autosaveTimer = null

	const { autosave, autosaveIntervalMinutes } = projectSettingsStore.settings
	if (!autosave || autosaveIntervalMinutes <= 0 || fileStore.readOnly) return

	autosaveTimer = setInterval(() => {
		// Nothing dirty means nothing to write — worth checking rather than
		// calling saveAll() unconditionally, since in project mode each save
		// is a network round trip per changed script.
		if (!fileStore.hasUnsavedChanges) return
		saveAll().catch((err) => console.error('Autosave failed', err))
	}, autosaveIntervalMinutes * 60_000)
}

watch(
	() => [projectSettingsStore.settings.autosave, projectSettingsStore.settings.autosaveIntervalMinutes],
	syncAutosaveTimer,
	{ immediate: true },
)

// --- Auto-run -------------------------------------------------------------

// How long to wait after the last keystroke before re-running. Long enough
// not to fire mid-word (a run tears down and rebuilds the whole game, so
// firing on every character would make typing unusable), short enough to
// still feel like a consequence of the edit that triggered it.
const AUTO_RUN_DELAY_MS = 1500

let autoRunTimer: ReturnType<typeof setTimeout> | null = null

function scheduleAutoRun() {
	if (autoRunTimer) clearTimeout(autoRunTimer)
	autoRunTimer = null

	if (!projectSettingsStore.settings.autoRun) return
	// Text files aren't code — editing one can't change what the game does,
	// so there's nothing to re-run for.
	if (fileStore.isTextFile(fileStore.activeFileName)) return

	autoRunTimer = setTimeout(() => {
		autoRunTimer = null
		// Re-checked rather than trusted from when this was scheduled: the
		// setting can be switched off during the delay, and a run that fires
		// *after* the user turned auto-run off is exactly the surprise this
		// feature shouldn't produce.
		if (!projectSettingsStore.settings.autoRun) return
		// Re-runs whatever the game was last started with, so an edit while a
		// non-main script is running doesn't swap the game back to main. Falls
		// back to main if nothing has run yet or that script has since been
		// deleted.
		const running = fileStore.runningScriptName
		if (running && fileStore.scripts.some((s) => s.name === running)) runNamedScript(running)
		else runMainScript()
	}, AUTO_RUN_DELAY_MS)
}

function updateSaveMsg(checkCode?: string) {
	const activeFile = fileStore.activeFileName
	const currentCode = checkCode ?? getCode()
	const savedCode = fileStore.getLocalCode(activeFile)

	if (currentCode === savedCode) fileStore.markClean(activeFile)
	else fileStore.markDirty(activeFile)

	if (!fileStore.isTextFile(activeFile)) {
		fileStore.setChangedSinceRun(activeFile, currentCode !== fileStore.scriptSnapshot[activeFile])
	}

	if (fileStore.activeFileIsSaved) {
		const savedNow = fileStore.savedThisSession(activeFile)
		saveStatusText.value = savedNow ? 'Saved' : 'Unchanged'
		saveStatusTime.value = savedNow ? fileStore.getTimeSaved(activeFile) ?? '' : ''
	} else {
		saveStatusText.value = 'Save'
		saveStatusTime.value = ''
	}
}

const emit = defineEmits(['ready'])
defineExpose({ runActiveUserCode, runMainScript, runNamedScript, setCode, getCode, updateSaveMsg, switchToScript, revealErrorLine })

onMounted(() => {
	self.MonacoEnvironment = {
		getWorker(_, label) {
			if (label === 'json') {
				return new jsonWorker()
			}
			if (label === 'css' || label === 'scss' || label === 'less') {
				return new cssWorker()
			}
			if (label === 'html' || label === 'handlebars' || label === 'razor') {
				return new htmlWorker()
			}
			if (label === 'typescript' || label === 'javascript') {
				return new tsWorker()
			}
			return new editorWorker()
		}
	}

	// Whichever file was open last time, if it's still around — otherwise main.
	const lastActiveId = editorStateStore.activeFileId()
	const lastActive = lastActiveId
		? (fileStore.scripts.find((s) => s.id === lastActiveId) ?? fileStore.textFiles.find((f) => f.id === lastActiveId))
		: undefined
	fileStore.activate(lastActive?.name ?? fileStore.mainScriptName)
	ensureModel(fileStore.activeFileName)
	fileStore.registerSaveAllHandler(saveAll)
	emit('ready')
})

// TODO: 
//	- Visual indicator of save state (is saved/edited) / progress / completion
//	- Visual indicator that the game already running is not using the edited code (coloring the game reset button?)

// TO FIX:
//	- Editor bar gets very cramped at small widths, text overlaps, button shrinks instead of disappearing
import type { DropdownMenuItem } from '@nuxt/ui'
import { useApiVersionStore } from '@/stores/apiVersionStore'

// 'dev' is the live, unversioned apiLib (current source, not a snapshot);
// anything else names a permanent folder under src/api/versions/.
// Session-local, shared with hostBridge.ts (via the store) so the sandboxed
// game's next run uses the same version this dropdown selects — not just
// Monaco's declarations. Persisting a pick is the store's own job now (see
// its selectVersion), so both this dropdown and the settings panel's Version
// row get identical behavior from one place.
const apiVersionStore = useApiVersionStore()

// Item-building itself lives in versions/index.ts (apiVersionDropdownItems),
// shared with DocsView.vue's own selector so the two look and behave
// identically rather than maintaining two copies of the same logic.
const apiVersionItems = computed<DropdownMenuItem[][]>(() => apiVersionDropdownItems(apiVersionStore.selectedVersion, selectApiVersion))

// The dropdown only records the choice (and persists it, for a real
// project) — actually swapping Monaco's declarations happens in the watcher
// below, which fires no matter who changed the version. That split is what
// lets SettingsPanel.vue's own Version row reuse this wholesale instead of
// carrying a second copy of it.
function selectApiVersion(version: string) {
	apiVersionStore.selectVersion(version)
}

// Swaps which API version's declarations Monaco's TS language service sees.
// A historical version loads versions/<version>/generated.ts (bare,
// ambient-ready constants — see that folder's index.ts) and rebuilds the same
// `declare global` lib apiLib.ts already exports, just from frozen constants
// instead of the live imports; 'dev' hands back that live lib itself, i.e.
// exactly the string installed on mount above.
//
// Driven off the store rather than called from the dropdown handler so that
// every path that can change the version — this component's dropdown, the
// settings panel's Version row, a project hydrating into a pinned tier — all
// land here exactly once.
watch(() => apiVersionStore.selectedVersion, async (version) => {
	const newLib = await loadVersionedApiLib(version)
	if (newLib === undefined) {
		console.error(`API version "${version}" not found among available snapshots`)
		return
	}

	apiLibDisposable.dispose()
	apiLibDisposable = installExtraLib(newLib, libUri)
	setColorTable(await loadVersionedColorTable(version))
	revalidateActiveModel()
})

// Nudges the currently active model to re-validate against swapped
// declarations — same mechanism handleMount already uses after attaching
// a model (see refreshDiagnostics above), needed here for the same reason:
// Monaco's TS worker doesn't automatically repaint already-open squiggles
// just because the ambient lib changed underneath it.
function revalidateActiveModel() {
	const editor = editorInstance.value
	const model = editor?.getModel()
	if (editor && model && !fileStore.isTextFile(fileStore.activeFileName)) {
		const importedNames = ensureImportedModels(model.getValue(), fileStore.activeFileName)
		refreshDiagnostics(editor, model, importedNames)
	}
}

// The project's own image/sound/text file names. Text files contribute only
// their names — content is never read here, so typing in one doesn't
// recompute this (the running game gets content separately, see hostBridge.ts).
const namedProjectFiles = computed<NamedAsset[]>(() => [
	...fileStore.projectAssets.map(({ name, kind }) => ({ name, kind })),
	...fileStore.textFiles.map(({ name }) => ({ name, kind: 'text' as const })),
])

// What ImageSource/AudioSource/TextSource complete from (see
// buildProjectAssetsLib). Watched as the generated text itself, so moving or
// reordering a file — which changes the list but not a single name — doesn't
// reinstall anything.
const projectAssetsLibUri = 'file:///project-assets.d.ts'
let projectAssetsLibDisposable = installExtraLib(buildProjectAssetsLib(namedProjectFiles.value), projectAssetsLibUri)

watch(() => buildProjectAssetsLib(namedProjectFiles.value), (lib) => {
	projectAssetsLibDisposable.dispose()
	projectAssetsLibDisposable = installExtraLib(lib, projectAssetsLibUri)
	revalidateActiveModel()
})

// Same names, for the unknown-file markers in monaco-assets.ts.
watch(namedProjectFiles, (files) => setKnownAssets(files), { immediate: true })

onBeforeUnmount(() => projectAssetsLibDisposable.dispose())
</script>

<template>
	<CollapsiblePane label="Code" icon="tabler:code">
	<div class="panel-wrapper">
		<!-- Buttons give focus back after a click, so Space reaches the game
		     instead of re-clicking them — e.g. re-running the script from the
		     play button below (see releaseButtonFocus). -->
		<div id="editor-bar" class="panel-bar" @click="releaseButtonFocus">
			<!-- Someone else's project: nothing here can be saved or reverted,
			     so the save controls give way to a label saying so. -->
			<div v-if="fileStore.readOnly" class="save-group">
				<UTooltip text="This project belongs to someone else, so it can't be changed here.">
					<UBadge icon="tabler:eye" color="neutral" variant="subtle" size="sm">Read only</UBadge>
				</UTooltip>
			</div>
			<div v-else class="save-group">
				<!-- The tooltip carries the save time whenever there is one, so
				     the timestamp is still reachable in the narrow-pane case
				     where the label itself has dropped it. -->
				<UTooltip :text="saveStatusTime ? `Saved ${saveStatusTime}` : 'Save'">
					<UButton icon="tabler:device-floppy-filled" variant="ghost" :color="saveStatusColor" size="xs" @click="saveCurrentCode">{{ saveStatusText }}<span v-if="saveStatusTime" class="save-time">&nbsp;{{ saveStatusTime }}</span></UButton>
				</UTooltip>
				<UTooltip v-if="!fileStore.activeFileIsSaved" text="Discard unsaved changes">
					<UButton icon="tabler:arrow-back-up" variant="ghost" color="neutral" size="xs" @click="revertCode">Revert</UButton>
				</UTooltip>
			</div>

			<div id="file-name">
				<!-- Names are capped at 40 chars (see MAX_FILE_NAME_LENGTH), but
				     the bar itself can get much narrower than that at small
				     panel widths — title gives the full name back on hover. -->
				<span class="file-name-text" :title="fileStore.activeFileName">{{ fileStore.activeFileName }}</span>

				<!-- Runs just this script as the entry point, regardless of
				     which one the game header's Restart button runs (always
				     main.js — see runMainScript). Text files aren't scripts. -->
				<UTooltip v-if="!fileStore.isTextFile(fileStore.activeFileName)" text="Run this script">
					<UChip inset color="warning" :show="runActiveHighlighted">
						<UButton icon="tabler:player-play-filled" variant="subtle" :color="runActiveHighlighted ? 'warning' : 'primary'" size="xs" @click="runActiveUserCode" />
					</UChip>
				</UTooltip>
			</div>

			<div class="reset-group">
				<!-- TODO: Right now I'm only checking if the user is signed in to decide how to display reset,
					ideally it will only exist in the sandbox view. Come back to this. -->
				<!-- <UTooltip v-if="!fileStore.projectId" text="Reset code to default">
					<UButton icon="tabler:arrow-back-up" label="Reset" variant="ghost" color="neutral" size="xs" @click="resetCode" />
				</UTooltip> -->

				<UTooltip text="Version">
					<UFieldGroup>
						<UBadge class="version-badge" color="primary" variant="subtle" size="xs">{{ apiVersionStore.selectedVersion }}</UBadge>
						<UDropdownMenu :items="apiVersionItems">
							<UButton color="primary" variant="subtle" icon="tabler:chevron-down" size="xs"/>
						</UDropdownMenu>
					</UFieldGroup>
				</UTooltip>
			</div>
		</div>
		<div id="code-container" class="editor" @drop="onEditorDrop">
			<!-- :key forces a full remount on file switch rather than calling
			     editorInstance.setModel() on the live instance. Calling setModel
			     a second time — from any later event (click, setTimeout, whatever),
			     not the initial synchronous mount — reliably hung the entire tab
			     in this Monaco version/environment, root cause not identified
			     despite ruling out model identity, FileTree-specific triggering,
			     the extra-lib size, layout thrashing, and worker-creation
			     failures. Full remount reuses the *initial* mount path, which is
			     proven reliable, at the cost of recreating the editor (and its
			     workers) on every file switch. -->
			<CodeEditor
				:key="fileStore.activeFileName"
				language="javascript"
				:theme="activeMonacoTheme"
				:options="editorOptions"
				@editorDidMount="handleMount"
				@error="handleErr"
			/>
		</div>
	</div>
	</CollapsiblePane>
</template>

<style scoped>
.editor {
	flex: 1 1 auto;
	/* The same automatic-minimum-size floor .panel-bar documents in main.css,
	   and the one thing that made it self-sustaining here. monaco-editor-vue3
	   nests two height: 100% divs inside this one, and Monaco writes an
	   explicit pixel height onto .monaco-editor below them — a percentage
	   height counts as auto for intrinsic sizing, so this flex item's
	   min-content height *is* whatever pixel height Monaco last laid out at.
	   Left at min-height: auto, dragging the code pane shorter couldn't shrink
	   this box past that: it kept its old height and simply overhung the pane,
	   with the overhang clipped by .collapsible-pane-frame. Monaco's own
	   automaticLayout observes this element, saw a size that had never
	   changed, and so never re-laid-out to match — the two held each other in
	   place. What got clipped away first was the bottom edge of the editor,
	   which is exactly where the horizontal scrollbar is drawn, so a long line
	   overflowed with no visible way to scroll to it. Every sibling pane's
	   scroll area already pairs flex: 1 1 auto with this (FileTree's
	   .file-tree, AssetLibrary, DocsPanel, ImagePreviewModal's viewer); this
	   one was the omission. */
	min-height: 0;
	overflow: visible;
}

#editor-bar {
	display: grid;
	/* The side columns split whatever the file name leaves them, which keeps
	   it centered while there's room. Each track still floors at its own
	   group's min-content (1fr is minmax(auto, 1fr)), so once there's no room
	   left the groups don't shrink into one another: the file name truncates
	   first, then the grid simply runs past the bar's right edge and
	   .panel-bar's overflow: hidden clips it — the same thing PhaserCanvas's
	   flex toolbar does at that width. */
	grid-template-columns: 1fr auto 1fr;
	/* Makes this bar's own width queryable by .save-time below. Named rather
	   than anonymous so the query can't accidentally resolve against some
	   other ancestor that later becomes a container. Safe to contain on the
	   inline axis here: the bar is a block-level grid stretched to the pane's
	   width, so its width never depended on its contents to begin with. */
	container: editor-bar / inline-size;
	/* display: flex; */
	/* align-items: end; */
	/* justify-items: center; */
	/* padding: 0 10px; */
	user-select: none;
	/* max-height: 24px; */
}

#file-name {
	display: inline-flex;
	align-items: center;
	gap: 0.25em;
	color: var(--theme-text);
	justify-self: center;
	/* Left at min-width: auto, this item's minimum is the run button alone:
	   .file-name-text can shrink to nothing, so the name ellipsizes before
	   the auto column takes any room from the groups either side. max-width
	   keeps it from claiming more than its column ever has to give. */
	max-width: 100%;
}

.file-name-text {
	flex: 1 1 auto;
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.save-group {
	display: inline-flex;
	align-self: center;
	gap: 0.5em;
	justify-self: start;
}

/* Below this the save button is the widest thing in the row — one third of
   the bar stops fitting "Saved 10:42:15 AM" at xs, and it's the label that
   would have wrapped the header taller back when it could. Dropping the time
   leaves "Saved", which fits down to widths where the whole bar is in
   trouble anyway; the tooltip still has the full value. */
@container editor-bar (max-width: 480px) {
	.save-time {
		display: none;
	}
}

.reset-group {
	display: inline-flex;
	justify-self: end;
	align-self: center;
	/* transform: translate(-1px, -1px) */
}

.version-badge {
	font-size: small;
	border-top-left-radius: var(--panel-border-radius);
	border-bottom-left-radius: var(--panel-border-radius);
	padding-left: 0.4em;
	padding-right: 0.4em;
}
</style>

<!-- Unscoped: these target Monaco's own decoration DOM, which it creates
     outside this component's scoped-attribute reach regardless of where
     the model is attached. -->
<style>
.error-line-highlight {
	background-color: color-mix(in srgb, var(--theme-error) 18%, transparent);
}

.error-line-margin {
	border-left: 3px solid var(--theme-error);
}

.warning-line-margin {
	border-left: 3px solid var(--theme-warning);
}
</style>