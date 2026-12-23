import { useState } from 'react'
import { BookOpen } from 'lucide-react'
import { profiles, type Preferences, type Library } from './model.ts'
import { api } from './api.ts'

export function PublishingForm({
  settings,
  onSaved,
  setBusy,
}: {
  settings: Preferences
  onSaved: (library: Library) => void
  setBusy: (busy: boolean) => void
}) {
  const [form, setForm] = useState(settings)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  async function save() {
    setPending(true)
    setBusy(true)
    setSaved(false)
    setError('')
    try {
      const result = await api<Library>('preferences', 'PUT', form)
      setForm(result.preferences!)
      onSaved(result)
      setSaved(true)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setPending(false)
      setBusy(false)
    }
  }
  return (
    <form
      className="connection publishing"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
      onChange={() => {
        setSaved(false)
        setError('')
      }}
    >
      <h3>
        <BookOpen />
        发布设置
      </h3>
      <label>
        默认发布画质
        <select
          value={form.profile}
          onChange={(e) =>
            setForm({
              ...form,
              profile: e.target.value as Preferences['profile'],
            })
          }
        >
          {Object.entries(profiles).map(([id, profile]) => (
            <option key={id} value={id}>
              {profile.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Hugo 项目目录
        <input
          required
          value={form.blog}
          onChange={(e) => setForm({ ...form, blog: e.target.value })}
          placeholder="~/Blog"
          autoComplete="off"
        />
      </label>
      <p>
        图片将导出到项目内的 static/gallery/。仅使用本机图库或公网链接时无需配置
        Hugo。
      </p>
      <label>
        本地 Markdown 路径
        <select
          value={form.prefix}
          onChange={(e) =>
            setForm({
              ...form,
              prefix: e.target.value as Preferences['prefix'],
            })
          }
        >
          <option value="/gallery/">站点根路径 /gallery/</option>
          <option value="gallery/">相对路径 gallery/</option>
        </select>
      </label>
      {saved && <span role="status">发布设置已保存</span>}
      {error && <span role="alert">{error}</span>}
      <button className="outline" disabled={pending}>
        {pending ? '保存中…' : '保存发布设置'}
      </button>
    </form>
  )
}
