import { useId } from 'react'
import type { UseQueryResult } from '@tanstack/react-query'
import type { Department } from '../api/contracts'
import { ErrorMessage } from './Feedback'

type Options = Pick<Department, 'id' | 'name'>[]

export function DepartmentSelect({
  query,
  value,
  onChange,
}: {
  query: Pick<UseQueryResult<Options>, 'data' | 'error' | 'isFetching' | 'refetch'>
  value: string
  onChange: (id: string) => void
}) {
  const id = useId()
  const ready = !query.error && !query.isFetching && !!query.data?.length
  return (
    <div className="field">
      <label htmlFor={id}>Подразделение</label>
      <select
        id={id}
        required
        value={ready ? value : ''}
        disabled={!ready}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">{query.isFetching ? 'Загрузка…' : 'Выберите подразделение'}</option>
        {ready &&
          query.data?.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
      </select>
      {!query.isFetching && (
        <>
          <ErrorMessage error={query.error} />
          {!query.error && !query.data?.length && (
            <p className="file-hint" role="status">
              Подразделений пока нет. Обратитесь к руководителю.
            </p>
          )}
          <button
            type="button"
            className="link-button"
            onClick={() => {
              onChange('')
              void query.refetch()
            }}
          >
            Обновить список подразделений
          </button>
        </>
      )}
    </div>
  )
}
