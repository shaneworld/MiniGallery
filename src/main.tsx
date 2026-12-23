import { PublishingForm } from './PublishingForm.tsx'
import { ConnectionForm } from './ConnectionForm.tsx'
import { api } from './api.ts'
import { SyncPanel } from './SyncPanel.tsx'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  CloudUpload,
  Images,
  Heart,
  Trash2,
  Folder,
  Plus,
  Search,
  Upload,
  LayoutGrid,
  List,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  X,
  Sun,
  Moon,
  Monitor,
  Settings2,
  FolderInput,
  Link2,
  Download,
  Undo2,
  Menu,
  HardDrive,
  CheckSquare,
  ImagePlus,
  ArrowUpRight,
  Ellipsis,
  Copy,
  FolderPlus,
  BookOpen,
  CheckCircle2,
  AlertCircle,
  LoaderCircle,
  PanelRight,
  Maximize2,
} from 'lucide-react'
import {
  profiles,
  type Profile,
  markdown,
  type Photo,
  type Album,
  type Action,
  type Library,
} from './model.ts'
import { Prints } from './Art.tsx'
import './style.css'

const sections = [
  { id: 'all', name: '全部图片', icon: Images },
  { id: 'stars', name: '我的收藏', icon: Heart },
  { id: 'published', name: '已发布', icon: BookOpen },
  { id: 'trash', name: '回收站', icon: Trash2 },
]
const themes = {
  system: [Monitor, '跟随系统'],
  light: [Sun, '浅色'],
  dark: [Moon, '深色'],
} as const
type Theme = keyof typeof themes
type Modal =
  | { kind: 'album'; album?: Album }
  | { kind: 'settings' }
  | { kind: 'sync'; ids: string[] }
  | { kind: 'detail'; id: string }
  | { kind: 'action'; action: Action; ids: string[] }
const actionText = {
  publish: '发布到本地',
  withdraw: '撤回本地发布',
  restore: '恢复',
  trash: '移至回收站',
  purge: '永久删除',
  album: '移入相册',
  favorite: '收藏',
}
const hints = {
  publish:
    '将生成去除元数据的发布副本，存放在本机 published 目录。不会上传到公网。',
  withdraw:
    '移除本机的发布副本，原图保留。已导出的文件和公网副本仍会保留。请在「公网同步」中单独撤回公网副本。',
  trash: '图片移入回收站后可以恢复。已发布的图片需要先撤回。',
  purge: '将从本机彻底删除原图和衍生图片。此操作无法撤销。',
  restore: '图片会恢复到原先的相册。',
  album: '每张图片属于一个相册，移动后图片链接不变。',
  favorite: '',
}
function size(n: number) {
  const i = Math.max(0, Math.min(4, Math.floor(Math.log2(n || 1) / 10)))
  return (
    (n / 1024 ** i).toFixed(i > 0 ? 1 : 0) +
    ' ' +
    ['B', 'KB', 'MB', 'GB', 'TB'][i]
  )
}
const date = (ms: number) =>
  new Date(ms).toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
