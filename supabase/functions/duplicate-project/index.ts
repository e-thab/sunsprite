import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import { createClient } from "@supabase/supabase-js";
import { copyObject, deleteObject, sanitizeFileName } from "../_shared/r2.ts";
import { GLOBAL_R2_SIZE, MAX_ACCOUNT_SIZE, MAX_PROJECT_SIZE } from "../_shared/uploadLimits.ts";
import { MAX_PROJECT_NAME_LENGTH } from "../_shared/projectLimits.ts";
import { generateSlug } from "../_shared/slugWords.ts";

// Copies a project the caller can read (their own, or anyone's public one)
// into a brand-new project they own, under a name they chose.
//
// Everything except the images rows goes through ctx.supabase, i.e. as the
// caller: RLS decides which source rows are visible (a private project of
// someone else's resolves to nothing, exactly as it does for /play and /edit),
// and every insert into the new project passes the ordinary "own projects"
// policies and the enforce_storage_quota() trigger, same as if the caller had
// created each file by hand. images rows are the one exception: the
// authenticated role has no insert grant there (see
// 20260731200000_restrict_images_writes.sql), so they go through a
// service-role client, the same as r2-confirm-upload's. The size and content
// type they carry are the source rows' own, which r2-confirm-upload already
// verified against the real objects; the copies are byte-identical.
const adminClient = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const MAX_SLUG_ATTEMPTS = 32;

type FolderRow = { id: string; parent_id: string | null; name: string; position: number };

