import * as ts from 'typescript'
import { resolveSpecifierCandidates, scriptKindFor } from '@api/scriptResolution'
import { compileToRunnable } from '@api/transpile'
import type { OutputLocation } from '@/sandbox/protocol'

// Lets project/guest scripts `import`/`export` between each other. Real ESM
// semantics (live bindings, default/named/namespace imports) via a Blob URL
// + dynamic import() per script, rather than a hand-rolled require() shim.
//
// Each script's `import` statements are textually rewritten (via the
// TypeScript parser, not regex) into calls against a runtime loader we
// control — the browser has no notion of "the other script in this
// project", so specifiers can't resolve on their own. `export` statements
// are left untouched; they're valid as-is once loaded as a real module.
//
// This all runs inside the sandbox iframe (see src/sandbox/), which is where
// the actual isolation lives. Script *content* comes from the host, since only
// it has the file store, so resolution is an async round trip.

// V8 defaults Error.stackTraceLimit to 10 — enough to capture *where* an
// error was thrown, but not necessarily far enough to reach the frame that
// matters here. locateError (below) needs to walk down the stack to
// whichever frame belongs to the user's own compiled script; a throw from an
// internal API file (a property setter, Vector2.from, etc.) reached through
// Phaser's own internal dispatch can easily sit more than 10 frames below
// that, silently truncating it off `.stack` before locateError ever sees
// it — not a wrong location, just none at all. A throw written directly in
// the user's own script never hit this, since it's only 1-2 frames deep,
// which is why the difference wasn't obvious until an internal file threw.
// Set once, here, since this module is the first thing the sandbox imports
// (see sandbox/main.ts).
Error.stackTraceLimit = 50

const API_GLOBAL = '__sunspriteApi'
const IMPORT_HELPER = '__sunspriteImport'
const BLOCK_HELPER = '__sunspriteBlocked'
const LOOP_GUARD = '__sunspriteLoopGuard'

// How long user code may loop without yielding before loopGuard stops it. Far
// below the point where the browser offers to kill the page, and far above
// anything a loop inside a game frame should legitimately take.
const LOOP_TIME_LIMIT_MS = 1000

/**
 * Names bound to a throwing stub in every user script's scope, so touching the
 * page from game code fails loudly and early instead of half-working.
 *
 * This is an ergonomic guardrail, *not* the security boundary — a script that
 * really wants the globals back can always reach them through a constructor
 * chain (`[].constructor.constructor('return this')()`), and no amount of
 * shadowing inside a realm prevents that. What makes it safe is *where* this
 * code runs: an `<iframe sandbox="allow-scripts">` with an opaque origin, so
 * the `document` a determined script digs out is the sandbox's own blank one,
 * not the editor's. See src/sandbox/hostBridge.ts.
 *
 * `eval` and `arguments` are deliberately absent: binding either is a
 * SyntaxError in a module (which is always strict mode). Language builtins like
 * Function are absent too — shadowing them buys nothing here and breaks
 * legitimate code.
 */
const BLOCKED_GLOBALS = [
    // Realm / frame access
    'globalThis', 'window', 'document', 'parent', 'top', 'self', 'frames', 'opener',
    // Page & navigation
    'location', 'history', 'navigator', 'screen', 'alert', 'confirm', 'prompt', 'open', 'print',
    // Storage
    'localStorage', 'sessionStorage', 'indexedDB', 'caches', 'cookieStore',
    // Network & background execution
    'fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'Worker', 'SharedWorker', 'Notification',
    // Messaging
    'postMessage', 'BroadcastChannel',
]

// Compiled-output line -> editor line, per script, for the run in progress.
// Only TypeScript ever lands here: a .js script executes line-for-line as
// written, so its compiled lines already are the ones its editor shows. Cleared at the start
// of every run — script contents are re-read each time, so a stale map would
// be describing an edit that's already been superseded.
const lineMaps = new Map<string, number[]>()

