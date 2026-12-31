import { readdirSync } from 'node:fs'
import path from 'node:path'
import { REPO_ROOT } from '../aliases'

export { REPO_ROOT }

const API_DIR = path.join(REPO_ROOT, 'src', 'api')
const SANDBOX_DIR = path.join(REPO_ROOT, 'src', 'sandbox')
const DOCS_API_DIR = path.join(REPO_ROOT, 'src', 'docs', 'content', 'api')

export function apiPath(...segments: string[]): string {
    return path.join(API_DIR, ...segments)
}

export function sandboxPath(...segments: string[]): string {
    return path.join(SANDBOX_DIR, ...segments)
}

export const MIXINS = [
    { file: apiPath('mixins', 'Alignable.ts'), typeName: 'AlignableProps', functionName: 'Alignable' },
    { file: apiPath('mixins', 'Positionable.ts'), typeName: 'PositionableProps', functionName: 'Positionable' },
    { file: apiPath('mixins', 'Sizable.ts'), typeName: 'SizableProps', functionName: 'Sizable' },
    { file: apiPath('mixins', 'Rotatable.ts'), typeName: 'RotatableProps', functionName: 'Rotatable' },
    // typeName stays undefined while OrientableProps is empty — nothing consumes
    // an `OrientableProps` declaration, so emitting an empty one would just be noise.
    // Fill it in the moment the type gains a real field.
    { file: apiPath('mixins', 'Orientable.ts'), typeName: undefined, functionName: 'Orientable' },
    { file: apiPath('mixins', 'Viewable.ts'), typeName: 'ViewableProps', functionName: 'Viewable' },
    { file: apiPath('mixins', 'Interactable.ts'), typeName: 'InteractableProps', functionName: 'Interactable' },
    { file: apiPath('mixins', 'Timeable.ts'), typeName: undefined, functionName: 'Timeable' },
    { file: apiPath('mixins', 'Destructible.ts'), typeName: undefined, functionName: 'Destructible' },
    { file: apiPath('mixins', 'Collidable.ts'), typeName: 'CollidableProps', functionName: 'Collidable' },
    { file: apiPath('mixins', 'Parentable.ts'), typeName: 'ParentableProps', functionName: 'Parentable' },
    // Shape-only, composed by Shape.ts rather than GameObject.ts — so they
    // reach Rectangle/Circle through `extends Shape`, not a mixin chain the
    // class itself writes out. Still listed here like any other mixin:
    // resolveComposedMembers looks every name in a chain up in this array, so
    // a mixin missing from it is silently skipped and its members vanish from
    // the composing class's declarations.
    { file: apiPath('mixins', 'Fillable.ts'), typeName: 'FillableProps', functionName: 'Fillable' },
    { file: apiPath('mixins', 'Outlinable.ts'), typeName: 'OutlinableProps', functionName: 'Outlinable' },
    // Turns a world class into its UI counterpart (see UI.ts). It wraps a whole concrete class
    // rather than an inline `class {...}`, which resolveComposedMembers layers first.
    { file: apiPath('mixins', 'ScreenSpaced.ts'), typeName: undefined, functionName: 'ScreenSpaced' },
] as const

