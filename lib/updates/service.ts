/**
 * Update actions on the instance's own repository, with the stored token.
 *
 * Preparing an update always goes through the "Update from Kledg" workflow
 * of the repository (workflow_dispatch): it works the same way for forks and
 * for copies made by the Vercel button (whose history is unrelated to Kledg's,
 * see the workflow), and its pull request gets a preview where the host builds
 * one (Vercel, Railway or Render pull request environments). Copies that
 * lack the workflow (the Vercel button may drop .github) get it installed
 * first, through the Contents API.
 *
 * Forks without the workflow fall back to GitHub's "merge upstream" API,
 * which syncs the default branch with kledghq/kledg main directly (no pull
 * request): it is run by "Installer la mise à jour", after the confirmation.
 */

import { ConflictError, ValidationError } from '@/lib/accounting/errors'
import {
  CHANNEL_VARIABLE,
  contentsPath,
  githubRequest,
  GitHubError,
  repoPath,
  UPDATE_BRANCH,
  WORKFLOW_FILE,
  WORKFLOW_PATH,
} from './github'
import type { ActiveConnection } from './connection'
import { migrationsFromFiles } from './releases'
import { UPDATE_WORKFLOW } from './workflow-template'

export const CHANNELS = ['releases', 'main', 'off'] as const
export type Channel = (typeof CHANNELS)[number]

function isChannel(value: unknown): value is Channel {
  return typeof value === 'string' && (CHANNELS as readonly string[]).includes(value)
}

/**
 * Marker of the current workflow version: an installed file without it is
 * upgraded. Version 1 handled copies with unrelated history (BEGIN
 * kledg-merge); version 2 passes step outputs through the environment,
 * never inside a script, and pins actions/checkout (KLEDG-R3-INPUT-06);
 * version 3 pushes with the workflow's own token only, so no workflow of the
 * update runs before review (CI/CD audit).
 * Bump it with every change of .github/workflows/update-from-kledg.yml that
 * instances must get.
 */
export const WORKFLOW_MARKER = '# kledg-workflow-version: 3'

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
let delay = sleep
/** Tests skip the waits between retries. */
export function setRetryDelay(fn: ((ms: number) => Promise<unknown>) | null): void {
  delay = fn ?? sleep
}

// ---------------------------------------------------------------------------
// Channel (repository variable KLEDG_UPDATES)

export async function getChannel(conn: ActiveConnection): Promise<Channel | null> {
  try {
    const { status, data } = await githubRequest<{ value?: string }>(
      repoPath(conn.repository, 'actions', 'variables', CHANNEL_VARIABLE),
      { token: conn.token, allow: [404] },
    )
    if (status === 404) return 'releases'
    const value = data?.value?.trim()
    return isChannel(value) ? value : 'releases'
  } catch (error) {
    // Without the Variables permission the channel is simply unknown.
    if (error instanceof GitHubError && error.githubCode === 'forbidden') return null
    throw error
  }
}

export async function setChannel(conn: ActiveConnection, channel: Channel): Promise<void> {
  const { status } = await githubRequest(repoPath(conn.repository, 'actions', 'variables', CHANNEL_VARIABLE), {
    token: conn.token,
    method: 'PATCH',
    body: { name: CHANNEL_VARIABLE, value: channel },
    allow: [404],
  })
  if (status === 404) {
    await githubRequest(repoPath(conn.repository, 'actions', 'variables'), {
      token: conn.token,
      method: 'POST',
      body: { name: CHANNEL_VARIABLE, value: channel },
    })
  }
}

// ---------------------------------------------------------------------------
// Workflow

export interface WorkflowInfo {
  present: boolean
  state: string | null
  /** The file is the current version (WORKFLOW_MARKER). */
  current: boolean
  sha: string | null
}

