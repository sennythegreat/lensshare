'use client'

import { useParams } from 'next/navigation'
import { OwnerShell } from '@/components/owner-shell'
import { RentalHub } from '@/components/rental-hub'

export default function OwnerRentalHubPage() {
  const params = useParams<{ bookingId: string }>()
  return <OwnerShell title="Rental Hub" subtitle="Track Naga Hub custody, your agreement, inspections, rental payments, and deposit.">
    <RentalHub bookingId={params.bookingId} party="owner" />
  </OwnerShell>
}
