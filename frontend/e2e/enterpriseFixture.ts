import type { EnterpriseSettings } from '../src/shared/api/enterprise.ts'

export const enterpriseFixture: EnterpriseSettings = {
  companyName: '',
  shortName: '',
  systemName: 'IdeaHub',
  welcomeText: '',
  supportContact: '',
  supportEmail: '',
  timeZone: 'Europe/Moscow',
  currency: 'RUB',
  brandColor: '#39775b',
  textColor: null,
  fontFamily: 'Manrope',
  customFont: null,
  customFontName: null,
  logo: null,
  pattern: null,
  formHint: '',
  objectMode: 'required',
  fields: {
    title: { label: '', hint: '' },
    improvementObject: { label: '', hint: '' },
    targetDepartmentId: { label: '', hint: '' },
    currentFlaws: { label: '', hint: '' },
    proposedSolution: { label: '', hint: '' },
  },
  version: '00000000-0000-0000-0000-000000000000',
}
