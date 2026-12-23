# 维护指南

## 本地开发

使用 Node.js 24.12 或更高的 24.x 版本。在仓库根目录执行以下命令，使用一次性图库和独立端口预览。更改前端后重新构建，更改服务端后重新启动。

```sh
npm ci
npm run build
npm test
python3 -m unittest discover -s test
MINIGALLERY_ROOT="$(mktemp -d)" PORT=18760 npm start
```

在浏览器打开 [测试图库](http://127.0.0.1:18760/)。界面的博客导出仍指向当前用户的 `~/Blog`。测试导出请使用自动化测试中的临时 Hugo 目录。

## 代码组织

| 位置 | 职责 |
| --- | --- |
| src/ | React 界面、样式、共享类型和 Markdown 格式 |
| server/app.ts | 本机访问限制、API、静态文件 |
| server/store.ts | SQLite、文件存储、图片处理与状态转换 |
| server/export.ts | Hugo 导出及文件冲突检查 |
| server/remote.ts、deploy/ | 同步清单、SSH 传输、受限接收端和 Nginx 模板 |
| scripts/ | 数据库快照、命令行导出和 macOS 服务管理 |
| test/ | 使用临时目录运行的自动化测试 |

## 提交前检查

- 按功能拆分提交。变更依赖时同时提交 package.json 和 package-lock.json。
- 为行为变化补充测试。涉及数据库结构时提供已有图库的迁移方案，在测试副本上验证升级和恢复。
- 执行 `npm run build`、`npm test` 和 `git diff --cached --check`。macOS 专属功能需要在 Mac 上额外验证。
- 在 README 中同步使用方式，将面向用户的变化记录在 CHANGELOG 的「未发布」小节。发布版本时再归档。
- 检查暂存文件和提交者邮箱。图库、个人照片、数据库、日志和密钥应保存在仓库外。示例截图只使用空图库或可公开的测试素材。
