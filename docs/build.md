# 构建、验证和发布

[返回首页](../README.md) · [使用指南](guide.md)

> 本文供文可颂及其书面授权的发布维护人员使用。公开流程用于说明交付内容，阅读文档不授予构建权限。未经书面授权，禁止二次开发、商用、再分发，以及使用任何 AI 软件、模型、助手或智能体编译、修改、构建或打包 Chromier。详见[使用许可](../LICENSE)。独立第三方组件遵循各自原许可。

## 工程结构

- `Addons.tsx` 和 `src-tauri/src/addons.rs` 负责扩展快照、环境授权和脚本开关。安装目录为工作区的 `extensions/<id>`，授权保存在 `addons.json`。内嵌会话在网页加载前注册分配的扩展，工具栏与内嵌网页使用独立会话。
- `library.cjs` 单独校验脚本书签和普通导航地址。`main.cjs` 在主进程确认、重新核对目标标签后执行脚本。导入时不执行。
- `Update.tsx`、`src-tauri/src/update.rs` 和平台更新脚本负责更新检查、校验和安装。管理器内置更新公钥。安装目录与用户工作区分离。

- `ui.tsx`、`ProxyPicker.tsx`、`Tasks.tsx` 和 `style.css` 实现管理器、可搜索的代理列表和浏览器工具栏。修改源文件后运行 `npm run build`，不要直接修改生成的 ui.js 或 web-dist。
- `src-tauri/src/main.rs` 负责桌面窗口和命令分发。browser、network、bulk、storage、usage、tasks、audit 模块分别处理浏览器进程、代理、批量任务、工作区、资源、任务和出口检测。windows.rs 封装 Windows 系统调用。
- `main.cjs` 启动独立的 Electron 进程，`bridge.cjs` 和 `inspect-bridge.cjs` 提供受限接口。内嵌浏览器和管理器分别采集网络信息，评分规则集中于 `scoring.cjs`。
- `hardware.cjs` 在内嵌标签页创建时应用硬件读取限制，并过滤内存提示请求头。修改后检查 package.json 中的打包文件清单。
- `Fingerprints.tsx` 和 `privacyReport.ts` 负责检测队列、对比和隐私评分。`src-tauri/src/privacy.rs` 与 `diagnostic.html` 启动临时检测环境，`region.cjs` 负责解析地区。
- `mark.png` 是「指纹星球」原图，供项目首页和内嵌起始页使用。管理器通过构建脚本复制 256 像素的 `src-tauri/icons/icon.png`。macOS 使用 `icon.icns`，Windows 使用 `src-tauri/icons/icon.ico`，更新时请同步导出这三种资源。
- `vendor` 包含网络组件的许可和数据快照。平台可执行文件由准备脚本下载，SHA-256 不匹配时停止。更换版本时一并核对上游源码、许可、摘要和发布附件。

## 准备

使用对应架构的系统原生构建。准备 Node.js 24、npm、Rust stable 与 Cargo、Git、curl 和 tar。macOS 需 Apple 芯片、Xcode 命令行工具与系统签名工具。Windows x64 需 WiX 3.14.1（WIX 环境变量指向包含 bin 目录的安装根目录）、MSVC Rust 工具链、Visual Studio C++ 生成工具、Windows SDK、WebView2 运行时和 PowerShell。构建时会下载 npm、Cargo、Electron 和 sing-box 依赖。

在仓库根目录执行以下命令。

```sh
npm ci
npm run prepare:proxy
npm run check
npm run build
cargo check --locked --manifest-path src-tauri/Cargo.toml
```

## Mac 打包和检查

```sh
npm run pack
out="dist/$(node -p 'require("./package.json").version')"
codesign --verify --deep --strict "$out/mac-arm64/Chromier.app"
node scripts/smoke-engine.cjs "$out/mac-arm64/Chromier.app/Contents/Resources/Engine.app/Contents/MacOS/Chromier"
for file in "$out"/*arm64.zip; do unzip -tq "$file"; done
```

package.sh 编译管理器，将内嵌浏览器放到正式包的 Contents/Resources/Engine.app。脚本使用临时签名，验证仅能确认本地签名结构。需要组织签名与公证的分发场景须单独处理。

## Windows 打包和检查

在 PowerShell 7 中执行。

```powershell
npm run pack:win
./scripts/smoke-windows.ps1
```

`scripts/windows.ps1` 和 `scripts/msi.cjs` 从同一份 x64 应用目录生成 MSI 和 ZIP。MSI 使用固定 UpgradeCode，按当前用户安装到 LocalAppData 下的 Programs 目录。仅 ZIP 放置 `portable.flag`。启动时调用系统 PowerShell 创建当前用户的桌面和开始菜单链接，记录所在路径。两个包均包含 LICENSE.txt。

