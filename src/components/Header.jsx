import { usePublicConfig } from '../context/PublicConfig'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { NavLink, Link, useLocation } from 'react-router-dom'
import { Accessibility, ArrowRight, BookOpen, Building2, CalendarDays, ChevronDown, ClipboardCheck, CloudSun, Compass, ExternalLink, FileCheck2, HeartHandshake, Info, Landmark, Mail, Map as MapIcon, Menu, Newspaper, PhoneCall, Radio, Siren, Users, WalletCards, ChartNoAxesCombined, X } from 'lucide-react'
import HeaderInfoWidget from './HeaderInfoWidget'
import { buildPublicHeaderMenus, groupPublicHeaderMenuItems } from './headerNavigation'
import { communityBannerLink } from '../services/homepagePresentation'
import { navigationDestinationId } from '../services/websiteAnalytics.js'
import { PUBLIC_SERVICE_DIRECTORY_HREF } from '../data/publicServiceRegistry.js'

const menuIcons = { Accessibility, BookOpen, Building2, CalendarDays, ClipboardCheck, CloudSun, Compass, FileCheck2, HeartHandshake, Info, Landmark, Mail, Map: MapIcon, Newspaper, PhoneCall, Radio, Siren, Users, WalletCards, ChartNoAxesCombined }
const DEFAULT_HEADER_HIDE_THRESHOLD = 90
const LANDING_HEADER_HIDE_THRESHOLD = 220
const DESKTOP_NAV_QUERY = '(min-width: 1121px)'
const anchoredMenus = new Set(['services', 'discover', 'municipality', 'national-id'])

const clockText = settings => new Intl.DateTimeFormat(settings['general.locale'] || 'en-PH', {
  timeZone: settings['general.timezone'] || 'Asia/Manila', weekday: 'long', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true,
}).format(new Date())

function MenuSection({ menuLabel, section, collapsible, children }) {
  const label = section.label || `${menuLabel} links`
  return collapsible
    ? <details className="nav-dropdown-section nav-dropdown-collapsible"><summary>{label}</summary><div className="nav-dropdown-section-items">{children}</div></details>
    : <section className="nav-dropdown-section" aria-label={label}>{section.label && <h3>{section.label}</h3>}<div className="nav-dropdown-section-items">{children}</div></section>
}