export async function getWorkflow(conn: ActiveConnection): Promise<WorkflowInfo> {
  const file = await githubRequest<{ sha: string; content?: string }>(
    contentsPath(conn.repository, WORKFLOW_PATH, conn.defaultBranch),
    { token: conn.token, allow: [404] },
  )
  if (file.status === 404) return { present: false, state: null, current: false, sha: null }
  const content = file.data?.content ? Buffer.from(file.data.content, 'base64').toString('utf8') : ''
  const workflow = await githubRequest<{ state: string }>(repoPath(conn.repository, 'actions', 'workflows', WORKFLOW_FILE), {
    token: conn.token,
    allow: [404],
  })
  return {
    present: true,
    state: workflow.status === 404 ? null : (workflow.data?.state ?? null),
    current: content.includes(WORKFLOW_MARKER),
    sha: file.data?.sha ?? null,
  }
}

/** Adds (or upgrades) the update workflow on the default branch. Needs the Workflows permission. */
async function installWorkflow(conn: ActiveConnection, existingSha: string | null): Promise<void> {
  try {
    await githubRequest(contentsPath(conn.repository, WORKFLOW_PATH), {
      token: conn.token,
      method: 'PUT',
      body: {
        message: existingSha ? 'Update the Kledg update workflow' : 'Add the Kledg update workflow',
        content: Buffer.from(UPDATE_WORKFLOW, 'utf8').toString('base64'),
        branch: conn.defaultBranch,
        ...(existingSha ? { sha: existingSha } : {}),
      },
    })
  } catch (error) {
    if (error instanceof GitHubError && (error.githubCode === 'forbidden' || error.githubCode === 'not_found')) {
      throw new ValidationError(
        "Impossible d'ajouter le workflow de mise à jour à votre dépôt : le jeton doit avoir la permission Workflows (lecture et écriture).",
      )
    }
    throw error
  }
}

export interface WorkflowRun {
  id: number
  status: string
  conclusion: string | null
  url: string
  createdAt: string
}

export async function latestRun(conn: ActiveConnection): Promise<WorkflowRun | null> {
  const { status, data } = await githubRequest<{ workflow_runs?: Array<{ id: number; status: string; conclusion: string | null; html_url: string; created_at: string }> }>(
    `${repoPath(conn.repository, 'actions', 'workflows', WORKFLOW_FILE, 'runs')}?event=workflow_dispatch&per_page=1`,
    { token: conn.token, allow: [404] },
  )
  const run = status === 404 ? undefined : data?.workflow_runs?.[0]
  if (!run) return null
  return {
    id: run.id,
    status: run.status,
    conclusion: run.conclusion,
    url: safeGitHubUrl(run.html_url),
    createdAt: run.created_at,
  }
}

function safeGitHubUrl(url: string | undefined | null): string {
  return typeof url === 'string' && url.startsWith('https://github.com/') ? url : 'https://github.com/'
}

// ---------------------------------------------------------------------------
// Prepare

export type PrepareResult =
  | { mode: 'workflow'; workflowInstalled: boolean; dispatchedAt: string }
  | { mode: 'merge-upstream' }

