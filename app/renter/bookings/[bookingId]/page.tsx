'use client'

import { useParams } from 'next/navigation'
import { RenterHeadbar } from '@/components/renter-headbar'
import { RentalHub } from '@/components/rental-hub'
import '../../renter.css'

export default function RenterRentalHubPage() {
  const params = useParams<{ bookingId: string }>()
  return <RenterHeadbar title="Rental Hub" subtitle="Track Naga Hub custody, your agreement, inspections, rental payments, and deposit.">
    <RentalHub bookingId={params.bookingId} party="renter" />
  </RenterHeadbar>
}
