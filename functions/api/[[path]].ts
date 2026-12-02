import api from '../../src/server/api'
import type { Env } from '../../src/server/types'

export const onRequest = ({ request, env }: { request: Request; env: Env }) =>
  api.fetch(request, env)