export async function prepareUpdate(conn: ActiveConnection, channel: Channel | null): Promise<PrepareResult> {
  if (channel === 'off') {
    throw new ValidationError('Les mises à jour sont désactivées (canal « off »). Choisissez un canal pour préparer une mise à jour.')
  }
  const workflow = await getWorkflow(conn)

  if (!workflow.present && conn.kind === 'fork') {
    // A fork without the workflow: GitHub can sync it with kledghq/kledg main
    // directly. Nothing to prepare; installing runs merge-upstream.
    return { mode: 'merge-upstream' }
  }

  let installed = false
  // An older version is replaced, in a fork as in a copy: version 2 is a security fix (KLEDG-R3-INPUT-06)
  if (!workflow.present || !workflow.current) {
    await installWorkflow(conn, workflow.sha)
    installed = true
  }
  if (workflow.state && workflow.state !== 'active') {
    await githubRequest(repoPath(conn.repository, 'actions', 'workflows', WORKFLOW_FILE, 'enable'), {
      token: conn.token,
      method: 'PUT',
    })
  }

  // A workflow that was just added can take a moment to be dispatchable.
  const dispatchedAt = new Date().toISOString()
  for (let attempt = 0; ; attempt++) {
    try {
      await githubRequest(repoPath(conn.repository, 'actions', 'workflows', WORKFLOW_FILE, 'dispatches'), {
        token: conn.token,
        method: 'POST',
        body: { ref: conn.defaultBranch },
      })
      break
    } catch (error) {
      if (installed && attempt < 3 && error instanceof GitHubError && (error.githubCode === 'not_found' || error.githubCode === 'unprocessable')) {
        await delay(2000 * (attempt + 1))
        continue
      }
      throw error
    }
  }
  return { mode: 'workflow', workflowInstalled: installed, dispatchedAt }
}

// ---------------------------------------------------------------------------
// Pull request

export interface UpdatePull {
  number: number
  title: string
  url: string
  headSha: string
  mergeable: boolean | null
  mergeableState: string | null
  migrations: string[]
  preview: { url: string | null; state: string | null } | null
}

interface GitHubPull {
  number: number
  title: string
  html_url: string
  head: { sha: string; ref: string; repo?: { id?: number; full_name?: string } | null }
  base?: { ref?: string; repo?: { id?: number } | null }
  mergeable?: boolean | null
  mergeable_state?: string
  created_at?: string
}

export async function findUpdatePull(conn: ActiveConnection): Promise<UpdatePull | null> {
  const head = `${conn.repository.owner}:${UPDATE_BRANCH}`
  const { data: list } = await githubRequest<GitHubPull[]>(
    `${repoPath(conn.repository, 'pulls')}?state=open&head=${encodeURIComponent(head)}&base=${encodeURIComponent(conn.defaultBranch)}&per_page=1`,
    { token: conn.token },
  )
  const first = Array.isArray(list) ? list[0] : undefined
  if (!first) return null
  const { data: pull } = await githubRequest<GitHubPull>(repoPath(conn.repository, 'pulls', first.number), { token: conn.token })

  const files: Array<{ filename: string; status: string }> = []
  for (let page = 1; page <= 3; page++) {
    const { data } = await githubRequest<Array<{ filename: string; status: string }>>(
      `${repoPath(conn.repository, 'pulls', pull.number, 'files')}?per_page=100&page=${page}`,
      { token: conn.token },
    )
    if (!Array.isArray(data) || data.length === 0) break
    files.push(...data)
    if (data.length < 100) break
  }

  return {
    number: pull.number,
    title: pull.title,
    url: safeGitHubUrl(pull.html_url),
    headSha: pull.head.sha,
    mergeable: pull.mergeable ?? null,
    mergeableState: pull.mergeable_state ?? null,
    migrations: migrationsFromFiles(files),
    preview: await previewFor(conn, pull.head.sha),
  }
}

/**
 * An update the workflow prepared without its pull request: the kledg-update
 * branch is ahead of the default branch, but no pull request is open. GitHub
 * refuses it when the repository (or its organization) does not let Actions
 * create pull requests (Settings, Actions, General, "Allow GitHub Actions to
 * create and approve pull requests"): the workflow pushes the branch and
 * only warns. Installing opens the pull request with the connection's token
 * (Pull requests: write), then merges it like any update.
 */
export interface UpdateBranch {
  headSha: string
  /** The version merged into the branch ("v0.7.0"), read from its last commit; null on the main channel. */
  label: string | null
  /** The comparison on GitHub. */
  url: string
  migrations: string[]
  preview: UpdatePull['preview']
  /** Where to let GitHub Actions open the pull request next time. */
  settings: ActionsSettingsLinks
}

