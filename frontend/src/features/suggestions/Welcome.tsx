import type { ReactNode } from 'react'

export function Welcome({
  greeting,
  pattern,
  welcomeText,
  children,
}: {
  greeting: string
  pattern?: string | null
  welcomeText?: string
  children: ReactNode
}) {
  return (
    <section className="welcome">
      {pattern && <img className="welcome-pattern" src={pattern} alt="" />}
      <div className="welcome-copy">
        <div className="eyebrow">ЛИЧНЫЙ КАБИНЕТ · СОТРУДНИК</div>
        <h1>{greeting}</h1>
        <p>{welcomeText?.trim() || 'Ваши наблюдения могут сделать работу предприятия лучше.'}</p>
      </div>
      <div className="welcome-actions">{children}</div>
    </section>
  )
}
