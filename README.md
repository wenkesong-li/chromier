<p align="center"><img src="mark.png" width="104" alt="Chromier 指纹星球图标"></p>

# Chromier

用一个中文桌面管理器打开多个独立的浏览器环境。每个环境可以有自己的浏览数据、启动网址、分组和代理。管理器使用 Tauri 与 Rust，默认调用本机 Google Chrome。正式版同时提供内嵌 Chromium，方便在地址栏旁查看当前出口。

[下载 v1.3.1](https://github.com/wenkesong-li/chromier/releases/tag/v1.3.1) · [使用与排障](docs/guide.md) · [开发与打包](docs/build.md)

作者 [文可颂](https://github.com/wenkesong-li) · [作者的公开仓库](https://github.com/wenkesong-li?tab=repositories) · [Chromier 软件仓库](https://github.com/wenkesong-li/chromier)

**使用许可**　[源码可见，个人非商业使用](LICENSE)。未经书面授权，禁止二次开发、商用、再分发和使用 AI 软件或智能体编译、构建、打包本软件。独立第三方组件遵循其原许可。

## v1.3.1 新功能

- **批量测试纯净度和延迟**　「批量测纯净度」升级为「批量测试纯净度和延迟」，并发探测出口纯净度、HTTPS 中位数延迟与服务器 TCP 延迟，结果持久化回显（超时节点高亮提示），按延迟排序综合利用 HTTPS 与 TCP 测速数据。
- **一键剔除失效节点**　「代理与订阅」控制栏新增红色危险态「一键剔除失效节点」按钮，自动识别纯净度检测失败或 TCP 超时的节点，确认后一键清理并自动跳过已被环境绑定的节点，空来源自动移除。

## v1.3.0 新功能

- **拟真确定性指纹与防泄漏加固**　每个内嵌环境自动分配独立持久化指纹种子，支持一键随机生成自洽指纹（OS / 显卡 / CPU / 内存 / 分辨率），覆盖 Canvas、WebGL、AudioContext、ClientRects、字体度量与媒体设备脱敏；自动清洗默认 UA 中的非标准内核标识并补齐标准 3 品牌 Client Hints 与 `window.chrome`；本地代理隧道启用随机一次性鉴权、阻断代理侧私网访问与远程订阅 SSRF，断连时立即切断网络并关闭窗口。
- **Cookie 管理、克隆、标签与多窗口协同**　内嵌浏览器新增 Cookie 与存储侧栏（查看/搜索/单删、导入导出 JSON 与 Netscape `cookies.txt`、一键清空站点数据）、真实网站图标、DevTools 开关与多搜索引擎起始页；管理端新增环境完整克隆（可选含登录态）、在线编辑名称/分组/标签/备注、多窗口一键平铺与全部关闭、批量一对一分配独立代理与同 IP 共享告警、单节点删除、手动配置快照备份与一键恢复。
- **全局防窥与深浅色主题统一**　管理端与内嵌浏览器均支持一键防窥模式（隐藏缩略图、出口 IP、精确 GPS 与 Cookie 敏感值）；补齐内嵌浏览器工具栏与起始页深色模式，新增按内核/网络/状态筛选与多维度排序，扩展管理新增冲突权限拦截与风险分级提示。

## v1.2.0 新功能

- **书签管理**　右键书签栏新建书签或文件夹，支持批量移动、删除和 HTML 导入导出。导入脚本后需先为目标环境启用，再逐次确认运行。[书签操作](docs/guide.md#书签与脚本)
- **扩展管理**　将本地解压的扩展分配给指定内嵌环境，支持多选启用和停用。内嵌引擎仅支持部分扩展 API。需要 Chrome 网上应用店时请选择本机 Chrome。[扩展操作](docs/guide.md#扩展管理)
- **安装和更新**　Windows 新增 MSI 安装包，ZIP 首次启动创建快捷方式。关于页可检查更新，确认后校验签名及摘要，安装前备份配置。[升级与恢复](docs/guide.md#自动更新与恢复)

![扩展管理页面，勾选两个内嵌环境后可批量启用本地阅读助手](docs/images/addons.jpg)

| 批量管理书签 | 编辑脚本书签 | 当前窗口的扩展状态 |
| --- | --- | --- |
| [![勾选书签后选择移动或删除](docs/images/library.jpg)](docs/images/library.jpg) | [![可在编辑器中查看完整脚本](docs/images/script.jpg)](docs/images/script.jpg) | [![内嵌窗口列出本环境的扩展](docs/images/engine-addons.jpg)](docs/images/engine-addons.jpg) |

## 界面预览

![浏览器环境概览，左侧按分组切换，右侧卡片显示出口位置、纯净度和延迟](docs/images/workspace.jpg)

从左侧切换分组，点击卡片启动或切换窗口。图中「技术文档」正在运行，卡片下方显示这个环境的内存和磁盘占用，顶部显示整个工作区的用量。

![内嵌 Chromium 工具栏，包含代理、延迟、IP、模拟坐标、标签数、资源和书签](docs/images/toolbar.jpg)

| [代理与订阅](docs/guide.md#导入与检索代理) | [任务与批量执行](docs/guide.md#任务与批量执行) |
| --- | --- |
| [![勾选两个节点，比较网络类型、延迟与评分](docs/images/proxies.jpg)](docs/images/proxies.jpg) | [![勾选搜索和打开网址两条任务](docs/images/tasks.jpg)](docs/images/tasks.jpg) |
| [搜索与绑定代理](docs/images/picker.jpg) · [编辑节点](docs/images/proxy-edit.jpg) | [编辑搜索任务](docs/images/task-edit.jpg) · [核对执行次数](docs/images/task-run.jpg) |

| [IP 纯净度](docs/guide.md#测速与评分) | [批量跟随出口 IP](docs/guide.md#跟随出口-ip) |
| --- | --- |
| [![出口网络类型、位置、评分进度条和检测标记](docs/images/ip-report.jpg)](docs/images/ip-report.jpg) | [![同时设置 GPS、时区和网页语言](docs/images/follow.jpg)](docs/images/follow.jpg) |

以上为 v1.2.0 环境概览及 v1.1.0 的操作截图，使用演示环境和模拟网络数据。点击图片可看大图。更多示例见[新建环境](docs/guide.md#建立和管理环境)、[模拟定位](docs/guide.md#gps-与移动网页测试)、[批量跟随出口](docs/guide.md#跟随出口-ip)和[书签与历史](docs/guide.md#内嵌浏览器快捷键)。

## 硬件隐私实测（v1.1.0）

macOS 和 Windows 的应用图标、管理器侧栏与内嵌起始页统一使用「指纹星球」。在侧栏底部打开[关于我们](docs/images/about.jpg)，可以查看版本和项目链接。

在「浏览器环境」里选中已关闭的空间，点击「硬件隐私」，可分别限制 CPU 逻辑核数、设备内存估值和图形接口。只想改一个环境时，打开「编辑设置」即可。具体步骤见[硬件隐私](docs/guide.md#硬件隐私)。

![Chromier 侧栏与指纹检测中心，两个临时环境完成离线测试](docs/images/privacy-results.jpg)

图为 Apple 芯片 Mac 上的本地测试。「东京测试」只限制 CPU 和内存，得 84 分。「柏林隐私」同时开启图形保护和增强隐私，得 100 分。两组相差的 16 分来自 WebGL、Canvas 和 WebGPU。分数只覆盖检测中心列出的项目，无法保证匿名。查看[逐项读数与批量设置截图](docs/guide.md#硬件隐私)。

## 下载

以下均为正式版，包含内嵌 Chromium，也可使用已安装的 Google Chrome。

| 平台 | 正式版 |
| --- | --- |
| macOS · Apple 芯片 | [Chromier-1.3.1-arm64.zip](https://github.com/wenkesong-li/chromier/releases/download/v1.3.1/Chromier-1.3.1-arm64.zip) |
| Windows x64 · 安装版 | [Chromier-1.3.1-windows-x64.msi](https://github.com/wenkesong-li/chromier/releases/download/v1.3.1/Chromier-1.3.1-windows-x64.msi) |
| Windows x64 · 解压版 | [Chromier-1.3.1-windows-x64.zip](https://github.com/wenkesong-li/chromier/releases/download/v1.3.1/Chromier-1.3.1-windows-x64.zip) |

从发布页下载对应安装包和 [SHA256SUMS.txt](https://github.com/wenkesong-li/chromier/releases/download/v1.3.1/SHA256SUMS.txt)。[校验文件](docs/build.md#校验下载)后，Mac 解压并将 Chromier.app 移至应用程序目录。Windows 可双击 MSI 安装，或将 ZIP 完整解压到固定的可写目录，运行顶层 Chromier.exe。两种 Windows 包均需要 WebView2 运行时。macOS 使用本地临时签名，未经 Apple 公证。Windows 未做发布者签名。请遵守设备的安全策略。

## 第一次使用

1. 进入「代理与订阅」添加可信订阅、节点链接或 Clash YAML。想用本机出口可跳过此步。
2. 在「浏览器环境」新建环境，填写名称，选择浏览器和代理。要在浏览器顶部看评分和测速，请选择「内嵌 Chromium」。
3. 启动环境。点击内嵌浏览器右上角的「测速」或毫秒数，等候检测完成。点击代理名或「直连」查看出口、评分依据与时间。
4. 回到管理器，可按环境或订阅批量检测。打开代理下拉框，用空格组合搜索词，点击「延迟」或评分列排序，按回车确认。
5. 进入左侧「任务」新建打开网址或搜索任务，选择目标环境。勾选多条任务可以统一编辑或批量运行。侧栏收起时可用顶部清单图标进入。
6. 要测试移动网页或指定坐标，先关闭环境，在编辑窗口选择内嵌 Chromium，再设置设备模拟与自定义 GPS。顶部资源栏会随标签变化自动刷新。

## 指纹检测中心

在左侧打开「指纹检测中心」，选择单个空间或勾选多个空间。每个空间用两份临时数据核对存储隔离，比较网页与 Worker 的语言、时区和平台，检查 WebGL、Canvas、硬件参数及 WebRTC。本地隐私评分和 IP 纯净度分开显示。可展开分项得分对比和扣分依据。

「联网核对出口」默认关闭。内嵌环境可在「隐私偏好」开启「增强隐私」，也可在「批量」中选择「跟随出口 IP」匹配位置、时区和语言。详见[检测范围及限制](docs/guide.md#指纹检测中心)。

## 两种浏览模式

| 功能 | 本机 Google Chrome | 内嵌 Chromium |
| --- | --- | --- |
| 指纹检测 | 本机 Chrome 无头模式 | 内嵌引擎临时空间，支持增强隐私 |
| 硬件隐私 | 使用本机浏览器设置 | 支持单独和批量限制 CPU、内存、WebGL 与 WebGPU |
| 登录状态、书签、历史 | 独立 Chrome 用户目录，支持 Chrome 自带功能 | 独立分区，内置书签、历史和下载管理 |
| 当前代理及评分 | 在管理器的环境卡片查看 | 管理器和浏览器顶部，可在当前会话重测 |
| 语言、时区、外观与隐私偏好 | 使用 Chrome 和系统设置 | 在环境设置中调整 |
| 扩展 | 通过 Chrome 管理 | 通过管理器按环境分配本地解压扩展 |
| 脚本书签 | 由 Chrome 管理 | 默认关闭，按环境启用、逐次确认 |
| 任务 | 批量打开、搜索 | 批量打开、搜索 |
| 模拟定位与设备 | 使用浏览器原有设置 | 自定义经纬度、Pixel 8 或 Galaxy S23 |
| 资源占用 | 环境卡片 | 环境卡片及窗口顶部 |
| 窗口缩略图 | macOS 14 及以上可授权开启 | 支持 |

两个模式分别保存数据，切换后不会自动复制登录状态。Chromier 提供环境隔离和部分浏览偏好设置，无法保证设备指纹唯一或匿名。IP 纯净度是基于可用证据的估计，测速显示 HTTPS 响应延迟，单位为毫秒。

## 参考项目

| 项目 | 在设计中参考的内容 |
| --- | --- |
| [Safarier](https://github.com/Cd1s/safarier) | 用侧栏组织环境、代理和订阅的操作流程 |
| [Ego Lite](https://github.com/citrolabs/ego-lite) | 空间概览、窗口预览和收起侧栏后的布局 |
| [Donut Browser](https://github.com/donutbrowser/donutbrowser) | 多环境管理和桌面端架构的方案对比 |

感谢以上项目提供的设计思路。Chromier 的实际依赖及许可信息见下方维护说明。

## 官方维护与反馈

- [使用指南](docs/guide.md)涵盖批量绑定、节点修改、评分公式、隐私和备份。
- [构建指南](docs/build.md)涵盖依赖、分平台打包、冒烟验证和发布检查。
- 网络组件与离线数据的来源和许可见 [sing-box](vendor/SOURCE)、[IPsum](vendor/DATA-NOTICE.txt) 和 [OpenASN](vendor/OpenASN-NOTICE.txt)。
- 报告问题时请附版本、系统、浏览模式、复现步骤与脱敏日志。请遮挡订阅链接、账号、密钥、真实 IP 和浏览内容。
