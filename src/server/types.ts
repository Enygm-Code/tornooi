export interface D1Result<T = unknown> {
  results?: T[]
  success: boolean
  meta?: { changes?: number }
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement
  first<T = Record<string, unknown>>(columnName?: string): Promise<T | null>
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>
  run<T = Record<string, unknown>>(): Promise<D1Result<T>>
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement
  batch<T = Record<string, unknown>>(
    statements: D1PreparedStatement[],
  ): Promise<D1Result<T>[]>
}

export interface Env {
  tournament: D1Database
  EVENT_PASSWORD?: string
  ADMIN_PASSWORD?: string
}

export interface ApiVariables {
  eventAuthenticated: boolean
  adminAuthenticated: boolean
}

export interface SessionPayload {
  kind: 'event' | 'admin'
  exp: number
  version: string
}
