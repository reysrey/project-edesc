import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { json, request } from './client.ts'

export const timeZones = {
  'Europe/Kaliningrad': 'Калининград (UTC+2)',
  'Europe/Moscow': 'Москва (UTC+3)',
  'Europe/Samara': 'Самара (UTC+4)',
  'Asia/Yekaterinburg': 'Екатеринбург (UTC+5)',
  'Asia/Omsk': 'Омск (UTC+6)',
  'Asia/Krasnoyarsk': 'Красноярск (UTC+7)',
  'Asia/Irkutsk': 'Иркутск (UTC+8)',
  'Asia/Yakutsk': 'Якутск (UTC+9)',
  'Asia/Vladivostok': 'Владивосток (UTC+10)',
  'Asia/Magadan': 'Магадан (UTC+11)',
  'Asia/Kamchatka': 'Камчатка (UTC+12)',
}
export const currencies = ['RUB', 'KZT', 'BYN', 'USD', 'EUR'] as const
const image = z
  .string()
  .regex(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/)
  .nullable()
const color = z.string().regex(/^#[0-9a-f]{6}$/i)
const branding = z.object({
  companyName: z.string(),
  shortName: z.string(),
  systemName: z.string(),
  brandColor: color,
  textColor: color.nullable().default(null),
  fontFamily: z.enum(['Manrope', 'system-ui', 'custom']),
  customFont: z
    .string()
    .max(1398140)
    .regex(/^data:font\/(?:woff2|ttf|otf);base64,[A-Za-z0-9+/]+=*$/)
    .nullable()
    .default(null),
  customFontName: z.string().max(80).nullable().default(null),
  logo: image,
})
const field = z.object({ label: z.string(), hint: z.string() })
const enterprise = branding.extend({
  welcomeText: z.string(),
  supportContact: z.string(),
  supportEmail: z.string(),
  timeZone: z.enum(Object.keys(timeZones) as (keyof typeof timeZones)[]),
  currency: z.enum(currencies),
  pattern: image,
  formHint: z.string(),
  objectMode: z.enum(['required', 'optional', 'hidden']),
  fields: z.object({
    title: field,
    improvementObject: field,
    targetDepartmentId: field,
    currentFlaws: field,
    proposedSolution: field,
  }),
  version: z.string().uuid(),
})
export type EnterpriseSettings = z.infer<typeof enterprise>
export type PublicBranding = z.infer<typeof branding>
export type FormField = keyof EnterpriseSettings['fields']

export const defaultEnterpriseSettings: EnterpriseSettings = {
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
export const formDefaults: EnterpriseSettings['fields'] = {
  title: { label: 'Название идеи', hint: 'Коротко сформулируйте предложение' },
  improvementObject: { label: 'Объект улучшения', hint: 'Процесс, оборудование или рабочее место' },
  targetDepartmentId: { label: 'Подразделение', hint: 'Выберите подразделение' },
  currentFlaws: { label: 'Какую проблему вы заметили?', hint: 'Опишите текущую ситуацию' },
  proposedSolution: { label: 'Как предлагаете её решить?', hint: 'Опишите ваше решение' },
}
export function formFields(settings?: EnterpriseSettings) {
  if (!settings) return formDefaults
  const fields = { ...formDefaults }
  for (const key of Object.keys(fields) as FormField[]) {
    fields[key] = {
      label: settings.fields[key].label.trim() || formDefaults[key].label,
      hint: settings.fields[key].hint.trim() || formDefaults[key].hint,
    }
  }
  return fields
}

const settingsKey = ['enterprise-settings'] as const
const brandingKey = ['public-branding'] as const
const endpoint = '/EnterpriseSettings/'
export function useEnterpriseSettings(enabled = true) {
  return useQuery({
    enabled,
    queryKey: settingsKey,
    queryFn: ({ signal }) => request(endpoint, enterprise, { signal }),
    refetchOnWindowFocus: 'always',
  })
}
export function usePublicBranding(enabled = true) {
  return useQuery({
    enabled,
    queryKey: brandingKey,
    queryFn: ({ signal }) => request(endpoint + 'public', branding, { signal }),
    refetchOnWindowFocus: 'always',
  })
}
export function useSaveEnterpriseSettings() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (settings: EnterpriseSettings) =>
      request(endpoint, enterprise, json('PUT', settings)),
    onSuccess: async (settings) => {
      await client.cancelQueries({ queryKey: settingsKey })
      // Не возвращаем приватные данные в кэш после выхода из системы.
      if (client.getQueryData(settingsKey)) client.setQueryData(settingsKey, settings)
      await client.invalidateQueries({ queryKey: brandingKey })
    },
  })
}
