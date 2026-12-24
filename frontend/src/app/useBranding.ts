import { createContext, useContext } from 'react'
import { defaultEnterpriseSettings, type PublicBranding } from '../shared/api/enterprise'

export const BrandingContext = createContext<PublicBranding>(defaultEnterpriseSettings)

export function useBranding() {
  return useContext(BrandingContext)
}