export type ScriptResolver = (name: string) => Promise<string | undefined>

let resolveScriptContent: ScriptResolver = async () => undefined

/**
 * Installs the function used to fetch a script's source by name. In the sandbox
 * this asks the host over postMessage; tests or other embedders can supply
 * anything with the same shape.
 */
export function setScriptResolver(resolver: ScriptResolver) {
    resolveScriptContent = resolver
}

// Splices each top-level `import` statement into a
// `const { ... } = await __sunspriteImport('specifier')` call.
//
// Every replacement is padded back out to the number of lines the statement it
// replaced spanned, so the rewrite never moves anything below it. That padding
// isn't cosmetic: a multi-line `import { a,\n b } from './x.js'` used to
// collapse to one line and silently shift every error location after it down
// by one — and with TypeScript in the mix it would also desynchronize the
// transpile's source map, which is built against the pre-rewrite line
// numbering.
function rewriteImports(source: string, label: string): string {
    const sourceFile = ts.createSourceFile(label, source, ts.ScriptTarget.ES2020, true, scriptKindFor(label))
    const edits: { start: number, end: number, text: string }[] = []

    // The replacement always occupies one line; anything the original spanned
    // beyond that is made up with bare newlines after it.
    const pad = (text: string, start: number, end: number) =>
        text + '\n'.repeat(source.slice(start, end).split('\n').length - 1)

    for (const statement of sourceFile.statements) {
        if (!ts.isImportDeclaration(statement)) continue
        if (!statement.moduleSpecifier || !ts.isStringLiteral(statement.moduleSpecifier)) continue

        const specifier = statement.moduleSpecifier.text
        const clause = statement.importClause
        const start = statement.getStart(sourceFile)
        const end = statement.getEnd()

        const args = JSON.stringify(specifier)

        if (!clause) {
            // Side-effect only: `import './x.js'`
            edits.push({ start, end, text: pad(`await ${IMPORT_HELPER}(${args});`, start, end) })
            continue
        }

        if (clause.namedBindings && ts.isNamespaceImport(clause.namedBindings)) {
            // `import * as ns from './x.js'`
            const nsName = clause.namedBindings.name.text
            edits.push({ start, end, text: pad(`const ${nsName} = await ${IMPORT_HELPER}(${args});`, start, end) })
            continue
        }

        const bindings: string[] = []
        if (clause.name) bindings.push(`default: ${clause.name.text}`)
        if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
            for (const element of clause.namedBindings.elements) {
                const imported = element.propertyName ? element.propertyName.text : element.name.text
                bindings.push(imported === element.name.text ? imported : `${imported}: ${element.name.text}`)
            }
        }

        edits.push({ start, end, text: pad(`const { ${bindings.join(', ')} } = await ${IMPORT_HELPER}(${args});`, start, end) })
    }

    let result = source
    for (const edit of edits.sort((a, b) => b.start - a.start)) {
        result = result.slice(0, edit.start) + edit.text + result.slice(edit.end)
    }
    return result
}

// Plants a LOOP_GUARD call at the top of every loop body, so a loop that never
// finishes throws (see loopGuard) instead of hanging the sandbox until the
// browser offers to kill the page. Same text-splicing approach as
// rewriteImports, and for the same reason: every insertion lands on a line that
// already exists, so nothing below it moves and error locations stay exact.
//
// A body that isn't already a block is wrapped in one, so the guard runs on
// every iteration rather than once after the loop.
function guardLoops(source: string, label: string): string {
    const sourceFile = ts.createSourceFile(label, source, ts.ScriptTarget.ES2020, true, scriptKindFor(label))
    const call = `${LOOP_GUARD}();`
    const edits: { at: number, text: string }[] = []

    const visit = (node: ts.Node): void => {
        if (ts.isIterationStatement(node, false)) {
            const body = node.statement
            if (ts.isBlock(body)) {
                edits.push({ at: body.getStart(sourceFile) + 1, text: call })
            } else {
                edits.push({ at: body.getStart(sourceFile), text: `{${call}` })
                edits.push({ at: body.getEnd(), text: '}' })
            }
        }
        ts.forEachChild(node, visit)
    }
    visit(sourceFile)

    // Back to front, so each edit's offset is still valid when it's applied.
    // Two edits only ever share an offset when both are a closing '}' (an
    // unbraced loop nested as the unbraced body of another), so their
    // relative order doesn't matter.
    let result = source
    for (const edit of edits.sort((a, b) => b.at - a.at)) {
        result = result.slice(0, edit.at) + edit.text + result.slice(edit.at)
    }
    return result
}

