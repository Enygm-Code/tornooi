import api from '../../src/server/api'
import type { Env } from '../../src/server/types'

interface PagesContext {
  request: Request
  env: Env
  waitUntil(promise: Promise<unknown>): void
  passThroughOnException(): void
}

// Pass the execution context so background work (achievements, push) can use waitUntil.
export const onRequest = (context: PagesContext) =>
  api.fetch(context.request, context.env, {
    waitUntil: (promise: Promise<unknown>) => context.waitUntil(promise),
    passThroughOnException: () => context.passThroughOnException(),
    props: {},
  })
