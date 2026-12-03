<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { supabase } from '@/utils/supabase'
import { useFileStore } from '@/stores/fileStore'
import { useAuthStore } from '@/stores/authStore'
import { useApiVersionStore } from '@/stores/apiVersionStore'
import { useProjectSettingsStore } from '@/stores/projectSettingsStore'
import EditorView from './EditorView.vue'
import ErrorView from './ErrorView.vue'

const props = defineProps<{
  slug: string
}>()

const router = useRouter()
const fileStore = useFileStore()
const authStore = useAuthStore()
const apiVersionStore = useApiVersionStore()
const projectSettingsStore = useProjectSettingsStore()

const status = ref<'loading' | 'ready' | 'not-found' | 'error'>('loading')
const errorMessage = ref('')
const resolvedProjectId = ref('')
const ownerId = ref<string | null>(null)

async function load(slug: string) {
  status.value = 'loading'

  // Before the query, not after: this route has no requiresAuth (guests can
  // view a public project here), so nothing upstream has waited for the
  // session to be restored — and querying without it would run as anon,
  // which can't see the owner's own private project.
  await authStore.ready

  const { data, error } = await supabase
    .from('projects')
    .select('id, name, owner_id, api_version, settings')
    .eq('slug', slug)
    .maybeSingle()

  if (error) {
    errorMessage.value = error.message
    status.value = 'error'
    return
  }

  if (!data) {
    // Signed out, this may well be the visitor's own private project, so
    // offer the way in. Signing in reloads (see the watcher below).
    if (!authStore.isAuthenticated) authStore.openSignIn()
    status.value = 'not-found'
    return
  }

  // RLS already hides a private project from anyone but its owner (the
  // .maybeSingle() above would have returned null), so a row that comes back
  // for anyone else is a public one. They get it read-only: the editor shows
  // every file and runs the game, but nothing can be changed or saved (see
  // fileStore's readOnly). Only the application layer can draw that line —
  // RLS can't tell "read to edit" apart from "read to view" the same row —
  // and it's backed by the owner-only write policies regardless.
  const readOnly = data.owner_id !== authStore.user?.id
  ownerId.value = data.owner_id

  resolvedProjectId.value = data.id
  fileStore.setProjectName(data.name)
  // Pins the editor and sandbox to whatever this project was last saved
  // against, before EditorView (and everything downstream that reads this
  // store) ever mounts — or to the live source in a dev build, which is the
  // one case that ignores the pin; see hydrateFromProject's own comment.
  apiVersionStore.hydrateFromProject(data.api_version)
  // Same timing, same reason: autosave/auto-run/output limits all need to be
  // the project's own values before CodeEditor and OutputPane mount and start
  // acting on them, rather than briefly running on defaults. `settings` came
  // back with the row above, so this costs no extra round trip.
  projectSettingsStore.hydrate(data.id, data.settings, { readOnly })

  try {
    await fileStore.loadProject(data.id, { readOnly })
    status.value = 'ready'
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : 'Failed to load project scripts'
    status.value = 'error'
  }
}

onMounted(() => load(props.slug))
watch(() => props.slug, (slug) => load(slug))

// Signing in can change what this page should be: a private project that
// came back not-found may be the new user's own, and a project open read-only
// may turn out to be theirs. Either way, load it again. An owner who signs
// out mid-edit is deliberately left alone: reloading would throw away their
// unsaved changes, and every save fails cleanly on RLS anyway.
watch(() => authStore.user?.id, (id) => {
  if (status.value === 'not-found' || (fileStore.readOnly && id && id === ownerId.value)) load(props.slug)
})

// onBeforeUnmount, not onUnmounted: Vue defers unmounted hooks until after
// the render flush, by which point the *next* route's setup has already run.
// Leaving for /sandbox, that meant EditorView's loadGuestProject() filled the
// store and this then wiped it straight back out — an empty sandbox until a
// reload. beforeUnmount runs synchronously, ahead of the next view's setup.
onBeforeUnmount(() => {
  fileStore.exitProject()
  // Settings loaded for this project must not leak into whatever opens
  // next — same reasoning as apiVersionStore's own reset on unmount.
  projectSettingsStore.reset()
})
</script>

<template>
  <div class="project-view">
    <EditorView v-if="status === 'ready'" :project-id="resolvedProjectId" class="content" />

    <ErrorView
      v-else-if="status === 'not-found'"
      :status-code="404"
      status-message="Project not found"
      :message="authStore.isAuthenticated
        ? `This project doesn't exist, or you don't have access to it.`
        : `This project doesn't exist, or isn't public. If it's yours, sign in to open it.`"
      :back-label="authStore.isAuthenticated ? 'Back to Projects' : 'Back to Sunsprite'"
      :back-to="authStore.isAuthenticated ? '/projects' : '/'"
      class="content"
    />

    <div v-else class="status-pane">
      <p v-if="status === 'loading'">Loading project&hellip;</p>
      <UAlert v-else color="error" variant="subtle" :description="errorMessage" />
      <UButton v-if="status !== 'loading'" variant="ghost" @click="() => { router.push(authStore.isAuthenticated ? '/projects' : '/') }">{{ authStore.isAuthenticated ? 'Back to Projects' : 'Back to Sunsprite' }}</UButton>
    </div>
  </div>
</template>

<style scoped>
.project-view {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
}

.content {
  flex: 1 1 auto;
  overflow: hidden;
}

.status-pane {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1em;
  color: var(--theme-text);
}
</style>