// loopGuard's state for the current synchronous slice: everything that runs
// between two points where the sandbox yields (a frame ending, an `await`).
let sliceArmed = false
let sliceStart = 0
let sliceTripped = false

/**
 * Called at the top of every loop iteration in user code (see guardLoops).
 * Times how long the sandbox has gone without yielding, and throws once that
 * passes LOOP_TIME_LIMIT_MS.
 *
 * The clock starts at the first iteration in a slice and is stopped by a
 * queued microtask, which can only run once the current synchronous stretch of
 * code has ended. A loop that `await`s, or finishes and lets the frame end,
 * lets it run and the next slice starts fresh; a loop that never yields never
 * does, so its time keeps adding up. That keeps a long-lived async loop, or a
 * forever() body that loops a little every frame, from ever tripping it.
 *
 * Once tripped, every guard throws until the slice ends (or resetLoopGuard is
 * called) — otherwise an outer loop with a try/catch inside it would swallow
 * the inner loop's error and carry on hanging the page anyway.
 */
function loopGuard(): void {
    if (sliceTripped) throw loopTimeoutError()

    if (!sliceArmed) {
        sliceArmed = true
        sliceStart = performance.now()
        queueMicrotask(resetLoopGuard)
        return
    }

    if (performance.now() - sliceStart > LOOP_TIME_LIMIT_MS) {
        sliceTripped = true
        throw loopTimeoutError()
    }
}

function loopTimeoutError(): Error {
    const seconds = LOOP_TIME_LIMIT_MS / 1000
    return new Error(`This loop ran for over ${seconds} second${seconds === 1 ? '' : 's'} without finishing, so it was stopped. Is it an infinite loop?`)
}

/**
 * Starts loopGuard's clock over. Called by the runtime once a user callback's
 * error has been caught: by then the stack has unwound out of whatever loop
 * tripped the guard, so the hang is over, and the next callback in the same
 * frame shouldn't inherit the blame for it.
 */
export function resetLoopGuard(): void {
    sliceArmed = false
    sliceTripped = false
}

/**
 * Builds the per-run module every user script imports its API from.
 *
 * The API can't be handed to user scripts through `globalThis` any more: the
 * prelude shadows `globalThis` itself, and a `const globalThis` puts the whole
 * module scope in its temporal dead zone — including the prelude's own lookup.
 * Re-exporting through a module we generate sidesteps that (this module has no
 * shadowing of its own), and has the side benefit that the runner's internals
 * are no longer sitting on the global object where user code could swap them
 * out from under the next script to load.
 */
function buildApiModuleSource(apiKeys: string[]): string {
    const lines = [`const api = globalThis.${API_GLOBAL};`]

    for (const key of apiKeys) {
        lines.push(`export const ${key} = api[${JSON.stringify(key)}];`)
    }

    lines.push(`export const ${IMPORT_HELPER} = globalThis.${IMPORT_HELPER};`)
    lines.push(`export const ${BLOCK_HELPER} = globalThis.${BLOCK_HELPER};`)
    lines.push(`export const ${LOOP_GUARD} = globalThis.${LOOP_GUARD};`)

    return lines.join('\n')
}

