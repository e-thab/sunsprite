<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { DropdownMenuItem } from '@nuxt/ui';
import { defineShortcuts } from '@nuxt/ui/composables';
import { useRoute, useRouter } from 'vue-router';
import { useFullscreenStore } from '@/stores/fullscreen';
import { useAuthStore } from '@/stores/authStore';
import { useFileStore } from '@/stores/fileStore';
import { useThemeStore } from '@/stores/themeStore';
import { useProjectStore, MAX_PROJECT_NAME_LENGTH } from '@/stores/projectStore';
import { useNamePromptStore } from '@/stores/namePromptStore';
import { useDocsStore } from '@/stores/docsStore';
import { useDocsSearchStore } from '@/stores/docsSearchStore';
import { usePageTitle } from '@/composables/usePageTitle';
import { timeAgo } from '@/utils/timeAgo';
import { formatBytes } from '@/utils/formatBytes';
import SignInModal from './SignInModal.vue';
import SignUpModal from './SignUpModal.vue';
import DocsSearchModal from './docs/DocsSearchModal.vue';
import Random from '@/api/Random.ts';

// This template has multiple root nodes (.bar plus the modals below), so
// Vue can't auto-target passthrough attrs (App.vue's `class="navbar-header"`)
// onto a single element and just drops them with a dev warning instead —
// forwarding `class` onto .bar explicitly is what the docs call for here.
defineOptions({ inheritAttrs: false })

const fsStore = useFullscreenStore()
const authStore = useAuthStore()
const fileStore = useFileStore()
const themeStore = useThemeStore()
const projectStore = useProjectStore()
const namePromptStore = useNamePromptStore()
const docsStore = useDocsStore()
const docsSearchStore = useDocsSearchStore()
const router = useRouter()
const route = useRoute()

// The keyboard shortcut still works everywhere (editor route, standalone
// docs pages, or neither) — only the nav bar button itself is limited to the
// full-page docs view below, since that's the one place browsing the docs
// isn't already available some other way (the panel has its own search box;
// everywhere else there's nothing docs-related on screen).
defineShortcuts({
    meta_k: () => docsSearchStore.toggle(),
})

// Whether EditorView is the current route component (the sandbox/guest
// route, or a loaded project) — it's the only place with a docs pane to
// toggle, so the Docs nav button (below) branches its click behavior on this.
const isEditorRoute = computed(() => route.name === 'sandbox' || route.name === 'edit')

const isProjectRoute = computed(() => route.name === 'edit')

// The standalone full-page docs view (DocsView.vue) — as opposed to the
// panel embedded in the editor, or anywhere else in the app.
const isDocsRoute = computed(() => route.name === 'docs')

// The Docs nav button is dual-purpose: inside the editor it toggles the
// embedded panel (nothing to navigate to — the panel is right there), but
// everywhere else there's no panel on screen, so it instead navigates to
// the full-page docs view.
function onDocsClick() {
    if (isEditorRoute.value) {
        docsStore.toggle()
    } else {
        router.push('/docs')
    }
}

// Center-bar label for whichever page is current — also what the browser
// tab title is built from (see App.vue), so the two stay in sync by
// construction. The 'project' route is deliberately absent from the
// composable's own switch — that's the one page with something better to
// show instead (a loaded project's name takes priority there), and left
// blank falls through to nothing during the brief window before a loaded
// project has a name yet.
const pageTitle = usePageTitle()

// Keeps --nav-height (base.css) in sync with the bar's real rendered height,
// so anything elsewhere that needs to size/position itself around the
// navbar (e.g. DocsView.vue's sticky tree) can read the actual value
// instead of guessing it. The bar itself (not just this component) mounts
// and unmounts via v-if on fullscreen, so this watches the template ref
// rather than measuring once in onMounted — a plain onMounted measurement
// would go stale/never re-attach across those toggles.
const navBarEl = ref<HTMLElement | null>(null)
let navBarObserver: ResizeObserver | undefined

function setNavHeight(px: number) {
    document.documentElement.style.setProperty('--nav-height', `${px}px`)
}

watch(navBarEl, (el) => {
    navBarObserver?.disconnect()
    if (el) {
        setNavHeight(el.offsetHeight)
        navBarObserver = new ResizeObserver(() => setNavHeight(el.offsetHeight))
        navBarObserver.observe(el)
    } else {
        setNavHeight(0)
    }
}, { immediate: true })

onBeforeUnmount(() => navBarObserver?.disconnect())