smoke-windows.ps1 在独立临时目录中检查网络组件、管理器窗口、工作区文件和内嵌引擎。两端的 `smoke-engine.cjs` 会检查管理器和内嵌引擎中的应用图标，并核对打包后的起始页 Logo 与原图是否一致。Windows 还会逐一检查两个 EXE 中的各尺寸图标。随后加载回环 HTTP 页面及临时 Manifest V3 内容脚本，要求脚本修改标记、页面回传成功、引擎发送 ready 和 JPEG 预览并正常退出。在一次性 Windows CI 中还会验证两个快捷方式的目标、MSI 安装、窗口启动、配置备份、修复、卸载和数据保留。自动检查不覆盖日常登录、真实代理认证、系统休眠或所有 Windows 设备。

GitHub Actions 的 Windows x64 工作流可手动运行，也在 main 的代码推送时运行。成功后下载 windows-x64 构建产物，解压外层归档获得 MSI 与 ZIP。若存在对应版本的发布草稿，工作流会校验并附加这两个文件。

## 手工验收

1. 使用独立测试目录和不含真实登录信息的空环境。确认窗口、资源统计和新图标正常。不要指向现有用户数据。
2. 分别启动本机 Chrome 与内嵌 Chromium，核对书签、历史和 Cookie 分离，关闭重开检查持久化。
3. 用受控节点验证直连、正常、认证失败、超时。筛选后批量测试，检查取消、重试和部分数据缺失时的显示。
4. 在统一设置与逐行设置中检查长名称、组合搜索、排序、回车和 Esc。修改节点后确认旧分数清除。
5. 在内嵌窗口点击测速，核对延迟单位、出口、分项与时间。缩小窗口检查按钮能否点击。关闭环境后确认对应进程和代理转发退出。
6. 创建两个仅访问本地测试页的任务，选择两个环境运行。核对四次请求、运行中环境的标签变化，编辑并保存搜索任务，验证中文和空格编码。
7. 在受控测试页核对定位拒绝和允许路径、设备型号、触摸和屏幕尺寸。切换环境检查数据隔离，新增标签后观察内存与磁盘刷新。
8. 打开「指纹检测中心」，分别验证默认和增强隐私模式、批量停止、分项对比及设置变更后的复测。检查临时进程与目录释放。
9. 用临时工作区验证[硬件隐私](guide.md#硬件隐私)。批量开启保护，再单独取消一个环境的图形限制。退出并重新打开管理器，检查两份设置和本机 Chrome 的引擎类型。对比主页面、子框架、专用 Worker 和本地请求头，确认未选项目保留默认读数。
10. 打开「关于我们」，核对版本、作者文可颂、作者主页和软件仓库。发布文档前仅使用无真实账号、订阅或出口信息的测试截图。
11. 用隔离工作区导入混合书签 HTML，检查去重、无效地址统计、脚本默认关闭、取消与确认、分组移动、批量删除、关闭重开及另一环境不可见。
12. 导入仅匹配本地测试页的扩展，检查多选启用、单个停用、运行中保护和卸载。测试启动图标、菜单和浏览器右上角入口。禁止在测试数据、截图及发布物中包含密钥、真实账号或验证链接。
13. 检查更新失败时保留原程序。按平台验证清单签名、安装包校验、安装方式匹配、配置快照及恢复。首次版本没有可供真实跨版本升级的新目标，后续版本发布时补测完整流程。

## 更新清单

在授权维护机上使用与 `src-tauri/src/update-key.txt` 对应的 Ed25519 私钥。默认读取用户主目录下的 `.config/chromier-release/update-ed25519.pem`，也可用 `CHROMIER_SIGNING_KEY` 指向受保护文件。私钥不得进仓库、安装包或公开附件，应另行离线备份。切换公钥需要设计可信迁移路径。

将同一版本的 Mac ARM64 ZIP、Windows x64 ZIP 和 MSI 放入对应 dist 版本目录，核对 CI 摘要后执行 `node scripts/sign-update.cjs`，将生成的 `update.json` 一并上传。读取方从 GitHub 最新正式版获取清单，验签后只接受更高的三段版本号，并核对当前平台文件名和 SHA-256。该签名独立于 Apple 公证和 Windows 发布者签名。

## 校验下载

Mac 在下载目录执行 `shasum -a 256 文件名.zip`，Windows PowerShell 执行 `Get-FileHash 文件名.zip -Algorithm SHA256`。将完整结果与发布页 SHA256SUMS.txt 中同名文件对应行比对。若不同，请停止使用并重新下载。校验值用于检查文件一致性，不能替代受信任的发布者签名。

## 发布清单

1. 同步 package.json、锁文件、Tauri 和 Cargo 版本，核对启动脚本、下载链接和版本说明。排除工作区、个人订阅、构建目录及凭据。
2. 确认两平台的构建均来自待发布代码，检查两个正式版 ZIP 能完整解压、MSI 可安装和卸载。检查 vendor、许可、数据文件和内嵌引擎。按 vendor/SOURCE 的提交准备对应的 sing-box 源码归档。
3. 在只含本次产物的目录执行 `shasum -a 256 *.zip *.msi *.tar.gz update.json > SHA256SUMS.txt`，再执行 `shasum -a 256 -c SHA256SUMS.txt`。
4. 创建 GitHub Release 草稿，上传两个 ZIP、MSI、网络组件源码、更新清单和校验清单，确认版本标签指向目标提交。发布后回读标签、发布状态和资产摘要，记录未验证的平台和签名状态。