/**
 * Prepends the API import and the blocked-global stubs so existing scripts that
 * never used import/export keep calling `Sprite(...)` etc. completely unchanged.
 *
 * Everything goes on a single physical line so error line numbers reported
 * against the compiled module still line up with what the user sees in the
 * editor (offset by exactly the one prelude line, as before).
 *
 * The trailing `//# sourceURL=` comment gives the compiled Blob module the
 * script's own name in stack traces (`main.js:12:3`) instead of an opaque
 * `blob:...` URL — see locateError below, which depends on it.
 */
function compileScript(source: string, label: string, apiKeys: string[], apiUrl: string): string {
    checkSyntax(source, label)
    checkPreludeNames(source, label, apiKeys)

    // Guarded before transpiling, so it covers .js and .ts alike, and so a
    // TypeScript source map points the guard's own throw back at the loop
    // it was planted in.
    const guarded = guardLoops(source, label)

    // Transpiled first, so the rewriting below only ever sees JavaScript:
    // TypeScript elides its own `import type` statements here and emits every
    // surviving import on a single line, which is what lets the (line-
    // preserving) rewrite leave the source map underneath it intact.
    const { code, lineMap } = compileToRunnable(guarded, label)
    if (lineMap) lineMaps.set(label, lineMap)
    else lineMaps.delete(label)

    const imported = [...apiKeys, IMPORT_HELPER, BLOCK_HELPER, LOOP_GUARD]
    const parts = [`import { ${imported.join(', ')} } from ${JSON.stringify(apiUrl)};`]

    // An API name always wins over a blocked one: `print` is Sunsprite's, not
    // window.print, and the api object is the source of truth for that.
    const shadowed = BLOCKED_GLOBALS.filter((name) => !apiKeys.includes(name))
    if (shadowed.length) {
        const bindings = shadowed
            .map((name) => `${name} = ${BLOCK_HELPER}(${JSON.stringify(name)})`)
            .join(', ')
        parts.push(`const ${bindings};`)
    }

    return parts.join(' ') + '\n' + rewriteImports(code, label) + `\n//# sourceURL=${label}`
}

// A location stashed directly on an Error we threw ourselves — see
// checkSyntax below — takes priority over stack-parsing in locateError,
// since the whole reason it exists is for cases where the stack has none.
interface LocatedError extends Error {
    __sunspriteLocation?: OutputLocation
}

function withLocation<T extends Error>(error: T, location: OutputLocation): T {
    (error as LocatedError).__sunspriteLocation = location
    return error
}

/**
 * Parses `source` with the same TS parser rewriteImports already depends on,
 * *before* any of the rewriting/prelude below, so a syntax error is caught
 * against exactly the line numbers the user's own editor shows — unlike a
 * syntax error from the compiled Blob module's own dynamic import(), which
 * V8 throws with no line/column at all (just "SyntaxError: Unexpected
 * token"), leaving locateError's stack-parsing nothing to recover.
 */
function checkSyntax(source: string, label: string): void {
    const { diagnostics } = ts.transpileModule(source, {
        // Also what decides how it's parsed: transpileModule reads the script
        // kind off this name's extension, so a .ts script is checked as
        // TypeScript and its own type annotations aren't reported as syntax
        // errors the way they would be under a .js name.
        fileName: label,
        reportDiagnostics: true,
        // Matches the target the editor's own TS worker checks against
        // (CodeEditor.vue) — otherwise perfectly valid modern syntax (e.g.
        // optional chaining) risks a false-positive "not supported" diagnostic
        // from whatever older default transpileModule would otherwise assume.
        compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext },
    })

    const diagnostic = diagnostics?.find((d) => d.category === ts.DiagnosticCategory.Error)
    if (diagnostic && diagnostic.start !== undefined && diagnostic.file) {
        const { line } = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start)
        const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')
        throw withLocation(new SyntaxError(message), { script: label, line: line + 1 })
    }

    checkGrammarRestrictions(source, label)
}

