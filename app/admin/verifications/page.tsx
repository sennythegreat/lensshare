'use client'

import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, Eye, RotateCcw, XCircle } from 'lucide-react'
import { AdminShell } from '@/components/admin-shell'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { PageCard, OwnerHeading } from '@/components/owner-shell'
import { EmptyState, SectionSkeleton } from '@/components/states'
import { useToast } from '@/components/toast'
import {
  fetchSignedDocUrl,
  fetchVerificationQueue,
  reviewVerificationSubmission,
  revokeVerificationGroup,
} from '@/lib/data'
import type { VerificationDocType, VerificationSubmissionWithUser } from '@/lib/types'

const DOC_LABELS: Record<VerificationDocType, string> = {
  government_id: 'Government ID',
  selfie: 'Selfie',
  student_id: 'School ID',
  proof_of_enrollment: 'Proof of enrollment',
}

type VerificationGroup = 'identity' | 'student'
type GroupConfig = {
  group: VerificationGroup
  label: string
  requirement: string
  docs: readonly VerificationDocType[]
}

const IDENTITY_GROUP: GroupConfig = {
  group: 'identity',
  label: 'Identity verification',
  requirement: 'Government ID + selfie',
  docs: ['government_id', 'selfie'],
}
const LEGACY_STUDENT_GROUP: GroupConfig = {
  group: 'student',
  label: 'Student eligibility',
  requirement: 'School ID + proof of enrollment',
  docs: ['student_id', 'proof_of_enrollment'],
}
const STUDENT_ROUTE_GROUP: GroupConfig = {
  group: 'identity',
  label: 'Student route verification',
  requirement: 'School photo ID + proof of enrollment + matching selfie',
  docs: ['student_id', 'proof_of_enrollment', 'selfie'],
}
const ROUTES = {
  owner: { label: 'Owner verification', groups: [IDENTITY_GROUP] },
  government: { label: 'Government ID route', groups: [IDENTITY_GROUP] },
  student: { label: 'Student route', groups: [STUDENT_ROUTE_GROUP] },
  legacy: { label: 'Legacy verification', groups: [IDENTITY_GROUP, LEGACY_STUDENT_GROUP] },
}

type VerificationRoute = keyof typeof ROUTES
type Completeness = 'not_started' | 'incomplete' | 'pending' | 'approved' | 'needs_attention'
type UserEntry = {
  userId: string
  name: string
  email: string
  role: string
  route: VerificationRoute
  verification: string
  isStudent: boolean
  latest: Map<VerificationDocType, VerificationSubmissionWithUser>
}
type DocumentPreview = { row: VerificationSubmissionWithUser; label: string; url: string }

function routeFor(profile: VerificationSubmissionWithUser['user']): VerificationRoute {
  if (profile?.role === 'owner') return 'owner'
  if (profile?.role === 'renter') {
    const route = profile.renter_verification_route
    if (route === 'government' || route === 'student') return route
  }
  return 'legacy'
}

function documentLabel(type: VerificationDocType, route: VerificationRoute) {
  return type === 'student_id' && route === 'student' ? 'School photo ID' : DOC_LABELS[type]
}

function activeDocTypes(entry: UserEntry) {
  return ROUTES[entry.route].groups.flatMap((group) => group.docs)
}

function dateLabel(value: string) {
  return new Date(value).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) +
    ' · ' + new Date(value).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })
}

function completenessOf(types: readonly VerificationDocType[], latest: Map<VerificationDocType, VerificationSubmissionWithUser>): Completeness {
  const rows = types.map((type) => latest.get(type))
  if (rows.some((row) => row?.status === 'rejected')) return 'needs_attention'
  if (!rows.some(Boolean)) return 'not_started'
  if (rows.some((row) => !row)) return 'incomplete'
  if (rows.every((row) => row?.status === 'approved')) return 'approved'
  return 'pending'
}

function completenessLabel(state: Completeness, requiredCount: number) {
  if (state === 'approved') return `${requiredCount} of ${requiredCount} approved`
  if (state === 'pending') return 'Review in progress'
  if (state === 'needs_attention') return 'Needs replacement'
  if (state === 'incomplete') return 'Incomplete'
  return 'Not started'
}

function statusClass(status: string) {
  if (status === 'approved' || status === 'verified') return 'verified'
  if (status === 'rejected' || status === 'needs_attention') return 'rejected'
  if (status === 'pending') return 'pending'
  return 'unverified'
}

