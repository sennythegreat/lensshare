'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { ArrowRight, ArrowUpRight, BadgeCheck, CalendarDays, Camera, GraduationCap, MapPin, ShieldCheck } from 'lucide-react'
import { SiteHeadbar } from '@/components/site-headbar'
import { fetchListings, fetchPlatformStats } from '@/lib/data'
import { listingPhotos, pesos, type ListingWithOwner, type PlatformStats } from '@/lib/types'
import './landing.css'

function errorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) return error.message
  if (typeof error === 'object' && error && 'message' in error) {
    const message = (error as { message?: unknown }).message
    if (typeof message === 'string' && message) return message
  }
  return fallback
}

export default function Page() {
  const [listings, setListings] = useState<ListingWithOwner[]>([])
  const [listingsLoading, setListingsLoading] = useState(true)
  const [listingsError, setListingsError] = useState('')
  const [listingAttempt, setListingAttempt] = useState(0)
  const [stats, setStats] = useState<PlatformStats | null>(null)
  const [statsLoading, setStatsLoading] = useState(true)
  const [statsError, setStatsError] = useState(false)
  const [statsAttempt, setStatsAttempt] = useState(0)

  useEffect(() => {
    let current = true
    setListingsLoading(true)
    setListingsError('')
    fetchListings()
      .then((items) => { if (current) setListings(items) })
      .catch((error: unknown) => {
        if (current) setListingsError(errorMessage(error, 'Please try again in a moment.'))
      })
      .finally(() => { if (current) setListingsLoading(false) })
    return () => { current = false }
  }, [listingAttempt])

  useEffect(() => {
    let current = true
    setStatsLoading(true)
    setStatsError(false)
    fetchPlatformStats()
      .then((totals) => { if (current) setStats(totals) })
      .catch(() => { if (current) setStatsError(true) })
      .finally(() => { if (current) setStatsLoading(false) })
    return () => { current = false }
  }, [statsAttempt])

  const visibleListings = listings.slice(0, 4)
  const platformTotals = [
    { label: 'Available gear listings', value: stats?.availableListings },
    { label: 'Verified members', value: stats?.verifiedMembers },
    { label: 'Completed rentals', value: stats?.completedBookings },
  ]

  return (
    <main className="landing-page">
      <a className="landing-skip-link" href="#landing-content">Skip to content</a>
      <SiteHeadbar />

      <div id="landing-content" tabIndex={-1}>
        <section className="landing-hero" aria-labelledby="landing-title">
          <div className="landing-container landing-hero-grid">
            <div className="landing-hero-copy">
              <p className="landing-eyebrow landing-hero-eyebrow"><span aria-hidden="true" /> Local gear. Bigger possibilities.</p>
              <h1 className="landing-hero-title" id="landing-title">Your next shot<br /><em>starts here.</em></h1>
              <p className="landing-hero-lede">Rent cameras, lenses and creative essentials from local owners. Make the film, capture the moment, try something new — without buying the whole kit.</p>
              <div className="landing-hero-actions">
                <Link className="landing-button landing-button-primary" href="/browse">Browse equipment <ArrowUpRight size={20} aria-hidden="true" /></Link>
                <Link className="landing-text-link" href="/signup">Own gear? List it here <ArrowRight size={17} aria-hidden="true" /></Link>
              </div>
              <div className="landing-hero-details">
                <span><MapPin size={17} aria-hidden="true" /> Naga City hub</span>
                <span><BadgeCheck size={17} aria-hidden="true" /> Identity checks before requests</span>
              </div>
            </div>

            <figure className="landing-hero-visual">
              <div className="landing-hero-image-frame">
                <img className="landing-hero-image" src="/lensshare-camera.png" alt="Camera equipment for your next creative project" fetchPriority="high" decoding="async" />
                <span className="landing-hero-image-label"><Camera size={16} aria-hidden="true" /> A new perspective awaits</span>
              </div>
              <div className="landing-hero-lens-frame" aria-hidden="true">
                <img src="/camera-lens.png" alt="" decoding="async" />
                <span>Find your focus.</span>
              </div>
              <figcaption className="landing-hero-caption">
                <span>Less owning.<br /><strong>More creating.</strong></span>
                <span className="landing-hero-caption-note">A little kit inspiration.<br />Explore the catalog for current listings.</span>
              </figcaption>
            </figure>
          </div>
        </section>

        <section className="landing-inventory landing-section" id="inventory" aria-labelledby="landing-inventory-title">
          <div className="landing-container">
            <div className="landing-section-heading">
              <div>
                <p className="landing-eyebrow">The gear comes first</p>
                <h2 className="landing-section-title" id="landing-inventory-title">Meet your next creative tool.</h2>
                <p className="landing-section-intro">Real owner listings. Current daily rates. A kit for whatever comes next.</p>
              </div>
              <Link className="landing-text-link landing-catalog-link" href="/browse">View all equipment <ArrowUpRight size={19} aria-hidden="true" /></Link>
            </div>

            {listingsLoading ? (
              <div className="landing-inventory-loading" role="status" aria-live="polite">
                <p className="landing-state-message">Loading current equipment…</p>
                <div className="landing-inventory-grid" aria-hidden="true">
                  {[0, 1, 2, 3].map((item) => (
                    <div className="landing-inventory-skeleton" key={item}>
                      <div className="landing-skeleton-photo" />
                      <div className="landing-skeleton-copy"><span /><span /><span /></div>
                    </div>
                  ))}
                </div>
              </div>
            ) : listingsError ? (
              <div className="landing-inventory-state landing-inventory-error" role="alert">
                <Camera size={30} aria-hidden="true" />
                <h3>We couldn’t load the equipment.</h3>
                <p>{listingsError}</p>
                <button className="landing-button landing-button-primary" type="button" onClick={() => setListingAttempt((attempt) => attempt + 1)}>Try again <ArrowRight size={18} aria-hidden="true" /></button>
              </div>
            ) : visibleListings.length ? (
              <div className="landing-inventory-grid">
                {visibleListings.map((item) => {
                  const photo = listingPhotos(item)[0]
                  return (
                    <article className="landing-inventory-card" key={item.id}>
                      <Link className="landing-inventory-link" href={`/browse?listing=${encodeURIComponent(item.id)}`}>
                        <div className="landing-inventory-image-frame">
                          <img src={photo || '/lensshare-camera.png'} alt={photo ? item.name : 'Illustrative camera equipment; listing photo not provided'} loading="lazy" decoding="async" />
                          <span className="landing-inventory-category">{item.category}</span>
                          {!photo && <span className="landing-inventory-photo-note">Illustrative photo</span>}
                        </div>
                        <div className="landing-inventory-copy">
                          <p className="landing-inventory-brand">{item.brand}</p>
                          <h3 className="landing-inventory-name">{item.name}</h3>
                          <p className="landing-inventory-description">{item.description || item.specs || item.meta || 'Explore this owner-listed equipment and plan your next shoot.'}</p>
                          <div className="landing-inventory-meta">
                            <span className="landing-inventory-rate">{pesos(Number(item.daily_rate))}<small> / day</small></span>
                            <span className="landing-inventory-arrow" aria-hidden="true"><ArrowUpRight size={19} /></span>
                          </div>
                        </div>
                      </Link>
                    </article>
                  )
                })}
              </div>
            ) : (
              <div className="landing-inventory-state" role="status">
                <Camera size={30} aria-hidden="true" />
                <h3>The next kit is on its way.</h3>
                <p>No equipment is currently available. Check back as owners add or reactivate their listings.</p>
                <div className="landing-state-actions">
                  <button className="landing-button landing-button-secondary" type="button" onClick={() => setListingAttempt((attempt) => attempt + 1)}>Check again</button>
                  <Link className="landing-text-link" href="/signup">Be an owner who shares <ArrowRight size={17} aria-hidden="true" /></Link>
                </div>
              </div>
            )}

            <div className="landing-community" aria-label="Live LensShare platform activity" aria-live="polite" aria-busy={statsLoading}>
              <div className="landing-community-note">
                <span className="landing-eyebrow">A community in the making</span>
                <p>{statsLoading ? 'Loading live platform totals…' : statsError ? 'Live platform totals are unavailable right now.' : 'Live platform totals. Real activity, not estimates.'}</p>
                {statsError && <button className="landing-community-retry" type="button" onClick={() => setStatsAttempt((attempt) => attempt + 1)}>Retry totals <ArrowRight size={16} aria-hidden="true" /></button>}
              </div>
              <dl className="landing-community-stats">
                {platformTotals.map(({ label, value }) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{!statsLoading && !statsError && value !== undefined ? value.toLocaleString('en-PH') : '—'}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </section>

        <section className="landing-how landing-section" id="how" aria-labelledby="landing-how-title">
          <div className="landing-container">
            <div className="landing-section-heading">
              <div>
                <p className="landing-eyebrow">From an idea to a full camera roll</p>
                <h2 className="landing-section-title" id="landing-how-title">Your shoot, in three steps.</h2>
              </div>
              <p className="landing-how-note"><ShieldCheck size={22} aria-hidden="true" /><span>Get your government ID and selfie approved before requesting. Every rental needs owner approval.</span></p>
            </div>
            <ol className="landing-how-grid">
              <li className="landing-how-step">
                <div className="landing-how-step-top"><span className="landing-how-number">01</span><Camera size={26} aria-hidden="true" /></div>
                <h3>Choose your gear.</h3>
                <p>Explore the equipment, compare daily rates and find the right tool for your project.</p>
              </li>
              <li className="landing-how-step">
                <div className="landing-how-step-top"><span className="landing-how-number">02</span><CalendarDays size={26} aria-hidden="true" /></div>
                <h3>Request your dates.</h3>
                <p>With identity verification approved, choose your dates and send a request. The owner reviews and approves it.</p>
              </li>
              <li className="landing-how-step">
                <div className="landing-how-step-top"><span className="landing-how-number">03</span><MapPin size={26} aria-hidden="true" /></div>
                <h3>Pick up. Go create.</h3>
                <p>After approval, complete payment proof reviews, the agreement and inspection. Pick up at the Naga City Hub and return through the hub.</p>
              </li>
            </ol>
          </div>
        </section>

        <section className="landing-benefits landing-section" aria-labelledby="landing-benefits-title">
          <div className="landing-container">
            <div className="landing-benefits-heading">
              <p className="landing-eyebrow">Built for both sides of the lens</p>
              <h2 className="landing-section-title" id="landing-benefits-title">More possibility.<br />Less sitting on a shelf.</h2>
            </div>
            <div className="landing-benefits-grid">
              <article className="landing-benefit">
                <Camera size={26} aria-hidden="true" />
                <h3>Create without buying.</h3>
                <p>Get the gear for this project, not a lifetime purchase. Try a different lens or build a kit around your next idea.</p>
              </article>
              <article className="landing-benefit">
                <ShieldCheck size={26} aria-hidden="true" />
                <h3>Keep handoffs clear.</h3>
                <p>Identity checks, agreements and recorded equipment inspections make the hub pickup and return process easier to follow.</p>
              </article>
              <article className="landing-benefit">
                <CalendarDays size={26} aria-hidden="true" />
                <h3>Your gear. Your terms.</h3>
                <p>Owners set daily rates and review booking requests. Put your existing kit to work for another local creator.</p>
                <Link className="landing-text-link" href="/signup">Start as an owner <ArrowRight size={17} aria-hidden="true" /></Link>
              </article>
            </div>

            <div className="landing-essentials">
              <article className="landing-student" id="student-support" aria-labelledby="landing-student-title">
                <span className="landing-student-icon"><GraduationCap size={28} aria-hidden="true" /></span>
                <div>
                  <p className="landing-eyebrow">A little support for student creators</p>
                  <h3 id="landing-student-title">Skip the deposit. Not the rent.</h3>
                  <p>Approved student ID and proof of enrollment qualify you for a security-deposit waiver. Rental fees still apply; the waiver is separate from Saver Pass discounts.</p>
                </div>
              </article>
              <article className="landing-payment" id="payment-details" aria-labelledby="landing-payment-title">
                <h3 id="landing-payment-title">Two amounts. Clear expectations.</h3>
                <p>Rent and any required deposit use separate GCash transactions, references and proofs. Each is reviewed manually by an admin before pickup — not automated payment or escrow.</p>
                <Link className="landing-text-link" href="/agreement">Read the rental agreement <ArrowUpRight size={17} aria-hidden="true" /></Link>
              </article>
            </div>
          </div>
        </section>

        <section className="landing-final" aria-labelledby="landing-final-title">
          <div className="landing-container landing-final-grid">
            <div>
              <p className="landing-eyebrow">Your idea deserves a first take</p>
              <h2 className="landing-final-title" id="landing-final-title">Go make something<br /><em>worth sharing.</em></h2>
              <p>The right equipment could be closer than you think.</p>
            </div>
            <div className="landing-final-actions">
              <Link className="landing-button landing-button-light" href="/browse">Browse equipment <ArrowUpRight size={20} aria-hidden="true" /></Link>
              <Link className="landing-text-link" href="/signup">Have gear to share? Join as an owner <ArrowRight size={17} aria-hidden="true" /></Link>
            </div>
          </div>
        </section>

        <footer className="landing-footer">
          <div className="landing-container landing-footer-grid">
            <div className="landing-footer-brand-block">
              <Link className="landing-footer-brand" href="/" aria-label="LensShare home"><img src="/lensshare-logo.png" alt="" width={42} height={42} loading="lazy" /><span>LensShare</span></Link>
              <p>Local gear. Shared possibilities.<br />A camera rental community in Naga City.</p>
            </div>
            <nav className="landing-footer-links" aria-label="Explore LensShare">
              <h3>Explore</h3>
              <Link href="/browse">Browse equipment</Link>
              <Link href="/packages">Creator guides</Link>
              <a href="#how">How it works</a>
            </nav>
            <nav className="landing-footer-links" aria-label="LensShare accounts">
              <h3>Get started</h3>
              <Link href="/signup">Create an account</Link>
              <Link href="/login">Log in</Link>
              <Link href="/signup">Join as an owner</Link>
            </nav>
            <nav className="landing-footer-links" aria-label="Rental essentials">
              <h3>Rental essentials</h3>
              <a href="#student-support">Student deposit waiver</a>
              <a href="#payment-details">Payment expectations</a>
              <Link href="/agreement">Rental agreement</Link>
            </nav>
          </div>
          <div className="landing-container landing-footer-bottom"><small>© {new Date().getFullYear()} LensShare</small><span>Made for the next generation of local creators.</span></div>
        </footer>
      </div>
    </main>
  )
}
