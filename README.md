# MiniGallery

在 Mac mini 上整理照片，选出博客配图，导出给 Hugo「别册」。打开 [本机图库](http://127.0.0.1:8760/) 即可使用。

![MiniGallery 本机界面](docs/preview.png)

## 两种发布方式

导入图片并选择「发布到本地」后，可以使用以下方式。图库默认只在本机运行。

- **公网同步**。完成[可选的 ECS 配置](docs/ecs.md)后，进入「已发布 → 公网同步」，勾选待上传图片并确认上传。使用已同步条目旁的链接或 Markdown 按钮复制公网地址。无需把图片提交到博客仓库。任何获得链接的人均可读取图片。
- **导出到博客**。将 WebP 复制给本机 Hugo 项目，随后随文章一起部署。详见下文。

撤回本地发布后，ECS 上的图片仍能访问。请在「公网同步」中找到「仅公网保留」的条目，核对地址后单独确认撤回。服务器会保留非公开归档。

## 从照片到文章

1. 点击 **导入图片**，或把文件拖入页面。也可以按 ⌘ V 粘贴截图。导入会复制原文件，按文件内容去重。已在回收站的图片需要先恢复。
2. 打开图片详情，填写名称和标签，选择相册并保存。图片名称会用作 Markdown 替代文字。可按 ⌘ K 搜索。删除相册会保留图片。
3. 点击 **发布到本地**。也可以在列表里点击 **选择** 批量发布。发布会在 `~/Gallery/published` 生成 WebP 副本，保留原图，移除 EXIF 等元数据。发布前请自行检查画面中的隐私信息。
4. 进入 **已发布**，点击 **导出到博客** 并确认。选中图片时只导出所选项，否则导出当前筛选结果。按钮上的数字表示本次范围。目标是 `~/Blog/static/gallery/`。相同文件会跳过，同名内容不同时停止。不会自动添加到 Git 或上传文件。
5. 点击图片的 **已发布** 标记或详情里的 **复制 Markdown**，粘贴进文章。使用「别册」主题时，保持复制出的相对路径。下例为格式示意。

```markdown
![黄昏的海岸](gallery/2026/12/01234567-89ab-4cde-8123-456789abcdef.webp)
```

在 `~/Blog` 运行 `hugo server -D` 预览。准备上线时，将文章和对应的 `static/gallery` 图片一起纳入博客仓库，按现有博客发布流程操作。**复制本机链接** 仅用于这台 Mac 的浏览器预览。

**撤回** 会移除本机发布副本，使本机预览链接失效。已导出的博客文件继续保留。要从博客移除图片，请同时处理文章引用、导出的文件和已上线的副本。已发布的图片须先撤回才能移入回收站。回收站不会自动清空，永久删除无法在应用内恢复。

## 运行和维护

项目使用 Node.js 24.12+、TypeScript、React、Fastify、SQLite 和 Sharp。首次安装需要 npm。登录服务的管理脚本另需 Python 3。

```sh
cd ~/Code/MiniGallery
npm ci
npm run build
npm test
python3 scripts/service.py install
```

已经安装过服务的 Mac 无需重复安装。管理命令在项目目录执行。

| 操作 | 命令 |
| --- | --- |
| 查看状态 | `python3 scripts/service.py status` |
| 暂停至下次启动或登录 | `python3 scripts/service.py stop` |
| 暂停后启动 | `python3 scripts/service.py start` |
| 更新已运行的服务 | `npm run build && python3 scripts/service.py restart` |
| 停用并取消登录启动，保留图库 | `python3 scripts/service.py uninstall` |
| 备份数据库 | `npm run backup` |
| 导出全部已发布图片 | `npm run export:blog` |
| 导出到其他含 hugo.toml 的项目 | `npm run export:blog -- /path/to/blog` |

用户服务配置位于 `~/Library/LaunchAgents/local.minigallery.plist`，日志位于 `~/Library/Logs/MiniGallery/`。移动项目或更换 Node 位置前先卸载服务，再从新位置安装。也可在服务停止时运行 `npm start` 前台启动。临时测试可使用独立空目录和其他端口。

```sh
MINIGALLERY_ROOT="$(mktemp -d)" PORT=18760 npm start
```

管理端只监听 IPv4 回环地址，没有用户登录验证。本机其他用户和程序也可能访问图库，请勿将管理端口反向代理到局域网或公网。测试库也使用同一默认博客导出位置，请避免在测试中向真实博客导出。

## 数据和备份

默认数据根目录为 `~/Gallery`。设置 `MINIGALLERY_ROOT` 时请使用图库专用目录，服务会将目录权限设为仅当前用户可用。

| 子目录 | 内容 |
| --- | --- |
| originals | 导入的原始文件 |
| database | 图片名称、标签、相册、收藏和发布状态等 SQLite 数据 |
| thumbnails / derivatives | 长边至多 480 / 1600 像素的 WebP |
| published | 按导入年月和图片 ID 保存的已发布副本 |
| backups | 手动生成的数据库快照 |
| temp | HEIC 转换临时文件 |

支持静态 JPEG、PNG、WebP、AVIF 和 macOS 可解码的 HEIC。单张上限 40 MiB，Sharp 解码上限 6000 万像素。HEIC 经系统 sips 预处理。暂不支持 GIF、SVG 和动画播放。

**数据库快照不包含照片。** 完整备份时先暂停服务，将整个图库目录复制到独立磁盘，再启动服务。恢复前先暂停并保留当前目录，放回完整备份后重新启动。导出到博客的文件请随博客仓库单独备份。

## 实施阶段

| 阶段 | 内容 | 状态 |
| --- | --- | --- |
| 1 | 本机导入、去重、相册、标签、收藏、搜索、回收站 | 已完成 |
| 2 | 本地发布、撤回、Markdown、Hugo 导出、登录启动 | 已完成 |
| 3 | 独立公网图片地址、手动增量同步、冲突检查和远端撤回 | 已完成 |
| 4 | 异盘定时备份、恢复演练和容量提醒 | 待规划 |

## 项目维护

参阅[维护指南](CONTRIBUTING.md)和[更新日志](CHANGELOG.md)。仓库包含源码、依赖锁文件、测试和空图库预览图。GitHub Actions 在推送至 main 或创建拉取请求时执行构建与测试，不会执行部署。
