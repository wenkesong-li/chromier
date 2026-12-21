# 构建、验证和发布

[返回首页](../README.md) · [使用指南](guide.md)

## 工程结构

- `ui.tsx`、`ProxyPicker.tsx`、`Tasks.tsx` 和 `style.css` 实现管理器、可搜索的代理列表和浏览器工具栏。修改源文件后运行 `npm run build`，不要直接修改生成的 ui.js 或 web-dist。
- `src-tauri/src/main.rs` 负责桌面窗口和命令分发。browser、network、bulk、storage、usage、tasks、audit 模块分别处理浏览器进程、代理、批量任务、工作区、资源、任务和出口检测。windows.rs 封装 Windows 系统调用。
- `main.cjs` 启动独立的 Electron 进程，`bridge.cjs` 和 `inspect-bridge.cjs` 提供受限接口。内嵌浏览器和管理器分别采集网络信息，评分规则集中于 `scoring.cjs`。
- `hardware.cjs` 在内嵌标签页创建时应用硬件读取限制，并过滤内存提示请求头。修改后检查 package.json 中的打包文件清单。
- `Fingerprints.tsx` 和 `privacyReport.ts` 负责检测队列、对比和隐私评分。`src-tauri/src/privacy.rs` 与 `diagnostic.html` 启动临时检测环境，`region.cjs` 负责解析地区。
- `mark.png` 是「指纹星球」原图，供项目首页和内嵌起始页使用。管理器通过构建脚本复制 256 像素的 `src-tauri/icons/icon.png`。macOS 使用 `icon.icns`，Windows 使用 `src-tauri/icons/icon.ico`，更新时请同步导出这三种资源。
- `vendor` 包含网络组件的许可和数据快照。平台可执行文件由准备脚本下载，SHA-256 不匹配时停止。更换版本时一并核对上游源码、许可、摘要和发布附件。

## 准备

使用对应架构的系统原生构建。准备 Node.js 24、npm、Rust stable 与 Cargo、Git、curl 和 tar。macOS 需 Apple 芯片、Xcode 命令行工具与系统签名工具。Windows x64 需 MSVC Rust 工具链、Visual Studio C++ 生成工具、Windows SDK、WebView2 运行时和 PowerShell。构建时会下载 npm、Cargo、Electron 和 sing-box 依赖。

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

scripts/windows.ps1 仅生成一个正式版便携 ZIP。smoke-windows.ps1 在独立临时目录中检查网络组件、管理器窗口、工作区文件和内嵌引擎。两端的 `smoke-engine.cjs` 会检查管理器和内嵌引擎中的应用图标，并核对打包后的起始页 Logo 与原图是否一致。Windows 还会逐一检查两个 EXE 中的各尺寸图标。随后等待 ready，收到 JPEG 预览后要求进程正常退出。自动检查不覆盖日常登录、真实代理认证、系统休眠或所有 Windows 设备。

GitHub Actions 的 Windows x64 工作流可手动运行，也在 main 的代码推送时运行。成功后下载 windows-x64 构建产物，解压外层归档获得一个可分发 ZIP。若存在对应版本的发布草稿，工作流会校验并附加 Windows 正式包。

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

## 校验下载

Mac 在下载目录执行 `shasum -a 256 文件名.zip`，Windows PowerShell 执行 `Get-FileHash 文件名.zip -Algorithm SHA256`。将完整结果与发布页 SHA256SUMS.txt 中同名文件对应行比对。若不同，请停止使用并重新下载。校验值用于检查文件一致性，不能替代受信任的发布者签名。

## 发布清单

1. 同步 package.json、锁文件、Tauri 和 Cargo 版本，核对启动脚本、下载链接和版本说明。排除工作区、个人订阅、构建目录及凭据。
2. 确认两平台的构建均来自待发布代码，检查两个正式版 ZIP 能完整解压。检查 vendor、许可、数据文件和内嵌引擎。按 vendor/SOURCE 的提交准备对应的 sing-box 源码归档。
3. 在只含本次产物的目录执行 `shasum -a 256 *.zip *.tar.gz > SHA256SUMS.txt`，再执行 `shasum -a 256 -c SHA256SUMS.txt`。
4. 创建 GitHub Release 草稿，上传 ZIP、网络组件源码及校验清单，确认版本标签指向目标提交。发布后回读标签、发布状态和资产摘要，记录未验证的平台和签名状态。