/**
 * Pages holding GitHub's "Allow GitHub Actions to create and approve pull
 * requests" (Settings > Actions > General, section Workflow permissions).
 * In an organization the repository's box stays greyed out until the
 * organization allows it, so its page comes first.
 */
export interface ActionsSettingsLinks {
  /** The organization that owns the repository; null for a personal account. */
  organization: { name: string; url: string } | null
  repositoryUrl: string
}

/** The settings pages for the repository; its owner type comes from GET /repos (Metadata permission). */
export async function actionsSettingsLinks(conn: ActiveConnection): Promise<ActionsSettingsLinks> {
  const { data } = await githubRequest<{ owner?: { login?: string; type?: string } }>(repoPath(conn.repository), { token: conn.token })
  const owner = encodeURIComponent(conn.repository.owner)
  const repositoryUrl = `https://github.com/${owner}/${encodeURIComponent(conn.repository.repo)}/settings/actions`
  return {
    organization: data?.owner?.type === 'Organization' ? { name: conn.repository.owner, url: `https://github.com/organizations/${owner}/settings/actions` } : null,
    repositoryUrl,
  }
}

interface GitHubCompare {
  status?: string
  ahead_by?: number
  commits?: Array<{ sha: string; commit?: { message?: string } }>
  files?: Array<{ filename: string; status: string }>
}

/** The tag the workflow merged ("Merge tag 'refs/tags/v0.7.0' into kledg-update"). */
export function versionLabelOf(message: string | undefined): string | null {
  const match = message ? /refs\/tags\/(v\d+\.\d+\.\d+[\w.-]*)/.exec(message) : null
  return match ? match[1] : null
}

/** The prepared update branch when no pull request carries it; null when there is none or it brings nothing. */
export async function findUpdateBranch(conn: ActiveConnection): Promise<UpdateBranch | null> {
  const { status, data } = await githubRequest<GitHubCompare>(
    repoPath(conn.repository, 'compare', `${conn.defaultBranch}...${UPDATE_BRANCH}`),
    { token: conn.token, allow: [404] },
  )
  if (status === 404 || !data || !data.ahead_by || (data.status !== 'ahead' && data.status !== 'diverged')) return null
  const commits = data.commits ?? []
  const head = commits[commits.length - 1]
  if (!head || !/^[0-9a-f]{40}$/i.test(head.sha)) return null
  const owner = encodeURIComponent(conn.repository.owner)
  const repo = encodeURIComponent(conn.repository.repo)
  const [preview, settings] = await Promise.all([previewFor(conn, head.sha), actionsSettingsLinks(conn)])
  return {
    headSha: head.sha,
    label: versionLabelOf(head.commit?.message),
    url: `https://github.com/${owner}/${repo}/compare/${encodeURIComponent(conn.defaultBranch)}...${UPDATE_BRANCH}`,
    migrations: migrationsFromFiles(data.files ?? []),
    preview,
    settings,
  }
}

/** The preview of a commit, from the GitHub deployments the host creates (Vercel, Railway, Render). */
async function previewFor(conn: ActiveConnection, sha: string): Promise<UpdatePull['preview']> {
  if (!/^[0-9a-f]{40}$/i.test(sha)) return null
  try {
    const { data: deployments } = await githubRequest<Array<{ id: number }>>(
      `${repoPath(conn.repository, 'deployments')}?sha=${sha}&per_page=5`,
      { token: conn.token },
    )
    const deployment = Array.isArray(deployments) ? deployments[0] : undefined
    if (!deployment) return { url: null, state: null }
    const { data: statuses } = await githubRequest<Array<{ state: string; environment_url?: string; target_url?: string }>>(
      `${repoPath(conn.repository, 'deployments', deployment.id, 'statuses')}?per_page=1`,
      { token: conn.token },
    )
    const status = Array.isArray(statuses) ? statuses[0] : undefined
    const url = status?.environment_url
    return {
      url: typeof url === 'string' && url.startsWith('https://') ? url : null,
      state: status?.state ?? 'pending',
    }
  } catch (error) {
    // Without the Deployments permission the preview link is just not shown.
    if (error instanceof GitHubError && (error.githubCode === 'forbidden' || error.githubCode === 'not_found')) return null
    throw error
  }
}