// projectStore.projects is already ordered by updated_at desc (see
// fetchProjects); NavBar is mounted once at the app root, so this needs its
// own fetch/refresh rather than relying on ProjectsView having run it.
onMounted(() => {
    if (authStore.isAuthenticated) projectStore.fetchProjects()
})
watch(() => authStore.isAuthenticated, (isAuthenticated) => {
    if (isAuthenticated) projectStore.fetchProjects()
})

// Refetch whenever the dropdown opens rather than trusting the one-time
// mount fetch to still be current — a script saved (or a project
// renamed/deleted) anywhere else in the app since then won't have touched
// this store otherwise, since NavBar has no other way to hear about it.
function onProjectMenuOpenChange(open: boolean) {
    if (open) projectStore.fetchProjects()
}

async function onSignOut() {
    await authStore.signOut()
    await themeStore.init()
    router.push('/')
}

async function onCreateProject() {
    const name = await namePromptStore.prompt({
        title: 'New project',
        maxLength: MAX_PROJECT_NAME_LENGTH,
        confirmLabel: 'Create',
    })
    if (!name) return

    try {
        const project = await projectStore.createProject(name)
        router.push(`/edit/${project.slug}`)
    } catch (err) {
        window.alert(err instanceof Error ? err.message : 'Failed to create project')
    }
}

// Covers the storage pre-check as well as the copy itself, so the button
// can't be pressed twice while either is in flight.
const duplicating = ref(false)

const COPY_SUFFIX = ' (copy)'

/**
 * Copies the open read-only project (someone else's public one) into the
 * user's own projects, then opens the copy. Storage is checked before the
 * name is asked for, so nobody types a name only to be told it won't fit;
 * duplicate-project re-checks it for real either way.
 */
async function onDuplicateProject() {
    const sourceId = fileStore.projectId
    if (!sourceId || duplicating.value) return

    duplicating.value = true
    try {
        const needed = fileStore.projectSizeBytes()
        // A failed pre-check isn't a reason to refuse: the server's check is
        // the one that counts, and it explains itself.
        const remaining = await projectStore.remainingAccountStorage().catch(() => Infinity)
        if (needed > remaining) {
            window.alert(`Not enough storage: this project needs ${formatBytes(needed)}, but your account only has ${formatBytes(remaining)} left. Free up some space in your other projects and try again.`)
            return
        }
    } finally {
        duplicating.value = false
    }

    const sourceName = fileStore.projectName ?? 'Project'
    const name = await namePromptStore.prompt({
        title: 'Duplicate project',
        description: 'Every file is copied into a new project of your own.',
        initialValue: sourceName.slice(0, MAX_PROJECT_NAME_LENGTH - COPY_SUFFIX.length) + COPY_SUFFIX,
        maxLength: MAX_PROJECT_NAME_LENGTH,
        confirmLabel: 'Duplicate',
    })
    if (!name) return

    duplicating.value = true
    try {
        const slug = await projectStore.duplicateProject(sourceId, name)
        router.push(`/edit/${slug}`)
    } catch (err) {
        window.alert(err instanceof Error ? err.message : 'Failed to duplicate project')
    } finally {
        duplicating.value = false
    }
}

const recentProjects = computed(() => projectStore.projects.slice(0, 6))

const projectMenuItems = computed(() => [
    [
        {
            label: 'My Projects',
            icon: 'tabler:folder-filled',
            onSelect: () => router.push('/projects'),
        },
        {
            label: 'New Project',
            icon: 'tabler:plus',
            onSelect: onCreateProject,
        },
        // A faux-project, accessible without signing in, that saves to
        // localStorage — not to be confused with the code sandboxing
        // (runner.html/src/sandbox) used internally to run user code from
        // its own origin. Omitted while already there — nothing to navigate
        // to from this dropdown in that case.
        ...(route.name !== 'sandbox' ? [{
            label: 'Sandbox',
            icon: 'tabler:sandbox',
            onSelect: () => router.push('/sandbox'),
        }] : []),
    ],

    recentProjects.value.length > 0
        ? recentProjects.value.map((p) => ({
            label: p.name,
            description: timeAgo(p.updatedAt),
            icon: 'material-symbols:shapes',
            onSelect: () => router.push(`/edit/${p.slug}`),
        }))
        : [{ label: 'No projects yet', disabled: true }],
])

