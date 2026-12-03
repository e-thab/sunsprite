// The word lists and generator live beside the edge functions now, so the
// duplicate-project function can mint a slug the same way createProject does
// here. Same one-directional, Vite-only import as projectStore.ts's re-export
// of uploadLimits.ts: nothing about how the edge functions resolve imports
// changes.
export * from "../../supabase/functions/_shared/slugWords.ts"