// ---------------------------------------------------------------------------
// Deployment of the default branch

export interface PendingDeployment {
  /** Head of the default branch, not yet the running commit. */
  sha: string
  /** building: the host is deploying it; failed: its deployment failed. */
  state: 'building' | 'failed'
}

const BUILDING_STATES = new Set(['pending', 'queued', 'in_progress'])
const FAILED_STATES = new Set(['failure', 'error'])
const DEPLOY_GRACE_MS = 20 * 60 * 1000

/**
 * The deployment of the default branch head when it is not the running
 * commit yet: an installed update the host is still building (or failed to
 * build). Read from the GitHub deployments the host creates, so the page
 * shows it after a reload and to every administrator. A head committed less
 * than DEPLOY_GRACE_MS ago without any deployment yet counts as building: the
 * host has not reported it yet, or reports none (Docker, Clever Cloud...).
 * Null when the running commit is unknown or already the head, or when an
 * older head has no deployment.
 */
export async function pendingDeployment(conn: ActiveConnection, runningCommit: string | null): Promise<PendingDeployment | null> {
  if (!runningCommit) return null
  const { status, data } = await githubRequest<{ sha?: string; commit?: { committer?: { date?: string } } }>(
    repoPath(conn.repository, 'commits', conn.defaultBranch),
    {
      token: conn.token,
      allow: [404, 422],
    },
  )
  const sha = status === 200 ? data?.sha : undefined
  if (!sha || !/^[0-9a-f]{40}$/i.test(sha) || sha.toLowerCase().startsWith(runningCommit.toLowerCase())) return null
  const state = (await previewFor(conn, sha))?.state ?? null
  if (state && BUILDING_STATES.has(state)) return { sha, state: 'building' }
  if (state && FAILED_STATES.has(state)) return { sha, state: 'failed' }
  const committedAt = Date.parse(data?.commit?.committer?.date ?? '')
  if (!state && Date.now() - committedAt < DEPLOY_GRACE_MS) return { sha, state: 'building' }
  return null
}

// ---------------------------------------------------------------------------
// Checks before installing

/** Conclusions of a GitHub check run that mean the update is broken. */
const FAILED_CONCLUSIONS = new Set(['failure', 'timed_out', 'cancelled', 'action_required', 'startup_failure', 'stale'])
/** Without any check reported yet, a pull request this recent still waits for its CI to start. */
const CHECKS_START_GRACE_MS = 10 * 60 * 1000

export type UpdateChecks =
  | { state: 'passed' }
  | { state: 'pending'; names: string[] }
  | { state: 'failed'; names: string[] }

/**
 * The checks of the update commit: the host's preview deployment (Deployments
 * permission), GitHub Actions check runs (Checks) and commit statuses (Commit
 * statuses, which Vercel also posts). A source the token cannot read is
 * skipped. A pull request opened less than CHECKS_START_GRACE_MS ago without
 * any check run yet (or whose check runs the token cannot read) counts as
 * pending: its CI starts with the pull request, after the preview of the push.
 */
