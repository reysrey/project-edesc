import { createContext, useContext } from 'react'

export function createDateFormatter(timeZone: string) {
  const formatter = new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone,
  })
  return (value: string) => {
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? 'Дата не указана' : formatter.format(date)
  }
}

export const DateFormatterContext = createContext(createDateFormatter('UTC'))
export function useDateFormatter() {
  return useContext(DateFormatterContext)
}
