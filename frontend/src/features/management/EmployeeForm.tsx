import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError } from '../../shared/api/client'
import type { Employee } from '../../shared/api/contracts'
import { api } from '../../shared/api/resources'
import { DepartmentSelect } from '../../shared/ui/DepartmentSelect'
import { ErrorMessage } from '../../shared/ui/Feedback'
import { Modal } from '../../shared/ui/Modal'
import { roleLabels, roleOf } from '../auth/roles'

type Action = 'profile' | 'assign' | 'remove' | 'access'

export function EmployeeForm({
  user,
  onClose,
  onSaved,
}: {
  user: Employee
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const client = useQueryClient()
  const [action, setAction] = useState<Action | ''>('')
  const [departmentId, setDepartmentId] = useState('')
  const [position, setPosition] = useState(user.position)
  const { id, isBlocked, version } = user
  const name = user.fullName || user.email
  const moderator = roleOf(user) === 'moderator'
  const canEdit = !isBlocked && user.roles.length === 1
  const needsDepartment = action === 'profile' || action === 'assign'
  const departments = useQuery({
    queryKey: ['departments'],
    queryFn: ({ signal }) => api.departments(signal),
    enabled: needsDepartment,
    staleTime: 0,
  })
  const selected = departments.data?.find((item) => item.id === departmentId)
  const transfer = selected && selected.id !== user.departmentId
  const save = useMutation({
    mutationFn: async (operation: Action) => {
      switch (operation) {
        case 'profile':
          await api.updateEmployee(id, { position: position.trim(), departmentId, version })
          return `Профиль обновлён. ${name} — ${position.trim()}, «${selected?.name}».`
        case 'assign':
          await api.assignModerator(id, departmentId, version)
          return `Модератор подразделения «${selected?.name}» — ${name}. Сотруднику нужно войти заново.`
        case 'remove':
          await api.removeModerator(id, version)
          return `Полномочия модератора сняты. ${name} теперь имеет роль сотрудника.`
        case 'access':
          await api.setEmployeeAccess(id, !isBlocked, version)
          return `${name} — доступ ${isBlocked ? 'восстановлен' : 'заблокирован'}.`
      }
    },
    onSuccess: async (message) => {
      await client.invalidateQueries({ queryKey: ['employees'] })
      onSaved(message)
    },
    onError: (error) => {
      if (!(error instanceof ApiError)) return
      if (error.status === 400 && needsDepartment && !error.fields.position) {
        setDepartmentId('')
        void departments.refetch()
      }
      if ([403, 404, 409].includes(error.status)) {
        void client.invalidateQueries({ queryKey: ['employees'] })
      }
    },
  })
  const status = save.error instanceof ApiError ? save.error.status : undefined
  const stale = status === 403 || status === 404 || status === 409
  const canSave =
    !stale &&
    !save.isPending &&
    (!needsDepartment || (selected && !departments.error && !departments.isFetching)) &&
    (action !== 'profile' || (position.trim() && (position.trim() !== user.position || transfer)))
  const confirm = {
    assign: 'Подтвердить назначение',
    profile: 'Сохранить изменения',
    remove: 'Подтвердить снятие роли',
    access: isBlocked ? 'Подтвердить разблокировку' : 'Подтвердить блокировку',
  }

  return (
    <Modal title="Управление пользователем" busy={save.isPending} onClose={onClose}>
      <form
        className="employee-form"
        onSubmit={(event) => {
          event.preventDefault()
          if (action && canSave) save.mutate(action)
        }}
      >
        <fieldset disabled={save.isPending}>
          <div className="field">
            <b>{name}</b>
            {user.fullName && <p className="file-hint">{user.email}</p>}
            <p>
              {user.roles.length ? roleLabels[roleOf(user)] : 'Без роли'} ·{' '}
              {user.departmentName || 'Подразделение не указано'}
            </p>
            {isBlocked && <span className="status st-no">Доступ заблокирован</span>}
          </div>
          <div className="field">
            <label htmlFor="account-action">Действие</label>
            <select
              id="account-action"
              required
              value={action}
              disabled={stale}
              onChange={(event) => {
                const next = event.target.value as Action | ''
                setAction(next)
                setDepartmentId(next === 'profile' ? (user.departmentId ?? '') : '')
                setPosition(user.position)
                save.reset()
              }}
            >
              <option value="">Выберите действие</option>
              {canEdit && <option value="profile">Изменить профиль</option>}
              {canEdit && !moderator && <option value="assign">Назначить модератором</option>}
              {moderator && <option value="remove">Снять роль модератора</option>}
              <option value="access">{isBlocked ? 'Разблокировать' : 'Заблокировать'}</option>
            </select>
          </div>
          {!stale && (
            <>
              {action === 'profile' && (
                <div className="field">
                  <label htmlFor="account-position">Должность</label>
                  <input
                    id="account-position"
                    required
                    maxLength={200}
                    value={position}
                    onChange={(event) => {
                      setPosition(event.target.value)
                      save.reset()
                    }}
                  />
                </div>
              )}
              {needsDepartment && (
                <DepartmentSelect
                  query={departments}
                  value={departmentId}
                  onChange={(value) => {
                    setDepartmentId(value)
                    save.reset()
                  }}
                />
              )}
              {needsDepartment && transfer && (
                <p className="preview-form-note" role="status">
                  Подразделение сотрудника в профиле изменится на «{selected.name}».
                  {moderator &&
                    ' Модератор сможет рассматривать предложения только нового подразделения.'}
                  {action === 'profile' && ' Потребуется повторный вход.'}
                </p>
              )}
              {action === 'assign' && (
                <p>
                  Сотрудник станет модератором выбранного подразделения. Все его текущие сеансы
                  завершатся. Потребуется повторный вход.
                </p>
              )}
              {action === 'remove' && (
                <p>
                  Пользователь станет сотрудником и потеряет доступ к модерации. Подразделение
                  сохранится.{' '}
                  {isBlocked ? 'Доступ останется заблокированным.' : 'Потребуется повторный вход.'}
                </p>
              )}
              {action === 'access' && (
                <p>
                  {isBlocked
                    ? `Пользователь снова сможет войти с ролью «${roleLabels[roleOf(user)]}».`
                    : 'Пользователь потеряет доступ ко всем сеансам и не сможет войти. Его предложения, история и роль сохранятся.'}
                </p>
              )}
            </>
          )}
          <ErrorMessage
            error={
              status === 409
                ? new Error(
                    'Данные изменились. Закройте окно и проверьте актуальную роль, подразделение и доступ в списке.',
                  )
                : status === 404
                  ? new Error('Пользователь больше не найден. Закройте окно и проверьте список.')
                  : save.error
            }
          />
          <div className="form-actions">
            <button type="button" className="btn btn-light" onClick={onClose}>
              Отмена
            </button>
            {action && (
              <button
                type="submit"
                className={
                  action === 'remove' || (action === 'access' && !isBlocked)
                    ? 'btn btn-danger'
                    : 'btn btn-primary'
                }
                disabled={!canSave}
              >
                {save.isPending ? 'Сохраняем…' : confirm[action]}
              </button>
            )}
          </div>
        </fieldset>
      </form>
    </Modal>
  )
}