export async function updateChecks(conn: ActiveConnection, sha: string, pullCreatedAt: number): Promise<UpdateChecks> {
  const failed: string[] = []
  const pending: string[] = []
  const preview = await previewFor(conn, sha)
  if (preview && preview.state) {
    if (FAILED_STATES.has(preview.state)) failed.push('aperçu du déploiement')
    else if (BUILDING_STATES.has(preview.state)) pending.push('aperçu du déploiement')
  }

  const runs = await readOptional<{ check_runs?: Array<{ name?: string; status?: string; conclusion?: string | null }> }>(
    conn,
    `${repoPath(conn.repository, 'commits', sha, 'check-runs')}?per_page=100`,
  )
  const checkRuns = runs?.check_runs ?? []
  for (const run of checkRuns) {
    const name = run.name ?? 'vérification'
    if (run.status !== 'completed') pending.push(name)
    else if (run.conclusion && FAILED_CONCLUSIONS.has(run.conclusion)) failed.push(name)
  }

  const combined = await readOptional<{ statuses?: Array<{ context?: string; state?: string }> }>(
    conn,
    `${repoPath(conn.repository, 'commits', sha, 'status')}?per_page=100`,
  )
  for (const status of combined?.statuses ?? []) {
    const name = status.context ?? 'statut'
    if (status.state === 'pending') pending.push(name)
    else if (status.state === 'failure' || status.state === 'error') failed.push(name)
  }

  if (failed.length) return { state: 'failed', names: [...new Set(failed)] }
  if (pending.length) return { state: 'pending', names: [...new Set(pending)] }
  if (checkRuns.length === 0 && Number.isFinite(pullCreatedAt) && Date.now() - pullCreatedAt < CHECKS_START_GRACE_MS) {
    return { state: 'pending', names: [] }
  }
  return { state: 'passed' }
}

/** GET that returns null when the token lacks the permission (or the endpoint does not exist). */
async function readOptional<T>(conn: ActiveConnection, path: string): Promise<T | null> {
  try {
    const { data } = await githubRequest<T>(path, { token: conn.token })
    return data ?? null
  } catch (error) {
    if (error instanceof GitHubError && (error.githubCode === 'forbidden' || error.githubCode === 'not_found')) return null
    throw error
  }
}

/** Refuses to install an update whose checks failed or are still running: merging it would break the deployment. */
async function assertUpdateChecked(conn: ActiveConnection, sha: string, pullCreatedAt: number): Promise<void> {
  const checks = await updateChecks(conn, sha, pullCreatedAt)
  const list = (names: string[]) => (names.length ? ` (${names.join(', ')})` : '')
  if (checks.state === 'failed') {
    throw new ConflictError(
      `Les vérifications de la mise à jour ont échoué${list(checks.names)}\u00a0: l'installer casserait le déploiement. Ouvrez la pull request sur GitHub pour voir l'erreur.`,
    )
  }
  if (checks.state === 'pending') {
    throw new ConflictError(
      `Les vérifications de la mise à jour sont en cours${list(checks.names)}. Installez-la quand elles ont réussi.`,
    )
  }
}

// ---------------------------------------------------------------------------
// Install

export interface InstallResult {
  /** Commit the next deployment is built from. */
  sha: string | null
}

/** Merges the update pull request, only if its head is still the commit the admin confirmed. */
export async function mergeUpdatePull(conn: ActiveConnection, pullNumber: number, headSha: string): Promise<InstallResult> {
  const pull = await githubRequest<GitHubPull>(repoPath(conn.repository, 'pulls', pullNumber), { token: conn.token })
  // The branch name alone proves nothing: anyone with a fork can open a pull request from
  // their own kledg-update branch. The update is the branch the workflow pushes in the
  // connected repository itself (head repository = base repository, same id), into its
  // default branch (KLEDG-R3-INPUT-05).
  const own = `${conn.repository.owner}/${conn.repository.repo}`.toLowerCase()
  const headRepo = pull.data.head.repo
  const baseRepo = pull.data.base?.repo
  if (
    pull.data.head.ref !== UPDATE_BRANCH ||
    !headRepo ||
    headRepo.full_name?.toLowerCase() !== own ||
    typeof headRepo.id !== 'number' ||
    headRepo.id !== baseRepo?.id ||
    pull.data.base?.ref !== conn.defaultBranch
  ) {
    throw new ValidationError(
      "Cette pull request n'est pas une mise à jour Kledg : seule la branche kledg-update de votre dépôt, vers sa branche par défaut, peut être installée.",
    )
  }
  if (pull.data.head.sha !== headSha) {
    throw new ConflictError('La mise à jour a changé depuis votre confirmation. Vérifiez-la de nouveau.')
  }
  await assertUpdateChecked(conn, headSha, Date.parse(pull.data.created_at ?? ''))
  const { status, data } = await githubRequest<{ sha?: string; merged?: boolean; message?: string }>(
    repoPath(conn.repository, 'pulls', pullNumber, 'merge'),
    {
      token: conn.token,
      method: 'PUT',
      // GitHub merges only if the head is still headSha (409 otherwise): no push after the check slips in
      body: { sha: headSha, merge_method: 'merge' },
      allow: [405, 409],
    },
  )
  if (status === 409) {
    throw new ConflictError('La mise à jour a changé depuis votre confirmation. Vérifiez-la de nouveau.')
  }
  if (status === 405 || !data?.merged) {
    throw new ConflictError(
      "GitHub refuse de fusionner la mise à jour (conflits, vérifications en attente ou protection de branche). Ouvrez la pull request sur GitHub.",
    )
  }
  return { sha: data.sha ?? null }
}