/**
 * Rejects a top-level declaration that reuses a name compileScript's prelude
 * already binds: an API name, a blocked global, or one of the runtime's own
 * helpers. Both sides land in the same module scope, so V8 refuses the
 * compiled module with "Identifier 'x' has already been declared", and with no
 * location, for the same reason checkSyntax exists. checkSyntax can't catch it
 * itself: it only sees the user's source, where the name is declared once.
 */
function checkPreludeNames(source: string, label: string, apiKeys: string[]): void {
    const apiNames = new Set(apiKeys)
    const reservedNames = new Set<string>([...BLOCKED_GLOBALS, IMPORT_HELPER, BLOCK_HELPER, LOOP_GUARD])

    const sourceFile = ts.createSourceFile(label, source, ts.ScriptTarget.ES2020, true, scriptKindFor(label))
    for (const name of topLevelDeclaredNames(sourceFile)) {
        // An API name wins over a blocked one, matching compileScript.
        const message = apiNames.has(name.text)
            ? `'${name.text}' is already defined by Sunsprite and can't be redeclared.`
            : reservedNames.has(name.text)
                ? `'${name.text}' is a reserved name and can't be declared in a Sunsprite script.`
                : undefined
        if (!message) continue

        const { line } = sourceFile.getLineAndCharacterOfPosition(name.getStart(sourceFile))
        throw withLocation(new SyntaxError(message), { script: label, line: line + 1 })
    }
}

/**
 * The identifiers a script's top level binds at runtime, in source order:
 * variables (destructured ones included), functions, classes, enums, and
 * imports, which rewriteImports turns into `const`s. Anything TypeScript
 * erases (`declare`, `import type`, interfaces, type aliases) binds nothing
 * and is left out.
 */
function topLevelDeclaredNames(sourceFile: ts.SourceFile): ts.Identifier[] {
    const names: ts.Identifier[] = []

    const isAmbient = (node: ts.Node) =>
        ts.canHaveModifiers(node) && !!ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)

    const addBinding = (name: ts.BindingName) => {
        if (ts.isIdentifier(name)) {
            names.push(name)
            return
        }
        for (const element of name.elements) {
            if (!ts.isOmittedExpression(element)) addBinding(element.name)
        }
    }

    for (const statement of sourceFile.statements) {
        if (ts.isVariableStatement(statement)) {
            if (isAmbient(statement)) continue
            for (const declaration of statement.declarationList.declarations) addBinding(declaration.name)
        } else if (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement)) {
            if (!isAmbient(statement) && statement.name) names.push(statement.name)
        } else if (ts.isImportDeclaration(statement)) {
            const clause = statement.importClause
            if (!clause || clause.isTypeOnly) continue
            if (clause.name) names.push(clause.name)
            const bindings = clause.namedBindings
            if (bindings && ts.isNamespaceImport(bindings)) names.push(bindings.name)
            if (bindings && ts.isNamedImports(bindings)) {
                for (const element of bindings.elements) {
                    if (!element.isTypeOnly) names.push(element.name)
                }
            }
        }
    }
    return names
}

