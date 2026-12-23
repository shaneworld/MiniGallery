import { useEffect, useState } from 'react'
import {
  CloudUpload,
  Link2,
  LoaderCircle,
  RefreshCw,
  FileCode2,
  ExternalLink,
} from 'lucide-react'
import { api } from './api.ts'
import { markdown, type SyncItem, type SyncPlan } from './model.ts'

const labels = {
  new: '待上传',
  update: '待更新 · 保留链接',
  same: '已同步',
  conflict: '副本异常或内容冲突',
  remote: '仅公网保留',
}
interface Props {
  ids: string[]
  copy: (value: string) => void
  setBusy: (busy: boolean) => void
}
export function SyncPanel({ ids, copy, setBusy }: Props) {
  const [plan, setPlan] = useState<SyncPlan>()
  const [progress, setProgress] = useState('正在比对图片…')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [withdraw, setWithdraw] = useState<SyncItem>()
  async function refresh() {
    setError('')
    setMessage('')
    setProgress('正在比对图片…')
    setWithdraw(undefined)
    setSelected([])
    setPlan(undefined)
    try {
      setPlan(await api<SyncPlan>('sync/plan', 'POST'))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setProgress('')
    }
  }
  useEffect(() => {
    void refresh()
  }, [])
  const scope = new Set(ids)
  const items =
    plan?.items.filter(
      (i) => i.state === 'remote' || (i.id && scope.has(i.id)),
    ) ?? []
  const pending = items.filter((i) => i.state === 'new' || i.state === 'update')
  const chosen = pending.filter((i) => selected.includes(i.key))
  async function execute(batch: SyncItem[], op: 'put' | 'withdraw') {
    setBusy(true)
    setMessage('')
    setError('')
    let done = 0
    try {
      for (const { key, hash, previous, state } of batch) {
        setProgress(
          op === 'put'
            ? '正在上传 ' + (done + 1) + ' / ' + batch.length
            : '正在撤回…',
        )
        await api('sync', 'POST', {
          target: plan?.target,
          op: op === 'put' && state === 'update' ? 'replace' : op,
          key,
          hash: op === 'withdraw' ? previous : hash,
          previous: op === 'put' ? previous : undefined,
        })
        done++
      }
      await refresh()
      setMessage(
        op === 'put'
          ? '已上传 ' + done + ' 张图片'
          : '已从公网撤回，服务器保留归档',
      )
    } catch (e) {
      await refresh()
      setError('已完成 ' + done + ' 张。' + (e as Error).message)
    } finally {
      setBusy(false)
      setProgress('')
    }
  }
  return (
    <>
      <h2>公网同步</h2>
      <div className="form sync-panel">
        <div className="row">
          <span className="truncate">{plan?.base || '远端图库'}</span>
          <button
            className="icon"
            title="刷新同步状态"
            disabled={!!progress}
            onClick={refresh}
          >
            <RefreshCw />
          </button>
        </div>
        {progress && (
          <div className="row" role="status">
            <LoaderCircle className="spin" />
            {progress}
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        {plan &&
          !progress &&
          (withdraw ? (
            <div className="form withdraw-confirm">
              <strong>确认撤回公网图片？</strong>
              <div className="path">
                {withdraw.id && <div>{withdraw.title}</div>}
                <a
                  href={plan.base + withdraw.key}
                  target="_blank"
                  rel="noreferrer"
                >
                  {plan.base + withdraw.key}
                </a>
              </div>
              {withdraw.state === 'conflict' && (
                <p role="alert">
                  本地与公网版本不一致，请打开链接核对公网图片。
                </p>
              )}
              <p>
                撤回后，引用此链接的文章将无法显示图片。本机文件保持不变，服务器保留非公开归档。
              </p>
              <div className="row">
                <button
                  className="outline"
                  onClick={() => setWithdraw(undefined)}
                >
                  取消
                </button>
                <button
                  className="primary red"
                  onClick={() => execute([withdraw], 'withdraw')}
                >
                  确认撤回公网图片
                </button>
              </div>
            </div>
          ) : (
            <>
              {!items.length && (
                <p>当前范围没有可同步图片。可先在图库中发布到本地。</p>
              )}
              {!!pending.length && (
                <div className="row">
                  <button
                    onClick={() =>
                      setSelected(
                        chosen.length === pending.length
                          ? []
                          : pending.map((i) => i.key),
                      )
                    }
                  >
                    {chosen.length === pending.length
                      ? '取消全选'
                      : '全选待上传'}
                  </button>
                  <span>
                    已选 {chosen.length} / {pending.length}
                  </span>
                </div>
              )}
              {items.some((i) => i.state === 'remote') && (
                <p>
                  仅公网保留的图片始终列出。撤回后，使用该链接的文章将无法显示图片。
                </p>
              )}
              <div className="sync-list">
                {items.map((i) => {
                  const url = plan.base + i.key
                  return (
                    <div className="row sync-item" key={i.key}>
                      {(i.state === 'new' || i.state === 'update') && (
                        <input
                          type="checkbox"
                          aria-label={'上传 ' + i.title}
                          checked={selected.includes(i.key)}
                          onChange={(e) =>
                            setSelected(
                              e.target.checked
                                ? [...selected, i.key]
                                : selected.filter((k) => k !== i.key),
                            )
                          }
                        />
                      )}
                      {i.id && (
                        <img
                          src={'/api/media/' + i.id + '/thumb'}
                          alt=""
                          loading="lazy"
                        />
                      )}
                      <div className="sync-name">
                        <div title={i.key}>{i.title}</div>
                        <small data-state={i.state}>
                          {labels[i.state]}{' '}
                          {i.bytes
                            ? ' · ' + Math.ceil(i.bytes / 1024) + ' KB'
                            : ''}
                        </small>
                      </div>
                      {i.previous && (
                        <div className="sync-actions">
                          {i.state === 'same' && (
                            <>
                              <button
                                className="icon"
                                title="复制公网链接"
                                onClick={() => copy(url)}
                              >
                                <Link2 />
                              </button>
                              <button
                                className="icon"
                                title="复制公网 Markdown"
                                onClick={() =>
                                  copy(
                                    markdown(
                                      { title: i.title, published: i.key },
                                      plan.base,
                                    ),
                                  )
                                }
                              >
                                <FileCode2 />
                              </button>
                            </>
                          )}
                          <a
                            className="icon"
                            title="打开公网图片"
                            href={url}
                            rel="noreferrer"
                            target="_blank"
                          >
                            <ExternalLink />
                          </a>
                          <button
                            className="sync-withdraw"
                            onClick={() => setWithdraw(i)}
                          >
                            撤回公网
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
              {!!pending.length && (
                <>
                  <p>
                    {chosen.some((i) => i.state === 'update')
                      ? '待更新图片会替换原链接的旧版本。'
                      : ''}
                    上传后，任何知道链接的人都能访问所选图片。
                  </p>
                  <button
                    className="primary"
                    disabled={!chosen.length}
                    onClick={() => execute(chosen, 'put')}
                  >
                    <CloudUpload />
                    上传到公网 · {chosen.length}
                  </button>
                </>
              )}
            </>
          ))}
      </div>
    </>
  )
}
