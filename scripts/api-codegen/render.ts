import type { GeneratedDeclarations } from './index'

function esc(text: string): string {
    // Escape backtick-string hazards so generated content stays a valid template literal.
    return text.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${')
}

const MIXIN_EXPORT_NAME: Record<string, string> = {
    Positionable: 'positionable',
    Sizable: 'sizable',
    Rotatable: 'rotatable',
    Orientable: 'orientable',
    Viewable: 'viewable',
    Interactable: 'interactable',
    Timeable: 'timeable',
    Destructible: 'destructible',
    Alignable: 'alignable',
    Fillable: 'fillable',
    Outlinable: 'outlinable',
    Collidable: 'collidable',
    Parentable: 'parentable',
    ScreenSpaced: 'screenSpaced',
}

/**
 * What a snapshot freezes beyond the extracted declarations: the editor's
 * hand-written supporting types (src/api/libTypes.ts) and the Colors table —
 * see VersionedApiConstants in apiLib.ts.
 */
export interface FrozenSupport {
    libTypesDeclaration: string
    colorTable: Record<string, string>
}

/**
 * Renders generated declarations as a plain `.ts` module exporting bare string
 * constants (no `declare global`, no cross-file imports) — safe to import
 * from anywhere, including Vite's `import.meta.glob` in the browser, since
 * nothing in it is real ambient TS syntax until something else (apiLib.ts's
 * buildApiLib) splices it into a `declare global` wrapper.
 *
 * Used both for the "current" file (scripts/generate-api.ts) and, frozen at
 * snapshot time, for each permanent version's own copy (scripts/snapshot-api.ts)
 * — the artifact Monaco actually loads when hot-swapping to a historical
 * version; versions/<version>/api.d.ts is a separate, human-readable form,
 * not meant to be loaded into the editor directly (see docs/plans/api-versioning.md).
 */
export function renderGeneratedModule(generated: GeneratedDeclarations, header: string[], frozen?: FrozenSupport): string {
    const lines: string[] = [...header, '']

    // Only a snapshot passes these. The live editor reads libTypes.ts and
    // Colors.ts directly, so a copy in the "current" file would go unused.
    if (frozen) {
        lines.push(
            `export const libTypesDeclaration = \`${esc(frozen.libTypesDeclaration)}\``,
            '',
            `export const colorTable: Record<string, string> = ${JSON.stringify(frozen.colorTable, null, 4)}`,
            '',
        )
    }

    for (const [functionName, bundle] of Object.entries(generated.mixins)) {
        const prefix = MIXIN_EXPORT_NAME[functionName]
        // A missing entry would otherwise interpolate the literal string
        // "undefined" into the export name below — valid JS, so nothing
        // catches it: the mixin's real content silently ships under
        // `undefinedPropsTypeDef`/`undefinedApi`, unimported anywhere, while
        // every consumer that actually needs it (apiLib.ts) looks like it's
        // just missing that mixin entirely. Failing here instead of a few
        // lines later means a new entry in sources.ts's MIXINS with no
        // matching one here breaks generate-api.ts loudly, at the source.
        if (!prefix) throw new Error(`render.ts: no MIXIN_EXPORT_NAME entry for mixin "${functionName}" — add one alongside its MIXINS entry in sources.ts.`)
        if (bundle.propsTypeDef) {
            lines.push(`export const ${prefix}PropsTypeDef = \`${esc(bundle.propsTypeDef)}\``)
        }
        lines.push(`export const ${prefix}Api = \`${esc(bundle.api)}\``, '')
    }

    for (const [className, bundle] of Object.entries(generated.concreteClasses)) {
        const prefix = exportPrefix(className)
        lines.push(
            // The class's own doc block (ends in a newline when present), for
            // apiLib to splice directly above its `class X`/`declare const X`.
            `export const ${prefix}Doc = \`${esc(bundle.doc)}\``,
            `export const ${prefix}PropsFields = \`${esc(bundle.propsFields.join('\n\n'))}\``,
            `export const ${prefix}Members = \`${esc(bundle.members.join('\n\n'))}\``,
        )
        // As a union of key literals for apiLib's `Omit<Base, ...>` — empty
        // when the class re-declares none, which leaves its props base as is.
        if (bundle.propsOmitted) {
            lines.push(`export const ${prefix}PropsOmitted = \`${esc(propsOmittedUnion(bundle.propsOmitted))}\``)
        }
        lines.push('')
    }

    // One complete `declare function name(...): T` statement per entry (or
    // per overload set) — unlike the members above, these need no wrapper to
    // splice directly into apiLib's declare-global block.
    for (const [name, declaration] of Object.entries(generated.freeFunctions)) {
        lines.push(`export const ${name}Declaration = \`${esc(declaration)}\``, '')
    }

    // Same standalone-statement shape as the free functions above, e.g.
    // BackgroundStyle -> backgroundStyleDeclaration = `declare type BackgroundStyle = ...`.
    for (const [name, { doc, type }] of Object.entries(generated.typeAliases)) {
        const prefix = exportPrefix(name)
        lines.push(`export const ${prefix}Declaration = \`${esc(`${doc}declare type ${name} = ${type}`)}\``, '')
    }

    // Likewise, e.g. Anchor -> anchorDeclaration = `declare enum Anchor {...}`.
    for (const [name, declaration] of Object.entries(generated.enums)) {
        const prefix = exportPrefix(name)
        lines.push(`export const ${prefix}Declaration = \`${esc(declaration)}\``, '')
    }

    return lines.join('\n')
}

/**
 * The camelCase prefix a class's or type's exports are named with: Sprite -> sprite, and a
 * leading acronym lowercased whole, UISprite -> uiSprite. A single leading capital is just the
 * first letter, so HLine stays hLine.
 */
function exportPrefix(name: string): string {
    const acronym = /^[A-Z]{2,}(?=[A-Z][a-z])/.exec(name)?.[0]
    if (acronym) return acronym.toLowerCase() + name.slice(acronym.length)
    return name.charAt(0).toLowerCase() + name.slice(1)
}

/** `['width', 'height']` -> `'width' | 'height'`, for an `Omit<Base, ...>` (see extract.ts's extractConcreteClass). */
export function propsOmittedUnion(keys: string[]): string {
    return keys.map((key) => `'${key}'`).join(' | ')
}

/**
 * Renders every class's and mixin's `@default` text as one plain `.ts` module
 * the docs read their Default column from, keyed by class or mixin name
 * (Sprite, Positionable) and then property name. A class's entry is its full
 * composed set, inherited defaults and class-level overrides included, so a
 * class page never has to consult the trait a row came from.
 *
 * Self-contained like renderGeneratedModule's output — no imports — so a
 * version's frozen copy (scripts/snapshot-api.ts) resolves on its own.
 */
export function renderDocDefaultsModule(generated: GeneratedDeclarations, header: string[]): string {
    const defaults: Record<string, Record<string, string>> = {}
    const bundles = [...Object.entries(generated.mixins), ...Object.entries(generated.concreteClasses)]
    for (const [name, bundle] of bundles) {
        if (Object.keys(bundle.defaults).length > 0) defaults[name] = bundle.defaults
    }

    return [
        ...header,
        '',
        `export const docDefaults: Record<string, Record<string, string>> = ${JSON.stringify(defaults, null, 4)}`,
        '',
    ].join('\n')
}