function formatMB(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

// Parents before children, so a single multi-row insert never names a
// parent_id that doesn't exist yet.
function foldersParentFirst(folders: FolderRow[]): FolderRow[] {
  const ordered: FolderRow[] = [];
  const placed = new Set<string>();
  let remaining = folders;
  while (remaining.length > 0) {
    const ready = remaining.filter((f) => f.parent_id === null || placed.has(f.parent_id));
    // A parent that isn't in the list at all (shouldn't happen: folders
    // cascade on delete) would otherwise loop forever. Its children are
    // placed at the root instead.
    const batch = ready.length > 0 ? ready : remaining.map((f) => ({ ...f, parent_id: null }));
    for (const folder of batch) {
      ordered.push(folder);
      placed.add(folder.id);
    }
    const batchIds = new Set(batch.map((f) => f.id));
    remaining = remaining.filter((f) => !batchIds.has(f.id));
  }
  return ordered;
}

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    const userId = ctx.userClaims?.id;
    if (!userId) {
      return Response.json({ error: "You need to be signed in to duplicate a project" }, { status: 401 });
    }

    const { sourceProjectId, name: rawName } = await req.json();
    const name = typeof rawName === "string" ? rawName.trim() : "";
    if (typeof sourceProjectId !== "string" || !sourceProjectId) {
      return Response.json({ error: "sourceProjectId is required" }, { status: 400 });
    }
    if (!name) {
      return Response.json({ error: "A project name is required" }, { status: 400 });
    }
    if (name.length > MAX_PROJECT_NAME_LENGTH) {
      return Response.json({ error: `Project names can't be longer than ${MAX_PROJECT_NAME_LENGTH} characters.` }, { status: 400 });
    }

    const { data: source } = await ctx.supabase
      .from("projects")
      .select("id, api_version, settings")
      .eq("id", sourceProjectId)
      .maybeSingle();
    if (!source) {
      return Response.json({ error: "Project not found" }, { status: 404 });
    }

    const [foldersRes, scriptsRes, textFilesRes, imagesRes, libraryImagesRes, urlFilesRes] = await Promise.all([
      ctx.supabase.from("folders").select("id, parent_id, name, position").eq("project_id", source.id),
      ctx.supabase.from("scripts").select("name, content, folder_id, position").eq("project_id", source.id),
      ctx.supabase.from("text_files").select("name, content, folder_id, position").eq("project_id", source.id),
      ctx.supabase.from("images").select("name, object_key, content_type, size, folder_id, position").eq("project_id", source.id),
      ctx.supabase.from("library_images").select("name, library_path, folder_id, position").eq("project_id", source.id),
      ctx.supabase.from("url_files").select("name, url, kind, folder_id, position").eq("project_id", source.id),
    ]);
    for (const res of [foldersRes, scriptsRes, textFilesRes, imagesRes, libraryImagesRes, urlFilesRes]) {
      if (res.error) return Response.json({ error: res.error.message }, { status: 500 });
    }
    const folders = (foldersRes.data ?? []) as FolderRow[];
    const scripts = scriptsRes.data ?? [];
    const textFiles = textFilesRes.data ?? [];
    const images = imagesRes.data ?? [];
    const libraryImages = libraryImagesRes.data ?? [];
    const urlFiles = urlFilesRes.data ?? [];

    // ---- Storage checks, before anything is created ----
    // Measured the same way everywhere else does (see r2-sign-upload): real
    // bytes of script/text content plus images' stored size. Library and URL
    // links store nothing, so they cost nothing.
    const encoder = new TextEncoder();
    let textBytes = 0;
    for (const row of [...scripts, ...textFiles]) textBytes += encoder.encode(row.content).length;
    const imageBytes = images.reduce((sum, row) => sum + row.size, 0);
    const sourceBytes = textBytes + imageBytes;

    if (sourceBytes > MAX_PROJECT_SIZE) {
      return Response.json(
        { error: `This project is larger than the ${formatMB(MAX_PROJECT_SIZE)} a project can hold, so it can't be duplicated.` },
        { status: 400 },
      );
    }

    // The caller's own usage, across every project they own. An explicit
    // owner filter, not just RLS: the is_public policies would otherwise pull
    // every public project on the site into this sum.
    const { data: ownedProjects, error: ownedProjectsError } = await ctx.supabase
      .from("projects")
      .select("id")
      .eq("owner_id", userId);
    if (ownedProjectsError) {
      return Response.json({ error: ownedProjectsError.message }, { status: 500 });
    }
    const ownedProjectIds = (ownedProjects ?? []).map((p) => p.id);

    let accountBytes = 0;
    if (ownedProjectIds.length > 0) {
      const [ownScripts, ownTextFiles, ownImages] = await Promise.all([
        ctx.supabase.from("scripts").select("content").in("project_id", ownedProjectIds),
        ctx.supabase.from("text_files").select("content").in("project_id", ownedProjectIds),
        ctx.supabase.from("images").select("size").in("project_id", ownedProjectIds),
      ]);
      for (const res of [ownScripts, ownTextFiles, ownImages]) {
        if (res.error) return Response.json({ error: res.error.message }, { status: 500 });
      }
      for (const row of [...(ownScripts.data ?? []), ...(ownTextFiles.data ?? [])]) {
        accountBytes += encoder.encode(row.content).length;
      }
      for (const row of ownImages.data ?? []) accountBytes += row.size;
    }

    if (accountBytes + sourceBytes > MAX_ACCOUNT_SIZE) {
      const remaining = Math.max(0, MAX_ACCOUNT_SIZE - accountBytes);
      return Response.json(
        {
          error: `Not enough storage: this project needs ${formatMB(sourceBytes)}, but your account only has ${formatMB(remaining)} left of its ${formatMB(MAX_ACCOUNT_SIZE)} limit.`,
        },
        { status: 400 },
      );
    }

    // Platform-wide backstop for the copied objects, same snapshot check as
    // r2-sign-upload's. The database side is checked by
    // enforce_storage_quota() on every script/text file insert below.
    if (imageBytes > 0) {
      const { data: totals, error: totalsError } = await ctx.supabase
        .from("storage_totals")
        .select("r2_bytes")
        .eq("id", true)
        .single();
      if (totalsError) {
        return Response.json({ error: totalsError.message }, { status: 500 });
      }
      if (totals.r2_bytes + imageBytes > GLOBAL_R2_SIZE) {
        return Response.json(
          { error: "Sunsprite has hit its overall storage limit right now — please try again later" },
          { status: 400 },
        );
      }
    }

    // ---- Create the project ----
    // Same retry-on-slug-collision loop as projectStore.ts's createProject.
    // Carries the source's pinned API version and settings, so the copy runs
    // exactly the way the original does. Private, like every new project.
    let project: { id: string; slug: string } | null = null;
    for (let attempt = 1; attempt <= MAX_SLUG_ATTEMPTS && !project; attempt++) {
      const { data, error } = await ctx.supabase
        .from("projects")
        .insert({ name, owner_id: userId, slug: generateSlug(), api_version: source.api_version, settings: source.settings })
        .select("id, slug")
        .single();
      if (error) {
        if (error.code === "23505" && attempt < MAX_SLUG_ATTEMPTS) continue;
        return Response.json({ error: error.message }, { status: 500 });
      }
      project = data;
    }
    if (!project) {
      return Response.json({ error: "Failed to generate a unique project URL. Please try again." }, { status: 500 });
    }
    const newProjectId = project.id;

    // ---- Copy the contents ----
    // Anything that fails from here on undoes the whole thing: the copied
    // objects are deleted from R2 and the project row is deleted, which
    // cascades to every row already inserted into it.
    const copiedKeys: string[] = [];
    try {
      const folderIds = new Map<string, string>();
      for (const folder of folders) folderIds.set(folder.id, crypto.randomUUID());
      const mapFolder = (id: string | null) => (id === null ? null : folderIds.get(id) ?? null);

      if (folders.length > 0) {
        const { error } = await ctx.supabase.from("folders").insert(
          foldersParentFirst(folders).map((folder) => ({
            id: folderIds.get(folder.id),
            project_id: newProjectId,
            parent_id: mapFolder(folder.parent_id),
            name: folder.name,
            position: folder.position,
          })),
        );
        if (error) throw error;
      }

      if (scripts.length > 0) {
        const { error } = await ctx.supabase.from("scripts").insert(
          scripts.map((row) => ({ project_id: newProjectId, name: row.name, content: row.content, folder_id: mapFolder(row.folder_id), position: row.position })),
        );
        if (error) throw error;
      }

      if (textFiles.length > 0) {
        const { error } = await ctx.supabase.from("text_files").insert(
          textFiles.map((row) => ({ project_id: newProjectId, name: row.name, content: row.content, folder_id: mapFolder(row.folder_id), position: row.position })),
        );
        if (error) throw error;
      }

      if (libraryImages.length > 0) {
        const { error } = await ctx.supabase.from("library_images").insert(
          libraryImages.map((row) => ({ project_id: newProjectId, name: row.name, library_path: row.library_path, folder_id: mapFolder(row.folder_id), position: row.position })),
        );
        if (error) throw error;
      }

      if (urlFiles.length > 0) {
        const { error } = await ctx.supabase.from("url_files").insert(
          urlFiles.map((row) => ({ project_id: newProjectId, name: row.name, url: row.url, kind: row.kind, folder_id: mapFolder(row.folder_id), position: row.position })),
        );
        if (error) throw error;
      }

      if (images.length > 0) {
        // A real copy per file rather than a second row pointing at the same
        // object: object_key is unique, and deleting a file deletes its
        // object, so sharing one would let either project break the other.
        const copies = images.map((row) => ({
          row,
          objectKey: `${newProjectId}/${crypto.randomUUID()}-${sanitizeFileName(row.name)}`,
        }));
        const results = await Promise.allSettled(
          copies.map(async ({ row, objectKey }) => {
            await copyObject(row.object_key, objectKey);
            copiedKeys.push(objectKey);
          }),
        );
        const failed = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
        if (failed) throw failed.reason;

        const { error } = await adminClient.from("images").insert(
          copies.map(({ row, objectKey }) => ({
            project_id: newProjectId,
            folder_id: mapFolder(row.folder_id),
            name: row.name,
            object_key: objectKey,
            content_type: row.content_type,
            size: row.size,
            position: row.position,
          })),
        );
        if (error) throw error;
      }
    } catch (err) {
      await Promise.allSettled(copiedKeys.map((key) => deleteObject(key)));
      await ctx.supabase.from("projects").delete().eq("id", newProjectId);
      // A quota rejection from enforce_storage_quota() arrives here as a
      // Postgres error whose message is already written for the user.
      const message = err && typeof err === "object" && "message" in err ? String(err.message) : "Failed to duplicate project";
      return Response.json({ error: message }, { status: 500 });
    }

    return Response.json({ id: newProjectId, slug: project.slug });
  }),
};
