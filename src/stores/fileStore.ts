import { defineStore } from "pinia";
import { computed, ref } from "vue";
import { supabase } from "@/utils/supabase";
import { getExampleCode, newProjectMainCode } from "@/api/examples";
import { assetKindForName, type AssetKind, DEFAULT_SCRIPT_FILE_TYPE, isFileContentTooLong, isMainScript, joinFileName, MAIN_SCRIPT_BASE, MAX_FILE_CONTENT_LENGTH, splitFileName, type ScriptFileType, uploadDisplayName, uploadFileTypeFor } from "@/utils/fileTypes";
import { useProjectSettingsStore } from "./projectSettingsStore";
import { MAX_PROJECT_SIZE as PROJECT_STORAGE_QUOTA_BYTES } from "../../supabase/functions/_shared/uploadLimits.ts";
import type { ProjectAsset } from "@/sandbox/protocol";
import { functionErrorMessage } from "@/utils/functionErrorMessage";

function publicUrlForKey(objectKey: string): string {
    return `${import.meta.env.VITE_R2_PUBLIC_BASE_URL}/${objectKey}`
}

// The guest sandbox's entire localStorage-backed "project" — folders,
// scripts, and text files, structurally identical to the cloud-project
// records below, just serialized as one JSON blob instead of living in
// Supabase. No uploaded images: uploads always require a real project (see
// uploadImage) — the sandbox has no object storage to put them in. Library
// image links are fine, though: they're just a name and a path.
const GUEST_PROJECT_STORAGE_KEY = 'sunsprite-sandbox-project'

function generateId(): string {
    return crypto.randomUUID()
}

type codeSaveData = {
    fileName: string
    content: string
    saveTime: string
}

type ScriptRecord = {
    id: string
    name: string
    content: string
    saveTime: string
    folderId: string | null
    position: number
}

type FolderRecord = {
    id: string
    name: string
    parentId: string | null
    position: number
}

// Any uploaded file — images and audio alike, despite the name. Both live in
// the images table (see 20261012120000_allow_audio_uploads.sql for why) and
// are told apart by contentType; see uploadKind below.
type ImageRecord = {
    id: string
    name: string
    objectKey: string
    publicUrl: string
    contentType: string
    size: number
    folderId: string | null
    position: number
}

// An upload still in flight — shown in the tree as a placeholder row under the
// name it'll be stored as, so there's feedback from the moment the file is
// picked rather than only once the whole sign/PUT/confirm round trip is done.
// Tied to the project it was started in, so switching projects mid-upload
// doesn't carry the placeholder (or the finished file) along.
type PendingUploadRecord = {
    id: string
    projectId: string
    name: string
    kind: AssetKind
    folderId: string | null
    position: number
}

// A link to one of the built-in Library assets (src/library, served at
// /library/* — see api/library.ts) rather than an uploaded object — no file
// data, no size, no R2 key. Images and sounds alike, despite the name (the
// same as ImageRecord); libraryKind tells them apart. Its own table
// (library_images) for the reasons given in that migration; in the tree it
// behaves like any other image or sound, except that deleting one only
// removes the link.
type LibraryImageRecord = {
    id: string
    name: string
    libraryPath: string
    folderId: string | null
    position: number
}

// An image or sound hosted on another site, linked by URL. Like a library link
// it stores no file data and counts against no storage quota, and removing one
// only removes the link. Its kind is the user's say rather than read off the
// URL, which needn't end in a file extension. Its own table (url_files): see
// that migration for why it isn't a library_images row.
type UrlFileRecord = {
    id: string
    name: string
    url: string
    kind: AssetKind
    folderId: string | null
    position: number
}

// Structurally identical to ScriptRecord — content lives inline, same as a
// script — but kept as its own type/table rather than reusing ScriptRecord:
// text files are never executed or import()-able, and don't count toward
// "a project always has at least one script".
type TextFileRecord = {
    id: string
    name: string
    content: string
    saveTime: string
    folderId: string | null
    position: number
}

// A folder/script/image/text file blended into one sorted list, for
// rendering one ordered list per tree level regardless of which kind each
// row is (see compareTreeNodes for the order).
export type TreeNode =
    | { kind: 'folder', id: string, name: string, position: number }
    | { kind: 'script', id: string, name: string, position: number, size: number }
    | { kind: 'image', id: string, name: string, position: number, publicUrl: string, size: number }
    | { kind: 'audio', id: string, name: string, position: number, publicUrl: string, size: number }
    // size is always 0 — a link stores nothing — but kept on the node so
    // folderSizeBytes can sum every non-folder kind the same way.
    | { kind: 'libraryImage', id: string, name: string, position: number, libraryPath: string, size: number }
    // Same as libraryImage: size is always 0. fileKind says image or sound.
    | { kind: 'urlFile', id: string, name: string, position: number, url: string, fileKind: AssetKind, size: number }
    | { kind: 'text', id: string, name: string, position: number, size: number }
    // Not stored yet (see PendingUploadRecord), so size is 0 until it lands.
    | { kind: 'pendingUpload', id: string, name: string, position: number, fileKind: AssetKind, size: number }

// VS Code's default explorer order: folders before files, each alphabetical,
// case-insensitive, with digit runs compared as numbers (sprite2 before
// sprite10). The tree is always shown in this order — `position` is still
// written on create/move but no longer decides anything. The final plain
// comparison only breaks ties the collator calls equal ("A.js" vs "a.js"), so
// the order never depends on load order.
const nameCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

function compareTreeNodes(a: TreeNode, b: TreeNode): number {
    const aIsFolder = a.kind === 'folder'
    if (aIsFolder !== (b.kind === 'folder')) return aIsFolder ? -1 : 1
    return nameCollator.compare(a.name, b.name) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
}

// Unknown content types fall to 'image' — every row predating audio uploads is
// one, and the images table's own check rules out anything else.
function uploadKind(record: ImageRecord): AssetKind {
    return record.contentType.startsWith('audio/') ? 'audio' : 'image'
}

// Read off the Library path rather than the link's name: the path is fixed,
// and older links (public/images/*) are all images.
export function libraryKind(libraryPath: string): AssetKind {
    return assetKindForName(libraryPath) === 'audio' ? 'audio' : 'image'
}