const themeMenuItems = computed(() => [
    themeStore.themes.map((t) => ({
        label: t.label,
        // color: t.id === themeStore.currentId ? 'primary' : 'neutral',
        icon: (() => {
            if (t.id === themeStore.currentId) {
                return 'tabler:check'
            } else if (t.id === 'random') {
                return `tabler:dice-${Random.integer(1, 6)}-filled`
            } else {
                return t.isLight ? 'tabler:sun-filled' : 'tabler:moon-filled'
            }
        })(),
        onSelect: () => themeStore.setTheme(t.id),
    })),
])

const accountMenuItems: DropdownMenuItem[][] = [
    [
        {
            label: 'My Account',
            icon: 'material-symbols:person',
            onSelect: () => router.push('/account')
        },
        {
            label: 'My Projects',
            // icon: 'material-symbols:shapes',
            icon: 'tabler:folder-filled',
            onSelect: () => router.push('/projects')
        },
    ],
    [
        {
            label: 'Sign Out',
            icon: 'material-symbols:logout',
            color: 'error',
            onSelect: onSignOut
        },
    ],
]
</script>

<template>
    <div v-if="!fsStore.fullscreen" id="nav-header" ref="navBarEl" class="bar" :class="$attrs.class">
        <div class="left-group">
            <!-- Sunsprite home button -->
            <UButton icon="sunsprite:sun" variant="ghost" color="neutral" @click="() => { router.push('/') }" ignore-non-keyboard-focus>
                Sunsprite
            </UButton>

            <!-- Sandbox button: a faux-project, accessible without signing in,
            that saves to localStorage. Not to be confused with the code
            sandboxing (runner.html/src/sandbox) used internally to run user
            code from its own origin. Only shown on the landing page, which
            already has its own prominent entry point to it — everywhere else,
            it's reachable from the Projects dropdown instead (see
            projectMenuItems). -->
            <UTooltip v-if="route.name === 'home'" text="Sandbox" ignore-non-keyboard-focus>
                <UButton icon="tabler:sandbox" variant="ghost" color="neutral" @click="() => { router.push('/sandbox') }">Sandbox</UButton>
            </UTooltip>

            <!-- Docs button: toggles the embedded panel in the editor, or
            navigates to the full-page docs view everywhere else. Hidden only
            on the full-page docs view itself, which has no more-docs place
            left to send you. -->
            <UTooltip v-if="!isDocsRoute" text="Docs" ignore-non-keyboard-focus>
                <UButton icon="tabler:book-filled" variant="ghost" :color="isEditorRoute && docsStore.isOpen ? 'primary' : 'neutral'" @click="onDocsClick">Docs</UButton>
            </UTooltip>

            <!-- Docs search: only shown in the full-page docs view — the
            panel has its own search box, and everywhere else there's no
            docs UI on screen for it to relate to. The Ctrl/Cmd+K shortcut
            itself still works everywhere regardless. -->
            <UTooltip v-if="isDocsRoute" text="Search docs (Ctrl/Cmd+K)" ignore-non-keyboard-focus>
                <UButton icon="fa7-solid:magnifying-glass" variant="ghost" color="neutral" @click="docsSearchStore.toggle">Search Docs</UButton>
            </UTooltip>

            <!-- <UTooltip v-if="isProjectRoute" text="Project Settings" ignore-non-keyboard-focus>
                <UButton icon="tabler:settings" variant="ghost" color="neutral">Project Settings</UButton>
            </UTooltip> -->
        </div>

        <!-- Try a fieldgroup here -->
        <div v-if="fileStore.projectId && fileStore.projectName" class="project-header">
            <!-- Someone else's public project: nothing to save. The badge is
            the editor's own explanation of why nothing can be changed (the
            play page doesn't need one); Duplicate is the way to a copy that
            can, on either page, once signed in. -->
            <template v-if="fileStore.readOnly">
                <UTooltip v-if="isProjectRoute" :text="authStore.isAuthenticated ? 'This project belongs to someone else. Duplicate it to make changes.' : 'This project belongs to someone else. Sign in to duplicate it.'" ignore-non-keyboard-focus>
                    <UBadge icon="tabler:eye" color="neutral" variant="subtle" size="sm">Read only</UBadge>
                </UTooltip>
                <UTooltip v-if="authStore.isAuthenticated" text="Copy this project into your own projects" ignore-non-keyboard-focus>
                    <UButton
                        icon="tabler:copy"
                        variant="ghost"
                        size="xs"
                        color="primary"
                        :loading="duplicating"
                        @click="onDuplicateProject"
                    >Duplicate</UButton>
                </UTooltip>
            </template>
            <UTooltip v-else text="Save all files" ignore-non-keyboard-focus>
                <UButton
                    icon="tabler:device-floppy-filled"
                    variant="ghost"
                    size="xs"
                    :color="fileStore.hasUnsavedChanges ? 'warning' : 'neutral'"
                    @click="fileStore.saveAll"
                >{{ fileStore.hasUnsavedChanges ? 'Save All' : 'Saved' }}</UButton>
            </UTooltip>

            <span class="project-name" :title="pageTitle">{{ pageTitle }}</span>
        </div>
        <span v-else-if="pageTitle" class="page-title">{{ pageTitle }}</span>

        <div class="right-group">
            <UDropdownMenu :items="themeMenuItems">
                <UTooltip text="Theme" ignore-non-keyboard-focus>
                    <UButton icon="tabler:palette-filled" variant="ghost" color="neutral">Theme</UButton>
                </UTooltip>
            </UDropdownMenu>
            
            <UDropdownMenu v-if="authStore.isAuthenticated" :items="projectMenuItems" @update:open="onProjectMenuOpenChange">
                <UTooltip text="My Projects" ignore-non-keyboard-focus>
                    <UButton icon="tabler:folder-filled" variant="ghost" color="neutral">Projects</UButton>
                </UTooltip>
            </UDropdownMenu>
            <UButton v-else variant="ghost" color="neutral" @click="authStore.openSignIn" ignore-non-keyboard-focus>Sign In</UButton>

            <UDropdownMenu v-if="authStore.isAuthenticated" :items="accountMenuItems">
                <UButton icon="tabler:user-filled" variant="ghost" color="neutral" ignore-non-keyboard-focus>{{ authStore.username || authStore.user?.email }}</UButton>
            </UDropdownMenu>
            </div>
    </div>
    <SignInModal />
    <SignUpModal />
    <DocsSearchModal />
