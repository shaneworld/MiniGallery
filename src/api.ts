export async function api<T>(
  path: string,
  method = 'GET',
  body?: unknown,
): Promise<T> {
  const upload = body instanceof FormData
  const r = await fetch('/api/' + path, {
    method,
    headers: {
      'X-MiniGallery': '1',
      ...(!upload && body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: upload ? body : JSON.stringify(body),
  })
  const data = await r.json()
  if (!r.ok) throw new Error(data.error || '操作失败')
  return data
}
