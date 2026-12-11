import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError, api } from './api/client'
import type {
  AppliedJob, BatchRecord, HideReason, ConnectionsAnswer, FitProgress, Job, JobsAnswer, Preferences, PreferencesAnswer,
  SavedCv, Status, UpdateProgress,
} from './api/types'
import { AppliedJobs } from './components/AppliedJobs'
import { RollingNumber } from './components/RollingNumber'
import { TabIndicator } from './components/TabIndicator'
import { ConfirmHost } from './components/ConfirmDialog'
import { ConnectionsSettings } from './components/ConnectionsSettings'
import { CvDropZone } from './components/CvDropZone'
import { CvList } from './components/CvList'
import { FilterBar } from './components/FilterBar'
import { NoJobsYet } from './components/NoJobsYet'
import { HiddenJobs } from './components/HiddenJobs'
import { JobPanel } from './components/JobPanel'
import { JobsTable } from './components/JobsTable'
import { SkillsInDemand } from './components/SkillsInDemand'
import { ThemeSwitch } from './components/ThemeSwitch'
import { UpdatedAgo } from './components/UpdatedAgo'
import { PreferencesForm } from './components/PreferencesForm'
import { SetupWizard } from './components/SetupWizard'
import { UpdateBanner } from './components/UpdateBanner'
import { ScoringPanel } from './components/ScoringPanel'
import { useProgress } from './hooks/useProgress'
import { useStableCallback } from './hooks/useStableCallback'
import { confirmAction } from './logic/confirm'
import {
  inYourFields, passesFilters, restoredFilters, sortJobs, startingFilters, type Filters, type Sort, type SortKey,
} from './logic/jobs'
import { batchesFor, scorable, scoreCounts, type ScoringRun } from './logic/scoring'

type Message = { text: string; isError: boolean } | null

// Settings in three tabs, so each topic is short and a button can open the one it's about.
type SettingsTab = 'cvs' | 'preferences' | 'ai'
const SETTINGS_TABS: { key: SettingsTab; label: string }[] = [
  { key: 'cvs', label: 'Your CVs' },
  { key: 'preferences', label: 'Preferences' },
  { key: 'ai', label: 'AI connections' },
]

// Everything the page shows comes from these two requests.
const fetchData = () => Promise.all([api.status(), api.jobs()])

