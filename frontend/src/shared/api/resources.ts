import { z } from 'zod'
import { empty, json, login, request } from './client'
import {
  analyticsSchema,
  departmentSchema,
  employeeDirectorySchema,
  registrationDepartmentSchema,
  serviceSettingsSchema,
  notificationSchema,
  profileSchema,
  submissionResponseSchema,
  suggestionDetailsSchema,
  suggestionSchema,
  suggestionSearchSchema,
  templateSchema,
  updateSuggestionResponseSchema,
} from './contracts'
import type {
  DepartmentInput,
  RegistrationInput,
  ServiceSettings,
  SuggestionInput,
  SuggestionSearch,
  TemplateInput,
  UpdateSuggestionInput,
} from './contracts'

export const api = {
  analytics: (params: URLSearchParams, signal?: AbortSignal) =>
    request(`/Analytics${params.size ? `?${params}` : ''}`, analyticsSchema, { signal }),
  profile: (signal?: AbortSignal) => request('/Users/me', profileSchema, { signal }),
  employees: (params: URLSearchParams, signal?: AbortSignal) =>
    request(`/Users/directory?${params}`, employeeDirectorySchema, { signal }),
  assignModerator: (id: string, departmentId: string, version: string) =>
    request(
      `/Users/${encodeURIComponent(id)}/moderator`,
      empty,
      json('PUT', { departmentId, version }),
    ),
  removeModerator: (id: string, version: string) =>
    request(
      `/Users/${encodeURIComponent(id)}/moderator?${new URLSearchParams({ version })}`,
      empty,
      json('DELETE'),
    ),
  updateEmployee: (id: string, body: { position: string; departmentId: string; version: string }) =>
    request(`/Users/${encodeURIComponent(id)}/profile`, empty, json('PUT', body)),
  setEmployeeAccess: (id: string, isBlocked: boolean, version: string) =>
    request(`/Users/${encodeURIComponent(id)}/access`, empty, json('PUT', { isBlocked, version })),
  notifications: (signal?: AbortSignal) =>
    request('/Users/notifications', z.array(notificationSchema), { signal }),
  serviceSettings: (signal?: AbortSignal) =>
    request('/ServiceSettings/', serviceSettingsSchema, { signal }),
  updateServiceSettings: (body: ServiceSettings) =>
    request('/ServiceSettings/', serviceSettingsSchema, json('PUT', body)),
  login,
  registrationDepartments: (signal?: AbortSignal) =>
    request('/Users/registration-departments', z.array(registrationDepartmentSchema), { signal }),
  register: (body: RegistrationInput) => request('/Users/register', empty, json('POST', body)),
  forgotPassword: (email: string) =>
    request('/Users/forgotPassword', empty, json('POST', { email })),
  resetPassword: (email: string, resetCode: string, newPassword: string) =>
    request('/Users/resetPassword', empty, json('POST', { email, resetCode, newPassword })),
  logout: () => request('/Users/logout', empty, json('POST', {})),
  suggestions: (signal?: AbortSignal) =>
    request('/Suggestions/', z.array(suggestionSchema), { signal }),
  searchSuggestions: (
    { scope, search, status, sort, pageNumber, pageSize }: SuggestionSearch,
    signal?: AbortSignal,
  ) => {
    const params = new URLSearchParams({
      scope,
      sort,
      pageNumber: String(pageNumber),
      pageSize: String(pageSize),
    })
    if (search) params.set('search', search)
    if (status) params.set('status', status)
    return request(`/Suggestions/search?${params}`, suggestionSearchSchema, { signal })
  },
  suggestion: (id: string, signal?: AbortSignal) =>
    request(`/Suggestions/${id}`, suggestionDetailsSchema, { signal }),
  createSuggestion: (body: SuggestionInput, key: string) =>
    request('/Suggestions/', z.string().uuid(), {
      ...json('POST', body),
      headers: { 'Idempotency-Key': key },
    }),
  updateSuggestion: (id: string, body: UpdateSuggestionInput) =>
    request(`/Suggestions/${id}`, updateSuggestionResponseSchema, json('PUT', body)),
  submitSuggestion: (id: string, submissionCount: number) =>
    request(`/Suggestions/${id}/submit`, submissionResponseSchema, {
      method: 'POST',
      headers: { 'X-Submission-Count': String(submissionCount) },
    }),
  approveSuggestion: (id: string) => request(`/Suggestions/${id}/approve`, empty, json('POST')),
  returnSuggestion: (id: string, reason: string) =>
    request(`/Suggestions/${id}/return`, empty, json('POST', { reason })),
  commissionDecision: (
    id: string,
    decision: 'approve' | 'return' | 'reject',
    version: string,
    note: string,
  ) => request(`/Suggestions/${id}/commission/${decision}`, empty, json('POST', { version, note })),
  supportSuggestion: (id: string, supported: boolean) =>
    request(`/Suggestions/${id}/support`, empty, json(supported ? 'PUT' : 'DELETE')),
  departments: (signal?: AbortSignal) =>
    request('/Departments/', z.array(departmentSchema), { signal }),
  createDepartment: (body: DepartmentInput) =>
    request('/Departments/', z.string().uuid(), json('POST', body)),
  updateDepartment: (id: string, body: DepartmentInput) =>
    request(`/Departments/${id}`, z.string().uuid(), json('PUT', { id, ...body })),
  deleteDepartment: (id: string) => request(`/Departments/${id}`, empty, json('DELETE')),
  templates: (signal?: AbortSignal) => request('/Templates/', z.array(templateSchema), { signal }),
  createTemplate: (body: TemplateInput) =>
    request('/Templates/', z.string().uuid(), json('POST', body)),
  updateTemplate: (id: string, body: TemplateInput) =>
    request(`/Templates/${id}`, z.string().uuid(), json('PUT', { id, ...body })),
  archiveTemplate: (id: string) => request(`/Templates/${id}/archive`, empty, json('PATCH')),
}