export const CONCRETE_CLASSES = [
    { file: apiPath('Sprite.ts'), typeName: 'SpriteProps', className: 'Sprite', constructorParams: undefined },
    { file: apiPath('Rectangle.ts'), typeName: 'RectangleProps', className: 'Rectangle', constructorParams: undefined },
    { file: apiPath('Circle.ts'), typeName: 'CircleProps', className: 'Circle', constructorParams: undefined },
    { file: apiPath('Label.ts'), typeName: 'LabelProps', className: 'Label', constructorParams: undefined },
    { file: apiPath('Line.ts'), typeName: 'LineProps', className: 'Line', constructorParams: undefined },
    { file: apiPath('HLine.ts'), typeName: 'HLineProps', className: 'HLine', constructorParams: undefined },
    { file: apiPath('VLine.ts'), typeName: 'VLineProps', className: 'VLine', constructorParams: undefined },
    // Composes its own mixin chain (no GameObject: nothing to draw), like Line does.
    { file: apiPath('Group.ts'), typeName: 'GroupProps', className: 'Group', constructorParams: undefined },
    // UI.Sprite, UI.Label, etc.: each takes its world class's props, so there's no props type of
    // their own to extract, and constructorParams names the world class's. apiLib.ts declares
    // them inside `namespace UI`; a snapshot's api.d.ts declares them as plain classes.
    { file: apiPath('UI.ts'), typeName: undefined, className: 'UISprite', constructorParams: 'options?: SpriteProps' },
    { file: apiPath('UI.ts'), typeName: undefined, className: 'UILabel', constructorParams: 'options?: LabelProps' },
    { file: apiPath('UI.ts'), typeName: undefined, className: 'UICircle', constructorParams: 'options?: CircleProps' },
    { file: apiPath('UI.ts'), typeName: undefined, className: 'UIRectangle', constructorParams: 'options?: RectangleProps' },
    { file: apiPath('UI.ts'), typeName: undefined, className: 'UILine', constructorParams: 'options?: LineProps' },
    { file: apiPath('UI.ts'), typeName: undefined, className: 'UIGroup', constructorParams: 'options?: GroupProps' },
    // Not a GameObject and not a singleton: a plain class user code constructs
    // with an options object, so it takes the same typeName path the objects
    // above do. SoundProps has no base to intersect with, which both
    // extractPropsFields and snapshot-api's findPropsBasePrefix already handle.
    { file: apiPath('Sound.ts'), typeName: 'SoundProps', className: 'Sound', constructorParams: undefined },
    // Singleton/value classes below have no `*Props` options-object type, so
    // typeName is left undefined (extractConcreteClass skips the props-type
    // lookup entirely in that case). Two different real shapes hide behind
    // that, distinguished by constructorParams: Camera/Screen/Clock/Mouse
    // are singleton *instances* the real api object exposes directly
    // (`Camera: camera`, etc.) — never constructed by user code, so
    // constructorParams stays undefined and both api.d.ts and apiLib.ts
    // render them as `declare const X: {...}`, no constructor at all.
    // Timer/Vector2 are real classes user code does construct (`new
    // Timer()`, `new Vector2(x, y)`), so constructorParams carries their
    // real (hand-written — constructors aren't extracted) parameter list,
    // and both render as `declare class X { constructor(...); ... }`.
    // Mouse lives in types.ts, not its own file — findExportedClass looks
    // the class up by className, regardless of file name.
    { file: apiPath('Camera.ts'), typeName: undefined, className: 'Camera', constructorParams: undefined },
    { file: apiPath('Vector2.ts'), typeName: undefined, className: 'Vector2', constructorParams: 'x: number, y: number' },
    { file: apiPath('Timer.ts'), typeName: undefined, className: 'Timer', constructorParams: '' },
    { file: apiPath('Clock.ts'), typeName: undefined, className: 'Clock', constructorParams: undefined },
    { file: apiPath('Screen.ts'), typeName: undefined, className: 'Screen', constructorParams: undefined },
    { file: apiPath('types.ts'), typeName: undefined, className: 'Mouse', constructorParams: undefined },
    { file: apiPath('Background.ts'), typeName: undefined, className: 'Background', constructorParams: undefined },
    { file: apiPath('Mixer.ts'), typeName: undefined, className: 'Mixer', constructorParams: undefined },
] as const

/**
 * Classes user code gets instances of but never reaches by name — not keys of
 * core.ts's `api` object, so neither constructible nor a global value. Their
 * members are extracted exactly like CONCRETE_CLASSES', but they're declared
 * as an `interface` (type only): a `class`/`const` declaration would let the
 * editor accept `new Bus(...)` or `Bus.x`, which throw at runtime.
 */
export const TYPE_ONLY_CLASSES = [
    // Reached through Mixer.bus(name) / Mixer.addBus(...) / Mixer.buses.
    { file: apiPath('Bus.ts'), className: 'Bus' },
] as const

export const GAME_OBJECT_FILE = apiPath('GameObject.ts')

/**
 * Where the `Colors` object lives — its names and values are frozen into each
 * snapshot's generated.ts (see snapshot-api.ts) so the editor's color
 * completions and swatches match the version selected.
 */
export const COLORS_FILE = apiPath('Colors.ts')

/**
 * Plain `const <exportName> = {...}` object literals (not classes) that are
 * part of the real api-object surface — Random, Files and Phaser. Extracted via
 * extractObjectLiteral into the same propsFields/members shape a concrete
 * class produces, so it shares render.ts's existing output path.
 */
export const OBJECT_LITERALS = [
    { file: apiPath('Random.ts'), exportName: 'Random', className: 'Random' },
    { file: apiPath('Files.ts'), exportName: 'Files', className: 'Files' },
    { file: apiPath('PhaserRef.ts'), exportName: 'Phaser', className: 'Phaser' },
] as const

