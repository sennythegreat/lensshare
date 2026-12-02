'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { BadgeCheck, Check, ChevronDown, CircleAlert, FileText, FileUp, GraduationCap, IdCard, LockKeyhole, ScanFace } from 'lucide-react'
import { RenterHeadbar, Status } from '@/components/renter-headbar'
import { fetchMySubmissions, friendlyVerificationError, replaceVerificationSubmission, setRenterVerificationRoute, validateVerificationDocument } from '@/lib/data'
import { useProfile } from '@/lib/use-profile'
import type { Profile, RenterVerificationRoute, VerificationDocType, VerificationSubmission } from '@/lib/types'
import '../renter.css'

const IDENTITY_DOCS = ['government_id', 'selfie'] as const
const STUDENT_DOCS = ['student_id', 'proof_of_enrollment'] as const
const ROUTES = ['government', 'student'] as const

const ROUTE_INFO = {
  government: {
    title: 'Government ID',
    icon: IdCard,
    docs: IDENTITY_DOCS,
    benefit: 'Standard deposit rules',
  },
  student: {
    title: 'Student',
    icon: GraduationCap,
    docs: [...STUDENT_DOCS, 'selfie'],
    benefit: 'Deposit waiver if approved',
  },
} as const

const DOC_LABELS: Record<VerificationDocType, string> = {
  government_id: 'Government ID',
  selfie: 'Selfie',
  student_id: 'School photo ID',
  proof_of_enrollment: 'Proof of enrollment',
}

const DOC_HINTS: Record<VerificationDocType, string> = {
  government_id: 'Upload a clear photo ID issued by the government, such as a driver’s license, PhilSys ID, passport, or UMID.',
  selfie: 'Upload a recent, clear photo of yourself with your full face visible. It must match your government ID.',
  student_id: 'Upload a current school ID with your name and a clear photo.',
  proof_of_enrollment: 'Upload a registration form or certificate of enrollment for the current term.',
}

const ACCEPTED_DOCUMENTS = 'image/jpeg,image/png,image/webp,application/pdf'
const UPLOAD_DATE = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })

type AggregateState = 'not_started' | 'incomplete' | 'pending' | 'approved' | 'needs_attention' | 'checking'
type LatestDocuments = Map<VerificationDocType, VerificationSubmission>
type Confirmation = { kind: 'switch'; route: RenterVerificationRoute } | { kind: 'replace'; docType: VerificationDocType; file: File }

const AGGREGATE_LABELS: Record<AggregateState, string> = {
  not_started: 'Not started',
  incomplete: 'More documents needed',
  pending: 'In review',
  approved: 'Approved',
  needs_attention: 'Needs replacement',
  checking: 'Checking status',
}

function documentStatus(submission?: VerificationSubmission) {
  if (submission?.status === 'pending') return { tone: 'pending', label: 'Pending review' }
  if (submission?.status === 'rejected') return { tone: 'rejected', label: 'Needs replacement' }
  if (submission?.status === 'approved') return { tone: 'teal', label: 'Approved' }
  return { tone: 'pending', label: 'Not submitted' }
}

function documentProgress(types: readonly VerificationDocType[], latest: LatestDocuments, approvedByProfile = true) {
  const rows = types.map((type) => latest.get(type))
  const submitted = rows.filter(Boolean).length
  const approved = rows.filter((row) => row?.status === 'approved').length
  let state: AggregateState
  if (rows.some((row) => row?.status === 'rejected')) state = 'needs_attention'
  else if (!submitted) state = 'not_started'
  else if (submitted < types.length) state = 'incomplete'
  else if (approved < types.length) state = 'pending'
  else state = approvedByProfile ? 'approved' : 'checking'
  const tone = state === 'approved' ? 'teal' : state === 'needs_attention' ? 'rejected' : 'pending'
  return { submitted, approved, state, tone, total: types.length }
}

function timeOrder(value: string) {
  // Keep the precision Postgres uses to choose the latest row.
  return Date.parse(value) * 1_000 + Number((value.match(/\.\d{3}(\d{1,3})/)?.[1] ?? '').padEnd(3, '0'))
}