// Diagnostic codes TS only raises from a full semantic pass (the binder),
// not from parsing alone — but that are genuine grammar violations regardless
// of context, unlike the vast majority of what a semantic pass flags (e.g.
// "cannot find name 'Sprite'", which is only an error because this isolated
// single-file check has no idea the runtime prelude defines it). Restricted
// to a narrow, deliberately-curated allowlist so running the checker below
// can never fail a script for a reason that wouldn't have failed at runtime —
// each entry here was verified (see moduleRunner test notes) to both (a) be
// a genuine compile-time SyntaxError in real V8 and (b) never fire merely
// because this isolated single-file check can't see the runtime's ambient
// globals. `arguments`/`eval` restrictions are deliberately NOT here: TS only
// flags them via "cannot find name", the exact code every ordinary script
// trips on for Sprite/forever/print/etc., so there's no safe way to tell
// those apart here.
const GRAMMAR_RESTRICTION_CODES = new Set([
    1104,  // "A 'continue' statement can only be used within an enclosing iteration statement."
    1105,  // "A 'break' statement can only be used within an enclosing iteration or switch statement."
    1108,  // "A 'return' statement can only be used within a function body."
    1155,  // "'const' declarations must be initialized."
    1163,  // "A 'yield' expression is only allowed in a generator body."
    2300,  // "Duplicate identifier '...'." — only on some declarations, see isDuplicateDeclarationError
    2410,  // "The 'with' statement is not supported."
    2451,  // "Cannot redeclare block-scoped variable '...'."
    2703,  // "The operand of a 'delete' operator must be a property reference."
    17013, // "Meta-property 'new.target' is only allowed in the body of a function..."
    18016, // "Private identifiers are not allowed outside class bodies."
])

/**
 * Catches constructs TS's own parser accepts but the actual runtime's
 * grammar doesn't — e.g. a stray `#name` outside a class, or a `continue`
 * outside a loop, are both valid enough to survive transpileModule's
 * syntax-only pass above, but V8 rejects them at parse time with a
 * SyntaxError that (like all of them) carries no location. Always runs
 * (rather than gating on some cheap substring check first, the way an
 * earlier version of this gated on the source containing '#'): the codes
 * above cover far too broad a set of ordinary-looking syntax for any single
 * cheap pre-filter to be worth the complexity.
 */
function checkGrammarRestrictions(source: string, label: string): void {
    const sourceFile = ts.createSourceFile(label, source, ts.ScriptTarget.ES2020, true, scriptKindFor(label))
    const compilerOptions: ts.CompilerOptions = {
        allowJs: true,
        checkJs: true,
        noLib: true,
        noResolve: true,
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.ESNext,
    }
    const host: ts.CompilerHost = {
        getSourceFile: (fileName) => fileName === label ? sourceFile : undefined,
        getDefaultLibFileName: () => 'lib.d.ts',
        writeFile: () => {},
        getCurrentDirectory: () => '',
        getDirectories: () => [],
        fileExists: (fileName) => fileName === label,
        readFile: () => undefined,
        getCanonicalFileName: (fileName) => fileName,
        useCaseSensitiveFileNames: () => true,
        getNewLine: () => '\n',
    }

    const program = ts.createProgram([label], compilerOptions, host)
    const diagnostic = program.getSemanticDiagnostics(sourceFile)
        .find((d) => GRAMMAR_RESTRICTION_CODES.has(d.code) && (d.code !== 2300 || isDuplicateDeclarationError(d, sourceFile)))
    if (!diagnostic || diagnostic.start === undefined || !diagnostic.file) return

    const { line } = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start)
    const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')
    throw withLocation(new SyntaxError(message), { script: label, line: line + 1 })
}

/**
 * Whether a 2300 "Duplicate identifier" diagnostic is one V8 also rejects.
 * TS raises 2300 for more than real duplicate declarations; in a .js file it
 * also treats top-level `obj.prop = value` assignments as declaring `prop`,
 * so `label.text = 'a'` followed by `label.text = () => 'b'` reports
 * `text` as a duplicate (a property, then a method) in a script that runs
 * fine. Duplicate public class members (two getters, or a field and a method)
 * are flagged too, and are just as legal.
 *
 * So it's an allowlist of the cases V8 rejects: the flagged name is the name
 * of a parameter or destructured binding (`function f(a, a)`), a variable,
 * function or class declaration (`class K {}; class K {}`, or `var h` with
 * `function h` in a module), or a #private class member. Anything else is
 * skipped; if V8 does reject it after all, the import still fails, just
 * without the line number this check exists to add.
 */