/**
 * Type aliases user code needs by name because some generated member refers
 * to them (e.g. Background.style's `BackgroundStyle`, Background.set's
 * `BackgroundProps`). Each is emitted as a standalone `declare type Name = ...`.
 *
 * Two shapes, both handled by extractTypeAlias: an alias written in terms of
 * something that isn't itself part of the lib (`typeof Styles[keyof typeof
 * Styles]`) is fully expanded by the checker, while an object-shaped one
 * (BackgroundProps) renders its own fields verbatim, JSDoc intact — the same
 * way a mixin's `*Props` type does.
 *
 * Note this is where a *setter* props type belongs, not CONCRETE_CLASSES'
 * `typeName`: that one means "the options type this class's constructor
 * takes", and apiLib/snapshot-api both render it as exactly that. Background
 * is a singleton with no constructor at all, so its props type is just
 * another alias its members refer to.
 */
export const TYPE_ALIASES = [
    { file: apiPath('Background.ts'), name: 'BackgroundStyle' },
    { file: apiPath('Background.ts'), name: 'BackgroundProps' },
    // Mixer.addBus's options object.
    { file: apiPath('Bus.ts'), name: 'BusProps' },
    // Sprite.tintMode's getter type. The TintMode enum itself isn't on the api
    // object, so this alias expands it to its plain string values.
    { file: apiPath('Sprite.ts'), name: 'TintModeName' },
    // Sprite.blendMode's getter type, the same way.
    { file: apiPath('Sprite.ts'), name: 'BlendModeName' },
    // The screenSpace getter's type on everything composing Alignable.
    { file: apiPath('mixins', 'Alignable.ts'), name: 'AlignableScreenSpace' },
    // The screenSpace getter's type on Group, which composes Positionable without Alignable.
    { file: apiPath('mixins', 'Positionable.ts'), name: 'PositionableScreenSpace' },
    // The worldSpace getter's type on UI objects (mixins/ScreenSpaced.ts).
    { file: apiPath('mixins', 'Alignable.ts'), name: 'AlignableWorldSpace' },
    // The local getter's type on everything composing Parentable.
    { file: apiPath('mixins', 'Parentable.ts'), name: 'LocalSpace' },
    // The groupBounds getter's type, also from Parentable.
    { file: apiPath('mixins', 'Parentable.ts'), name: 'GroupBounds' },
] as const

/**
 * Enums user code reaches by name, each emitted as a standalone
 * `declare enum Name {...}`. An enum is a runtime value as well as a type, so
 * each one also needs a key on core.ts's `api` object, or the editor would
 * accept a reference that throws when the script runs.
 */
export const ENUMS = [
    { file: apiPath('mixins', 'Alignable.ts'), name: 'Anchor' },
] as const

/**
 * Free (non-class, non-object-literal) functions that are part of the real
 * api-object surface, extracted directly by name from the file that declares
 * them — one `declare function name(...): T` statement per entry (or one per
 * overload, for watch's two signatures). Doesn't matter whether the source
 * declaration itself is `export`ed: some of these (e.g. onMouse) are only
 * closure-visible to core.ts's own `api` object, never imported elsewhere,
 * but are just as real a part of the runtime surface.
 */
export const FREE_FUNCTIONS = [
    { file: apiPath('control.ts'), name: 'forever' },
    { file: apiPath('control.ts'), name: 'repeat' },
    { file: apiPath('control.ts'), name: 'repeatUntil' },
    { file: apiPath('control.ts'), name: 'repeatWhile' },
    { file: apiPath('control.ts'), name: 'after' },
    { file: apiPath('control.ts'), name: 'every' },
    { file: apiPath('control.ts'), name: 'when' },
    { file: apiPath('control.ts'), name: 'wait' },
    { file: apiPath('core.ts'), name: 'load' },
    { file: apiPath('core.ts'), name: 'keyPressed' },
    { file: apiPath('core.ts'), name: 'keyJustPressed' },
    { file: apiPath('core.ts'), name: 'keyJustReleased' },
    { file: apiPath('core.ts'), name: 'onKeyPress' },
    { file: apiPath('core.ts'), name: 'onKeyRelease' },
    { file: apiPath('core.ts'), name: 'onKeyHold' },
    { file: apiPath('core.ts'), name: 'onMouse' },
    { file: apiPath('core.ts'), name: 'play' },
    { file: apiPath('core.ts'), name: 'pause' },
    { file: sandboxPath('watch.ts'), name: 'watch' },
    { file: sandboxPath('watch.ts'), name: 'unwatch' },
    { file: sandboxPath('output.ts'), name: 'print' },
    { file: apiPath('utility.ts'), name: 'deg2rad' },
    { file: apiPath('utility.ts'), name: 'rad2deg' },
    { file: apiPath('utility.ts'), name: 'sin' },
    { file: apiPath('utility.ts'), name: 'cos' },
    { file: apiPath('utility.ts'), name: 'tan' },
    { file: apiPath('utility.ts'), name: 'atan2' },
    { file: apiPath('utility.ts'), name: 'clamp' },
    { file: apiPath('utility.ts'), name: 'smoothStep' },
    { file: apiPath('core.ts'), name: 'smoothDamp' },
    { file: apiPath('core.ts'), name: 'smoothFollow' },
] as const

