import type { RentalHubEvent } from '@/lib/types'

const TRANSFER_LABELS: Readonly<Record<string, string>> = {
  owner_to_hub: 'Owner drop-off',
  hub_to_renter: 'Renter pickup',
  renter_to_hub: 'Renter return',
  hub_to_owner: 'Owner collection',
}

const INSPECTION_LABELS: Readonly<Record<string, string>> = {
  pre_release: 'Pickup inspection',
  post_return: 'Return inspection',
}

const STATUS_LABELS: Readonly<Record<string, string>> = {
  approved: 'Booking approved',
  declined: 'Booking declined',
  active: 'Rental started',
  returned: 'Booking marked returned',
  completed: 'Booking completed',
}

type EventPair = { before: number[]; after: number[]; hide: 'before' | 'after' }

function metadataText(event: RentalHubEvent, key: string): string | null {
  const value = event.metadata[key]
  return typeof value === 'string' && value ? value : null
}

function inspectionKind(event: RentalHubEvent) {
  return event.event_type === 'inspection_finalized' ? metadataText(event, 'kind') : event.to_state
}

function eventTitle(event: RentalHubEvent): string | null {
  const party = event.event_type === 'agreement_accepted' ? event.to_state : metadataText(event, 'party')
  const by = party === 'operator' ? 'hub staff' : party === 'owner' || party === 'renter' ? `the ${party}` : null
  switch (event.event_type) {
    case 'transfer_completed': {
      const label = TRANSFER_LABELS[metadataText(event, 'kind') ?? '']
      return label ? `${label} recorded` : event.summary
    }
    case 'transfer_confirmed': {
      const label = TRANSFER_LABELS[event.to_state ?? '']
      return label && by ? `${label} confirmed by ${by}` : event.summary
    }
    case 'inspection_saved':
    case 'inspection_finalized':
    case 'inspection_confirmed': {
      const label = INSPECTION_LABELS[inspectionKind(event) ?? '']
      if (!label) return event.summary
      if (event.event_type === 'inspection_confirmed') return by ? `${label} acknowledged by ${by}` : event.summary
      return `${label} ${event.event_type === 'inspection_finalized' ? 'finalized' : 'draft saved'}`
    }
    case 'agreement_accepted': return by ? `Agreement signed by ${by}` : event.summary
    case 'booking_status_changed': return STATUS_LABELS[event.to_state ?? ''] ?? event.summary
    default: return event.summary
  }
}

export function summarizeRentalHubEvents(events: readonly RentalHubEvent[]): RentalHubEvent[] {
  // The Hub RPC orders events by (created_at, id); keep that order for tied timestamps.
  const seen = new Set<string>()
  const ordered = events.filter((event) => {
    const key = JSON.stringify([event.booking_id, event.id])
    if (seen.has(key)) return false
    seen.add(key)
    return true
  }).sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
  const hidden = new Set<number>()
  const latestDraft = new Map<string, number>()
  const pairs = new Map<string, EventPair>()

  function pair(index: number, event: RentalHubEvent, match: string[], side: 'before' | 'after', hide: 'before' | 'after') {
    if (!event.actor_id || !event.created_at) return
    const key = JSON.stringify([event.booking_id, event.actor_id, event.created_at, ...match])
    const group = pairs.get(key) ?? { before: [], after: [], hide }
    group[side].push(index)
    pairs.set(key, group)
  }

  ordered.forEach((event, index) => {
    const { event_type: type, from_state: from, to_state: to } = event
    if (type === 'inspection_saved' || type === 'inspection_finalized') {
      const id = metadataText(event, 'inspection_id')
      const kind = inspectionKind(event)
      if (id && kind && INSPECTION_LABELS[kind]) {
        const key = JSON.stringify([event.booking_id, id, kind])
        const draft = latestDraft.get(key)
        if (draft !== undefined) hidden.add(draft)
        if (type === 'inspection_saved') latestDraft.set(key, index)
        else latestDraft.delete(key)
      }
    }

    if (type === 'transfer_confirmed' || type === 'transfer_completed') {
      const id = metadataText(event, 'transfer_id')
      const kind = type === 'transfer_completed' ? metadataText(event, 'kind') : to
      if (id && kind && TRANSFER_LABELS[kind]) pair(index, event, ['transfer', id, kind], type === 'transfer_confirmed' ? 'before' : 'after', 'before')
      if (type === 'transfer_completed' && id) {
        if (kind === 'hub_to_renter') pair(index, event, ['status', 'approved', 'active'], 'before', 'after')
        if (kind === 'renter_to_hub') pair(index, event, ['status', 'active', 'returned'], 'before', 'after')
      }
    }

    if (type === 'request_approved' && from === 'pending' && to === 'approved'
      || type === 'request_declined' && from === 'pending' && to === 'declined') {
      pair(index, event, ['status', from, to], 'after', 'before')
    }
    if (type === 'booking_status_changed') {
      if (from === 'pending' && (to === 'approved' || to === 'declined')) pair(index, event, ['status', from, to], 'before', 'before')
      if (from === 'approved' && to === 'active' || from === 'active' && to === 'returned') pair(index, event, ['status', from, to], 'after', 'after')
    }
  })

  for (const { before, after, hide } of pairs.values()) {
    if (before.length === 1 && after.length === 1 && before[0] < after[0]) hidden.add(hide === 'before' ? before[0] : after[0])
  }

  return ordered.filter((_, index) => !hidden.has(index)).reverse().map((event) => ({ ...event, summary: eventTitle(event) }))
}