function isDuplicateDeclarationError(diagnostic: ts.Diagnostic, sourceFile: ts.SourceFile): boolean {
    if (diagnostic.start === undefined) return false
    const node = innermostNodeAt(sourceFile, diagnostic.start)
    if (!node) return false
    if (ts.isPrivateIdentifier(node)) return true
    if (!ts.isIdentifier(node)) return false

    const parent = node.parent
    return (
        ts.isParameter(parent) ||
        ts.isBindingElement(parent) ||
        ts.isVariableDeclaration(parent) ||
        ts.isFunctionDeclaration(parent) ||
        ts.isClassDeclaration(parent)
    ) && parent.name === node
}

/** The deepest node whose text (leading trivia excluded) contains `position`. */
function innermostNodeAt(sourceFile: ts.SourceFile, position: number): ts.Node | undefined {
    let found: ts.Node | undefined
    const visit = (node: ts.Node) => {
        if (node.getStart(sourceFile) <= position && position < node.getEnd()) {
            found = node
            ts.forEachChild(node, visit)
        }
    }
    ts.forEachChild(sourceFile, visit)
    return found
}

// Matches a Chrome/V8-style stack frame line, e.g. `    at foo (main.js:12:3)`
// or `    at main.js:12:3`. Frames from real page/bundle code report a full
// URL (`http://...`) or an un-sourceURL'd blob (`blob:...`); only frames
// inside a compiled user script report a bare name, because that's exactly
// what the `//# sourceURL=` comment above gives them.
const STACK_FRAME_RE = /at\s+(?:.*?\s+\()?([^\s():]+):(\d+):(\d+)\)?\s*$/

/**
 * Translates a line of a script's compiled body back to the line its editor
 * shows. Identity for JavaScript, which runs exactly as written; a source-map
 * lookup for TypeScript, whose emit moves lines around freely — an `enum`
 * expands into five, a multi-line signature collapses into one.
 *
 * An output line with no mapping of its own (a closing brace TS generated,
 * say) walks back to the nearest one above it: that line still sits inside
 * whatever construct the mapped line came from, which is the location worth
 * reporting. Falling all the way through means reporting the compiled line
 * unchanged, which is what a .js script wants anyway.
 */
function sourceLineFor(script: string, compiledLine: number): number {
    const lineMap = lineMaps.get(script)
    if (!lineMap) return compiledLine

    for (let line = compiledLine; line > 0; line--) {
        const sourceLine = lineMap[line]
        if (sourceLine !== undefined) return sourceLine
    }
    return compiledLine
}

/**
 * Best-effort recovery of "which script, which line" from a thrown error's
 * stack trace, for surfacing in the output panel. Returns undefined rather
 * than guessing wrong — e.g. for a stack format this doesn't recognize, or an
 * error with no useful stack at all (some resolution failures are just
 * `throw new Error(...)` from this module itself).
 */
export function locateError(error: unknown): OutputLocation | undefined {
    if (!(error instanceof Error)) return undefined

    const attached = (error as LocatedError).__sunspriteLocation
    if (attached) return attached

    if (!error.stack) return undefined

    for (const rawLine of error.stack.split('\n')) {
        const match = rawLine.match(STACK_FRAME_RE)
        if (!match) continue

        const [, file, lineStr] = match
        if (!file || !lineStr) continue
        if (file.includes('://') || file.startsWith('blob:')) continue

        // -1 undoes the single prelude line every compiled script is given
        // above, landing on a line of the compiled body.
        return { script: file, line: sourceLineFor(file, Math.max(1, Number(lineStr) - 1)) }
    }
    return undefined
}

/**
 * Same recovery as locateError, for internal API code (Vector2.from, a
 * property setter, etc.) that wants to point at whichever user script line
 * called into it *without* throwing — e.g. a warning that still returns a
 * usable value and shouldn't unwind the call like an actual throw would.
 * Captures a fresh Error purely for its stack trace; the message is never
 * shown, only its call site matters.
 */