</template>

<style scoped>
.bar {
    /* Grid, not flex: with three flex children and justify-content:
       space-between, the center item's position is at the mercy of how wide
       its neighbors happen to be — .left-group carries more buttons than
       .right-group, so the gap space-between hands the center element on
       each side is uneven and it visibly sits left of true-center. Two equal
       1fr tracks flanking the center column center it against the *bar's*
       width instead, independent of how much content is in either side
       group — as long as neither one gets wide enough to actually crowd it. */
    min-height: 2em;
    display: grid;
    grid-template-columns: 1fr minmax(0, max-content) 1fr;
    align-items: center;
    padding: 0.2em 0.5em;
    user-select: none;
    background-color: var(--theme-bg-accented);
}

.left-group,
.right-group {
    display: flex;
    align-items: center;
    gap: 0.5em;
    /* The project name/page title (center column, below) is the one thing
       in this bar that should give up space first — these hold the actual
       nav controls (home, docs, theme, account) and should never get
       squeezed to make room for a long name. Grid's own automatic minimum
       size (min-content, since neither group scrolls) already enforces
       that floor; flex-shrink: 0 just keeps these steady even before that
       floor is reached, while their 1fr track still has room to spare. */
    flex-shrink: 0;
}

.left-group {
    /* Pinned to the first track explicitly rather than left to grid
       auto-placement — the center column's content is conditional (v-if/
       v-else-if, sometimes neither), so whenever it's absent, auto-placement
       would otherwise slide .right-group into the middle track instead of
       leaving it empty. */
    grid-column: 1;
    justify-self: start;
}

.right-group {
    grid-column: 3;
    justify-self: end;
}

.logo-button {
    padding: 0.2em;
}

#logo {
    height: 1.6em;
}

.project-header {
    display: flex;
    align-items: center;
    gap: 0.6em;
    margin-left: 0.5em;
    color: var(--theme-text);
    /* Lets this flex item actually shrink below the name's unwrapped width
       instead of pushing .right-group's nav controls out — flex items
       default to min-width: auto, which would otherwise block that. */
    min-width: 0;
}

.project-name {
    font-weight: bold;
    font-size: 0.9em;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* Same slot as .project-header above (mutually exclusive with it), so it
   gets the same treatment: the flex/align-items/margin/color/min-width here
   match .project-header exactly — without display:flex + align-items:center
   of its own, a bare span just stretches to the bar's full height (.bar's
   own align-items defaults to stretch) and its text sits at the top instead
   of centering. It also shrinks before the nav controls do, and ellipses
   rather than wrapping/overflowing if it ever runs out of room. */
.page-title {
    display: flex;
    align-items: center;
    margin-left: 0.5em;
    color: var(--theme-text);
    font-weight: bold;
    font-size: 0.9em;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
</style>