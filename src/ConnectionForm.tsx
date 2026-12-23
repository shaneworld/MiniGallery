import { useEffect, useState } from 'react'
import { Server, LoaderCircle } from 'lucide-react'
import { api } from './api.ts'
import type { Connection } from './model.ts'

export function ConnectionForm({
  refresh,
  setBusy,
}: {
  refresh: () => Promise<void>
  setBusy: (busy: boolean) => void
}) {
  const [enabled, setEnabled] = useState(false)
  const [host, setHost] = useState('')
  const [port, setPort] = useState('22')
  const [base, setBase] = useState('')
  const [state, setState] = useState<
    'loading' | 'ready' | 'disabled' | 'error'
  >('loading')
  const [pending, setPending] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  function fill(c: Connection) {
    setHost(c.host)
    setPort(String(c.port))
    setBase(c.base)
  }
  useEffect(() => {
    api<{ enabled: boolean; configurable: boolean; settings?: Connection }>(
      'connection',
    )
      .then((data) => {
        setEnabled(data.enabled)
        if (data.settings) fill(data.settings)
        setState(data.configurable ? 'ready' : 'disabled')
      })
      .catch(() => setState('error'))
  }, [])
  async function disable() {
    if (!confirm('停用公网同步？已公开的图片和本机连接配置都会保留。')) return
    setBusy(true)
    setPending('正在停用…')
    setError('')
    setMessage('')
    try {
      await api('connection/disable', 'POST')
      setEnabled(false)
      await refresh()
      setMessage('已停用。保存配置可重新启用。')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setPending('')
      setBusy(false)
    }
  }
  async function run(save: boolean) {
    setPending(save ? '正在验证并保存…' : '正在测试 SSH…')
    setBusy(true)
    setMessage('')
    setError('')
    try {
      const result = await api<{ settings: Connection; count: number }>(
        'connection',
        'POST',
        { settings: { host, port: Number(port), base: base.trim() }, save },
      )
      if (save) {
        setEnabled(true)
        fill(result.settings)
        await refresh()
      }
      setMessage(
        (save ? '配置已保存并生效' : 'SSH 连接成功') +
          ' · 远端 ' +
          result.count +
          ' 张图片',
      )
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setPending('')
      setBusy(false)
    }
  }
  return (
    <form
      className="connection"
      onSubmit={(e) => {
        e.preventDefault()
        void run(true)
      }}
      onChange={() => {
        setMessage('')
        setError('')
      }}
    >
      <h3>
        <Server />
        服务器连接
        {enabled && (
          <button
            className="disconnect"
            type="button"
            onClick={disable}
            disabled={!!pending}
          >
            停用同步
          </button>
        )}
      </h3>
      {state === 'ready' ? (
        <>
          <div className="connection-host">
            <label>
              SSH 主机
              <input
                required
                autoComplete="off"
                placeholder="IP 或域名"
                disabled={!!pending}
                value={host}
                onChange={(e) => setHost(e.target.value)}
              />
            </label>
            <label>
              端口
              <input
                type="number"
                min="1"
                max="65535"
                required
                value={port}
                disabled={!!pending}
                onChange={(e) => setPort(e.target.value)}
              />
            </label>
          </div>
          <label>
            公网图片地址前缀
            <input
              type="url"
              autoComplete="off"
              placeholder={'https://' + (host || 'example.org') + '/gallery/'}
              value={base}
              onChange={(e) => setBase(e.target.value)}
              disabled={!!pending}
            />
          </label>
          <p>
            使用 minigallery 专用账号。测试只验证 SSH
            连接。地址前缀用于新复制的链接，留空时使用主机的 /gallery/ 路径。
          </p>
          {pending && (
            <span role="status">
              <LoaderCircle className="spin" />
              {pending}
            </span>
          )}
          {error && <span role="alert">{error}</span>}
          {message && <span role="status">{message}</span>}
          <div className="row">
            <button
              type="button"
              className="outline"
              onClick={() => run(false)}
              disabled={!!pending || !host.trim()}
            >
              测试连接
            </button>
            <button className="primary" disabled={!!pending || !host.trim()}>
              保存配置
            </button>
          </div>
        </>
      ) : (
        <p>
          {state === 'disabled'
            ? '自定义数据目录的测试实例已停用公网配置。'
            : state === 'error'
              ? '无法读取配置，请重新打开设置。'
              : '正在读取配置…'}
        </p>
      )}
    </form>
  )
}