/**
 * Installs a prepared update whose pull request GitHub did not let the
 * workflow open (findUpdateBranch): checks that the branch is still the
 * confirmed commit, opens the pull request with the connection's token,
 * then merges it through mergeUpdatePull (same checks as any update).
 */
export async function installUpdateBranch(conn: ActiveConnection, headSha: string): Promise<InstallResult> {
  const { data: branch } = await githubRequest<{ commit?: { sha?: string; commit?: { message?: string } } }>(
    repoPath(conn.repository, 'branches', UPDATE_BRANCH),
    { token: conn.token },
  )
  if (branch?.commit?.sha !== headSha) {
    throw new ConflictError('La mise à jour a changé depuis votre confirmation. Vérifiez-la de nouveau.')
  }
  const label = versionLabelOf(branch.commit.commit?.message)
  const { status, data: created } = await githubRequest<GitHubPull>(repoPath(conn.repository, 'pulls'), {
    token: conn.token,
    method: 'POST',
    body: {
      head: UPDATE_BRANCH,
      base: conn.defaultBranch,
      title: label ? `Mise à jour Kledg ${label}` : 'Mise à jour Kledg',
      body: "Ouverte et installée depuis la page Mises à jour de Kledg : les réglages du dépôt ne permettent pas au workflow de mise à jour d'ouvrir la pull request lui-même.",
    },
    // 422: a pull request from the branch was opened meanwhile (by the workflow or a person)
    allow: [422],
  })
  const number = status === 422 ? (await findUpdatePull(conn))?.number : created?.number
  if (!number) {
    throw new ConflictError("GitHub n'a pas ouvert la pull request de la mise à jour. Ouvrez-la sur GitHub, puis installez-la depuis cette page.")
  }
  return mergeUpdatePull(conn, number, headSha)
}

/** Forks without the workflow: sync the default branch with kledghq/kledg main. */
export async function mergeUpstream(conn: ActiveConnection): Promise<InstallResult> {
  if (conn.kind !== 'fork') throw new ValidationError("Ce dépôt n'est pas un fork de kledghq/kledg.")
  const { status } = await githubRequest<{ merge_type?: string }>(repoPath(conn.repository, 'merge-upstream'), {
    token: conn.token,
    method: 'POST',
    body: { branch: conn.defaultBranch },
    allow: [409],
  })
  if (status === 409) {
    throw new ConflictError('Votre fork contient des modifications en conflit avec Kledg : synchronisez-le sur GitHub (Sync fork).')
  }
  const { data } = await githubRequest<{ commit?: { sha?: string } }>(repoPath(conn.repository, 'branches', conn.defaultBranch), {
    token: conn.token,
  })
  return { sha: data?.commit?.sha ?? null }
}