function latestByType(submissions: VerificationSubmission[]) {
  const latest: LatestDocuments = new Map()
  const superseded = new Set(submissions.map((row) => row.supersedes_submission_id))
  for (const row of submissions) {
    if (!superseded.has(row.id) && !latest.has(row.doc_type)) latest.set(row.doc_type, row)
  }
  return latest
}

function DocSlot({ docType, title, hint, submission, active, busy, uploading, error, onFile, hasIcon }: {
  docType: VerificationDocType
  title: string
  hint: string
  submission?: VerificationSubmission
  active: boolean
  busy: boolean
  uploading: boolean
  error?: string
  onFile: (docType: VerificationDocType, file: File) => void
  hasIcon: boolean
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const descriptionId = useId()
  const status = documentStatus(submission)
  const Icon = docType === 'selfie' ? ScanFace : docType === 'proof_of_enrollment' ? FileText : IdCard
  const action = uploading ? 'Uploading…' : submission ? 'Replace file' : 'Choose file'

  return <div className={`doc-slot ${submission?.status === 'rejected' ? 'needs-attention' : ''}`}>
    {hasIcon && <Icon className="renter-verification-doc-icon" size={18} aria-hidden="true" />}
    <div className="doc-slot-head">
      <div>
        <strong>{title}</strong>
        {submission && <small>Latest upload · {UPLOAD_DATE.format(new Date(submission.created_at))}</small>}
      </div>
      <Status tone={status.tone}>{status.label}</Status>
    </div>
    <p id={descriptionId}>{hint}</p>
    {submission?.status === 'rejected' && (submission.review_note
      ? <p className="doc-note">Reviewer note: “{submission.review_note}”</p>
      : <p className="doc-note">Replace this file to send it for another review.</p>)}
    {active && submission?.status === 'pending' && <p className="doc-pending-note">This file is queued. You can replace it after an admin reviews it.</p>}
    {active && submission?.status === 'approved' && <p className="doc-replacement-note">Replacing an approved file sends this check back to review.</p>}
    {active && error && <p className="doc-validation-error" role="alert">{error}</p>}
    {active && submission?.status !== 'pending' && <>
      <input ref={inputRef} type="file" accept={ACCEPTED_DOCUMENTS} hidden disabled={busy} onChange={(event) => {
        const file = event.currentTarget.files?.[0]
        event.currentTarget.value = ''
        if (file) onFile(docType, file)
      }} />
      <button className="owner-button" type="button" disabled={busy} aria-label={`${action}: ${title}`} aria-describedby={descriptionId} onClick={() => inputRef.current?.click()}>
        <FileUp size={14} aria-hidden="true" /> {action}
      </button>
    </>}
  </div>
}

function Track({ title, progress }: { title: string; progress: ReturnType<typeof documentProgress> }) {
  const { submitted, approved, state, tone, total } = progress
  return <div className="verification-track">
    <div><span>{title}</span><Status tone={tone}>{AGGREGATE_LABELS[state]}</Status></div>
    <progress max={total} value={approved} aria-label={`${title}: ${approved} of ${total} documents approved`} />
    <small>{submitted}/{total} submitted · {approved}/{total} approved</small>
  </div>
}

function LegacyVerification({ latest, profile, renderDoc }: {
  latest: LatestDocuments
  profile: Profile
  renderDoc: (type: VerificationDocType, active: boolean, route?: RenterVerificationRoute) => React.ReactNode
}) {
  const identity = documentProgress(IDENTITY_DOCS, latest, profile.verification_status === 'verified')
  // Enrollment approval alone never grants a waiver in the legacy setup.
  const student = documentProgress(STUDENT_DOCS, latest)
  return <>
    <section className="verification-overview" aria-labelledby="verification-progress-title">
      <div className="verification-overview-copy">
        <p className="eyebrow"><BadgeCheck size={13} aria-hidden="true" /> VERIFICATION PROGRESS</p>
        <h2 id="verification-progress-title">Two checks, reviewed document by document</h2>
        <p>Your identity check requires both a government ID and selfie. Student eligibility separately requires both a school ID and proof of enrollment.</p>
      </div>
      <div className="verification-track-list">
        <Track title="Required identity" progress={identity} />
        <Track title="Optional student eligibility" progress={student} />
      </div>
    </section>
    <div className="verification-grid">
      <section className="renter-card verification-card">
        <div className="verification-card-head">
          <p className="eyebrow"><IdCard size={13} aria-hidden="true" /> REQUIRED · IDENTITY</p>
          <Status tone={identity.tone}>{AGGREGATE_LABELS[identity.state]}</Status>
        </div>
        <h2>Government ID + selfie</h2>
        <p>Both latest documents must be approved before your LensShare account is verified.</p>
        <div className="doc-slots">{IDENTITY_DOCS.map((type) => renderDoc(type, true))}</div>
      </section>
      <section className="renter-card verification-card">
        <div className="verification-card-head">
          <p className="eyebrow"><GraduationCap size={13} aria-hidden="true" /> OPTIONAL · STUDENT</p>
          <Status tone={student.tone}>{AGGREGATE_LABELS[student.state]}</Status>
        </div>
        <h2>School ID + enrollment proof</h2>
        <p>Approval of both student documents can waive the security deposit once your identity is verified. It does not waive rent or replace identity verification.</p>
        <div className="doc-slots">{STUDENT_DOCS.map((type) => renderDoc(type, true))}</div>
      </section>
    </div>
  </>
}

function RouteVerification({ route, active, profile, latest, busy, onSwitch, onRefresh, renderDoc }: {
  route: RenterVerificationRoute
  active: boolean
  profile: Profile
  latest: LatestDocuments
  busy: boolean
  onSwitch: () => void
  onRefresh: () => void
  renderDoc: (type: VerificationDocType, active: boolean, route?: RenterVerificationRoute) => React.ReactNode
}) {
  const { title, docs } = ROUTE_INFO[route]
  const approvedByProfile = profile.verification_status === 'verified' && (route !== 'student' || profile.is_student)
  const progress = documentProgress(docs, latest, approvedByProfile)
  const { state } = progress
  const approvedDocs = active ? docs.filter((type) => latest.get(type)?.status === 'approved') : []
  const remainingDocs = docs.filter((type) => !approvedDocs.includes(type))
  const manageDocuments = approvedDocs.length > 0 && <details className="renter-verification-manage">
    <summary>Manage documents <ChevronDown size={16} aria-hidden="true" /></summary>
    <div className="doc-slots">{approvedDocs.map((type) => renderDoc(type, true, route))}</div>
  </details>
  const requirements = route === 'student'
    ? 'Once all three documents are approved, your identity is verified and the security deposit is waived. The rental fee still applies.'
    : 'Both documents must be approved for your account to be verified.'
  const guidance: Partial<Record<AggregateState, string>> = {
    incomplete: 'Submit the remaining documents to complete this route.',
    pending: 'An admin is reviewing your documents. We’ll verify your account once all required documents are approved.',
    needs_attention: 'Replace the documents marked below. The reviewer’s notes explain what to fix when available.',
    checking: 'Your documents are approved, but your account status hasn’t been confirmed yet.',
  }

  if (active && state === 'approved') return <section className="renter-verification-panel renter-verification-approved" aria-labelledby="renter-verification-docs-title">
    <div className="renter-verification-result" role="status">
      <BadgeCheck size={27} aria-hidden="true" />
      <div>
        <h2 id="renter-verification-docs-title" tabIndex={-1}>Identity verified</h2>
        <p>{title} route approved.</p>
        <p><strong>{route === 'student' ? 'Security deposit waived. The rental fee still applies.' : 'Standard deposit rules apply.'}</strong></p>
      </div>
    </div>
    {manageDocuments}
  </section>

  return <section className="renter-verification-panel" aria-labelledby="renter-verification-docs-title">
    <div className="renter-verification-panel-head">
      <h2 id="renter-verification-docs-title" tabIndex={-1}>What you’ll need</h2>
      <span className="renter-verification-count">{progress.total} documents</span>
    </div>
    {active ? <div className="renter-verification-progress" role="status">
      <div className="renter-verification-progress-head">
        <Status tone={progress.tone}>{AGGREGATE_LABELS[state]}</Status>
        <small>{progress.submitted}/{progress.total} submitted · {progress.approved}/{progress.total} approved</small>
      </div>
      <progress max={progress.total} value={progress.approved} aria-label={`${progress.approved} of ${progress.total} documents approved`} />
      {guidance[state] && <p>{guidance[state]}</p>}
    </div> : <div className="renter-verification-preview">
      <div>
        <strong>Preview only</strong>
        <p>Your current verification and documents won’t change unless you confirm the switch. Only your active route accepts uploads.</p>
      </div>
      <button type="button" className="owner-button dark" disabled={busy} onClick={onSwitch}>Switch to {title}</button>
    </div>}
    <div className="doc-slots">{docs.map((type) => renderDoc(type, active, route))}</div>
    <p className="renter-verification-requirements">{requirements}</p>
    {active && (state === 'pending' || state === 'checking') && <button type="button" className="owner-button renter-verification-refresh" disabled={busy} onClick={onRefresh}>Refresh status</button>}
  </section>
}

function VerificationContent({ profile: profileFromHook, refresh }: { profile: Profile; refresh: () => Promise<void> }) {
  const userId = profileFromHook.id
  const [savedProfile, setSavedProfile] = useState<Profile | null>(null)
  // A successful RPC can finish before the profile hook observes the change.
  const profile = savedProfile && (
    timeOrder(savedProfile.updated_at) > timeOrder(profileFromHook.updated_at) || (
      savedProfile.updated_at === profileFromHook.updated_at && savedProfile.renter_verification_route !== profileFromHook.renter_verification_route
    )
  ) ? savedProfile : profileFromHook
  const currentRoute = profile.renter_verification_route
  // An approved route has nothing left to switch to — show the verified result instead of the picker.
  const verified = profile.verification_status === 'verified'
  const [preview, setPreview] = useState<RenterVerificationRoute | null>(null)
  const viewedRoute = preview ?? currentRoute
  const [submissions, setSubmissions] = useState<VerificationSubmission[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [statusMessage, setStatusMessage] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<VerificationDocType, string>>>({})
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const [operation, setOperation] = useState<'switch' | VerificationDocType | null>(null)
  const writing = useRef(false)
  const request = useRef(0)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const activeDocs: readonly VerificationDocType[] = !currentRoute || currentRoute === 'legacy'
    ? [...IDENTITY_DOCS, ...STUDENT_DOCS]
    : ROUTE_INFO[currentRoute].docs
  const busy = operation !== null || Boolean(loadError) || submissions === null
  const latest = useMemo(() => latestByType(submissions ?? []), [submissions])

  const load = useCallback(async () => {
    const version = ++request.current
    try {
      const rows = await fetchMySubmissions(userId)
      if (version !== request.current) return
      setSubmissions(rows)
      setLoadError('')
    } catch {
      if (version === request.current) setLoadError('Could not refresh your documents. Try again before making changes.')
    }
  }, [userId])

  useEffect(() => {
    void load()
    return () => { request.current++ }
  }, [load, profileFromHook.updated_at])

  useEffect(() => {
    const dialog = dialogRef.current
    if (confirmation && dialog && !dialog.open) dialog.showModal()
    if (!confirmation && dialog?.open) dialog.close()
  }, [confirmation])

  function view(route: RenterVerificationRoute | null) {
    setPreview(route === currentRoute ? null : route)
    setActionError('')
    setStatusMessage('')
  }

  function canUpload(docType: VerificationDocType) {
    return !busy && !writing.current && viewedRoute === currentRoute && activeDocs.includes(docType) && latest.get(docType)?.status !== 'pending'
  }

  function handleFile(docType: VerificationDocType, file: File) {
    if (!canUpload(docType)) return
    setActionError('')
    setStatusMessage('')
    try {
      validateVerificationDocument(file)
      setFieldErrors((current) => ({ ...current, [docType]: undefined }))
    } catch (error) {
      setFieldErrors((current) => ({ ...current, [docType]: friendlyVerificationError(error) }))
      return
    }
    if (latest.get(docType)?.status === 'approved') setConfirmation({ kind: 'replace', docType, file })
    else void upload(docType, file)
  }

  async function upload(docType: VerificationDocType, file: File) {
    if (!canUpload(docType)) { setConfirmation(null); return }
    writing.current = true
    setOperation(docType)
    try {
      const saved = await replaceVerificationSubmission(userId, docType, file)
      // Use the persisted row, not the selected file, and invalidate older reads.
      request.current++
      setSubmissions((rows) => [saved, ...(rows ?? []).filter((row) => row.id !== saved.id)])
      setStatusMessage(`${DOC_LABELS[docType]} submitted.`)
      await Promise.all([load(), refresh()])
    } catch (error) {
      setFieldErrors((current) => ({ ...current, [docType]: friendlyVerificationError(error) }))
      await load()
    } finally {
      writing.current = false
      setOperation(null)
      setConfirmation(null)
    }
  }

  async function switchRoute(route: RenterVerificationRoute) {
    if (writing.current || busy || !currentRoute || currentRoute === route || preview !== route) { setConfirmation(null); return }
    writing.current = true
    setOperation('switch')
    setActionError('')
    setStatusMessage('')
    try {
      const saved = await setRenterVerificationRoute(route)
      if (saved.id !== userId || saved.renter_verification_route !== route) throw new Error('Could not confirm the new route.')
      setSavedProfile(saved)
      setPreview(null)
      setFieldErrors({})
      setStatusMessage(`${ROUTE_INFO[route].title} is now your active verification route.`)
      await Promise.all([load(), refresh()])
      // The button that opened the dialog is removed when the preview becomes active.
      dialogRef.current?.close()
      document.getElementById(`renter-verification-choice-${route}`)?.focus()
    } catch {
      setActionError('Could not confirm the route switch. Refresh your status and try again.')
      await Promise.all([load(), refresh()])
    } finally {
      writing.current = false
      setOperation(null)
      setConfirmation(null)
    }
  }

  function renderDoc(docType: VerificationDocType, active: boolean, route?: RenterVerificationRoute) {
    const title = docType === 'student_id' && !route ? 'School ID' : DOC_LABELS[docType]
    const hint = docType === 'selfie' && route === 'student'
      ? 'Upload a recent, clear photo of yourself with your full face visible. It must match your school photo ID.'
      : DOC_HINTS[docType]
    return <DocSlot key={docType} docType={docType} title={title} hint={hint} submission={latest.get(docType)} active={active} busy={busy} uploading={operation === docType} error={fieldErrors[docType]} onFile={handleFile} hasIcon={Boolean(route)} />
  }

  const switching = confirmation?.kind === 'switch'
  const losesVerification = profile.verification_status === 'verified'
  const hasWaiver = profile.is_student
  const warns = switching && (losesVerification || hasWaiver)
  const confirmTitle = confirmation?.kind === 'switch'
    ? `Switch to ${ROUTE_INFO[confirmation.route].title} verification?`
    : confirmation?.kind === 'replace' ? `Replace your approved ${DOC_LABELS[confirmation.docType]}?` : ''
  const confirmDescription = switching
    ? <>
      {warns && <p><strong>{losesVerification && hasWaiver
        ? 'Switching may remove your verified status and student deposit waiver.'
        : losesVerification ? 'Switching may temporarily remove your verified status.' : 'Switching may remove your student deposit waiver.'}</strong></p>}
      <p>We’ll recheck eligibility using the new route’s latest documents. Your previously uploaded documents will be kept.</p>
    </>
    : <p>The new file must be approved before this check is complete again. Replacing it may affect your verified status or deposit waiver.</p>

  return <div className={`renter-verification${currentRoute ? ' renter-verification-routes' : ''}`}>
    {currentRoute && !verified && <>
      <fieldset className="renter-verification-picker">
        <legend>Verification route</legend>
        <div className="renter-verification-choices">
          {ROUTES.map((route) => {
            const { title, icon: Icon, benefit } = ROUTE_INFO[route]
            return <label className="renter-verification-choice" key={route}>
              <input type="radio" id={`renter-verification-choice-${route}`} name="renter-verification-route" value={route} checked={viewedRoute === route} onChange={() => view(route)} />
              <span className="renter-verification-icon"><Icon size={20} aria-hidden="true" /></span>
              <span className="renter-verification-choice-copy">
                <strong>{title}{currentRoute === route && <span className="renter-verification-active">Active route</span>}</strong>
                <small>{benefit}</small>
              </span>
            </label>
          })}
        </div>
      </fieldset>
      {currentRoute === 'legacy' && <div className="renter-verification-legacy">
        <div><strong>Your current setup</strong><p>Government ID and selfie for identity, plus an optional student deposit waiver. It stays active unless you confirm a switch.</p></div>
        {preview && <button type="button" className="owner-button" onClick={() => view(null)}>Back to current setup</button>}
      </div>}
    </>}

    {statusMessage && <p className="auth-success verification-feedback" role="status"><Check size={15} aria-hidden="true" /> {statusMessage}</p>}
    {actionError && <p className="auth-error verification-feedback" role="alert"><CircleAlert size={15} aria-hidden="true" /> {actionError}</p>}
    {loadError && <div className="auth-error verification-feedback renter-verification-retry">
      <p role="alert"><CircleAlert size={15} aria-hidden="true" /> {loadError}</p>
      <button className="owner-button" type="button" onClick={() => { void load(); void refresh() }}>Retry</button>
    </div>}
    {!submissions && !loadError && <p role="status">Loading your verification documents…</p>}
    {submissions && (viewedRoute && viewedRoute !== 'legacy'
      ? <RouteVerification key={viewedRoute} route={viewedRoute} active={viewedRoute === currentRoute} profile={profile} latest={latest} busy={busy} onSwitch={() => setConfirmation({ kind: 'switch', route: viewedRoute })} onRefresh={() => { void load(); void refresh() }} renderDoc={renderDoc} />
      : <LegacyVerification latest={latest} profile={profile} renderDoc={renderDoc} />)}

    <ul className="verification-footnotes" aria-label="How verification works">
      <li><FileUp size={15} aria-hidden="true" /> <span><b>Accepted files:</b> JPG, PNG, WEBP, or PDF, up to 10 MB each.</span></li>
      <li><LockKeyhole size={15} aria-hidden="true" /> <span>Your documents are stored privately for review by authorized LensShare admins.</span></li>
      <li><BadgeCheck size={15} aria-hidden="true" /> <span>Approval is manual. Only the latest file for each required document counts.</span></li>
    </ul>

    <dialog ref={dialogRef} className="renter-verification-dialog" aria-labelledby="renter-verification-dialog-title" aria-describedby="renter-verification-dialog-description" onCancel={(event) => {
      if (writing.current) event.preventDefault()
      else setConfirmation(null)
    }}>
      <div className="renter-verification-icon" data-warning={warns || !switching}><CircleAlert size={20} aria-hidden="true" /></div>
      <h2 id="renter-verification-dialog-title">{confirmTitle}</h2>
      <div id="renter-verification-dialog-description">{confirmDescription}</div>
      <div className="renter-verification-dialog-actions">
        <button className="owner-button" type="button" autoFocus disabled={operation !== null} onClick={() => setConfirmation(null)}>Cancel</button>
        <button className="owner-button dark" type="button" disabled={operation !== null || busy} onClick={() => {
          if (!confirmation) return
          if (confirmation.kind === 'switch') void switchRoute(confirmation.route)
          else void upload(confirmation.docType, confirmation.file)
        }}>{operation !== null ? 'Working…' : switching ? 'Confirm switch' : 'Replace file'}</button>
      </div>
    </dialog>
  </div>
}

export default function VerificationPage() {
  const { user, profile, loading, refresh } = useProfile()
  const renter = profile?.id === user?.id && profile?.role === 'renter' ? profile : null
  const routeEnabled = renter?.renter_verification_route !== undefined
  const verified = renter?.verification_status === 'verified' && routeEnabled
  return <RenterHeadbar title={verified ? 'Verification' : routeEnabled ? 'Verify your identity' : 'Verification'} subtitle={verified
    ? 'Your identity is verified and your latest documents stay on file.'
    : routeEnabled
      ? 'Choose one route. You don’t need to complete both.'
      : 'Complete both identity documents to verify your account; student eligibility is a separate, optional review.'}>
    {loading ? <p role="status">Loading your verification…</p> : renter
      ? <VerificationContent key={renter.id} profile={renter} refresh={refresh} />
      : <div className="auth-error verification-feedback renter-verification-retry">
        <p role="alert"><CircleAlert size={15} aria-hidden="true" /> Could not load your renter profile.</p>
        <button className="owner-button" type="button" onClick={() => void refresh()}>Retry</button>
      </div>}
  </RenterHeadbar>
}
