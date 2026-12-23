# 可选的 ECS 图片同步

MiniGallery 使用本地管理界面和独立的 SSH 上传账号。公网通过现有 HTTPS 站点的 `/gallery/` 提供图片，本机服务停止后已同步的图片仍可访问。无需映射本机 8760 端口。以下模板适用于一台 Linux 主机、一个默认图库和可分别设置的 SSH 主机和 HTTPS 图片前缀。

## 本机配置

在当前用户的 `~/.config/minigallery/` 中存放以下文件。目录权限为 700，私钥权限为 600。请将这些文件留在仓库外。

| 文件 | 用途 |
| --- | --- |
| remote.json | 可在图库设置中保存。例如 `{"host":"upload.example.org","port":22,"base":"https://img.example.org/gallery/"}` |
| upload / upload.pub | 独立的 Ed25519 客户端密钥对，公钥安装在服务器上 |
| known_hosts | 通过可信渠道核对过的服务器 SSH 主机公钥记录 |

使用系统 OpenSSH 客户端（/usr/bin/ssh）。首次配置时可以在本机运行以下命令，请勿覆盖已有密钥。

```sh
mkdir -p ~/.config/minigallery
chmod 700 ~/.config/minigallery
ssh-keygen -t ed25519 -f ~/.config/minigallery/upload
```

将 upload.pub 的内容交给服务器管理员安装。请由管理员从可信渠道提供服务器主机公钥，在 known_hosts 文件中按 OpenSSH 格式写入主机名、公钥类型和公钥正文。服务运行在非交互模式，必须能在当前用户会话中使用该密钥。服务忽略默认 SSH 配置。更换服务器时先核对主机指纹，再更新专用 known_hosts。

在「图库设置 → 服务器连接」填写 SSH 主机名或 IPv4（不含协议和路径）、SSH 端口和 HTTPS 公网前缀。连接测试读取受限账号的远端清单，不上传文件。保存会再次验证，失败时保留原配置。使用非默认端口时，known_hosts 应包含对应 [主机]:端口 的记录。

公网前缀留空会自动使用 https://主机/gallery/。如使用独立图片域名或自定义路径，请保证该前缀映射到服务器 gallery 目录，测试连接不会验证此映射。更换公网前缀只影响之后复制的新链接。切换服务器后重新检查待同步列表，迁移文件仍须手动确认。界面保存后立即生效，手动修改配置文件则需重启服务。

在「已发布」页打开「公网同步」会从服务器获取文件清单。自定义 `MINIGALLERY_ROOT` 的实例默认禁用同步，避免临时图库误操作真实站点。若要停用，在「服务器连接」点击「停用同步」。连接信息仍保存在本机，可重新验证并保存来启用。停用不会移除已公开的文件。

## Linux 接收端

1. 建立无 sudo 权限的系统用户和组 minigallery，禁用密码登录，使用 /bin/sh 执行强制命令。主目录 /home/minigallery 和 .ssh 由 root 管理。只安装专用上传公钥。
2. 将 [receiver.py](../deploy/receiver.py) 安装至 /usr/local/bin/minigallery-receive，由 root 持有，权限 755。它只使用 Python 3 标准库。在该用户的 .ssh/authorized_keys 中，将以下占位公钥替换成 upload.pub 内容，整条记录保持在一行。文件由 root 持有，对 minigallery 可读、不可写。

```text
restrict,command="/usr/bin/python3 -I /usr/local/bin/minigallery-receive" ssh-ed25519 <public-key> minigallery
```

3. 创建 /var/www/minigallery，由 root 持有，权限 755。以下三个子目录由 minigallery 持有，必须位于同一文件系统。

| 目录 | 权限 | 用途 |
| --- | --- | --- |
| gallery | 755 | 公开的 WebP 和 SVG 文件 |
| staging | 700 | 临时写入和文件锁 |
| withdrawn | 711 | 撤回归档，允许 Nginx 检查文件是否存在 |

4. 升级 SVG 支持时需同时替换 receiver.py 和 gallery.nginx，保留模板中的 MIME 类型、内容安全策略及路径限制。备份现有 Nginx 配置。检查站点是否已有 /gallery/ 路由。将 [gallery.nginx](../deploy/gallery.nginx) 中的 /var/www/example-blog/current 换成 Hugo 的实际站点根目录。将模板作为独立 include 加到 HTTPS server 块，运行 `nginx -t` 通过后再 reload。不要将整个 /var/www/minigallery 暴露为站点目录。
5. 用公开测试图检查上传、HTTPS 读取、撤回后 404、原有站点路径。回滚时移除该 include 并检查配置后重载，撤销上传公钥。回滚前请确认文章引用已迁移。

## 同步和撤回

「公网同步」比较本地发布副本、衍生图和 ECS 清单。清单仅含相对路径及 SHA-256 摘要。名称、标签、相册和原图留在本机。列表会逐个读取文件计算摘要，大图库的检查时间随总大小增加。

- 选择或搜索可限制待上传项。只有手动勾选后点击上传才发送图片。接收端按年月和 UUID 校验路径，限制 WebP 每张 16 MiB，SVG 每张 4 MiB，普通上传拒绝覆盖同名文件。批量上传中断后可刷新清单继续。
- 调整画质前请更新服务器上的 receiver.py。重新发布后，只有 ECS 文件与该图已记录的历史版本匹配时，才可勾选「待更新」并上传。接收端写入前再次核对旧摘要，使用原路径原子替换。若远端文件有变化，刷新后重新检查。更新不生成远端旧版备份。
- 已同步的图片可复制绝对 HTTPS 链接或 Markdown。同名不同内容或本地副本异常时，先检查文件来源，界面不会强制覆盖。
- 在同步窗口点击「撤回公网」，核对链接后确认。本机文件和发布状态保持不变。存在待更新或冲突时，以清单中的远端摘要核对，若远端内容已变化则拒绝撤回。仅公网保留的项目总会显示。服务将服务器文件移入非公开归档，仍占用磁盘空间。撤回不影响他人已保存的副本。
- 同路径的公网图片优先于 Hugo 导出文件。存在撤回归档时会阻止回退到 Hugo 的同名副本。仅通过 Hugo 部署且未上传至独立目录的图片须通过博客流程撤回。移除归档前检查是否仍有同路径的博客文件。
- 该账号的密钥可上传和撤回图片，应仅由可信的本机用户使用。管理端没有多用户身份验证。定期检查 ECS 剩余空间、HTTPS 证书续期及备份。
