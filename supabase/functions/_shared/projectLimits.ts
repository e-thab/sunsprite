// A generous cap, not a technical constraint (there's no database check on
// projects.name) — see MAX_FILE_NAME_LENGTH in src/utils/fileTypes.ts for the
// equivalent on scripts/folders/images/text files. Lives here rather than in
// projectStore.ts so duplicate-project, which names the project it creates,
// enforces the same number the client does; projectStore.ts re-exports it.
export const MAX_PROJECT_NAME_LENGTH = 40;