/**
 * Files under src/api/ that are part of the real, runnable API surface
 * but aren't already named by MIXINS/CONCRETE_CLASSES/GAME_OBJECT_FILE above —
 * core.ts included, since it's not a clean "engine" layer underneath the API,
 * it's mutually circular with it (Camera/Random/Timer/types/the mixins all
 * import live bindings back from it, and it imports the concrete classes).
 * Deliberately excluded, confirmed safe: moduleRunner.ts/scriptResolution.ts
 * (generic script-compilation engine, version-agnostic), examples.ts/library.ts
 * (host-only; library.ts is the editor's view of virtual:library), api.d.ts/apiLib.ts (the declaration system itself,
 * not runtime code), and src/api/output.ts (the *host-side* DOM output
 * renderer — a different file from src/sandbox/output.ts below, which is the
 * one core.ts actually imports).
 */
export const SUPPORTING_API_FILES = [
    apiPath('utility.ts'),
    apiPath('Colors.ts'),
    apiPath('core.ts'),
    apiPath('control.ts'),
    apiPath('types.ts'),
    apiPath('mixins', 'index.ts'),
    apiPath('mixins', 'shared.ts'),
    apiPath('Shape.ts'),
    apiPath('Warning.ts'),
    // Project-file preloading/caching (core.ts, Sprite, Background, Sound) and
    // the pure name helpers it shares with the editor's typo markers.
    apiPath('assets.ts'),
    apiPath('fileNames.ts'),
    // Sprite's pixel masks for 'image' hit areas (mixins/Collidable.ts).
    apiPath('imageHitArea.ts'),
]

/**
 * Two files outside src/api/ that core.ts circularly imports live
 * (watch/unwatch/clearWatchCards, and the Output/print machinery) — confirmed
 * in scope with the user despite being diagnostic tooling rather than
 * game-behavior API, since core.ts can't run without them.
 */
export const SANDBOX_RUNTIME_FILES = [sandboxPath('watch.ts'), sandboxPath('output.ts')]

/** The full set of real source files copied into each permanent version snapshot. */
export function runtimeCopySet(): string[] {
    return [
        ...MIXINS.map((m) => m.file),
        ...CONCRETE_CLASSES.map((c) => c.file),
        GAME_OBJECT_FILE,
        ...SUPPORTING_API_FILES,
        ...SANDBOX_RUNTIME_FILES,
        // FREE_FUNCTIONS isn't included here — every file it points at
        // (core.ts, control.ts, utility.ts, sandbox/watch.ts) is already covered above.
        // OBJECT_LITERALS' files aren't otherwise covered (Random.ts used to
        // reach the copy set via SUPPORTING_API_FILES; now it's only reached
        // through extraction, so it has to be added back explicitly here).
        ...OBJECT_LITERALS.map((o) => o.file),
        // Same for TYPE_ONLY_CLASSES (Bus.ts, imported by Sound.ts and Mixer.ts).
        ...TYPE_ONLY_CLASSES.map((c) => c.file),
    ]
}

function walkVueFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const entryPath = path.join(dir, entry.name)
        if (entry.isDirectory()) return walkVueFiles(entryPath)
        return entry.isFile() && entry.name.endsWith('.vue') ? [entryPath] : []
    })
}

/**
 * Every doc page under content/api/ — the API-surface-specific reference
 * material, the only part of the docs that gets frozen per version (see
 * docs/plans/api-versioning.md). content/concepts/, content/tutorials/, and
 * content/ui/ stay live/evergreen, shared across every version, so they're
 * deliberately not walked here.
 *
 * A dynamic directory walk, not a hand-enumerated list like MIXINS/
 * CONCRETE_CLASSES above: doc pages are numerous and open-ended, and
 * docsContent.ts itself already treats content/** as glob-discovered with
 * "no manifest to keep in sync" — this shouldn't be the one place that
 * breaks that property.
 */
export function docsCopySet(): string[] {
    return walkVueFiles(DOCS_API_DIR)
}