function buildEntries(rows: VerificationSubmissionWithUser[]): UserEntry[] {
  const byUser = new Map<string, UserEntry>()
  const superseded = new Set(rows.map((row) => row.supersedes_submission_id))
  for (const row of rows) {
    if (superseded.has(row.id)) continue
    const entry = byUser.get(row.user_id) ?? {
      userId: row.user_id,
      name: row.user?.full_name || 'Unknown user',
      email: row.user?.email || 'No email on profile',
      role: row.user?.role || '',
      route: routeFor(row.user),
      verification: row.user?.verification_status || 'unverified',
      isStudent: row.user?.is_student ?? false,
      latest: new Map<VerificationDocType, VerificationSubmissionWithUser>(),
    }
    if (!entry.latest.has(row.doc_type)) entry.latest.set(row.doc_type, row)
    byUser.set(row.user_id, entry)
  }
  function latestActiveUpload(entry: UserEntry) {
    return Math.max(0, ...activeDocTypes(entry).map((type) => Date.parse(entry.latest.get(type)?.created_at ?? '') || 0))
  }
  return Array.from(byUser.values()).sort((a, b) => latestActiveUpload(b) - latestActiveUpload(a))
}

function ReviewBadge({ status }: { status: string }) {
  return <span className={`admin-pill ${statusClass(status)}`}>{status.replace(/_/g, ' ')}</span>
}