const media = (p: Photo, kind = 'thumb') => '/api/media/' + p.id + '/' + kind
const url = (p: Photo) => '/gallery/' + p.published
const title = (p: Photo) => p.title
const initial: Library = { root: '', free: 0, albums: [], photos: [] }
function Dialog({
  children,
  close,
  wide = false,
}: {
  children: ReactNode
  close: () => void
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={wide ? 'viewer' : ''}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="dialog-inner">{children}</div>
    </dialog>
  )
}
function App() {
  const [library, setLibrary] = useState(initial)
  const [error, setError] = useState('')
  const [section, setSection] = useState('all')
  const [query, setQuery] = useState('')
  const [view, setView] = useState(localStorage.getItem('mg-view') || 'grid')
  const [order, setOrder] = useState('new')
  const [selected, setSelected] = useState<string[]>([])
  const [selecting, setSelecting] = useState(false)
  const [modal, setModal] = useState<Modal | null>(null)
  const [toast, setToast] = useState('')
  const [theme, setTheme] = useState<Theme>(
    (localStorage.getItem('mg-theme') as Theme) || 'system',
  )
  const [sidebar, setSidebar] = useState(false)
  const [drag, setDrag] = useState(false)
  const [upload, setUpload] = useState('')
  const [failures, setFailures] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const toastTimer = useRef<number>(0)
  const uploading = useRef(false)
  const { photos, albums, preferences } = library
  const live = photos.filter((p) => !p.deleted)
  const currentAlbum = albums.find((a) => a.id === section)
  const label =
    currentAlbum?.name ||
    sections.find((v) => v.id === section)?.name ||
    '全部图片'
  const counts: Record<string, number> = {
    all: live.length,
    stars: live.filter((p) => p.favorite).length,
    published: live.filter((p) => p.published).length,
    trash: photos.length - live.length,
  }
  for (const p of live)
    if (p.album) counts[p.album] = (counts[p.album] || 0) + 1
  const albumName = (p: Photo) =>
    albums.find((a) => a.id === p.album)?.name || ''
  const match = query.toLowerCase().trim()
  const filtered = photos
    .filter((p) => {
      if (section === 'trash' ? !p.deleted : !!p.deleted) return false
      if (
        (section === 'stars' && !p.favorite) ||
        (section === 'published' && !p.published) ||
        (currentAlbum && p.album !== section)
      )
        return false
      return (
        !match ||
        [p.title, p.name, p.tags, p.format, albumName(p), date(p.created)]
          .join(' ')
          .toLowerCase()
          .includes(match)
      )
    })
    .sort((a, b) =>
      order === 'old'
        ? a.created - b.created
        : order === 'name'
          ? a.title.localeCompare(b.title, 'zh')
          : order === 'size'
            ? b.bytes - a.bytes
            : (b.deleted || b.created) - (a.deleted || a.created),
    )
  const picked = photos.filter((p) => selected.includes(p.id))
  const toExport = selected.length ? picked : filtered
  async function exportPhotos() {
    if (
      !confirm(
        '将 ' +
          toExport.length +
          ' 张发布副本复制到 ' +
          preferences?.blog +
          '/static/gallery 吗？会更新可核对的旧画质副本。不会提交 Git 或上传到公网。',
      )
    )
      return
    try {
      const result = await api<{ copied: number; total: number }>(
        'export',
        'POST',
        { ids: toExport.map((p) => p.id), blog: preferences?.blog },
      )
      show(
        '已导出 ' +
          result.copied +
          ' 张，跳过已有 ' +
          (result.total - result.copied) +
          ' 张',
      )
    } catch (e) {
      show((e as Error).message)
    }
  }
  const usage = photos.reduce(
    (n, p) =>
      n + p.bytes + p.thumbBytes + p.webBytes + (p.published ? p.webBytes : 0),
    0,
  )
  const [ThemeIcon, themeLabel] = themes[theme]
  const detail =
    modal?.kind === 'detail' ? photos.find((p) => p.id === modal.id) : undefined
  const show = (message: string) => {
    clearTimeout(toastTimer.current)
    setToast(message)
    toastTimer.current = window.setTimeout(() => setToast(''), 3400)
  }
  const fail = (e: unknown) => show(e instanceof Error ? e.message : '操作失败')
  async function refresh() {
    try {
      setLibrary(await api<Library>('library'))
      setError('')
    } catch {
      setError('无法连接本地图库。请确认服务正在运行。')
    }
  }
  useEffect(() => {
    void refresh()
  }, [])
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('mg-theme', theme)
  }, [theme])
  useEffect(() => {
    localStorage.setItem('mg-view', view)
  }, [view])
  function clear() {
    setSelected([])
    setSelecting(false)
  }
  function navigate(id: string) {
    setSection(id)
    setSidebar(false)
    setQuery('')
    clear()
    setModal(null)
  }
  function toggle(id: string) {
    setSelected((s) =>
      s.includes(id) ? s.filter((x) => x !== id) : [...s, id],
    )
    setSelecting(true)
  }
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      show('已复制到剪贴板')
    } catch {
      window.prompt('请手动复制', text)
    }
  }
  async function mutate(
    path: string,
    method: string,
    body: unknown,
    message: string,
    close = true,
  ) {
    setBusy(true)
    try {
      const updated = await api<Library>(path, method, body)
      setLibrary(updated)
      if (close) {
        setModal(null)
        clear()
      }
      if (message) show(message)
      return updated
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  const favorite = (p: Photo) =>
    mutate(
      'actions',
      'POST',
      { action: 'favorite', ids: [p.id], value: !p.favorite },
      '',
      false,
    )
  function ask(action: Action, ids: string[]) {
    setModal({ kind: 'action', action, ids })
  }
  async function confirmAction(action: Action, ids: string[], value: unknown) {
    const data = await mutate(
      'actions',
      'POST',
      { action, ids, value },
      actionText[action] + '成功',
    )
    if (data && action === 'publish') navigate('published')
  }
  async function importFiles(list: File[]) {
    if (!list.length || modal) return
    if (uploading.current) {
      show('请等待当前导入完成')
      return
    }
    uploading.current = true
    const problems: string[] = []
    let imported = 0,
      duplicates = 0
    const target = currentAlbum?.id
    for (let i = 0; i < list.length; i++) {
      const file = list[i]
      setUpload('正在导入 ' + (i + 1) + ' / ' + list.length)
      const form = new FormData()
      form.append('image', file)
      try {
        const result = await api<{ duplicate: boolean }>(
          'upload' + (target ? '?album=' + target : ''),
          'POST',
          form,
        )
        if (result.duplicate) duplicates++
        else imported++
      } catch (e) {
        problems.push(
          file.name + ' · ' + (e instanceof Error ? e.message : '导入失败'),
        )
      }
    }
    await refresh()
    uploading.current = false
    setUpload('')
    setFailures(problems)
    if (imported) navigate(target || 'all')
    if (duplicates || imported)
      show(
        '已导入 ' +
          imported +
          ' 张' +
          (duplicates ? '，跳过重复 ' + duplicates + ' 张' : ''),
      )
  }
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return
      if (e.clipboardData?.files.length)
        void importFiles(Array.from(e.clipboardData.files))
    }
    const key = (e: KeyboardEvent) => {
      if (modal || e.isComposing) return
      if (e.key === 'Escape') {
        setSidebar(false)
        clear()
        setQuery('')
        search.current?.blur()
      }
      if (
        ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') ||
        (e.key === '/' && e.target !== search.current)
      ) {
        e.preventDefault()
        search.current?.focus()
      }
    }
    window.addEventListener('paste', paste)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('paste', paste)
      window.removeEventListener('keydown', key)
    }
  })
  const closePanel = () => {
    if (!busy) setModal(null)
  }
  const notice = toast && (
    <div className="toast" role="status">
      {toast}
    </div>
  )
  return (
    <div
      className="app"
      onDragOver={(e) => {
        e.preventDefault()
        if (!modal && e.dataTransfer.types.includes('Files')) setDrag(true)
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget) setDrag(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDrag(false)
        void importFiles(Array.from(e.dataTransfer.files))
      }}
    >
      {sidebar && (
        <button
          className="shade"
          aria-label="关闭侧栏"
          onClick={() => setSidebar(false)}
        />
      )}
      <aside className={sidebar ? 'open' : ''}>
        <button className="logo" onClick={() => navigate('all')}>
          <img src="/mark.svg" alt="" />
          MiniGallery
        </button>
        <div className="side-scroll">
          <div className="section-label">图库</div>
          {sections.map(({ id, name, icon: Icon }) => (
            <button
              key={id}
              className={'nav ' + (section === id ? 'active' : '')}
              onClick={() => navigate(id)}
            >
              <Icon />
              {name}
              <small>{counts[id]}</small>
            </button>
          ))}
          <div className="section-label albums">
            我的相册
            <button
              className="icon"
              title="新建相册"
              onClick={() => setModal({ kind: 'album' })}
            >
              <Plus />
            </button>
          </div>
          {albums.map((a) => (
            <button
              className={'nav ' + (section === a.id ? 'active' : '')}
              key={a.id}
              onClick={() => navigate(a.id)}
            >
              <Folder />
              <span className="truncate">{a.name}</span>
              <small>{counts[a.id] || 0}</small>
            </button>
          ))}
          {!albums.length && (
            <button
              className="nav create"
              onClick={() => setModal({ kind: 'album' })}
            >
              <FolderPlus />
              新建相册
            </button>
          )}
        </div>
        <div className="storage">
          <div>
            <HardDrive />
            本机存储 <span className="dot" />
          </div>
          <div className="meter">
            <i
              style={{
                width: (100 * usage) / (library.free + usage || 1) + '%',
              }}
            />
          </div>
          <small>
            图片 {size(usage)} · 可用 {size(library.free)}
          </small>
        </div>
        <button
          className="nav settings"
          onClick={() => {
            setSidebar(false)
            setModal({ kind: 'settings' })
          }}
        >
          <Settings2 />
          图库设置
        </button>
      </aside>
      <main>
        <header>
          <button
            className="icon mobile"
            onClick={() => setSidebar(true)}
            aria-label="打开侧栏"
          >
            <Menu />
          </button>
          <label className="search">
            <Search />
            <input
              ref={search}
              placeholder="搜索图片、标签或相册"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                clear()
              }}
            />
            {query ? (
              <button onClick={() => setQuery('')} aria-label="清空">
                <X />
              </button>
            ) : (
              <kbd>⌘ K</kbd>
            )}
          </label>
          <button
            className="icon theme"
            title={themeLabel + ' · 切换外观'}
            onClick={() =>
              setTheme(
                theme === 'system'
                  ? 'light'
                  : theme === 'light'
                    ? 'dark'
                    : 'system',
              )
            }
          >
            <ThemeIcon />
          </button>
          <button
            className="primary"
            disabled={!!upload}
            onClick={() => picker.current?.click()}
          >
            <Upload />
            导入<span className="desktop">图片</span>
          </button>
          <input
            hidden
            ref={picker}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/avif,image/webp,image/svg+xml,.svg,.heic,.heif"
            onChange={(e) => {
              void importFiles(Array.from(e.target.files || []))
              e.target.value = ''
            }}
          />
        </header>
        <div className="content">
          <div className="toolbar">
            <div className="heading">
              <h1 className="truncate">{query ? '搜索结果' : label}</h1>
              <span className="count">{filtered.length}</span>
              {currentAlbum && (
                <button
                  className="icon"
                  title="编辑相册"
                  onClick={() =>
                    setModal({ kind: 'album', album: currentAlbum })
                  }
                >
                  <Ellipsis />
                </button>
              )}
            </div>
            <div className="controls">
              {!!filtered.length && (
                <button
                  className={'select-button ' + (selecting ? 'active' : '')}
                  onClick={() => (selecting ? clear() : setSelecting(true))}
                >
                  <CheckSquare />
                  {selecting ? '取消' : '选择'}
                </button>
              )}
              <label className="order">
                <select
                  aria-label="排序"
                  value={order}
                  onChange={(e) => setOrder(e.target.value)}
                >
                  <option value="new">最新优先</option>
                  <option value="old">最早优先</option>
                  <option value="name">按名称</option>
                  <option value="size">按大小</option>
                </select>
                <ChevronDown />
              </label>
              <div className="switcher">
                {[
                  ['grid', LayoutGrid, '网格视图'],
                  ['list', List, '列表视图'],
                ].map(([id, Icon, name]) => (
                  <button
                    className={view === id ? 'active' : ''}
                    key={String(id)}
                    title={String(name)}
                    onClick={() => setView(String(id))}
                  >
                    <Icon />
                  </button>
                ))}
              </div>
            </div>
          </div>
          {section === 'published' && (
            <div className="hint export">
              <span>
                本地发布不会自动上传。
                {library.remote
                  ? '公网同步与博客导出可独立使用。'
                  : '导出后可在 Hugo 文章中引用。'}
              </span>
              <div className="row export-buttons">
                {' '}
                {!!toExport.length && (
                  <button className="outline" onClick={exportPhotos}>
                    <BookOpen />
                    导出到博客 · {toExport.length}
                  </button>
                )}
                {library.remote && (
                  <button
                    className="primary"
                    disabled={!!upload}
                    onClick={() =>
                      setModal({ kind: 'sync', ids: toExport.map((p) => p.id) })
                    }
                  >
                    <CloudUpload />
                    公网同步
                  </button>
                )}
              </div>
            </div>
          )}
          {section === 'trash' && (
            <p className="hint">
              回收站中的图片可随时恢复，永久删除前仍会占用空间。
            </p>
          )}
          {upload && (
            <div className="notice">
              <LoaderCircle className="spin" />
              {upload}
            </div>
          )}
          {failures.length > 0 && (
            <div className="notice error">
              <AlertCircle />
              <div>
                {failures.map((e, i) => (
                  <div key={i}>{e}</div>
                ))}
              </div>
              <button onClick={() => setFailures([])}>
                <X />
              </button>
            </div>
          )}
          {error ? (
            <div className="notice error">
              {error}
              <button onClick={refresh}>重试</button>
            </div>
          ) : !library.root ? (
            <div className="empty">
              <LoaderCircle className="spin" />
            </div>
          ) : filtered.length === 0 ? (
            <div className="empty">
              {query ? (
                <>
                  <Search />
                  <h2>没有找到匹配的图片</h2>
                  <button className="outline" onClick={() => setQuery('')}>
                    清除搜索
                  </button>
                </>
              ) : section === 'all' || currentAlbum ? (
                <>
                  <Prints />
                  <h2>
                    {currentAlbum ? '把照片放进这个相册' : '把照片拖到这里'}
                  </h2>
                  <p>
                    从电脑选择图片，或按 <kbd>⌘ V</kbd> 粘贴截图
                  </p>
                  <button
                    className="outline"
                    onClick={() => picker.current?.click()}
                  >
                    <ImagePlus />
                    选择图片
                  </button>
                  <small>
                    JPEG · PNG · WebP · AVIF · HEIC · SVG　SVG 4 MiB，其他 40
                    MiB
                  </small>
                </>
              ) : (
                <>
                  <Images />
                  <h2>
                    {section === 'trash'
                      ? '回收站是空的'
                      : section === 'stars'
                        ? '还没有收藏'
                        : '还没有发布图片'}
                  </h2>
                  <button className="outline" onClick={() => navigate('all')}>
                    浏览全部图片
                  </button>
                </>
              )}
            </div>
          ) : (
            <div className={'photos ' + view}>
              {filtered.map((p) => {
                const checked = selected.includes(p.id)
                const open = () =>
                  selecting
                    ? toggle(p.id)
                    : setModal({ kind: 'detail', id: p.id })
                return (
                  <article key={p.id} className={checked ? 'checked' : ''}>
                    <button
                      className="photo"
                      onClick={open}
                      aria-label={'查看 ' + p.title}
                    >
                      <img src={media(p)} alt={p.title} loading="lazy" />
                    </button>
                    <div className="caption" onClick={open}>
                      <b className="truncate">{title(p)}</b>
                      <small>
                        {p.width} × {p.height} · {size(p.bytes)}
                      </small>
                    </div>
                    <small className="created">{date(p.created)}</small>
                    {p.published && (
                      <button
                        className="badge"
                        onClick={() => copy(markdown(p, preferences?.prefix))}
                        title="复制 Markdown"
                      >
                        <Link2 />
                        已发布
                      </button>
                    )}
                    {!p.deleted && (
                      <button
                        title={p.favorite ? '取消收藏' : '收藏'}
                        className={'star ' + (p.favorite ? 'marked' : '')}
                        onClick={() => favorite(p)}
                      >
                        <Heart fill={p.favorite ? 'currentColor' : 'none'} />
                      </button>
                    )}
                    <button
                      className={'checkbox ' + (selecting ? 'show' : '')}
                      aria-label="选择图片"
                      aria-pressed={checked}
                      onClick={() => toggle(p.id)}
                    >
                      {checked && <Check />}
                    </button>
                  </article>
                )
              })}
            </div>
          )}
        </div>
        {selecting && (
          <div className="batch">
            <button
              onClick={() =>
                setSelected(
                  selected.length === filtered.length
                    ? []
                    : filtered.map((p) => p.id),
                )
              }
            >
              {selected.length === filtered.length ? '取消全选' : '全选'}
            </button>
            <span>已选 {selected.length}</span>
            {picked.length > 0 && (
              <>
                {section === 'trash' ? (
                  <>
                    <button onClick={() => ask('restore', selected)}>
                      <Undo2 />
                      恢复
                    </button>
                    <button
                      className="danger"
                      onClick={() => ask('purge', selected)}
                    >
                      永久删除
                    </button>
                  </>
                ) : (
                  <>
                    <button onClick={() => ask('album', selected)}>
                      <FolderInput />
                      移入相册
                    </button>
                    <button
                      onClick={() =>
                        confirmAction(
                          'favorite',
                          selected,
                          !picked.every((p) => p.favorite),
                        )
                      }
                    >
                      <Heart />
                      {picked.every((p) => p.favorite) ? '取消收藏' : '收藏'}
                    </button>
                    {picked.every((p) => p.published) ? (
                      <>
                        <button
                          onClick={() =>
                            copy(
                              picked
                                .map((p) => markdown(p, preferences?.prefix))
                                .join('\n'),
                            )
                          }
                        >
                          <Copy />
                          Markdown
                        </button>
                        {picked.some((p) => p.format !== 'svg') && (
                          <button onClick={() => ask('publish', selected)}>
                            调整画质
                          </button>
                        )}
                        <button onClick={() => ask('withdraw', selected)}>
                          撤回本地
                        </button>
                      </>
                    ) : (
                      <button onClick={() => ask('publish', selected)}>
                        发布
                      </button>
                    )}
                    <button
                      className="danger"
                      onClick={() => ask('trash', selected)}
                    >
                      <Trash2 />
                      移除
                    </button>
                  </>
                )}
              </>
            )}
            <button onClick={clear} aria-label="取消选择">
              <X />
            </button>
          </div>
        )}
      </main>
      {drag && (
        <div className="drop">
          <Upload />
          松开即可导入私有图库
        </div>
      )}
      {modal && (
        <Dialog close={closePanel} wide={!!detail}>
          <button
            className="icon close"
            aria-label="关闭"
            disabled={busy}
            onClick={closePanel}
          >
            <X />
          </button>
          {modal.kind === 'sync' && (
            <SyncPanel ids={modal.ids} copy={copy} setBusy={setBusy} />
          )}
          {modal.kind === 'settings' && (
            <>
              <h2>图库设置</h2>
              <div className="form">
                <label>
                  外观
                  <select
                    value={theme}
                    onChange={(e) => setTheme(e.target.value as Theme)}
                  >
                    {Object.entries(themes).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v[1]}
                      </option>
                    ))}
                  </select>
                </label>
                <ConnectionForm refresh={refresh} setBusy={setBusy} />
                {preferences && (
                  <PublishingForm
                    settings={preferences}
                    onSaved={setLibrary}
                    setBusy={setBusy}
                  />
                )}
                <div>
                  数据目录<p className="path">{library.root}</p>
                  <small>图库目录和监听端口需在启动服务时设置。</small>
                </div>
                <div className="row">
                  <span>本机图库 · {photos.length} 张</span>
                  <span>{size(usage)}</span>
                </div>
              </div>
            </>
          )}
          {modal.kind === 'album' && (
            <form
              className="form"
              onSubmit={async (e) => {
                e.preventDefault()
                const name = String(
                  new FormData(e.currentTarget).get('name'),
                ).trim()
                const data = await mutate(
                  'albums',
                  'POST',
                  { name, id: modal.album?.id },
                  '相册已保存',
                )
                if (data) navigate(data.albums.find((a) => a.name === name)!.id)
              }}
            >
              <h2>{modal.album ? '编辑相册' : '新建相册'}</h2>
              <label>
                相册名称
                <input
                  autoFocus
                  required
                  maxLength={48}
                  name="name"
                  placeholder="例如，旅行手记"
                  defaultValue={modal.album?.name}
                />
              </label>
              <div className="row">
                {modal.album && (
                  <button
                    type="button"
                    className="danger"
                    onClick={async () => {
                      if (
                        confirm('删除这个相册？图片仍保留在全部图片中。') &&
                        (await mutate(
                          'albums/' + modal.album!.id,
                          'DELETE',
                          undefined,
                          '已删除相册',
                        ))
                      )
                        navigate('all')
                    }}
                  >
                    删除相册
                  </button>
                )}
                <button className="primary" disabled={busy}>
                  保存
                </button>
              </div>
            </form>
          )}
          {modal.kind === 'action' && (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault()
                void confirmAction(
                  modal.action,
                  modal.ids,
                  new FormData(e.currentTarget).get(
                    modal.action === 'publish' ? 'profile' : 'album',
                  ),
                )
              }}
            >
              <h2>
                {actionText[modal.action]} · {modal.ids.length} 张
              </h2>
              <p>{hints[modal.action]}</p>
              {modal.action === 'publish' && (
                <ProfileChooser
                  initial={preferences?.profile}
                  photos={modal.ids.map((id) =>
                    photos.find((p) => p.id === id)!,
                  )}
                />
              )}
              {modal.action === 'album' && (
                <select name="album">
                  <option value="">未分组</option>
                  {albums.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              )}
              <div className="row">
                <button
                  type="button"
                  className="outline"
                  onClick={() => setModal(null)}
                >
                  取消
                </button>
                <button
                  className={
                    'primary ' + (modal.action === 'purge' ? 'red' : '')
                  }
                  disabled={busy}
                >
                  {busy ? '处理中…' : actionText[modal.action]}
                </button>
              </div>
            </form>
          )}
          {detail && (
            <Inspector
              photo={detail}
              preferences={preferences}
              albums={albums}
              key={detail.id}
              favorite={favorite}
              copy={copy}
              ask={ask}
              save={(data) =>
                mutate('photos/' + detail.id, 'PATCH', data, '已保存', false)
              }
              move={(offset) => {
                const next =
                  filtered[
                    filtered.findIndex((p) => p.id === detail.id) + offset
                  ]
                if (next) setModal({ kind: 'detail', id: next.id })
              }}
              multiple={filtered.length > 1}
            />
          )}
          {notice}
        </Dialog>
      )}
      {!modal && notice}
    </div>
  )
}