export function currentLocation(): OutputLocation | undefined {
    return locateError(new Error())
}

/**
 * Stand-in for a blocked global: any property read, call, or construction
 * throws with a message naming what was touched, rather than failing later as a
 * confusing `undefined is not an object`.
 */
function blockedGlobal(name: string): unknown {
    const fail = (): never => {
        throw new Error(`'${name}' is not available — Sunsprite games run in a sandbox with no access to the page.`)
    }

    return new Proxy(function () {} as object, {
        get(_target, property) {
            // Let engine-internal probes through, so a stub reaching an `await`
            // or a string coercion fails on its own terms instead of throwing a
            // misleading "not available" from inside the runtime.
            if (property === 'then' || typeof property === 'symbol') return undefined
            return fail()
        },
        set: fail,
        has: fail,
        apply: fail,
        construct: fail,
    })
}

function runAsModule(code: string): Promise<any> {
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
    return import(/* @vite-ignore */ url).finally(() => URL.revokeObjectURL(url))
}

export async function runEntryModule(entryCode: string, api: Record<string, unknown>, entryName: string): Promise<void> {
    const apiKeys = Object.keys(api)

    // Held for the whole run: every script compiled below imports this exact
    // URL, and the module map only dedupes them while the entry is alive.
    const apiUrl = URL.createObjectURL(
        new Blob([buildApiModuleSource(apiKeys)], { type: 'text/javascript' })
    )

    // Fresh per run: re-reads current file contents, and a script imported
    // from two different places in the same run only executes once.
    const cache = new Map<string, Promise<any>>()
    lineMaps.clear()

    function importScript(specifier: string): Promise<any> {
        // An extensionless './helper' names one file per script extension, and
        // the one that actually exists wins — at most one can, since script
        // names are unique by base name (see scriptResolution.ts).
        const candidates = resolveSpecifierCandidates(specifier)

        // Every candidate is checked, not just the first: the same file can be
        // reached by different specifiers — './util' and './util.js' — and it
        // still has to run only once.
        for (const name of candidates) {
            const cached = cache.get(name)
            if (cached) return cached
        }

        // Which candidate actually existed, filled in below as soon as one does.
        let resolvedName: string | undefined

        const loadFirstExisting = async (): Promise<any> => {
            for (const name of candidates) {
                const content = await resolveScriptContent(name)
                if (content === undefined) continue
                resolvedName = name
                return runAsModule(compileScript(content, name, apiKeys, apiUrl))
            }
            const names = candidates.map((name) => `"${name}"`).join(' or ')
            throw new Error(`Cannot resolve import "${specifier}": no script named ${names} in this project`)
        }

        const promise = loadFirstExisting()

        // Registered synchronously, before anything awaits: a script imported
        // twice must not start two copies of itself in the gap.
        cache.set(candidates[0]!, promise)

        // And under its real name once that's known, so a later import
        // spelling it differently ('./util.js' where this one said './util')
        // gets this same module rather than a second copy. The rejection arm
        // is a no-op on purpose — it only stops this bookkeeping branch from
        // becoming an unhandled rejection; whoever awaits `promise` itself
        // still sees the failure.
        void promise.then(() => {
            if (resolvedName) cache.set(resolvedName, promise)
        }, () => {})

        return promise
    }

    ;(globalThis as any)[API_GLOBAL] = api
    ;(globalThis as any)[IMPORT_HELPER] = importScript
    ;(globalThis as any)[BLOCK_HELPER] = blockedGlobal
    ;(globalThis as any)[LOOP_GUARD] = loopGuard
    resetLoopGuard()

    try {
        await runAsModule(compileScript(entryCode, entryName, apiKeys, apiUrl))
    } finally {
        URL.revokeObjectURL(apiUrl)
    }
}
