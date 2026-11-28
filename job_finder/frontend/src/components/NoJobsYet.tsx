import type { UpdateProgress } from '../api/types'

type Props = {
  progress: UpdateProgress | null
  onUpdate: () => void
}

// Shown instead of the filters and the table while there are no positions in
// your fields at all: usually the first download, still running. Filters on an
// empty table would only confuse, and the small progress text in the header is
// easy to miss, so the download is shown here, where you're looking.
export function NoJobsYet({ progress, onUpdate }: Props) {
  if (progress?.running) {
    const share = progress.total ? Math.round((100 * progress.done) / progress.total) : null
    return (
      <section className="no-jobs" aria-live="polite">
        <svg className="spin no-jobs-icon" width="28" height="28" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M21 12a9 9 0 1 1-6.2-8.56" />
        </svg>
        <h2>Getting the latest positions</h2>
        <p className="muted">
          {progress.stage}
          {progress.total ? `: ${progress.done} of ${progress.total}` : '…'}
        </p>
        {/* A moving stripe until the step says how much there is to do. */}
        <div className={`progress-bar${share === null ? ' unknown' : ''}`} role="progressbar"
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={share ?? undefined}>
          <span style={share === null ? undefined : { width: `${share}%` }} />
        </div>
        <p className="muted small">The first time takes a minute or two. The table appears
          by itself when it's done.</p>
      </section>
    )
  }
  return (
    <section className="no-jobs">
      <h2>No positions yet</h2>
      <p className="muted">Download the latest listings to fill the table.</p>
      <button className="button" onClick={onUpdate}>Update listings</button>
    </section>
  )
}