function ProfileChooser({
  photos,
  initial,
}: {
  photos: Photo[]
  initial?: Profile
}) {
  const [choice, setChoice] = useState<Profile>(initial ?? 'hd')
  if (photos.every((p) => p.format === 'svg'))
    return (
      <p>
        将保留 SVG 矢量格式和文字，移除元数据与注释。请确认图中文字可以公开。
      </p>
    )
  const { edge, note } = profiles[choice]
  const p = photos[0]
  const factor = edge ? Math.min(1, edge / Math.max(p.width, p.height)) : 1
  return (
    <div className="profile-picker">
      <div className="profile-options">
        {(Object.keys(profiles) as Profile[]).map((key) => (
          <label key={key}>
            <input
              type="radio"
              name="profile"
              value={key}
              checked={choice === key}
              onChange={() => setChoice(key)}
            />
            <span>{profiles[key].name}</span>
          </label>
        ))}
      </div>
      <p>
        {note}
        {photos.some((p) => p.format === 'svg')
          ? ' SVG 始终保留矢量格式。'
          : ''}
      </p>
      {photos.length === 1 && (
        <strong>
          预计尺寸　{Math.round(p.width * factor)} ×{' '}
          {Math.round(p.height * factor)} px
        </strong>
      )}
      {photos.some((p) => p.published) && (
        <p>
          从原图重新生成，保留原链接。要更新公网图片，请在「公网同步」勾选待更新项。
        </p>
      )}
    </div>
  )
}
interface Props {
  preferences: Library['preferences']
  photo: Photo
  albums: Album[]
  multiple: boolean
  move: (n: number) => void
  copy: (s: string) => void
  favorite: (p: Photo) => void
  ask: (action: Action, ids: string[]) => void
  save: (data: Partial<Photo>) => void
}
function Inspector({
  photo: p,
  preferences,
  albums,
  move,
  multiple,
  copy,
  favorite,
  ask,
  save,
}: Props) {
  const [full, setFull] = useState(false)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement
      )
        return
      if (e.key === 'ArrowLeft') move(-1)
      if (e.key === 'ArrowRight') move(1)
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  })
  return (
    <div className={'inspect ' + (full ? 'full' : '')}>
      <div className="preview">
        <img src={media(p, 'web')} alt={p.title} />
        {multiple && (
          <>
            <button
              className="prev"
              onClick={() => move(-1)}
              aria-label="上一张"
            >
              <ChevronLeft />
            </button>
            <button
              className="next"
              onClick={() => move(1)}
              aria-label="下一张"
            >
              <ChevronRight />
            </button>
          </>
        )}
        <button
          className="expand"
          title="切换详情"
          onClick={() => setFull(!full)}
        >
          {full ? <PanelRight /> : <Maximize2 />}
        </button>
      </div>
      <div className="info">
        <h2>图片详情</h2>
        <p className="truncate" title={p.name}>
          {p.name}
        </p>
        <small>
          {p.width} × {p.height}　{p.format.toUpperCase()} · {size(p.bytes)}　
          {date(p.created)}
        </small>
        {p.deleted ? (
          <div className="form">
            <button className="primary" onClick={() => ask('restore', [p.id])}>
              恢复图片
            </button>
            <button className="danger" onClick={() => ask('purge', [p.id])}>
              永久删除
            </button>
          </div>
        ) : (
          <>
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault()
                save(Object.fromEntries(new FormData(e.currentTarget)))
              }}
            >
              <label>
                图片名称
                <input
                  name="title"
                  maxLength={160}
                  required
                  defaultValue={p.title}
                />
              </label>
              <label>
                标签
                <input
                  name="tags"
                  maxLength={500}
                  defaultValue={p.tags}
                  placeholder="用逗号分隔多个标签"
                />
              </label>
              <label>
                相册
                <select name="album" defaultValue={p.album || ''}>
                  <option value="">未分组</option>
                  {albums.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="row">
                <button
                  type="button"
                  className="icon"
                  title="收藏"
                  onClick={() => favorite(p)}
                >
                  <Heart fill={p.favorite ? 'currentColor' : 'none'} />
                </button>
                <a
                  className="icon"
                  href={media(p, 'original')}
                  download
                  title="下载原图"
                >
                  <Download />
                </a>
                {!p.published && (
                  <button
                    type="button"
                    title="移至回收站"
                    className="icon danger"
                    onClick={() => ask('trash', [p.id])}
                  >
                    <Trash2 />
                  </button>
                )}
                <button className="outline">保存信息</button>
              </div>
            </form>
            <div className="publication">
              {p.published ? (
                <>
                  <div className="row">
                    <CheckCircle2 />
                    已发布到本机
                    <button onClick={() => ask('withdraw', [p.id])}>
                      撤回本地
                    </button>
                  </div>
                  <div className="row">
                    <small>
                      {p.format === 'svg'
                        ? 'SVG 矢量图'
                        : p.profile === 'legacy'
                          ? '旧版'
                          : profiles[p.profile].name}{' '}
                      ·{' '}
                      {p.webWidth
                        ? p.webWidth + ' × ' + p.webHeight
                        : '长边 ≤ 1600'}{' '}
                      · {size(p.webBytes)}
                    </small>
                    {p.format !== 'svg' && (
                      <button onClick={() => ask('publish', [p.id])}>
                        调整画质
                      </button>
                    )}
                  </div>
                  <button
                    className="primary"
                    onClick={() => copy(markdown(p, preferences?.prefix))}
                  >
                    <Copy />
                    复制 Markdown
                  </button>
                  <div className="row">
                    <button onClick={() => copy(location.origin + url(p))}>
                      复制本机链接
                    </button>
                    <a href={url(p)} target="_blank" rel="noreferrer">
                      预览 <ArrowUpRight />
                    </a>
                  </div>
                </>
              ) : (
                <>
                  <small>
                    仅自己可见 · {p.format === 'svg' ? 'SVG' : 'WebP'}{' '}
                    {size(p.webBytes)}
                  </small>
                  <button
                    className="primary"
                    onClick={() => ask('publish', [p.id])}
                  >
                    <BookOpen />
                    发布到本地
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
