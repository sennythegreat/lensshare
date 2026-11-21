'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'
import { BadgeCheck, BadgePercent, Menu, Search, ShieldCheck, UserRound, X } from 'lucide-react'
import { useProfile } from '@/lib/use-profile'
import { useUnreadMessages } from '@/lib/use-unread-messages'
import { useUnseenBookings } from '@/lib/use-unseen-bookings'
import { initialsOf, ownerVerificationLabel } from '@/lib/types'
import { UserMenu } from '@/components/user-menu'
import '@/app/browse/browse.css'
import '@/app/dashboard/owner-pages.css'
import './site-headbar.css'

export function SiteHeadbar({
  breadcrumb,
  subnavRight,
  searchValue,
  onSearchChange,
}: {
  breadcrumb?: string
  subnavRight?: React.ReactNode
  searchValue?: string
  onSearchChange?: (value: string) => void
}) {
  const pathname = usePathname()
  const [menuOpen, setMenuOpen] = useState(false)
  useEffect(() => { setMenuOpen(false) }, [pathname])
  useEffect(() => {
    if (!menuOpen) return
    const onEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenuOpen(false) }
    window.addEventListener('keydown', onEscape)
    return () => window.removeEventListener('keydown', onEscape)
  }, [menuOpen])
  const { user, profile, loading } = useProfile()
  const unreadMessages = useUnreadMessages()
  const unseenBookings = useUnseenBookings()
  const isRenter = profile?.role === 'renter'
  const isAdmin = profile?.role === 'admin'
  const isOwner = profile?.role === 'owner'
  // Auth is still resolving: show a neutral placeholder — never "Guest"
  // and never the owner-only earn button before we know who this is.
  const settling = loading && !user
  const guest = !settling && !user
  const displayName = profile?.full_name || user?.email?.split('@')[0] || 'Account'
  const initials = profile ? initialsOf(profile.full_name) : user ? initialsOf(displayName) : settling ? '·' : 'LS'
  const subtitle = settling
    ? 'Verifying…'
    : !user
      ? 'Browsing as guest'
      : isAdmin
        ? 'Platform admin'
        : isRenter
          ? profile.verification_status === 'verified'
            ? 'Verified renter'
            : profile.verification_status === 'pending'
              ? 'Verification pending'
              : 'Unverified renter'
          : isOwner
            ? ownerVerificationLabel(profile)
            : 'Signed in'

  const showRenterLinks = isRenter

  const menuLinks = !profile
    ? undefined
    : isAdmin
      ? [{ href: '/admin', label: 'Admin console', icon: ShieldCheck }]
      : isRenter
        ? [
            { href: '/renter/profile', label: 'My Profile', icon: UserRound },
            { href: '/renter/verification', label: 'Verification', icon: BadgeCheck },
            { href: '/renter/saver-pass', label: 'Saver Pass', icon: BadgePercent },
          ]
        : [
            { href: '/dashboard/settings', label: 'My Profile', icon: UserRound },
            { href: '/dashboard/verification', label: 'Verification', icon: BadgeCheck },
          ]

  const showSubnav = Boolean(breadcrumb || subnavRight)

  return <div className="site-headbar-stack">
    <header className={onSearchChange ? 'browse-nav' : 'browse-nav browse-nav-compact'}>
      <Link href="/" className="browse-brand"><span className="logo-mark"><img src="/lensshare-logo.png" alt="" /></span><strong>LensShare</strong></Link>
      <nav id="site-primary-navigation" className={menuOpen ? 'site-navigation-open' : ''} aria-label="Primary navigation" onClick={() => setMenuOpen(false)}>
        <Link className={pathname === '/browse' ? 'active' : ''} href="/browse">Browse equipment</Link>
        <Link className={pathname === '/packages' ? 'active' : ''} href="/packages">Creator guides</Link>
        {guest && <Link href="/signup">List your gear</Link>}
        {isOwner && <Link href="/dashboard">My workspace</Link>}
        {isAdmin && <Link href="/admin">Admin console</Link>}
        {isRenter && <Link className={pathname === '/renter/saver-pass' ? 'active' : ''} href="/renter/saver-pass">Saver Pass</Link>}
        {showRenterLinks && <Link className={pathname === '/renter/bookings' ? 'active' : ''} href="/renter/bookings">My Bookings{unseenBookings > 0 && <span className="nav-badge">{unseenBookings > 9 ? '9+' : unseenBookings}</span>}</Link>}
        {showRenterLinks && <Link className={pathname === '/renter/messages' ? 'active' : ''} href="/renter/messages">Messages{unreadMessages > 0 && <span className="nav-badge">{unreadMessages > 9 ? '9+' : unreadMessages}</span>}</Link>}
      </nav>
      {onSearchChange && <div className="browse-search"><Search size={14} /><input value={searchValue ?? ''} onChange={(e) => onSearchChange(e.target.value)} placeholder="Search equipment or brand..." /></div>}
      {isOwner && <Link className="earn-button" href="/dashboard/listings">+ List Gear / Earn</Link>}
      {guest && <div className="site-auth-actions"><Link href="/login" className="site-login">Log in</Link><Link href="/signup" className="site-signup">Get started</Link></div>}
      {settling
        ? <div className="account account-settling" aria-label="Loading account"><span>{initials}</span></div>
        : user
          ? <UserMenu initials={initials} name={displayName} subtitle={subtitle} links={menuLinks} triggerClassName="browse-avatar" />
          : null}
      <button className="site-menu-toggle" type="button" aria-label={menuOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={menuOpen} aria-controls="site-primary-navigation" onClick={() => setMenuOpen((open) => !open)}>{menuOpen ? <X size={22} /> : <Menu size={22} />}</button>
    </header>
    {showSubnav && <div className="browse-subnav"><span>Home / Bicol Hub Network / Naga City Region / <b>{breadcrumb ?? 'LensShare'}</b></span>{subnavRight && <span>{subnavRight}</span>}</div>}
  </div>
}
