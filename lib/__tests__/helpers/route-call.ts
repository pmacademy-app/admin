/** Calls a route handler the way Next does, and reads the JSON answer. */
import { NextRequest } from 'next/server'

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>

export interface RouteAnswer {
  status: number
  body: Record<string, unknown>
}

export async function callRoute(
  handler: Handler,
  options: { method?: string; body?: unknown; params?: Record<string, string>; search?: string } = {}
): Promise<RouteAnswer> {
  const { method = 'POST', body, params = {}, search = '' } = options
  const request = new NextRequest(`http://localhost/api/admin/test${search}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }),
  })
  const response = await handler(request, { params: Promise.resolve(params) })
  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}