// The whole page. App holds the state (the data and your choices) and passes
// it down to the components, which only display it and report clicks back.
function App() {
  const [status, setStatus] = useState<Status | null>(null)
  const [jobs, setJobs] = useState<Job[]>([])
  const [hiddenCount, setHiddenCount] = useState(0)
  const [appliedCount, setAppliedCount] = useState(0)
  const [dataVersion, setDataVersion] = useState(0) // goes up whenever the data is reloaded
  const [appliedVersion, setAppliedVersion] = useState(0) // goes up when one is removed there
  const [filters, setFilters] = useState<Filters | null>(null) // set once status arrives
  const [sort, setSort] = useState<Sort>({ key: 'fit', descending: true }) // the best fit first
  const [tab, setTab] = useState<'jobs' | 'skills' | 'applied' | 'hidden'>('jobs')
  const [openUrl, setOpenUrl] = useState<string | null>(null) // the job in the side panel
  // The job opened last stays marked in the table after its panel closes, so
  // after visiting its website you can find it again, e.g. to tick Applied.
  const [lastOpened, setLastOpened] = useState<string | null>(null)
  const [error, setError] = useState('') // the page can't work at all
  const [message, setMessage] = useState<Message>(null) // news or a problem, page still works
  const [log, setLog] = useState<BatchRecord[]>([]) // recent scoring batches
  const [connections, setConnections] = useState<ConnectionsAnswer | null>(null)
  const [view, setView] = useState<'jobs' | 'settings'>('jobs')
  // Settings' tab: the one you used last, unless a button opens a given one
  // (Manage opens AI connections).
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('cvs')
  const [preferences, setPreferences] = useState<PreferencesAnswer | null>(null)

  // Show freshly loaded data. Filters are set only the first time, from your
  // preferences; after that your own choices are kept.
  const showData = useCallback(([status, answer]: [Status, JobsAnswer]) => {
    setStatus(status)
    setJobs(answer.jobs)
    setHiddenCount(answer.hidden_count)
    setAppliedCount(answer.applied_count)
    setDataVersion((version) => version + 1)
    setFilters((current) => current ??
      restoredFilters(status.filters, startingFilters(status.default_fields, status.default_max_km)))
  }, [])

  useEffect(() => {
    fetchData().then(showData).catch(() =>
      setError('The back end is not running. Start it with: python job_finder/app.py'))
    api.fitLog().then(setLog).catch(() => {})
    api.connections().then(setConnections).catch(() => {})
    api.preferences().then(setPreferences).catch(() => {})
    // The check for a newer version runs in the background when the app starts,
    // and may answer after the page's first look: look once more a little later.
    const recheck = setTimeout(() => api.status().then(setStatus).catch(() => {}), 8000)
    return () => clearTimeout(recheck)
  }, [showData])

  // New preferences change what is hidden and every distance: reload the
  // table, and tick your new fields in the Fields filter. Then update: jobs
  // they now show (a new field, more years) get their posting texts at once,
  // not at the next update. Unchanged listings make it quick. Saved without
  // any change: nothing to redo, so no reload and no update.
  function preferencesSaved(saved: Preferences) {
    const before = preferences?.preferences
    if (before && JSON.stringify(before) === JSON.stringify(saved)) return
    setPreferences((current) => current && { ...current, preferences: saved })
    setFilters((current) => current && { ...current, fields: saved.fields })
    fetchData().then(showData).catch(() => {})
    startUpdate().catch(() => {})
  }

  // After any change to the AI connections: the list, and the status (which
  // says which one scores) are fetched again.
  function connectionsChanged(answer: ConnectionsAnswer) {
    setConnections(answer)
    api.status().then(setStatus).catch(() => {})
  }

  async function switchConnection(connectionId: string) {
    try {
      connectionsChanged(await api.useConnection(connectionId))
    } catch (problem) {
      setMessage({ text: problem instanceof ApiError ? problem.message : 'Could not switch.', isError: true })
    }
  }

  // The jobs of the latest scoring run, with the score each had when it began,
  // so the table can show which are being scored and animate new scores in.
  const [run, setRun] = useState<ScoringRun>(() => new Map())

  // Scoring: after each finished batch, show the new scores and what the batch
  // used; when it stops, say how it went.
  const fit = useProgress(api.fitStatus, useCallback((progress: FitProgress) => {
    fetchData().then(showData).catch(() => {})
    api.fitLog().then(setLog).catch(() => {})
    if (progress.running) return
    setMessage(progress.error
      ? { text: progress.error, isError: true }
      : { text: `Scored ${progress.done} position(s).`, isError: false })
  }, [showData]))

  // Updating the listings: reload once it has finished.
  const update = useProgress(api.updateStatus, useCallback((progress: UpdateProgress) => {
    if (progress.running) return
    if (progress.error) return setMessage({ text: progress.error, isError: true })
    fetchData().then(showData).catch(() => {})
    const s = progress.summary
    if (s) {
      setMessage({
        text: `Updated: ${s.jobs} positions shown, ${s.hidden} hidden by your preferences, ` +
          `${s.new_postings} posting text(s) fetched.`,
        isError: false,
      })
    }
  }, [showData]))

  // Keep the filters, so the app opens the way you left it: saved a moment
  // after the last change, not on every letter typed in the search box.
  useEffect(() => {
    if (!filters) return
    const save = setTimeout(() => api.saveFilters(filters).catch(() => {}), 800)
    return () => clearTimeout(save)
  }, [filters])

  function resetFilters() {
    if (status) setFilters(startingFilters(status.default_fields, status.default_max_km))
  }

  // The rows to show. useMemo redoes this only when the jobs, filters or
  // order change, not on every redraw (for example when the panel opens).
  // Only jobs in your fields (Settings): the filter bar offers nothing else.
  // The table follows the filters a moment behind (useDeferredValue): a letter
  // typed in the search box shows at once, and the table, which can be a
  // thousand rows, catches up right after. Typing fast skips the tables in
  // between, which nobody would see anyway.
  const yourFields = status?.default_fields.join('\n') ?? ''
  const yourJobs = useMemo(
    () => inYourFields(jobs, yourFields ? yourFields.split('\n') : []), [jobs, yourFields])
  const tableFilters = useDeferredValue(filters)
  const shown = useMemo(
    () => (tableFilters ? sortJobs(yourJobs.filter((job) => passesFilters(job, tableFilters)), sort) : []),
    [yourJobs, tableFilters, sort])

  // Clicking the sorted column again reverses it; fit starts best first.
  function changeSort(key: SortKey) {
    setSort((current) => ({
      key,
      descending: current.key === key ? !current.descending : key === 'fit',
    }))
  }

  // "Applied" changes on screen at once (an optimistic update), then shows the
  // date the back end saved. If saving fails, the tick goes back and says why.
  async function markApplied(job: Job, applied: boolean) {
    const setFor = (value: string | null) =>
      setJobs((all) => all.map((j) => (j.url === job.url ? { ...j, applied: value } : j)))
    setFor(applied ? new Date().toISOString().slice(0, 10) : null)
    try {
      const answer = await api.setApplied(job, applied)
      setFor(answer.applied)
      setAppliedCount(answer.count)
    } catch {
      setFor(job.applied)
      setMessage({ text: 'Could not save "applied". Is the back end running?', isError: true })
    }
  }

  // Remove from the Applied tab. A job no longer listed can't be ticked again,
  // so that removal is asked about first.
  async function removeApplied(job: AppliedJob) {
    if (!job.listed && !(await confirmAction({
      title: 'Remove this application from your history?',
      text: "The job isn't listed anymore, so it can't be added back.",
      confirm: 'Remove', danger: true,
    }))) return
    try {
      setAppliedCount((await api.setApplied(job, false)).count)
      setJobs((all) => all.map((j) => (j.url === job.url ? { ...j, applied: null } : j)))
      setAppliedVersion((version) => version + 1)
    } catch {
      setMessage({ text: 'Could not remove it. Is the back end running?', isError: true })
    }
  }

  // Hide a job yourself: it leaves the table at once, and the Hidden tab lists
  // it with an Undo.
  async function hideJob(job: Job, reason: HideReason) {
    try {
      await api.hide(job.url, reason)
      setJobs((all) => all.filter((j) => j.url !== job.url))
      setHiddenCount((count) => count + 1)
      setOpenUrl(null)
      setMessage({
        text: `Hidden: ${job.title} (${reason}). The Hidden tab can bring it back.`,
        isError: false,
      })
    } catch {
      setMessage({ text: 'Could not hide it. Is the back end running?', isError: true })
    }
  }

  // Make an earlier review a job's current score, then show it.
  async function chooseReview(url: string, scored: string) {
    try {
      await api.chooseReview(url, scored)
      showData(await fetchData())
    } catch (problem) {
      setMessage({ text: problem instanceof ApiError ? problem.message : 'Could not change it.',
        isError: true })
    }
  }

  async function unhideJob(url: string) {
    try {
      await api.hide(url, null)
      showData(await fetchData()) // its row comes back, worked out afresh
    } catch {
      setMessage({ text: 'Could not bring it back. Is the back end running?', isError: true })
    }
  }

  // A new CV: scores made for the previous one no longer apply, so reload.
  async function uploadCv(file: File) {
    try {
      await api.uploadCv(file)
      showData(await fetchData())
      setMessage({ text: 'CV saved and added to your CVs. Jobs scored for it before show their ' +
        'scores; score the others to see how they fit it.', isError: false })
    } catch (problem) {
      const text = problem instanceof ApiError ? problem.message : 'The CV could not be uploaded.'
      setMessage({ text, isError: true })
    }
  }

  // Another saved CV: the table shows the scores made for it.
  async function useCv(cv: SavedCv) {
    try {
      await api.useCv(cv.id)
      showData(await fetchData())
      setMessage({ text: `Now using ${cv.name}. Jobs scored for it show their scores.`, isError: false })
    } catch (problem) {
      setMessage({ text: problem instanceof ApiError ? problem.message : 'Could not switch CV.', isError: true })
    }
  }

  async function deleteCv(cv: SavedCv, withScores: boolean) {
    try {
      await api.deleteCv(cv.id, withScores)
      showData(await fetchData())
      setMessage({ text: withScores ? `Deleted ${cv.name} and its scores.`
        : `Removed ${cv.name} from your list. Its scores come back if you upload it again.`, isError: false })
    } catch (problem) {
      setMessage({ text: problem instanceof ApiError ? problem.message : 'Not deleted.', isError: true })
    }
  }

  async function saveYears(years: number) {
    // Shown as saved at once, so a Score click right after typing already sees it.
    setStatus((current) => current?.cv ? { ...current, cv: { ...current.cv, professional_years: years } } : current)
    try {
      const cv = await api.setYears(years)
      setStatus((current) => current && { ...current, cv })
      setMessage({ text: `Saved: ${years} year(s) of paid work. New scores will use it.`, isError: false })
    } catch (problem) {
      setMessage({ text: problem instanceof ApiError ? problem.message : 'Not saved.', isError: true })
    }
  }

  async function startScoring(jobs: Job[], again = false) {
    // Scoring uses your AI's allowance (or your PC's time), so ask first.
    const scorer = status?.scorer
    if (!scorer) return
    // A fit score weighs the years a job asks for against yours: without them, it can't.
    if (status.cv?.professional_years === undefined) {
      setOpenUrl(null) // the years box is next to your CV, behind the panel
      setMessage({ text: 'Type your years of paid work next to your CV first: fit scores need them.',
        isError: true })
      const box = document.getElementById('cv-years')
      box?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      box?.focus({ preventScroll: true })
      return
    }
    const requests = Math.ceil(jobs.length / scorer.batch_size)
    const count = plural(jobs.length, 'job')
    const ok = await confirmAction({
      title: `Score ${count} with ${scorer.name}?`,
      text: `${requests === 1 ? 'One request' : `${requests} requests`} of up to ` +
        `${plural(scorer.batch_size, 'job')}. ` +
        (scorer.kind === 'ollama'
          ? 'It runs on this PC, so there are no usage limits.'
          : "It counts towards that service's usage limits.") +
        ' You can stop after any batch.',
      confirm: `Score ${count}`,
    })
    if (!ok) return
    try {
      await api.startFit(jobs.map((job) => job.url), again)
      setRun(new Map(jobs.map((job) => [job.url, job.fit?.scored ?? null])))
      setMessage({ text: `Scoring ${jobs.length} job(s). Scores appear as each batch finishes.`, isError: false })
      await fit.check()
    } catch (problem) {
      setMessage({ text: problem instanceof ApiError ? problem.message : 'Scoring did not start.', isError: true })
    }
  }

  async function startUpdate() {
    await api.startUpdate()
    await update.check()
  }

  function openSettings(tab?: SettingsTab) {
    setMessage(null)
    if (tab) setSettingsTab(tab)
    setView('settings')
  }

  // The first-run setup is done: preferences are saved (which downloads the jobs).
  function setupFinished(saved: Preferences) {
    preferencesSaved(saved)
    setView('jobs')
  }

  // The open job is looked up by its link, so it always shows the latest data
  // (a new score, or a tick on Applied) rather than a copy from when it opened.
  const openJob = jobs.find((job) => job.url === openUrl) ?? null
  // Closing slides the panel out first (index.css), then removes it. Opening
  // another job meanwhile cancels that. useCallback keeps the same function
  // between redraws, so the panel's Esc listener isn't removed and added again.
  const [closing, setClosing] = useState(false)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const closePanel = useCallback(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return setOpenUrl(null)
    setClosing(true)
    clearTimeout(closeTimer.current)
    closeTimer.current = setTimeout(() => { setOpenUrl(null); setClosing(false) }, PANEL_OUT_MS)
  }, [])
  const openPanel = (job: Job) => {
    clearTimeout(closeTimer.current)
    setClosing(false)
    setOpenUrl(job.url)
    setLastOpened(job.url)
  }
  // The table's handlers stay the same functions between redraws, so its rows
  // redraw only when their own job changes (React.memo in JobsTable).
  const onOpen = useStableCallback(openPanel)
  const onApplied = useStableCallback(markApplied)
  const onSort = useStableCallback(changeSort)

  if (error) return <main><p className="message error">{error}</p></main>
  // E.g. data saved by a newer version: this copy can't open it, so offer the
  // newer version right here (the check for it may answer a few seconds late).
  if (status?.startup_problem) return (
    <main>
      <p className="message error">{status.startup_problem}</p>
      {status.update && <UpdateBanner current={status.version} update={status.update} />}
    </main>
  )
  if (!status || !filters) return <main><p className="muted">Loading…</p></main>

  return (
    <>
      <header className="top">
        <div className="brand-line">
          {/* Veri's mark is the name's first letter: a white V on a coloured tile,
              then "eri". Screen readers read the whole name. */}
          <h1 className="brand" aria-label="Veri">
            <svg className="brand-mark" viewBox="0 0 1024 1024" aria-hidden="true">
              <rect width="1024" height="1024" rx="230" fill="var(--brand-v)" />
              <polyline points="250,330 450,760 790,250" fill="none" stroke="#ffffff"
                strokeWidth="130" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span aria-hidden="true">eri</span>
          </h1>
          {/* Only when there is something to do; otherwise the header stays clean. */}
          {status.setup_needed
            ? <p className="subtitle">Set up in three short steps</p>
            : !status.home && <p className="subtitle">No home chosen: set it in Settings to see distances</p>}
        </div>
        {/* During the first-run setup only the theme, so setup is finished before anything else. */}
        {status.setup_needed && <ThemeSwitch initial={status.theme} />}
        {!status.setup_needed && <div className="actions">
          {update.progress?.running ? (
            <span className="progress running" role="status">
              <svg className="spin" width="13" height="13" viewBox="0 0 24 24" fill="none"
                stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
                <path d="M21 12a9 9 0 1 1-6.2-8.56" />
              </svg>
              {update.progress.stage}
              {update.progress.total ? ` ${update.progress.done} of ${update.progress.total}…` : '…'}
            </span>
          ) : <UpdatedAgo updated={status.jobs_updated} />}
          {/* Only beside the jobs: in Settings it isn't what you came for. */}
          {view === 'jobs' && <button className="button secondary with-icon" onClick={startUpdate}
            disabled={update.progress?.running}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
              className={update.progress?.running ? 'spin' : undefined}>
              <path d="M21 12a9 9 0 0 1-15.5 6.2L3 16M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M3 21v-5h5" />
            </svg>
            {update.progress?.running ? 'Updating…' : 'Update listings'}
          </button>}
          {view === 'jobs' ? (
            <button className="icon-button" data-tip="Settings" aria-label="Settings"
              onClick={() => openSettings()}>
              {/* A gear */}
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
            </button>
          ) : (
            <button className="button secondary" onClick={() => { setMessage(null); setView('jobs') }}>
              ← Back to positions
            </button>
          )}
          <ThemeSwitch initial={status.theme} />
        </div>}
      </header>
      {status.update && !status.setup_needed && (
        <UpdateBanner current={status.version} update={status.update} />
      )}
      {status.setup_needed && connections && preferences ? (
        <SetupWizard connections={connections} preferences={preferences} cv={status.cv}
          scorer={status.scorer} onConnections={connectionsChanged}
          onCv={() => api.status().then(setStatus).catch(() => {})}
          onFinished={setupFinished} />
      ) : (<>
        {view === 'settings' && (
        <main className="settings">
          <nav className="tabs settings-tabs sliding">
            {SETTINGS_TABS.map(({ key, label }) => (
              <button key={key} className={`tab${settingsTab === key ? ' active' : ''}`}
                onClick={() => { setMessage(null); setSettingsTab(key) }}>
                {label}
              </button>
            ))}
            <TabIndicator active={settingsTab} />
          </nav>
          {message && <p className={`message${message.isError ? ' error' : ''}`}>{message.text}</p>}
          {settingsTab === 'cvs' && (
            <CvList cvs={status.cvs} inUse={status.cv_id} onUse={useCv} onDelete={deleteCv} />
          )}
          {settingsTab === 'preferences' && preferences && (
            <PreferencesForm answer={preferences} onSaved={preferencesSaved} />
          )}
          {settingsTab === 'ai' && connections && (
            <ConnectionsSettings info={connections} onChange={connectionsChanged} />
          )}
        </main>
        )}
        {/* The jobs page stays while Settings is open, only hidden, so its tabs
            keep what they loaded (Skills, Hidden) and your place in them. */}
      <main hidden={view === 'settings'}>
        {/* One bar for your CV and its fit scores: on the left the CV, on the
            right what scoring it costs. Without a CV, only the big drop box. */}
        {status.cv ? (
          <section className="work-bar">
            <CvDropZone cv={status.cv} onUpload={uploadCv} onYears={saveYears}
              saved={{ cvs: status.cvs, inUse: status.cv_id, onUse: useCv }} />
            {status.scorer ? (
              <ScoringPanel candidates={scorable(shown)} shownCount={shown.length}
                progress={fit.progress} providerName={status.scorer.name}
                // Only this connection's batches with its model: another's would distort the estimate.
                log={batchesFor(log, status.scorer.id, status.scorer.model)}
                batchSize={status.scorer.batch_size} onStart={startScoring}
                onStop={() => api.stopFit().then(fit.check).catch(() => {})}
                connections={connections} onSwitch={switchConnection}
                onManage={() => openSettings('ai')} onCalibrated={connectionsChanged} />
            ) : (
              <p className="score-part muted">
                Fit scores need an AI connection: Claude Code, a service with your key,
                or a model on this PC.{' '}
                <button className="link-button" onClick={() => openSettings('ai')}>Add one</button>
              </p>
            )}
          </section>
        ) : (
          <CvDropZone cv={null} onUpload={uploadCv} onYears={saveYears} />
        )}
        {message && <p className={`message${message.isError ? ' error' : ''}`}>{message.text}</p>}

        <nav className="tabs sliding">
          <button className={`tab${tab === 'jobs' ? ' active' : ''}`} onClick={() => setTab('jobs')}>
            Positions <span className="count"><RollingNumber value={shown.length} /></span>
          </button>
          <button className={`tab${tab === 'skills' ? ' active' : ''}`} onClick={() => setTab('skills')}>
            Skills
          </button>
          <button className={`tab${tab === 'applied' ? ' active' : ''}`} onClick={() => setTab('applied')}>
            Applied <span className="count"><RollingNumber value={appliedCount} /></span>
          </button>
          <button className={`tab${tab === 'hidden' ? ' active' : ''}`} onClick={() => setTab('hidden')}>
            Hidden <span className="count"><RollingNumber value={hiddenCount} /></span>
          </button>
          {tab === 'jobs' && status.cv && jobs.length > 0 && <ScoreSummary jobs={shown} />}
          <TabIndicator active={tab} />
        </nav>

        {tab === 'jobs' && jobs.length === 0 ? (
          <NoJobsYet progress={update.progress} onUpdate={() => { startUpdate().catch(() => {}) }} />
        ) : tab === 'jobs' ? (
          <>
            <FilterBar jobs={yourJobs} filters={filters} onChange={setFilters} onReset={resetFilters} />
            <JobsTable jobs={shown} run={run} running={fit.progress?.running ?? false}
              sort={sort} onSort={onSort}
              lastOpened={lastOpened} onOpen={onOpen} onApplied={onApplied} />
          </>
        ) : tab === 'applied' ? (
          <AppliedJobs key={`${dataVersion}-${appliedVersion}`} onRemove={removeApplied} />
        ) : null}
        {/* Skills and Hidden stay on the page, only hidden while another tab is
            shown, so your choices in them are kept. Each fetches its data when
            shown, and again only if the data changed since: dataVersion goes up
            on every reload, the hidden count when you hide a job yourself. */}
        <div hidden={tab !== 'skills'}>
          <SkillsInDemand jobs={jobs} onOpen={openPanel} shown={view === 'jobs' && tab === 'skills'}
            version={`${dataVersion}-${hiddenCount}`} />
        </div>
        <div hidden={tab !== 'hidden'}>
          <HiddenJobs onUnhide={unhideJob} shown={view === 'jobs' && tab === 'hidden'}
            version={`${dataVersion}-${hiddenCount}`} />
        </div>
        <footer className="credit">
          Veri {status.version} · {status.credit}
        </footer>
      </main>
      </>)}
      {openJob && (
        <JobPanel job={openJob} closing={closing} onClose={closePanel} scoring={fit.progress?.running ?? false}
          onHide={(reason) => hideJob(openJob, reason)}
          onUseReview={(scored) => chooseReview(openJob.url, scored)}
          onApplied={(applied) => markApplied(openJob, applied)}
          onScore={status.cv && status.scorer
            ? (again) => startScoring([openJob], again) : undefined} />
      )}
      <ConfirmHost />
    </>
  )
}

export default App

const PANEL_OUT_MS = 200 // the job panel sliding out, as .panel.closing in index.css

// "1 job", "3 jobs".
function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

// On the right of the tabs: how the jobs in the table split up for your CV.
function ScoreSummary({ jobs }: { jobs: Job[] }) {
  const { scored, toScore, noText } = scoreCounts(jobs)
  return (
    <span className="score-summary">
      <span title="Jobs in the table with a fit score for this CV">
        <strong><RollingNumber value={scored} /></strong> scored
      </span>
      {' · '}
      <span title="Jobs in the table with posting text and no score yet: the Score button scores these">
        <strong><RollingNumber value={toScore} /></strong> to score
      </span>
      {' · '}
      <span title="Veri couldn't get the posting text for these, so they can't be scored. Open the posting to read it">
        <strong><RollingNumber value={noText} /></strong> no posting text
      </span>
    </span>
  )
}