export default function VerificationsPage() {
  const toast = useToast()
  const [queue, setQueue] = useState<VerificationSubmissionWithUser[]>([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [viewing, setViewing] = useState<DocumentPreview[]>([])
  const [openingPreview, setOpeningPreview] = useState(false)
  const [reviewModal, setReviewModal] = useState<{
    row: VerificationSubmissionWithUser; entry: UserEntry; config: GroupConfig
    decision: 'approved' | 'rejected'; note: string; noteError?: string
  } | null>(null)
  const [revokeTarget, setRevokeTarget] = useState<{ entry: UserEntry; config: GroupConfig } | null>(null)
  const [reviewHistoryLimit, setReviewHistoryLimit] = useState(12)

  function load() {
    return fetchVerificationQueue()
      .then((rows) => { setQueue(rows); setLoaded(true) })
      .catch((loadError) => {
        setLoaded(true)
        setError(loadError instanceof Error ? loadError.message : 'Could not load the queue.')
      })
  }

  useEffect(() => { void load() }, [])

  const entries = useMemo(() => buildEntries(queue), [queue])
  const pendingCount = useMemo(() => entries.reduce((count, entry) => (
    count + activeDocTypes(entry).filter((type) => entry.latest.get(type)?.status === 'pending').length
  ), 0), [entries])
  const reviewed = useMemo(() => queue.filter((row) => row.status !== 'pending').sort((a, b) => (
    Date.parse(b.reviewed_at ?? b.created_at) - Date.parse(a.reviewed_at ?? a.created_at)
  )), [queue])

  async function viewDocs(rows: VerificationSubmissionWithUser[], route?: VerificationRoute) {
    setError('')
    setOpeningPreview(true)
    try {
      const previews = await Promise.all(rows.map(async (row) => ({
        row,
        label: documentLabel(row.doc_type, route ?? routeFor(row.user)),
        url: await fetchSignedDocUrl(row.file_path),
      })))
      setViewing(previews)
    } catch (viewError) {
      setError(viewError instanceof Error ? viewError.message : 'Could not open the document preview.')
    } finally {
      setOpeningPreview(false)
    }
  }

  function openReviewModal(entry: UserEntry, config: GroupConfig, row: VerificationSubmissionWithUser, decision: 'approved' | 'rejected') {
    setError('')
    setReviewModal({ entry, config, row, decision, note: '' })
  }

  async function confirmReview() {
    if (!reviewModal || busyKey) return
    const { row, entry, decision, note } = reviewModal
    const trimmed = note.trim()
    const label = documentLabel(row.doc_type, entry.route)
    if (decision === 'rejected' && !trimmed) {
      setReviewModal({ ...reviewModal, noteError: 'Add a reason for the rejection.' })
      return
    }

    setBusyKey(`review:${row.id}`)
    setError('')
    setNotice('')
    try {
      await reviewVerificationSubmission(row.id, decision, trimmed || null)
      setReviewModal(null)
      await load()
      setNotice(`${label} ${decision}. This decision applies to one document.`)
      toast.success(`${label} ${decision} for ${entry.name}.`)
    } catch (reviewError) {
      const message = reviewError instanceof Error ? reviewError.message : 'Review action failed.'
      setError(message)
      toast.error(message)
    } finally {
      setBusyKey(null)
    }
  }

  function revoke(entry: UserEntry, config: GroupConfig) {
    setError('')
    setRevokeTarget({ entry, config })
  }

  async function confirmRevoke(note: string) {
    if (!revokeTarget || busyKey) return
    const { entry, config } = revokeTarget
    const groupLabel = config.label.toLowerCase()
    const key = `revoke:${entry.userId}:${config.group}`
    setBusyKey(key)
    setError('')
    setNotice('')
    try {
      await revokeVerificationGroup(entry.userId, config.group, note)
      await load()
      setNotice(`${entry.name}’s ${groupLabel} was revoked.`)
      toast.success(`${entry.name}’s ${groupLabel} was revoked.`)
      setRevokeTarget(null)
    } catch (revokeError) {
      const message = revokeError instanceof Error ? revokeError.message : 'Could not revoke verification.'
      setError(message)
      toast.error(message)
    } finally {
      setBusyKey(null)
    }
  }

  function renderGroup(entry: UserEntry, config: GroupConfig) {
    const { group, docs, label, requirement } = config
    const state = completenessOf(docs, entry.latest)
    const approvedCount = docs.filter((type) => entry.latest.get(type)?.status === 'approved').length
    const verified = entry.verification === 'verified'
    const studentRoute = entry.route === 'student'
    const aggregateActive = studentRoute ? verified || entry.isStudent : group === 'identity' ? verified : entry.isStudent
    const flagsDisagree = studentRoute && verified !== entry.isStudent
    const revokeKey = `revoke:${entry.userId}:${group}`
    const schoolId = studentRoute ? entry.latest.get('student_id') : undefined
    const selfie = studentRoute ? entry.latest.get('selfie') : undefined
    const schoolIdMissing = !schoolId || schoolId.status === 'rejected'

    return <section className="admin-verification-group" key={group}>
      <header className="admin-verification-group-head">
        <div>
          <span className="admin-eyebrow">{group === 'identity' ? 'REQUIRED' : 'OPTIONAL'}</span>
          <h3>{label}</h3>
          <p>{requirement} · {approvedCount}/{docs.length} latest documents approved</p>
        </div>
        <div className="admin-verification-group-status">
          <ReviewBadge status={state === 'not_started' ? 'incomplete' : state} />
          <small>{completenessLabel(state, docs.length)}</small>
        </div>
      </header>

      {aggregateActive && (state !== 'approved' || flagsDisagree) && <p className="admin-verification-warning"><AlertTriangle size={14} /> The profile status and latest required documents do not agree. Check the profile before relying on this verification.</p>}

      {studentRoute && <div className="admin-verification-comparison">
        <p>Compare the selfie with the school photo ID. Approve the selfie only if it shows the same person.{selfie?.status === 'pending' && schoolIdMissing ? ' A school photo ID that has not been rejected is needed to approve this selfie.' : ''}</p>
        {schoolId && selfie && <button className="owner-button" type="button" disabled={openingPreview} onClick={() => void viewDocs([schoolId, selfie], entry.route)}><Eye size={13} /> Compare photo ID and selfie</button>}
      </div>}

      <div className="admin-verification-docs">
        {docs.map((docType) => {
          const row = entry.latest.get(docType)
          const approveUnavailable = studentRoute && docType === 'selfie' && schoolIdMissing
          return <div className={`admin-verification-doc ${row ? '' : 'missing'}`} key={docType}>
            <div className="admin-verification-doc-main">
              {row?.status === 'approved' ? <CheckCircle2 size={16} /> : row?.status === 'rejected' ? <XCircle size={16} /> : <span className="admin-doc-marker" />}
              <div>
                <strong>{documentLabel(docType, entry.route)}</strong>
                {row ? <small>Latest upload · {dateLabel(row.created_at)}</small> : <small>No document submitted</small>}
                {row?.review_note && <p>Review note: “{row.review_note}”</p>}
              </div>
            </div>
            <div className="admin-doc-actions">
              {row && <ReviewBadge status={row.status} />}
              {row && <button className="owner-button" type="button" disabled={openingPreview} onClick={() => void viewDocs([row], entry.route)}><Eye size={13} /> View</button>}
              {row?.status === 'pending' && <>
                <button className="owner-button dark" type="button" disabled={Boolean(busyKey) || approveUnavailable} onClick={() => openReviewModal(entry, config, row, 'approved')}>Approve document</button>
                <button className="owner-button danger" type="button" disabled={Boolean(busyKey)} onClick={() => openReviewModal(entry, config, row, 'rejected')}>Reject</button>
              </>}
            </div>
          </div>
        })}
      </div>

      {aggregateActive && <footer className="admin-verification-group-foot">
        <span>{flagsDisagree ? 'Identity and student status should agree for this route.' : studentRoute ? 'Identity verification and student eligibility are active.' : group === 'identity' ? 'Account identity is currently verified.' : 'Student eligibility is currently active.'}</span>
        <button className="owner-button danger" type="button" disabled={Boolean(busyKey)} onClick={() => revoke(entry, config)}><RotateCcw size={13} /> {busyKey === revokeKey ? 'Revoking…' : studentRoute ? 'Revoke student route verification' : group === 'student' ? 'Revoke student status' : 'Revoke identity'}</button>
      </footer>}
    </section>
  }

  return <AdminShell title="Verification queue" subtitle="Review the latest documents required by each account’s active verification route.">
    {error && <PageCard><p className="auth-error admin-verification-feedback" role="alert">{error}</p></PageCard>}
    {notice && <PageCard><p className="auth-success admin-verification-feedback" role="status">{notice}</p></PageCard>}
    <PageCard className="admin-verification-card">
      <OwnerHeading eyebrow="ACTIVE VERIFICATION ROUTES" title={`${pendingCount} document${pendingCount === 1 ? '' : 's'} waiting`} detail="Only the newest upload for each required document can be reviewed here. Decisions apply to individual documents; a check is complete only when all its requirements are approved." />
      {!loaded ? <SectionSkeleton rows={3} /> : entries.length ? <div className="admin-verification-users">{entries.map((entry) => <article className="admin-user-card admin-verification-user" key={entry.userId}>
        <header className="admin-verification-user-head">
          <div>
            <h2>{entry.name}{entry.role && <span className={`admin-pill ${entry.role}`}>{entry.role}</span>}</h2>
            <p>{entry.email} · {ROUTES[entry.route].label}</p>
          </div>
          <div className="admin-verification-profile-flags"><span>Profile flags</span><ReviewBadge status={entry.verification} />{(entry.route === 'legacy' || entry.route === 'student') && entry.isStudent && <span className="admin-pill student">student</span>}</div>
        </header>
        <div className={`admin-verification-groups${entry.route === 'legacy' ? '' : ' single'}`}>{ROUTES[entry.route].groups.map((config) => renderGroup(entry, config))}</div>
      </article>)}</div> : <EmptyState title="Queue is clear" hint="No verification submissions were found." />}
    </PageCard>
    <PageCard>
      <OwnerHeading eyebrow="REVIEW HISTORY" title="Document decisions" detail="This includes earlier uploads and decisions from previous routes. A document decision is not an account verification." />
      {reviewed.length ? <div className="admin-reviewed-list">{reviewed.slice(0, reviewHistoryLimit).map((row) => <div className="admin-reviewed-row" key={row.id}>
        <div>
          <ReviewBadge status={row.status} />
          <h3>{documentLabel(row.doc_type, routeFor(row.user))} · {row.user?.full_name || 'Unknown user'}</h3>
          <p>Reviewed {row.reviewed_at ? dateLabel(row.reviewed_at) : '—'}{row.review_note ? ` · Review note: “${row.review_note}”` : ''}</p>
        </div>
        <button className="owner-button" type="button" disabled={openingPreview} onClick={() => void viewDocs([row])}><Eye size={13} /> View document</button>
      </div>)}{reviewed.length > reviewHistoryLimit && <div className="admin-reviewed-more"><button className="owner-button" type="button" onClick={() => setReviewHistoryLimit((limit) => limit + 12)}>Show older decisions</button></div>}</div> : <EmptyState title="No decisions yet" hint="Reviewed documents will appear here." />}
    </PageCard>
    {viewing.length > 0 && <div className="admin-doc-modal" role="dialog" aria-modal="true" aria-labelledby="verification-preview-title" onClick={() => setViewing([])} onKeyDown={(event) => { if (event.key === 'Escape') setViewing([]) }}>
      <div className={`admin-doc-modal-panel${viewing.length > 1 ? ' comparison' : ''}`} onClick={(clickEvent) => clickEvent.stopPropagation()}>
        <header className="admin-doc-modal-head">
          <div>
            <h3 id="verification-preview-title">{viewing.length > 1 ? 'Compare school photo ID and selfie' : viewing[0].label}</h3>
            <p>{viewing[0].row.user?.full_name || 'Unknown user'}{viewing.length > 1 ? ' · Confirm that both photos show the same person.' : ` · uploaded ${dateLabel(viewing[0].row.created_at)}`}</p>
          </div>
          <button className="owner-button dark" type="button" autoFocus onClick={() => setViewing([])}>Close</button>
        </header>
        <div className="admin-doc-modal-body">
          {viewing.map(({ row, label, url }) => <figure key={row.id}>
            {viewing.length > 1 && <figcaption>{label} · uploaded {dateLabel(row.created_at)}</figcaption>}
            {row.file_path.toLowerCase().endsWith('.pdf')
              ? <iframe src={url} title={`${label} document`} referrerPolicy="no-referrer" />
              : <img src={url} alt={label} referrerPolicy="no-referrer" />}
          </figure>)}
        </div>
      </div>
    </div>}
    {reviewModal && <div className="admin-doc-modal" role="dialog" aria-modal="true" aria-labelledby="verification-review-title" onClick={() => { if (!busyKey) setReviewModal(null) }}>
      <div className="admin-doc-modal-panel admin-review-modal-panel" onClick={(clickEvent) => clickEvent.stopPropagation()}>
        <header className="admin-doc-modal-head">
          <div>
            <h3 id="verification-review-title">{reviewModal.decision === 'approved' ? 'Approve document' : 'Reject document'}</h3>
            <p>{documentLabel(reviewModal.row.doc_type, reviewModal.entry.route)} · {reviewModal.entry.name}</p>
          </div>
        </header>
        <div className="admin-review-modal-body">
          <p>{reviewModal.decision === 'approved' ? 'Approve only this document.' : 'Reject only this document. The applicant will need to replace it.'} {reviewModal.config.label} requires approval of all {reviewModal.config.docs.length} documents.</p>
          {reviewModal.decision === 'approved' && reviewModal.entry.route === 'student' && reviewModal.row.doc_type === 'selfie' && <p>Before approving, confirm that the selfie matches the photo on the school ID.</p>}
          <label className="admin-review-note-label" htmlFor="review-note">Review note shared with the applicant {reviewModal.decision === 'approved' ? '(optional)' : '(required)'}</label>
          <textarea
            id="review-note"
            className="admin-review-note"
            rows={3}
            maxLength={1000}
            value={reviewModal.note}
            disabled={Boolean(busyKey)}
            autoFocus
            onChange={(noteEvent) => setReviewModal({ ...reviewModal, note: noteEvent.target.value, noteError: undefined })}
          />
          {reviewModal.noteError && <p className="auth-error admin-review-note-error" role="alert">{reviewModal.noteError}</p>}
        </div>
        <footer className="admin-review-modal-foot">
          <button className="owner-button" type="button" disabled={busyKey === `review:${reviewModal.row.id}`} onClick={() => setReviewModal(null)}>Cancel</button>
          <button
            className={`owner-button ${reviewModal.decision === 'approved' ? 'dark' : 'danger'}`}
            type="button"
            disabled={busyKey === `review:${reviewModal.row.id}`}
            onClick={() => void confirmReview()}
          >
            {busyKey === `review:${reviewModal.row.id}` ? 'Saving…' : reviewModal.decision === 'approved' ? 'Approve document' : 'Reject document'}
          </button>
        </footer>
      </div>
    </div>}
    <ConfirmDialog
      open={Boolean(revokeTarget)}
      busy={busyKey?.startsWith('revoke:') ?? false}
      tone="danger"
      title={revokeTarget ? `Revoke ${revokeTarget.config.label.toLowerCase()} for ${revokeTarget.entry.name}?` : 'Revoke verification?'}
      description={revokeTarget && <>
        {revokeTarget.entry.route === 'student' && <>This revokes both identity verification and student eligibility. </>}
        The applicant will need new approvals for all {revokeTarget.config.docs.length} documents: {revokeTarget.config.requirement}.
      </>}
      confirmLabel="Revoke"
      requireReason
      reasonLabel="Reason for revocation"
      reasonPlaceholder="e.g. Reported duplicate ID — status rolled back pending re-upload."
      onConfirm={(note) => void confirmRevoke(note)}
      onClose={() => setRevokeTarget(null)}
    />
  </AdminShell>
}