export const useFileStore = defineStore('files', () => {
    // Only what's shown before anything has loaded — every real load path
    // activates a concrete script (see mainScriptName below), which in a
    // TypeScript project is main.ts rather than this.
    const activeFileName = ref(joinFileName(MAIN_SCRIPT_BASE, DEFAULT_SCRIPT_FILE_TYPE.extension))
    const filesSavedThisSession = ref<string[]>([])

    // Files are only persisted (localStorage/Supabase) on an explicit save —
    // navigating between scripts just keeps editing the in-memory Monaco
    // model. This tracks which script names currently differ from their
    // last-saved content, purely by name (CodeEditor.vue is the one that
    // actually knows the live content, via markDirty/markClean).
    const dirtyFiles = ref<Set<string>>(new Set())
    const activeFileIsSaved = computed(() => !dirtyFiles.value.has(activeFileName.value))
    const hasUnsavedChanges = computed(() => dirtyFiles.value.size > 0)

    function isDirty(fileName: string): boolean {
        return dirtyFiles.value.has(fileName)
    }

    function markDirty(fileName: string) {
        if (dirtyFiles.value.has(fileName)) return
        dirtyFiles.value = new Set(dirtyFiles.value).add(fileName)
    }

    function markClean(fileName: string) {
        if (!dirtyFiles.value.has(fileName)) return
        const next = new Set(dirtyFiles.value)
        next.delete(fileName)
        dirtyFiles.value = next
    }

    // Every script's *live* content at the moment the game was last
    // (re)started (see hostBridge's runUserCode) — including whatever
    // unsaved edits were sitting in an open model, since that's the actual
    // code that ran. It's also what the running game's imports are served
    // from (hostBridge's resolveScript), so the two can't disagree. Lets the
    // restart button's warning chip track "does the
    // project's script state differ from what's actually running" instead of
    // just "is anything dirty right now": a save alone doesn't clear the
    // difference (the new content still hasn't been run), and restarting
    // with an unsaved edit in place does clear it (that edit is now what's
    // running).
    const scriptSnapshot = ref<Record<string, string>>({})

    // Per-script: does its current content (live if it has an open, possibly
    // unsaved model — see CodeEditor's setChangedSinceRun call sites, saved
    // otherwise) differ from scriptSnapshot. Restart's chip is just "is this
    // non-empty" — kept as an explicit set, rather than a computed diff
    // against every script's live content, because fileStore only ever
    // learns a script's live content when CodeEditor tells it to (on edit or
    // save); it has no standing access to Monaco's models.
    const filesChangedSinceRun = ref<Set<string>>(new Set())

    function setChangedSinceRun(fileName: string, changed: boolean) {
        const has = filesChangedSinceRun.value.has(fileName)
        if (changed === has) return
        const next = new Set(filesChangedSinceRun.value)
        if (changed) next.add(fileName)
        else next.delete(fileName)
        filesChangedSinceRun.value = next
    }

    // `liveContent` carries the current value of every open (possibly
    // unsaved) Monaco model, keyed by file name — CodeEditor.vue is the
    // only thing that can see those, so it's the one that has to hand them
    // over (text files' entries are simply never looked up here). A script
    // with no entry (never opened, or a PlayView run) falls back to its saved
    // content, which is then what resolveScript serves for it too.
    function snapshotScripts(entryName: string, liveContent: Record<string, string> = {}) {
        const snapshot: Record<string, string> = {}
        for (const script of scripts.value) snapshot[script.name] = liveContent[script.name] ?? script.content
        scriptSnapshot.value = snapshot
        filesChangedSinceRun.value = new Set()
        runningScriptName.value = entryName
    }

    // Which script the game was last (re)started with as its entry point —
    // main via Restart, or any script via the editor's per-script play
    // button / FileTree's "Run script". Decides *where* the "changed since
    // run" highlight goes: Restart only re-runs main, so it should only light
    // up when main is what's actually running; otherwise the running
    // script's own play button is the one that would pick the edits up.
    const runningScriptName = ref<string | undefined>(undefined)

    const codeChangedSinceLastRun = computed(() => filesChangedSinceRun.value.size > 0)

    // What the restart button's chip actually watches.
    const mainChangedSinceLastRun = computed(() =>
        codeChangedSinceLastRun.value && runningScriptName.value === mainScriptName.value,
    )

    // What a script's play button watches: it's the running (non-main)
    // entry, and something it could depend on has changed since it started.
    function entryChangedSinceLastRun(fileName: string): boolean {
        return codeChangedSinceLastRun.value
            && runningScriptName.value === fileName
            && fileName !== mainScriptName.value
    }

    // Name of the script whose runtime error is currently shown in the
    // output panel, if its location was recoverable (see output.ts's
    // onErrorLocation) — lets FileTree highlight which file to look at
    // without the user having to open it first. Cleared the moment a fresh
    // run starts (see CodeEditor.vue's runActiveUserCode), same lifecycle as
    // the matching line highlight in the editor itself.
    const erroredScriptName = ref<string | undefined>(undefined)

    function setErroredScript(fileName: string) {
        erroredScriptName.value = fileName
    }

    function clearErroredScript() {
        erroredScriptName.value = undefined
    }

    // CodeEditor.vue owns the live Monaco models (fileStore doesn't know
    // script content beyond what's already saved), so "save everything" has
    // to be delegated to whichever CodeEditor instance is currently mounted.
    // NavBar's save-all button lives outside the editor route entirely, so a
    // store-level handoff is the only way for it to reach the editor.
    let saveAllHandler: (() => Promise<void>) | null = null

    function registerSaveAllHandler(handler: (() => Promise<void>) | null) {
        saveAllHandler = handler
    }

    async function saveAll() {
        await saveAllHandler?.()
    }

    // Project (cloud) mode: when projectId is set, every create/rename/
    // delete/move below writes through to Supabase; when it's null (the
    // guest sandbox), the exact same functions instead write to
    // persistGuestProject's localStorage blob. Folders are purely an
    // organizational layer for the tree UI — a script's `name` stays the
    // single, project-wide-unique identifier used everywhere else (imports,
    // Monaco models, activeFileName); folder_id only determines where it's
    // shown.
    const projectId = ref<string | null>(null)
    const projectName = ref<string | null>(null)

    // Someone else's public project, opened from /edit/:slug (or /play/:slug)
    // to look at rather than to change. RLS would refuse every write anyway;
    // this is what keeps the app from attempting them. CodeEditor, FileTree and
    // AssetLibrary read it to drop their editing controls, saveCode skips the
    // write, and every create/rename/delete/move below refuses outright, so
    // nothing that slips past the UI gets as far as a doomed request.
    const readOnly = ref(false)

    function assertWritable() {
        if (readOnly.value) throw new Error('This project is read-only. Duplicate it to make changes of your own.')
    }

    const scripts = ref<ScriptRecord[]>([])
    const folders = ref<FolderRecord[]>([])
    const images = ref<ImageRecord[]>([])
    const libraryImages = ref<LibraryImageRecord[]>([])
    const urlFiles = ref<UrlFileRecord[]>([])
    const textFiles = ref<TextFileRecord[]>([])
    const pendingUploads = ref<PendingUploadRecord[]>([])

    function clear() {
        // Debugging
        // localStorage.removeItem('main.js')
        // localStorage.removeItem('sprites.js')
        // localStorage.removeItem('rectangles.js')
        // localStorage.removeItem('lines.js')
        // localStorage.removeItem('labels.js')
    }

    function activate(fileName: string) {
        activeFileName.value = fileName
    }

    function savedThisSession(fileName: string): boolean {
        return filesSavedThisSession.value.includes(fileName)
    }

    // Old, pre-file-tree guest format: one raw localStorage entry per
    // filename. Only still read from loadGuestProject below, to carry a
    // returning guest's existing main.js save over into the structured
    // format that replaces it, rather than silently discarding it.
    function getSaveData(fileName: string): codeSaveData | undefined {
        const localData = localStorage.getItem(fileName)
        return localData ? JSON.parse(localData) : undefined
    }

    function findScript(fileName: string): ScriptRecord | undefined {
        return scripts.value.find((script) => script.name === fileName)
    }

    function findTextFile(fileName: string): TextFileRecord | undefined {
        return textFiles.value.find((file) => file.name === fileName)
    }

    // Whether `fileName` is a text file rather than a script — the two share
    // extension-disjoint names today (scripts are always .js, text files
    // never are), so this is unambiguous. Used by CodeEditor.vue to decide
    // whether to attach a JS language worker to a model at all.
    function isTextFile(fileName: string): boolean {
        return findTextFile(fileName) !== undefined
    }

    /**
     * The name a newly created script gets for `base`. The type is explicit
     * wherever the user chose one (FileTree's New script action, when the
     * project allows more than one), and falls back to the project's base
     * language everywhere else — seeding, mainly. Existing files are never
     * renamed by any of this.
     */
    function newScriptName(base: string, type?: ScriptFileType): string {
        return joinFileName(base, (type ?? useProjectSettingsStore().scriptType).extension)
    }

    /**
     * The entry script's real name. Whichever main.* the project actually has
     * wins outright — a JavaScript project that later switched its language
     * setting still runs its own main.js, since switching deliberately doesn't
     * rewrite anything. The fallback only covers the moment before a
     * from-scratch project has been seeded.
     */
    const mainScriptName = computed(() =>
        scripts.value.find((script) => isMainScript(script.name))?.name ?? newScriptName(MAIN_SCRIPT_BASE))

    function getLocalCode(fileName: string): string | undefined {
        return findScript(fileName)?.content ?? findTextFile(fileName)?.content
    }

    function getTimeSaved(fileName: string): string | undefined {
        return findScript(fileName)?.saveTime ?? findTextFile(fileName)?.saveTime
    }

    // function getTimeSinceSaved(fileName: string): string | undefined {
    //     const saveData = getSaveData(fileName)?.saveTime
    // }

    // Guest sandbox only — writes the live scripts/folders/textFiles/
    // libraryImages/urlFiles arrays back out as one JSON blob. Uploaded images
    // are deliberately excluded: uploads always require a real project (see
    // uploadImage), so the sandbox never has any.
    function persistGuestProject() {
        if (guestResetPending) return
        const data = { folders: folders.value, scripts: scripts.value, textFiles: textFiles.value, libraryImages: libraryImages.value, urlFiles: urlFiles.value }
        localStorage.setItem(GUEST_PROJECT_STORAGE_KEY, JSON.stringify(data))
    }

    function saveCode(fileName: string, content: string) {
        // The editor can't change a read-only project's content in the first
        // place (CodeEditor sets Monaco readOnly), so there's never anything
        // here worth reporting — just nothing to write.
        if (readOnly.value) return

        if (getLocalCode(fileName) === content) {
            markClean(fileName)
            return
        }

        // A hard stop, before anything else here runs — no local-state
        // mutation, no network call. Scripts have no database-level size
        // constraint at all (only text_files does), so for a script this is
        // the only thing standing between an oversized paste and a raw
        // multi-hundred-MB request body leaving the browser. Left dirty
        // (never reaches markClean below) so the UI keeps showing this file
        // as unsaved, since it genuinely wasn't.
        if (isFileContentTooLong(content)) {
            window.alert(`"${fileName}" is too large to save (over ${MAX_FILE_CONTENT_LENGTH.toLocaleString()} characters). Reduce its size and try again.`)
            return
        }

        // A project-scoped hint, not the enforcement boundary — that's the
        // DB trigger (enforce_storage_quota, see supabase/migrations), which
        // re-checks this authoritatively on every insert/update regardless
        // of what happens here. This only avoids a doomed round-trip for the
        // common case, using figures already loaded into this store for the
        // open project. The account-wide cap is deliberately not previewed
        // here — see projectSizeBytes's own comment for why. No project
        // means the guest sandbox, which has no real quota to speak of.
        if (projectId.value) {
            const oldBytes = sizeEncoder.encode(getLocalCode(fileName) ?? '').length
            const newBytes = sizeEncoder.encode(content).length
            const projectedTotal = projectSizeBytes() - oldBytes + newBytes
            if (projectedTotal > PROJECT_STORAGE_QUOTA_BYTES) {
                window.alert(`"${fileName}" wasn't saved — this project has reached its ${PROJECT_STORAGE_QUOTA_BYTES / (1024 * 1024)}MB storage limit.`)
                return
            }
        }

        const saveTime = new Date().toLocaleTimeString()

        const script = findScript(fileName)
        if (script) {
            script.content = content
            script.saveTime = saveTime
            // A save doesn't necessarily bring a script back in line with
            // what's currently running — it only does if the saved content
            // happens to match the snapshot taken at the last (re)start.
            setChangedSinceRun(fileName, content !== scriptSnapshot.value[fileName])
            if (projectId.value) {
                supabase.from('scripts').update({ content }).eq('id', script.id).then(({ error }) => {
                    if (error) {
                        console.error(`Failed to save script "${fileName}"`, error)
                        window.alert(`Failed to save "${fileName}": ${error.message}`)
                        // Only actually changes anything if the file is still
                        // clean, i.e. no newer edit has already re-dirtied it
                        // in the meantime — markDirty no-ops otherwise, so
                        // this can't clobber a more recent edit's own dirty
                        // state. See saveCode's own optimistic markClean below.
                        markDirty(fileName)
                    }
                })
            } else {
                persistGuestProject()
            }
        } else {
            const textFile = findTextFile(fileName)
            if (!textFile) return

            textFile.content = content
            textFile.saveTime = saveTime
            if (projectId.value) {
                supabase.from('text_files').update({ content }).eq('id', textFile.id).then(({ error }) => {
                    if (error) {
                        console.error(`Failed to save text file "${fileName}"`, error)
                        window.alert(`Failed to save "${fileName}": ${error.message}`)
                        // Same reasoning as the script branch above.
                        markDirty(fileName)
                    }
                })
            } else {
                persistGuestProject()
            }
        }

        if (!savedThisSession(fileName)) filesSavedThisSession.value.push(fileName)
        // Optimistic, not deferred until the request above actually resolves
        // — this fires synchronously, before a fast-follow edit could ever
        // race it, and each branch's own error handler reverts it via
        // markDirty if the request turns out to have failed. Gating this on
        // a successful response instead would be the more "obviously
        // correct" shape, but is actually worse: a save that succeeds *after*
        // a newer edit already re-dirtied the file would then wrongly stomp
        // that newer edit's dirty flag back to clean.
        markClean(fileName)
    }

    // ---- Folders ----

    // Real byte size, not JS string length (UTF-16 code units) — matches how
    // every other size figure in this app is measured (see
    // projectStore.ts's fetchStorageUsage and the r2-sign-upload/
    // r2-confirm-upload edge functions' own identical use of TextEncoder).
    const sizeEncoder = new TextEncoder()

    function childNodes(folderId: string | null): TreeNode[] {
        const subfolders: TreeNode[] = folders.value
            .filter((f) => f.parentId === folderId)
            .map((f) => ({ kind: 'folder' as const, id: f.id, name: f.name, position: f.position }))
        const containedScripts: TreeNode[] = scripts.value
            .filter((s) => s.folderId === folderId)
            .map((s) => ({ kind: 'script' as const, id: s.id, name: s.name, position: s.position, size: sizeEncoder.encode(s.content).length }))
        const containedImages: TreeNode[] = images.value
            .filter((img) => img.folderId === folderId)
            .map((img) => ({ kind: uploadKind(img), id: img.id, name: img.name, position: img.position, publicUrl: img.publicUrl, size: img.size }))
        const containedLibraryImages: TreeNode[] = libraryImages.value
            .filter((img) => img.folderId === folderId)
            .map((img) => ({ kind: 'libraryImage' as const, id: img.id, name: img.name, position: img.position, libraryPath: img.libraryPath, size: 0 }))
        const containedUrlFiles: TreeNode[] = urlFiles.value
            .filter((file) => file.folderId === folderId)
            .map((file) => ({ kind: 'urlFile' as const, id: file.id, name: file.name, position: file.position, url: file.url, fileKind: file.kind, size: 0 }))
        const containedTextFiles: TreeNode[] = textFiles.value
            .filter((f) => f.folderId === folderId)
            .map((f) => ({ kind: 'text' as const, id: f.id, name: f.name, position: f.position, size: sizeEncoder.encode(f.content).length }))
        const containedPendingUploads: TreeNode[] = pendingUploads.value
            .filter((p) => p.projectId === projectId.value && p.folderId === folderId)
            .map((p) => ({ kind: 'pendingUpload' as const, id: p.id, name: p.name, position: p.position, fileKind: p.kind, size: 0 }))
        return [...subfolders, ...containedScripts, ...containedImages, ...containedLibraryImages, ...containedUrlFiles, ...containedTextFiles, ...containedPendingUploads].sort(compareTreeNodes)
    }

    // Recursive sum of everything under a folder — descends into
    // sub-folders too, rather than just its direct children — since "size"
    // only means something for a folder row as an aggregate over whatever's
    // actually inside it. Used by FileTree.vue's size column.
    function folderSizeBytes(folderId: string): number {
        return childNodes(folderId).reduce((sum, node) => {
            return sum + (node.kind === 'folder' ? folderSizeBytes(node.id) : node.size)
        }, 0)
    }

    // Whole-project total — every script/text file's real byte content plus
    // every image's own stored size, ignoring folder structure entirely
    // (unlike folderSizeBytes above). Mirrors the DB-side
    // enforce_storage_quota trigger's own project-level aggregation (see
    // supabase/migrations) — that trigger is the actual enforcement
    // boundary; this is only ever a same-session, zero-fetch preview of it.
    // Doesn't extend to the account-wide cap: that needs every *other*
    // project's usage too, which lives in a different store
    // (projectStore.ts's storageByProject) and is only fetched for
    // ProjectsView.vue's list — possibly stale or never populated during an
    // editor session reached by direct URL, so not reached into here.
    function projectSizeBytes(): number {
        let total = 0
        for (const script of scripts.value) total += sizeEncoder.encode(script.content).length
        for (const file of textFiles.value) total += sizeEncoder.encode(file.content).length
        for (const image of images.value) total += image.size
        return total
    }

    // Appends after the current last sibling (folders and scripts share one
    // position sequence per parent). Only keeps the stored column sensible —
    // the tree itself is sorted by name (see compareTreeNodes).
    function nextPosition(folderId: string | null): number {
        const siblings = childNodes(folderId)
        if (siblings.length === 0) return 0
        return Math.max(...siblings.map((s) => s.position)) + 1
    }

    // A folder's id plus every descendant folder's id — used both to prune
    // in-memory state on delete (the DB already cascades) and to guard
    // against dropping a folder into its own subtree.
    function folderAndDescendantIds(id: string): string[] {
        const ids = [id]
        for (const child of folders.value.filter((f) => f.parentId === id)) {
            ids.push(...folderAndDescendantIds(child.id))
        }
        return ids
    }

    // Exposed so components can warn/guard before deleting a folder (e.g.
    // "can't delete the last script in a project") without duplicating the
    // descendant-walk here.
    function scriptsUnderFolder(id: string): ScriptRecord[] {
        const ids = new Set(folderAndDescendantIds(id))
        return scripts.value.filter((s) => s.folderId !== null && ids.has(s.folderId))
    }

    // Same as scriptsUnderFolder, but text files never gate a folder delete
    // — only used so a deleted folder's active-file fallback (in
    // FileTree.vue) also catches a text file that was open when its parent
    // folder was removed.
    function textFilesUnderFolder(id: string): TextFileRecord[] {
        const ids = new Set(folderAndDescendantIds(id))
        return textFiles.value.filter((f) => f.folderId !== null && ids.has(f.folderId))
    }

    async function createFolder(name: string, parentId: string | null = null): Promise<string> {
        assertWritable()
        const position = nextPosition(parentId)

        if (!projectId.value) {
            const id = generateId()
            folders.value.push({ id, name, parentId, position })
            persistGuestProject()
            return id
        }

        const { data, error } = await supabase
            .from('folders')
            .insert({ project_id: projectId.value, parent_id: parentId, name, position })
            .select('id, name, parent_id, position')
            .single()
        if (error) throw error

        folders.value.push({ id: data.id, name: data.name, parentId: data.parent_id, position: data.position })
        return data.id
    }

    async function renameFolder(id: string, newName: string) {
        assertWritable()
        const folder = folders.value.find((f) => f.id === id)
        if (!folder) throw new Error('Folder not found')

        if (projectId.value) {
            const { error } = await supabase.from('folders').update({ name: newName }).eq('id', id)
            if (error) throw error
        }

        folder.name = newName
        if (!projectId.value) persistGuestProject()
    }

    async function deleteFolder(id: string) {
        assertWritable()
        const removedFolderIds = new Set(folderAndDescendantIds(id))

        if (projectId.value) {
            const { error } = await supabase.from('folders').delete().eq('id', id)
            if (error) throw error
        }

        folders.value = folders.value.filter((f) => !removedFolderIds.has(f.id))
        scripts.value = scripts.value.filter((s) => !(s.folderId !== null && removedFolderIds.has(s.folderId)))
        images.value = images.value.filter((img) => !(img.folderId !== null && removedFolderIds.has(img.folderId)))
        libraryImages.value = libraryImages.value.filter((img) => !(img.folderId !== null && removedFolderIds.has(img.folderId)))
        urlFiles.value = urlFiles.value.filter((file) => !(file.folderId !== null && removedFolderIds.has(file.folderId)))
        textFiles.value = textFiles.value.filter((f) => !(f.folderId !== null && removedFolderIds.has(f.folderId)))

        if (!projectId.value) persistGuestProject()
    }

    // Reparent/reorder a script — the drag-drop target's folder (null for
    // project root) and its new position among that folder's other items.
    async function moveScript(id: string, folderId: string | null, position: number) {
        assertWritable()
        const script = scripts.value.find((s) => s.id === id)
        if (!script) return

        if (projectId.value) {
            const { error } = await supabase.from('scripts').update({ folder_id: folderId, position }).eq('id', id)
            if (error) throw error
        }

        script.folderId = folderId
        script.position = position
        if (!projectId.value) persistGuestProject()
    }

    async function moveFolder(id: string, parentId: string | null, position: number) {
        assertWritable()
        const folder = folders.value.find((f) => f.id === id)
        if (!folder) return
        // Refuse to drop a folder into itself or one of its own descendants
        // — the DB's FK doesn't prevent that cycle, so it has to be caught
        // here before the update round-trips.
        if (parentId !== null && (id === parentId || folderAndDescendantIds(id).includes(parentId))) return

        if (projectId.value) {
            const { error } = await supabase.from('folders').update({ parent_id: parentId, position }).eq('id', id)
            if (error) throw error
        }

        folder.parentId = parentId
        folder.position = position
        if (!projectId.value) persistGuestProject()
    }

    // ---- Project (cloud) mode ----

    // `readOnly` is set by whoever resolved the project row, which is the
    // only place ownership is known (see ProjectEditorView/PlayView).
    async function loadProject(id: string, options: { readOnly?: boolean } = {}) {
        projectId.value = id
        readOnly.value = options.readOnly ?? false
        scripts.value = []
        folders.value = []
        images.value = []
        libraryImages.value = []
        urlFiles.value = []
        textFiles.value = []
        filesSavedThisSession.value = []
        dirtyFiles.value = new Set()
        scriptSnapshot.value = {}
        runningScriptName.value = undefined

        const [{ data: folderRows, error: folderError }, { data: scriptRows, error: scriptError }, { data: imageRows, error: imageError }, { data: libraryImageRows, error: libraryImageError }, { data: urlFileRows, error: urlFileError }, { data: textFileRows, error: textFileError }] = await Promise.all([
            supabase.from('folders').select('id, name, parent_id, position').eq('project_id', id).order('position'),
            supabase.from('scripts').select('id, name, content, folder_id, position, updated_at').eq('project_id', id).order('position'),
            supabase.from('images').select('id, name, object_key, content_type, size, folder_id, position').eq('project_id', id).order('position'),
            supabase.from('library_images').select('id, name, library_path, folder_id, position').eq('project_id', id).order('position'),
            supabase.from('url_files').select('id, name, url, kind, folder_id, position').eq('project_id', id).order('position'),
            supabase.from('text_files').select('id, name, content, folder_id, position, updated_at').eq('project_id', id).order('position'),
        ])
        if (folderError) throw folderError
        if (scriptError) throw scriptError
        if (imageError) throw imageError
        if (libraryImageError) throw libraryImageError
        if (urlFileError) throw urlFileError
        if (textFileError) throw textFileError

        // Seeding writes, so it's only for the owner: a public project someone
        // else has never added a file to just shows up empty.
        if (folderRows.length === 0 && scriptRows.length === 0 && !readOnly.value) {
            const scriptsFolderId = await createFolder('scripts')
            await createScript(newScriptName(MAIN_SCRIPT_BASE), newProjectMainCode, scriptsFolderId)
        } else {
            folders.value = folderRows.map((row) => ({
                id: row.id,
                name: row.name,
                parentId: row.parent_id,
                position: row.position,
            }))
            scripts.value = scriptRows.map((row) => ({
                id: row.id,
                name: row.name,
                content: row.content,
                folderId: row.folder_id,
                position: row.position,
                saveTime: new Date(row.updated_at).toLocaleTimeString(),
            }))
            images.value = imageRows.map((row) => ({
                id: row.id,
                name: row.name,
                objectKey: row.object_key,
                publicUrl: publicUrlForKey(row.object_key),
                contentType: row.content_type,
                size: row.size,
                folderId: row.folder_id,
                position: row.position,
            }))
            libraryImages.value = libraryImageRows.map((row) => ({
                id: row.id,
                name: row.name,
                libraryPath: row.library_path,
                folderId: row.folder_id,
                position: row.position,
            }))
            urlFiles.value = urlFileRows.map((row) => urlFileFromRow(row))
            textFiles.value = textFileRows.map((row) => ({
                id: row.id,
                name: row.name,
                content: row.content,
                folderId: row.folder_id,
                position: row.position,
                saveTime: new Date(row.updated_at).toLocaleTimeString(),
            }))
        }
    }

    function exitProject() {
        projectId.value = null
        projectName.value = null
        readOnly.value = false
        scripts.value = []
        folders.value = []
        images.value = []
        libraryImages.value = []
        urlFiles.value = []
        textFiles.value = []
        dirtyFiles.value = new Set()
        scriptSnapshot.value = {}
        runningScriptName.value = undefined
    }

    function setProjectName(name: string) {
        projectName.value = name
    }

    // ---- Guest (sandbox) mode ----
    // A faux-project, structurally identical to a cloud one (folders,
    // scripts, and text files, via the same CRUD functions throughout this
    // file), but persisted to localStorage instead of Supabase and never
    // given a projectId — that's what every create/rename/delete/move
    // function above and below branches on to decide where to write.

    function loadGuestProject() {
        const raw = localStorage.getItem(GUEST_PROJECT_STORAGE_KEY)
        if (raw) {
            try {
                const data = JSON.parse(raw) as { folders?: FolderRecord[], scripts?: ScriptRecord[], textFiles?: TextFileRecord[], libraryImages?: LibraryImageRecord[], urlFiles?: UrlFileRecord[] }
                folders.value = data.folders ?? []
                scripts.value = data.scripts ?? []
                textFiles.value = data.textFiles ?? []
                libraryImages.value = data.libraryImages ?? []
                urlFiles.value = data.urlFiles ?? []
                filesSavedThisSession.value = []
                dirtyFiles.value = new Set()
                scriptSnapshot.value = {}
                runningScriptName.value = undefined
                return
            } catch {
                // Corrupted data — fall through and reseed from scratch below.
            }
        }

        // First-ever visit: seed the same shape a brand-new cloud project
        // gets (see loadProject's own from-scratch branch above), carrying
        // over a pre-existing localStorage['main.js'] save from this app's
        // previous (pre-file-tree) guest mode, if there is one, rather than
        // silently discarding it.
        const legacyMain = getSaveData('main.js')
        if (legacyMain) localStorage.removeItem('main.js')

        const scriptsFolderId = generateId()
        folders.value = [{ id: scriptsFolderId, name: 'scripts', parentId: null, position: 0 }]
        scripts.value = [{
            id: generateId(),
            name: newScriptName(MAIN_SCRIPT_BASE),
            content: legacyMain?.content ?? getExampleCode(),
            saveTime: legacyMain?.saveTime ?? '',
            folderId: scriptsFolderId,
            position: 0,
        }]
        textFiles.value = []
        libraryImages.value = []
        urlFiles.value = []
        filesSavedThisSession.value = []
        dirtyFiles.value = new Set()
        scriptSnapshot.value = {}
        runningScriptName.value = undefined
        persistGuestProject()
    }

    // Set by resetGuestProject for the moment between clearing the sandbox and
    // the page reload that follows it, so nothing still scheduled (an autosave
    // pass, say) can write the old files straight back.
    let guestResetPending = false

    /**
     * Guest sandbox only — throws away every file, so the next load reseeds
     * the sandbox exactly as a first-ever visit would. The caller reloads the
     * page right after: reseeding in place would leave Monaco's models, and
     * the editor keyed on the active file's name, pointing at records that no
     * longer exist.
     */
    function resetGuestProject() {
        if (projectId.value) return
        guestResetPending = true
        localStorage.removeItem(GUEST_PROJECT_STORAGE_KEY)
        // Nothing unsaved is worth keeping now, and leaving these would have
        // EditorView's beforeunload prompt interrupt the reload.
        dirtyFiles.value = new Set()
    }

    // ---- Scripts ----

    async function createScript(name: string, content: string = '', folderId: string | null = null) {
        assertWritable()
        const position = nextPosition(folderId)

        if (!projectId.value) {
            scripts.value.push({ id: generateId(), name, content, folderId, position, saveTime: new Date().toLocaleTimeString() })
            persistGuestProject()
            return
        }

        const { data, error } = await supabase
            .from('scripts')
            .insert({ project_id: projectId.value, name, content, folder_id: folderId, position })
            .select('id, name, content, folder_id, position, updated_at')
            .single()
        if (error) throw error

        scripts.value.push({
            id: data.id,
            name: data.name,
            content: data.content,
            folderId: data.folder_id,
            position: data.position,
            saveTime: new Date(data.updated_at).toLocaleTimeString(),
        })
    }

    async function renameScript(oldName: string, newName: string) {
        assertWritable()
        const script = findScript(oldName)
        if (!script) throw new Error(`Script "${oldName}" not found`)

        if (projectId.value) {
            const { error } = await supabase.from('scripts').update({ name: newName }).eq('id', script.id)
            if (error) throw error
        }

        script.name = newName
        if (activeFileName.value === oldName) activeFileName.value = newName
        if (isDirty(oldName)) {
            markClean(oldName)
            markDirty(newName)
        }
        if (oldName in scriptSnapshot.value) {
            const snapshot = { ...scriptSnapshot.value }
            snapshot[newName] = snapshot[oldName] ?? ''
            delete snapshot[oldName]
            scriptSnapshot.value = snapshot
        }
        setChangedSinceRun(newName, filesChangedSinceRun.value.has(oldName))
        setChangedSinceRun(oldName, false)
        if (runningScriptName.value === oldName) runningScriptName.value = newName
        if (!projectId.value) persistGuestProject()
    }

    async function deleteScript(name: string) {
        assertWritable()
        const script = findScript(name)
        if (!script) return

        if (projectId.value) {
            const { error } = await supabase.from('scripts').delete().eq('id', script.id)
            if (error) throw error
        }

        scripts.value = scripts.value.filter((s) => s.id !== script.id)
        markClean(name)
        setChangedSinceRun(name, false)
        if (!projectId.value) persistGuestProject()
    }

    // ---- Images ----
    // Cloud-project only — the sandbox has no object storage to upload into.
    // uploadImage's guard below is what ultimately keeps FileTree.vue's
    // "Upload file" action from working anywhere but a real project (that
    // action is also hidden entirely in the sandbox, but this is the actual
    // enforcement point).

    // Images and audio both — the name is from before audio existed, and still
    // matches the table every upload lands in.
    async function uploadImage(file: File, folderId: string | null = null) {
        assertWritable()
        if (!projectId.value) throw new Error('No active project')

        // The stored name always carries the canonical extension for the
        // recognized type (see uploadDisplayName) rather than whatever the
        // source file was called — this is what "type recognized and assigned
        // automatically" means for an upload, same as a locked extension means
        // for a rename.
        const name = uploadDisplayName(file)

        // The canonical content type, not file.type as reported — that can be
        // an alias (audio/x-wav) or empty (.ogg on Windows), neither of which
        // the edge functions or the images table accept. It's what gets signed,
        // so it has to be what the PUT below sends too.
        const fileType = uploadFileTypeFor(file)
        const contentType = fileType?.contentType ?? file.type

        // Reserved up front, not after the PUT: the placeholder sorts among
        // its siblings from the start, and two uploads into the same folder at
        // once still get distinct positions (nextPosition sees the pending one).
        const uploadProjectId = projectId.value
        const position = nextPosition(folderId)
        const pending: PendingUploadRecord = {
            id: `pending-upload-${generateId()}`,
            projectId: uploadProjectId,
            name,
            kind: fileType?.kind ?? (contentType.startsWith('audio/') ? 'audio' : 'image'),
            folderId,
            position,
        }
        pendingUploads.value.push(pending)

        try {
            const { data: signed, error: signError } = await supabase.functions.invoke('r2-sign-upload', {
                body: { projectId: uploadProjectId, fileName: name, contentType, size: file.size },
            })
            if (signError) throw new Error(await functionErrorMessage(signError))

            const putRes = await fetch(signed.uploadUrl, { method: 'PUT', body: file, headers: { 'Content-Type': contentType } })
            if (!putRes.ok) throw new Error('Failed to upload file to storage')

            // r2-confirm-upload HEADs the object we just PUT to verify the real
            // size/content-type before creating the DB row (and cleans up the R2
            // object itself if validation fails) — this is what makes the quota
            // and content-type checks a real boundary rather than self-reported.
            const { data: confirmed, error: confirmError } = await supabase.functions.invoke('r2-confirm-upload', {
                body: { projectId: uploadProjectId, folderId, name, objectKey: signed.objectKey, position },
            })
            if (confirmError) throw new Error(await functionErrorMessage(confirmError))

            // The row exists either way, but if another project was opened
            // meanwhile it belongs to that one's file list, not this one — it
            // shows up there next time it's loaded.
            if (projectId.value !== uploadProjectId) return

            images.value.push({
                id: confirmed.id,
                name: confirmed.name,
                objectKey: confirmed.objectKey,
                publicUrl: confirmed.publicUrl,
                contentType: confirmed.contentType,
                size: confirmed.size,
                folderId: confirmed.folderId,
                position: confirmed.position,
            })
        } finally {
            // Same tick as the push above, so the placeholder is swapped for
            // the real row without a frame where neither is shown.
            pendingUploads.value = pendingUploads.value.filter((p) => p.id !== pending.id)
        }
    }

    async function renameImage(id: string, newName: string) {
        assertWritable()
        const image = images.value.find((img) => img.id === id)
        if (!image) throw new Error('Image not found')

        const { error } = await supabase.from('images').update({ name: newName }).eq('id', id)
        if (error) throw error

        image.name = newName
    }

    async function deleteImage(id: string) {
        assertWritable()
        const image = images.value.find((img) => img.id === id)
        if (!image) return

        const { error: deleteError } = await supabase.functions.invoke('r2-delete', { body: { objectKey: image.objectKey } })
        if (deleteError) throw new Error(await functionErrorMessage(deleteError))

        const { error } = await supabase.from('images').delete().eq('id', id)
        if (error) throw error

        images.value = images.value.filter((img) => img.id !== id)
    }

    async function moveImage(id: string, folderId: string | null, position: number) {
        assertWritable()
        const image = images.value.find((img) => img.id === id)
        if (!image) return

        const { error } = await supabase.from('images').update({ folder_id: folderId, position }).eq('id', id)
        if (error) throw error

        image.folderId = folderId
        image.position = position
    }

    // Uploaded files, library links and URL files live in separate tables, each
    // with its own unique(project_id, name), but share one namespace — a file's
    // name is its asset key in the running game (see projectAssets) — so a name
    // has to be free across all three, which only the client can check.
    // `exceptId` is the row being renamed, so it doesn't clash with itself.
    // Counts uploads still in flight too, so the same name can't be claimed
    // twice before the first one lands.
    function isImageNameTaken(name: string, exceptId?: string): boolean {
        return images.value.some((img) => img.id !== exceptId && img.name === name)
            || pendingUploads.value.some((p) => p.projectId === projectId.value && p.name === name)
            || libraryImages.value.some((img) => img.id !== exceptId && img.name === name)
            || urlFiles.value.some((file) => file.id !== exceptId && file.name === name)
    }

    // `name` itself if it's free, otherwise the first free "name_2.png",
    // "name_3.png", ... — adding from the Library is a single click with no
    // name prompt, so a clash is resolved here rather than refused.
    function uniqueImageName(name: string): string {
        if (!isImageNameTaken(name)) return name
        const { base, extension } = splitFileName(name)
        for (let n = 2; ; n++) {
            const candidate = joinFileName(`${base}_${n}`, extension)
            if (!isImageNameTaken(candidate)) return candidate
        }
    }

    // Every image and sound file in the project, by the name the user sees in
    // the tree. The game preloads all of them under exactly that name before a
    // script runs (see core.ts's UserScene.preload), which is what lets a
    // script say `new Sprite({ src: 'player.png' })`; the editor offers the
    // same names as completions and flags literals that match none of them.
    //
    // Library links resolve to an absolute URL here because the game runs in
    // a document of its own (runner.html) — a root-relative /library/... path
    // means the same thing there today, but nothing should have to know that.
    const projectAssets = computed<ProjectAsset[]>(() => [
        ...images.value.map((img) => ({ name: img.name, kind: uploadKind(img), url: img.publicUrl })),
        ...libraryImages.value.map((img) => ({ name: img.name, kind: libraryKind(img.libraryPath), url: new URL(img.libraryPath, window.location.href).href })),
        ...urlFiles.value.map((file) => ({ name: file.name, kind: file.kind, url: file.url })),
    ])

    // ---- Library images ----
    // Links to built-in Library assets. Unlike uploads these work in the guest
    // sandbox too — there's no object to store, just a name and a path — so
    // every function here branches on projectId the same way scripts do.

    async function addLibraryImage(libraryPath: string, name: string, folderId: string | null = null): Promise<string> {
        assertWritable()
        const position = nextPosition(folderId)

        if (!projectId.value) {
            libraryImages.value.push({ id: generateId(), name, libraryPath, folderId, position })
            persistGuestProject()
            return name
        }

        const { data, error } = await supabase
            .from('library_images')
            .insert({ project_id: projectId.value, name, library_path: libraryPath, folder_id: folderId, position })
            .select('id, name, library_path, folder_id, position')
            .single()
        if (error) throw error

        libraryImages.value.push({
            id: data.id,
            name: data.name,
            libraryPath: data.library_path,
            folderId: data.folder_id,
            position: data.position,
        })
        return data.name
    }

    async function renameLibraryImage(id: string, newName: string) {
        assertWritable()
        const image = libraryImages.value.find((img) => img.id === id)
        if (!image) throw new Error('Image not found')

        if (projectId.value) {
            const { error } = await supabase.from('library_images').update({ name: newName }).eq('id', id)
            if (error) throw error
        }

        image.name = newName
        if (!projectId.value) persistGuestProject()
    }

    // Only ever removes the link — the Library asset it points at is shared
    // site content, never owned by this project.
    async function removeLibraryImage(id: string) {
        assertWritable()
        const image = libraryImages.value.find((img) => img.id === id)
        if (!image) return

        if (projectId.value) {
            const { error } = await supabase.from('library_images').delete().eq('id', id)
            if (error) throw error
        }

        libraryImages.value = libraryImages.value.filter((img) => img.id !== id)
        if (!projectId.value) persistGuestProject()
    }

    async function moveLibraryImage(id: string, folderId: string | null, position: number) {
        assertWritable()
        const image = libraryImages.value.find((img) => img.id === id)
        if (!image) return

        if (projectId.value) {
            const { error } = await supabase.from('library_images').update({ folder_id: folderId, position }).eq('id', id)
            if (error) throw error
        }

        image.folderId = folderId
        image.position = position
        if (!projectId.value) persistGuestProject()
    }

    // ---- URL files ----
    // Links to images and sounds on other sites. The same shape as library
    // links throughout, guest sandbox included: there's nothing to store but a
    // name, a URL and which kind of file it is.

    // The table's check only allows 'image' and 'audio'; anything else would be
    // a row this code didn't write, read as an image like an unknown upload.
    function urlFileFromRow(row: { id: string, name: string, url: string, kind: string, folder_id: string | null, position: number }): UrlFileRecord {
        return {
            id: row.id,
            name: row.name,
            url: row.url,
            kind: row.kind === 'audio' ? 'audio' : 'image',
            folderId: row.folder_id,
            position: row.position,
        }
    }

    async function addUrlFile(url: string, kind: AssetKind, name: string, folderId: string | null = null): Promise<string> {
        assertWritable()
        const position = nextPosition(folderId)

        if (!projectId.value) {
            urlFiles.value.push({ id: generateId(), name, url, kind, folderId, position })
            persistGuestProject()
            return name
        }

        const { data, error } = await supabase
            .from('url_files')
            .insert({ project_id: projectId.value, name, url, kind, folder_id: folderId, position })
            .select('id, name, url, kind, folder_id, position')
            .single()
        if (error) throw error

        urlFiles.value.push(urlFileFromRow(data))
        return data.name
    }

    async function renameUrlFile(id: string, newName: string) {
        assertWritable()
        const file = urlFiles.value.find((f) => f.id === id)
        if (!file) throw new Error('File not found')

        if (projectId.value) {
            const { error } = await supabase.from('url_files').update({ name: newName }).eq('id', id)
            if (error) throw error
        }

        file.name = newName
        if (!projectId.value) persistGuestProject()
    }

    // Only ever removes the link: the file itself belongs to whatever site hosts it.
    async function removeUrlFile(id: string) {
        assertWritable()
        const file = urlFiles.value.find((f) => f.id === id)
        if (!file) return

        if (projectId.value) {
            const { error } = await supabase.from('url_files').delete().eq('id', id)
            if (error) throw error
        }

        urlFiles.value = urlFiles.value.filter((f) => f.id !== id)
        if (!projectId.value) persistGuestProject()
    }

    async function moveUrlFile(id: string, folderId: string | null, position: number) {
        assertWritable()
        const file = urlFiles.value.find((f) => f.id === id)
        if (!file) return

        if (projectId.value) {
            const { error } = await supabase.from('url_files').update({ folder_id: folderId, position }).eq('id', id)
            if (error) throw error
        }

        file.folderId = folderId
        file.position = position
        if (!projectId.value) persistGuestProject()
    }

    // ---- Text files ----
    // Uploaded (or, eventually, created) as plain content up front — unlike
    // images there's no signed-URL/object-storage round trip, so this is a
    // single insert, same shape as createScript.

    async function createTextFile(name: string, content: string = '', folderId: string | null = null) {
        assertWritable()
        const position = nextPosition(folderId)

        if (!projectId.value) {
            textFiles.value.push({ id: generateId(), name, content, folderId, position, saveTime: new Date().toLocaleTimeString() })
            persistGuestProject()
            return
        }

        const { data, error } = await supabase
            .from('text_files')
            .insert({ project_id: projectId.value, name, content, folder_id: folderId, position })
            .select('id, name, content, folder_id, position, updated_at')
            .single()
        if (error) throw error

        textFiles.value.push({
            id: data.id,
            name: data.name,
            content: data.content,
            folderId: data.folder_id,
            position: data.position,
            saveTime: new Date(data.updated_at).toLocaleTimeString(),
        })
    }

    // id-based (like renameImage) rather than name-based (like renameScript)
    // — but still has to carry renameScript's activeFileName/dirty handling,
    // since a text file (unlike an image) can be the open, edited file.
    async function renameTextFile(id: string, newName: string) {
        assertWritable()
        const textFile = textFiles.value.find((f) => f.id === id)
        if (!textFile) throw new Error('Text file not found')

        if (projectId.value) {
            const { error } = await supabase.from('text_files').update({ name: newName }).eq('id', id)
            if (error) throw error
        }

        const oldName = textFile.name
        textFile.name = newName
        if (activeFileName.value === oldName) activeFileName.value = newName
        if (isDirty(oldName)) {
            markClean(oldName)
            markDirty(newName)
        }
        if (!projectId.value) persistGuestProject()
    }

    async function deleteTextFile(id: string) {
        assertWritable()
        const textFile = textFiles.value.find((f) => f.id === id)
        if (!textFile) return

        if (projectId.value) {
            const { error } = await supabase.from('text_files').delete().eq('id', id)
            if (error) throw error
        }

        textFiles.value = textFiles.value.filter((f) => f.id !== id)
        markClean(textFile.name)
        if (!projectId.value) persistGuestProject()
    }

    async function moveTextFile(id: string, folderId: string | null, position: number) {
        assertWritable()
        const textFile = textFiles.value.find((f) => f.id === id)
        if (!textFile) return

        if (projectId.value) {
            const { error } = await supabase.from('text_files').update({ folder_id: folderId, position }).eq('id', id)
            if (error) throw error
        }

        textFile.folderId = folderId
        textFile.position = position
        if (!projectId.value) persistGuestProject()
    }

    return {
        activeFileName,
        mainScriptName,
        newScriptName,
        activeFileIsSaved,
        hasUnsavedChanges,
        scriptSnapshot,
        snapshotScripts,
        setChangedSinceRun,
        runningScriptName,
        codeChangedSinceLastRun,
        mainChangedSinceLastRun,
        entryChangedSinceLastRun,
        projectId,
        projectName,
        readOnly,
        scripts,
        folders,
        images,
        libraryImages,
        urlFiles,
        textFiles,
        activate,
        savedThisSession,
        getLocalCode,
        getTimeSaved,
        saveCode,
        isDirty,
        isTextFile,
        markDirty,
        markClean,
        erroredScriptName,
        setErroredScript,
        clearErroredScript,
        registerSaveAllHandler,
        saveAll,
        loadProject,
        setProjectName,
        exitProject,
        loadGuestProject,
        resetGuestProject,
        createScript,
        renameScript,
        deleteScript,
        childNodes,
        folderSizeBytes,
        projectSizeBytes,
        nextPosition,
        folderAndDescendantIds,
        scriptsUnderFolder,
        textFilesUnderFolder,
        createFolder,
        renameFolder,
        deleteFolder,
        moveScript,
        moveFolder,
        uploadImage,
        renameImage,
        deleteImage,
        moveImage,
        isImageNameTaken,
        uniqueImageName,
        projectAssets,
        addLibraryImage,
        renameLibraryImage,
        removeLibraryImage,
        moveLibraryImage,
        addUrlFile,
        renameUrlFile,
        removeUrlFile,
        moveUrlFile,
        createTextFile,
        renameTextFile,
        deleteTextFile,
        moveTextFile,
    }
})
