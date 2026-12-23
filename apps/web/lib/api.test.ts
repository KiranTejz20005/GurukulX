import { describe, expect, it } from 'vitest'
import type { AxiosResponse } from 'axios'
import { api, apiClient } from './api'

/** Serves `rows` the way the API does: 100 per page, the total in a header or in the body. */
function serve(rows: { id: string }[], shape: 'array' | 'page', total: number | null = rows.length) {
  const urls: string[] = []
  apiClient.defaults.adapter = async (config) => {
    urls.push(config.url ?? '')
    const q = new URLSearchParams((config.url ?? '').split('?')[1])
    const size = Number(q.get('pageSize') ?? 100)
    const page = Number(q.get('page') ?? 1)
    const items = rows.slice((page - 1) * size, page * size)
    const headers = shape === 'array' && total !== null ? { 'x-total-count': String(total) } : {}
    return { data: shape === 'array' ? items : { items, total }, status: 200, statusText: 'OK', headers, config } as AxiosResponse
  }
  return urls
}
const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `r${i}` }))

describe('lists that load every page', () => {
  it.each(['array', 'page'] as const)('reads all %s pages', async (shape) => {
    const urls = serve(rows(250), shape)
    const r = await api.courses.getAll()
    expect(r.items).toHaveLength(250)
    expect(new Set(r.items.map((c) => c.id)).size).toBe(250)
    expect(urls).toEqual(['/courses', '/courses?page=2&pageSize=100', '/courses?page=3&pageSize=100'])
  })
  it('makes one request when everything fits or the total is unknown', async () => {
    let urls = serve(rows(100), 'array')
    expect((await api.tags.getTags('g')).items).toHaveLength(100)
    expect(urls).toEqual(['/tags?groupId=g'])
    urls = serve(rows(0), 'page')
    expect((await api.programs.getAll()).items).toEqual([])
    expect(urls).toHaveLength(1)
    urls = serve(rows(150), 'array', null)
    expect((await api.forums.getAll()).items).toHaveLength(100)
    expect(urls).toHaveLength(1)
  })
  it('stops when the total promises more rows than exist', async () => {
    const urls = serve(rows(120), 'array', 900)
    expect((await api.courses.getAll()).items).toHaveLength(120)
    expect(urls).toHaveLength(3)
  })
})