export default function Header({ featuresEnabled = true }) {
  const settings = usePublicConfig()
  const bannerTitle = settings['general.communityBannerTitle']?.trim() || 'Join the Getafe CivicTech Community'
  const bannerMessage = settings['general.communityBannerMessage']?.trim() || 'Help improve local services through technology.'
  const bannerLink = communityBannerLink(settings['general.communityBannerUrl'], window.location.origin)
  const [openMenu, setOpenMenu] = useState(null)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [time, setTime] = useState(() => featuresEnabled ? clockText(settings) : '')
  const [desktop, setDesktop] = useState(() => window.matchMedia('(min-width: 981px)').matches)
  const navRef = useRef(null)
  const mobileMenuToggleRef = useRef(null)
  const headerRef = useRef(null)
  useEffect(() => {
    const media = window.matchMedia('(min-width: 981px)')
    const update = () => setDesktop(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  const [isHidden, setIsHidden] = useState(false)
  const menuInteractionRef = useRef(null)
  const location = useLocation()
  const isLandingPage = location.pathname === '/'
  const hideThreshold = isLandingPage ? LANDING_HEADER_HIDE_THRESHOLD : DEFAULT_HEADER_HIDE_THRESHOLD

  useLayoutEffect(() => {
    if (!anchoredMenus.has(openMenu)) return undefined
    const panel = navRef.current?.querySelector('.nav-dropdown--anchored > .nav-dropdown-menu.open')
    if (!panel) return undefined
    const anchor = panel.parentElement
    const positionPanel = () => {
      if (!window.matchMedia(DESKTOP_NAV_QUERY).matches) return
      const { left, width, bottom } = anchor.getBoundingClientRect()
      const triggerCenter = left + width / 2
      const inset = panel.offsetWidth / 2 + 16
      const viewportWidth = document.documentElement.clientWidth
      const preferredCenter = openMenu === 'national-id' ? triggerCenter : viewportWidth / 2
      const center = Math.max(inset, Math.min(preferredCenter, viewportWidth - inset))
      panel.style.setProperty('--dropdown-offset', `${center - triggerCenter}px`)
      panel.style.setProperty('--dropdown-space-below', `${window.innerHeight - bottom}px`)
    }
    positionPanel()
    window.addEventListener('resize', positionPanel)
    return () => window.removeEventListener('resize', positionPanel)
  }, [openMenu])

  useEffect(() => {
    setMobileNavOpen(false)
    menuInteractionRef.current = null
    setOpenMenu(null)
  }, [location.pathname])

  useEffect(() => {
    const closeMenusOnEscape = (event) => {
      if (event.key !== 'Escape') return
      const mobileMenuWasOpen = mobileMenuToggleRef.current?.getAttribute('aria-expanded') === 'true'
      const openDropdown = navRef.current?.querySelector('.nav-dropdown-menu.open')?.parentElement
      if (!mobileMenuWasOpen && !openDropdown) return
      event.preventDefault()
      const servicesTrigger = openDropdown?.querySelector('[aria-controls="nav-menu-services"]')
      menuInteractionRef.current = null
      setOpenMenu(null)
      if (!servicesTrigger) setMobileNavOpen(false)
      const focusTarget = servicesTrigger || (mobileMenuWasOpen
        ? mobileMenuToggleRef.current
        : openDropdown?.querySelector('.nav-dropdown-trigger'))
      window.requestAnimationFrame(() => focusTarget?.focus())
    }

    document.addEventListener('keydown', closeMenusOnEscape)
    return () => document.removeEventListener('keydown', closeMenusOnEscape)
  }, [])

  useEffect(() => {
    const closeMenusOnOutsideClick = (event) => {
      const openDropdown = navRef.current?.querySelector('.nav-dropdown-menu.open')?.parentElement
      if (openDropdown?.contains(event.target)) return
      menuInteractionRef.current = null
      setOpenMenu(null)
    }

    document.addEventListener('pointerdown', closeMenusOnOutsideClick)
    return () => document.removeEventListener('pointerdown', closeMenusOnOutsideClick)
  }, [])

  useEffect(() => {
    const closeOnResize = () => {
      if (window.matchMedia(DESKTOP_NAV_QUERY).matches) setMobileNavOpen(false)
    }
    window.addEventListener('resize', closeOnResize)
    return () => window.removeEventListener('resize', closeOnResize)
  }, [])



  useEffect(() => {
    if (!featuresEnabled) return undefined
    const clockSettings = { 'general.locale': settings['general.locale'], 'general.timezone': settings['general.timezone'] }
    const updateTime = () => {
      if (document.visibilityState === 'visible') setTime(clockText(clockSettings))
    }

    updateTime()
    const interval = setInterval(updateTime, 1000)
    return () => clearInterval(interval)
  }, [featuresEnabled, settings['general.locale'], settings['general.timezone']])

  useEffect(() => {
    const handleScroll = () => {
      // The header stays while someone is moving through it with the keyboard.
      const keyboardInside = Boolean(headerRef.current?.querySelector(':focus-visible'))
      const shouldHide = !mobileNavOpen && !keyboardInside && window.scrollY > hideThreshold
      setIsHidden(shouldHide)
      if (shouldHide) setOpenMenu(null)
    }

    handleScroll()
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [hideThreshold, mobileNavOpen])

  // Core service discovery is static and ready on the first render; managed
  // navigation records can never remove or delay these public destinations.
  const sourceMenus = buildPublicHeaderMenus()
  const menuItems = sourceMenus.map(menu => {
    const items = (menu.items || []).map(item => ({ ...item, Icon: menuIcons[item.icon] || Info }))
    return { ...menu, sections: groupPublicHeaderMenuItems(menu.key, items) }
  })
  const nationalIdItems = menuItems.find(menu => menu.key === 'services')?.sections.find(section => section.key === 'national-id')?.items || []
  if (nationalIdItems.length) menuItems.push({ key: 'national-id', label: 'National ID', sections: [{ key: 'all', label: '', items: nationalIdItems }] })

  return (
    <>
      <header ref={headerRef} className={isHidden ? 'topbar topbar-hidden' : 'topbar'} onFocus={event => { if (event.target.matches(':focus-visible')) setIsHidden(false) }}>
      <div className="container topbar-inner">
        <Link
          to="/"
          className="brand-wrap"
          aria-label="Municipality of Getafe — go to homepage"
          onClick={() => setOpenMenu(null)}
        >
          <img src={settings['general.logo'] || '/assets/getafe-seal.png'} alt="Municipality of Getafe Logo" className="brand-logo" />
          <div>
            <div className="brand-name" style={{ whiteSpace: 'nowrap' }}>{settings['general.company'] || 'Municipality of Getafe'}</div>
            <div className="brand-subtitle">{settings['general.locationLabel']}</div>
          </div>
        </Link>

        <button
          ref={mobileMenuToggleRef}
          type="button"
          className="mobile-menu-toggle"
          aria-label={mobileNavOpen ? 'Close main navigation' : 'Open main navigation'}
          aria-expanded={mobileNavOpen}
          aria-controls="site-navigation"
          onClick={() => { setMobileNavOpen(value => !value); setOpenMenu(null) }}
         data-icon-button="ghost">
          {mobileNavOpen ? <X size={21} aria-hidden="true" /> : <Menu size={21} aria-hidden="true" />}
        </button>

        <nav ref={navRef} id="site-navigation" className={`main-nav${mobileNavOpen ? ' is-open' : ''}`} aria-label="Main navigation">
          <NavLink to="/" className={({isActive}) => isActive ? "active" : ""}>Home</NavLink>
          {menuItems.map((menu) => (
            <div
              className={`nav-dropdown${anchoredMenus.has(menu.key) ? ' nav-dropdown--anchored' : ''}`}
              key={menu.key}
              onMouseEnter={() => {
                if (!window.matchMedia(DESKTOP_NAV_QUERY).matches) return
                const interaction = menuInteractionRef.current
                if (interaction?.key === menu.key && interaction.mode === 'click') return
                menuInteractionRef.current = { key: menu.key, mode: 'hover' }
                setOpenMenu(menu.key)
              }}
              onMouseLeave={() => {
                if (menuInteractionRef.current?.key !== menu.key || menuInteractionRef.current.mode === 'click') return
                menuInteractionRef.current = null
                setOpenMenu(current => current === menu.key ? null : current)
              }}
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) {
                  menuInteractionRef.current = null
                  setOpenMenu(null)
                }
              }}
            >
              <button
                type="button"
                className={openMenu === menu.key ? 'nav-dropdown-trigger active' : 'nav-dropdown-trigger'}
                aria-expanded={openMenu === menu.key}
                aria-haspopup="true"
                aria-controls={`nav-menu-${menu.key}`}
                onClick={(event) => {
                  const shouldClose = openMenu === menu.key && (
                    event.detail === 0 || menuInteractionRef.current?.mode === 'click'
                  )
                  menuInteractionRef.current = shouldClose ? null : { key: menu.key, mode: 'click' }
                  setOpenMenu(shouldClose ? null : menu.key)
                }}
              >
                {menu.label} <ChevronDown size={15} aria-hidden="true" />
              </button>
              <div id={`nav-menu-${menu.key}`} className={`nav-dropdown-menu nav-dropdown-menu--${menu.key}${openMenu === menu.key ? ' open' : ''}`}>
                <div className="nav-dropdown-main-sections">
                  {menu.sections.filter(section => section.key !== 'national-id').map(section => (
                    <MenuSection menuLabel={menu.label} section={section} collapsible={menu.key === 'services' && !desktop} key={section.key}>
                        {section.items.map(({ name, url, description, Icon }) => {
                          const content = <><span className="nav-dropdown-icon"><Icon size={18} aria-hidden="true" /></span><span className="nav-dropdown-copy"><strong>{name}</strong>{description && <small>{description}</small>}</span></>
                          return url.startsWith('https://')
                            ? <a href={url} target="_blank" rel="noopener noreferrer" data-analytics-placement={`header.${menu.key}`} data-analytics-destination={navigationDestinationId(url)} onClick={() => setOpenMenu(null)} key={url}>{content}</a>
                            : <NavLink to={url} className={({ isActive }) => isActive ? 'active' : undefined} data-analytics-placement={`header.${menu.key}`} data-analytics-destination={navigationDestinationId(url)} onClick={() => setOpenMenu(null)} key={url}>{content}</NavLink>
                        })}
                    </MenuSection>
                  ))}
                </div>
                {menu.key === 'services' && <Link className="nav-dropdown-view-all" to={PUBLIC_SERVICE_DIRECTORY_HREF} onClick={() => setOpenMenu(null)}>View all services <ArrowRight size={16} aria-hidden="true" /></Link>}
              </div>
            </div>
          ))}
          <NavLink to="/news" className={({isActive}) => isActive ? "active" : ""}>News</NavLink>
          <NavLink
            to="/app"
            className={({isActive}) => isActive ? 'mobile-nav-eservices active' : 'mobile-nav-eservices'}
          >
            <span>E-Getafe</span>
            <ArrowRight size={16} aria-hidden="true" />
          </NavLink>
        </nav>

        <div className="nav-actions">
          <div className="header-status">
            {featuresEnabled && <HeaderInfoWidget />}
            <div className="header-clock" role="group" aria-label="Philippine Standard Time">
              <span className="header-clock-label">Philippine Standard Time</span>
              <span className="philippine-time">{time}</span>
            </div>
          </div>
          <Link to="/app" className="login-button">Login</Link>
        </div>
      </div>
      </header>
      {/* Holds the banner's place until the settings arrive, so the page below does not jump. */}
      {isLandingPage && !settings.ready && settings['general.communityBannerEnabled'] === undefined && (
        <div className="civic-community-banner is-loading" aria-hidden="true">
          <div className="container civic-community-inner">
            <span className="civic-community-icon"><Users size={18} /></span>
            <p className="civic-community-copy"><strong>{bannerTitle}</strong> <span>{bannerMessage}</span></p>
            <span className="civic-community-link">Learn more <ArrowRight size={15} /></span>
          </div>
        </div>
      )}
      {isLandingPage && settings['general.communityBannerEnabled'] === true && (
        <aside className="civic-community-banner" aria-label={bannerTitle}>
          <div className="container civic-community-inner">
            <span className="civic-community-icon"><Users size={18} aria-hidden="true" /></span>
            <p className="civic-community-copy"><strong>{bannerTitle}</strong> <span>{bannerMessage}</span></p>
            {bannerLink.external
              ? <a className="civic-community-link" href={bannerLink.href} target="_blank" rel="noopener noreferrer"><span>Learn more<span className="sr-only">: {bannerTitle} (opens in a new tab)</span></span> <ExternalLink size={14} aria-hidden="true" /></a>
              : <Link className="civic-community-link" to={bannerLink.href}><span>Learn more<span className="sr-only">: {bannerTitle}</span></span> <ArrowRight size={15} aria-hidden="true" /></Link>}
          </div>
        </aside>
      )}
    </>
  )
}
