import { z } from 'zod'

export const statuses = [
  'Draft',
  'Submitted',
  'ReturnedByManager',
  'InCommission',
  'RevisionRequired',
  'Rejected',
  'ApprovedPlanning',
  'InImplementation',
  'Implemented',
] as const
export const suggestionSchema = z.object({
  id: z.string().uuid(),
  registrationNumber: z.string().nullable(),
  title: z.string(),
  status: z.enum(statuses),
  created: z.string(),
  allowedActions: z.array(z.string()).optional(),
  supportCount: z.number().int().nonnegative().optional(),
  supportedByMe: z.boolean().optional(),
})
const count = z.number().int().nonnegative()
const analyticsTotals = z.object({
  total: count,
  approved: count,
  implemented: count,
  overdue: count,
  supportCount: count,
})
const analyticsItem = suggestionSchema
  .pick({ id: true, registrationNumber: true, title: true, status: true })
  .extend({ submittedAt: z.iso.datetime({ offset: true }).nullable() })
export const analyticsSchema = analyticsTotals.extend({
  resubmissions: count,
  unknownSubmissionDateCount: count,
  averageDecisionHours: z.number().nonnegative().nullable(),
  decisionSampleSize: count,
  averageImplementationHours: z.number().nonnegative().nullable(),
  implementationSampleSize: count,
  economicEffectAmount: z.number().nullable(),
  economicEffectSampleSize: count,
  byStatus: z.array(z.object({ status: z.enum(statuses), count })),
  byDepartment: z.array(
    analyticsTotals.extend({ departmentId: z.string().uuid(), departmentName: z.string() }),
  ),
  recent: z.array(analyticsItem),
  implementedItems: z.array(analyticsItem),
})
export type Analytics = z.infer<typeof analyticsSchema>
const suggestionListItemSchema = suggestionSchema.extend({
  createdBy: z.string().nullable(),
  authorName: z.string().nullable(),
  targetDepartmentId: z.string().uuid(),
  departmentName: z.string().nullable(),
  improvementObject: z.string(),
  shortDescription: z.string(),
  allowedActions: z.array(z.enum(['edit', 'submit', 'moderate', 'commission', 'support'])),
})
export const suggestionSearchSchema = z.object({
  items: z.array(suggestionListItemSchema),
  totalCount: z.number().int().nonnegative(),
  pageNumber: z.number().int().positive(),
  pageSize: z.number().int().min(1).max(100),
})
const suggestionVersionSchema = z.string().length(64)
export const updateSuggestionResponseSchema = z.object({ version: suggestionVersionSchema })
export const submissionResponseSchema = z.object({ registrationNumber: z.string().trim().min(1) })
export const suggestionDetailsSchema = suggestionListItemSchema
  .omit({ shortDescription: true })
  .extend({
    isMine: z.boolean(),
    isAnonymous: z.boolean(),
    currentFlaws: z.string(),
    proposedSolution: z.string(),
    templateId: z.string().uuid().nullable(),
    templateName: z.string().nullable(),
    templateIsActive: z.boolean().nullable(),
    commissionNote: z.string().nullable(),
    version: suggestionVersionSchema,
    submissionCount: z.number().int().nonnegative(),
    history: z.array(
      z.object({
        id: z.string().uuid(),
        occurredAt: z.string(),
        fromStatus: z.enum(statuses),
        toStatus: z.enum(statuses),
        note: z.string().nullable(),
      }),
    ),
  })
export const departmentSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  headUserId: z.string().nullable(),
  employeesCount: z.number().int().nonnegative(),
})
export const registrationDepartmentSchema = departmentSchema.pick({ id: true, name: true })
export const templateSchema = z.object({
  id: z.string().uuid(),
  type: z.enum(['Template', 'Bottleneck']),
  departmentId: z.string().uuid().nullable(),
  improvementObject: z.string(),
  title: z.string(),
  problemHint: z.string(),
  solutionHint: z.string(),
  isActive: z.boolean(),
})
export const profileSchema = z.object({
  id: z.string(),
  email: z.string(),
  fullName: z.string(),
  position: z.string(),
  departmentId: z.string().uuid().nullable(),
  roles: z.array(z.string()),
})
export const employeeDirectorySchema = suggestionSearchSchema.extend({
  items: z.array(
    profileSchema.extend({
      departmentName: z.string().nullable(),
      isBlocked: z.boolean(),
      version: z.string().min(1),
    }),
  ),
})
export const serviceSettingsSchema = z.object({
  supportEnabled: z.boolean(),
  anonymousEnabled: z.boolean(),
  notificationsEnabled: z.boolean(),
  boardEnabled: z.boolean(),
  version: z.string().uuid(),
})
export const notificationSchema = z.object({
  id: z.string().uuid(),
  suggestionId: z.string().uuid(),
  registrationNumber: z.string().nullable(),
  title: z.string(),
  status: z.enum(statuses),
  occurredAt: z.string(),
})
export type Suggestion = z.infer<typeof suggestionSchema>
export type SuggestionDetails = z.infer<typeof suggestionDetailsSchema>
export type Department = z.infer<typeof departmentSchema>
export type Template = z.infer<typeof templateSchema>
export type Profile = z.infer<typeof profileSchema>
export type Employee = z.infer<typeof employeeDirectorySchema>['items'][number]
export type RegistrationInput = Pick<Profile, 'email' | 'fullName' | 'position'> & {
  departmentId: string
  password: string
}
export type ServiceSettings = z.infer<typeof serviceSettingsSchema>
export type SuggestionInput = {
  title: string
  currentFlaws: string
  proposedSolution: string
  improvementObject: string
  targetDepartmentId: string
  templateId?: string | null
  isAnonymous?: boolean
}
export type UpdateSuggestionInput = SuggestionInput & { version: string }
export type SuggestionSearch = {
  scope: 'mine'
  search?: string
  status?: Suggestion['status']
  sort: 'createdDesc' | 'createdAsc' | 'title' | 'status'
  pageNumber: number
  pageSize: number
}
export type DepartmentInput = Omit<Department, 'id'>
export type TemplateInput = Omit<Template, 'id'>
