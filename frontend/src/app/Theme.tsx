import { useEffect, useMemo, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { useSession } from '../features/auth/session'
import {
  defaultEnterpriseSettings,
  useEnterpriseSettings,
  usePublicBranding,
  type PublicBranding,
} from '../shared/api/enterprise'
import { onColor, readableColor } from '../shared/lib/colors'
import { DateFormatterContext, createDateFormatter } from '../shared/lib/useDateFormatter'
import { BrandingContext, useBranding } from './useBranding'

export function EnterpriseTheme({ children }: { children: ReactNode }) {
  const session = useSession()
  const settings = useEnterpriseSettings(!!session.data)
  const guest = usePublicBranding(!session.isPending && !session.data)
  const enterprise = session.data ? settings.data : undefined
  const branding = (session.data ? enterprise : guest.data) ?? defaultEnterpriseSettings
  const zone = enterprise?.timeZone ?? defaultEnterpriseSettings.timeZone
  const formatter = useMemo(() => createDateFormatter(zone), [zone])
  const { systemName, companyName, shortName } = branding
  useEffect(() => {
    document.title = `${systemName} — ${shortName || companyName || 'пространство улучшений'}`
  }, [systemName, companyName, shortName])
  return (
    <DateFormatterContext.Provider value={formatter}>
      <BrandSurface branding={branding}>{children}</BrandSurface>
    </DateFormatterContext.Provider>
  )
}

// Черновик и сохранённое оформление используют один набор цветов, но разные
// имена шрифтов. Имя загруженного файла в CSS не передаётся.
export function BrandSurface({
  branding,
  previewTheme,
  children,
}: {
  branding: PublicBranding
  previewTheme?: 'light' | 'dark'
  children: ReactNode
}) {
  const { brandColor, textColor, fontFamily, customFont } = branding
  const family = previewTheme ? 'EnterprisePreviewFont' : 'EnterpriseFont'
  const source = fontFamily === 'custom' ? customFont : null
  useEffect(() => {
    if (!source) return
    let active = true
    let face: FontFace | undefined
    async function register(encoded: string) {
      const bytes = Uint8Array.from(atob(encoded.split(',')[1]), (letter) => letter.charCodeAt(0))
      face = await new FontFace(family, bytes).load()
      if (active) document.fonts.add(face)
    }
    // При ошибке декодирования останется системный шрифт.
    void register(source).catch(() => undefined)
    return () => {
      active = false
      if (face) document.fonts.delete(face)
    }
  }, [family, source])
  const style = useMemo(
    () =>
      ({
        '--font-ui': (fontFamily === 'custom' ? family : fontFamily) + ', sans-serif',
        '--company-color': brandColor,
        '--company-foreground': onColor(brandColor),
        '--company-light': readableColor(brandColor, '#e8eee8'),
        '--company-dark': readableColor(brandColor, '#303b35'),
        '--text-light': textColor ? readableColor(textColor, '#e8eee8') : '#17231d',
        '--text-dark': textColor ? readableColor(textColor, '#303b35') : '#edf4ee',
      }) as CSSProperties,
    [brandColor, textColor, family, fontFamily],
  )

  return (
    <BrandingContext.Provider value={branding}>
      <div
        className={previewTheme ? 'enterprise-theme brand-preview' : 'enterprise-theme'}
        data-preview-theme={previewTheme}
        data-custom-color={brandColor.toLowerCase() !== defaultEnterpriseSettings.brandColor}
        style={style}
      >
        {children}
      </div>
    </BrandingContext.Provider>
  )
}

export function Brand() {
  const { logo, shortName, systemName } = useBranding()
  const name = shortName.trim() || systemName.trim() || defaultEnterpriseSettings.systemName
  return (
    <div className="brand">
      {logo ? (
        <img className="enterprise-logo" src={logo} alt="" />
      ) : (
        <div className="brandmark" aria-hidden="true">
          ✳
        </div>
      )}
      <span title={name}>
        {!shortName.trim() && name === 'IdeaHub' ? (
          <>
            idea<span className="brand-light">hub</span>
          </>
        ) : (
          name
        )}
      </span>
    </div>
  )
}
export function ThemeToggle() {
  const [dark, setDark] = useState(document.documentElement.dataset.theme === 'dark')
  return (
    <button
      type="button"
      className="theme-toggle"
      aria-label={dark ? 'Включить светлую тему' : 'Включить тёмную тему'}
      onClick={() => {
        const next = !dark
        setDark(next)
        document.documentElement.dataset.theme = next ? 'dark' : 'light'
        try {
          localStorage.setItem('ideahub-theme', next ? 'dark' : 'light')
        } catch {
          /* Theme still works when storage is disabled. */
        }
      }}
    >
      {dark ? '☀' : '☾'}
    </button>
  )
}
