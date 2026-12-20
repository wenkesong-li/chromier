<p align="center"><img src="mark.svg" width="104" alt="Chromier 指纹图标"></p>

# Chromier

用一个中文桌面管理器打开多个独立的浏览器环境。每个环境可以有自己的浏览数据、启动网址、分组和代理。管理器使用 Tauri 与 Rust，默认调用本机 Google Chrome。完整版另带内嵌 Chromium，方便在地址栏旁查看当前出口。

[下载 v0.6.0](https://github.com/wenkesong-li/chromier/releases/tag/v0.6.0) · [使用与排障](docs/guide.md) · [开发与打包](docs/build.md) · [版本说明](docs/release-0.6.0.md)

## 下载

| 平台 | 完整版，含内嵌浏览器 | 轻量版，使用本机 Chrome |
| --- | --- | --- |
| macOS · Apple 芯片 | [arm64.zip](https://github.com/wenkesong-li/chromier/releases/download/v0.6.0/Chromier-0.6.0-arm64.zip) | [lite-arm64.zip](https://github.com/wenkesong-li/chromier/releases/download/v0.6.0/Chromier-0.6.0-lite-arm64.zip) |
| Windows · 64 位 x86 | [windows-x64.zip](https://github.com/wenkesong-li/chromier/releases/download/v0.6.0/Chromier-0.6.0-windows-x64.zip) | [lite-windows-x64.zip](https://github.com/wenkesong-li/chromier/releases/download/v0.6.0/Chromier-0.6.0-lite-windows-x64.zip) |

从发布页下载对应 ZIP 和 SHA256SUMS.txt。[校验文件](docs/build.md#校验下载)后解压。Mac 将 Chromier.app 移至应用程序目录。Windows 保留完整文件夹，运行顶层 Chromier.exe，需要 WebView2 运行时。macOS 使用本地临时签名，未经 Apple 公证。Windows 未做发布者签名。请遵守设备的安全策略。

## 第一次使用

1. 进入「代理与订阅」添加可信订阅、节点链接或 Clash YAML。想用本机出口可跳过此步。
2. 在「浏览器环境」新建环境，填写名称，选择浏览器和代理。要在浏览器顶部看评分和测速，请选完整版的「内嵌 Chromium」。
3. 启动环境。点击内嵌浏览器右上角的「测速」或毫秒数，等候检测完成。点击代理名或「直连」查看出口、评分依据与时间。
4. 回到管理器，可按环境或订阅批量检测。打开代理下拉框，用空格组合搜索词，点击「延迟」或评分列排序，按回车确认。
5. 进入左侧「任务」新建打开网址或搜索任务，选择目标环境。勾选多条任务可以统一编辑或批量运行。侧栏收起时可用顶部清单图标进入。
6. 要测试移动网页或指定坐标，先关闭环境，在编辑窗口选择内嵌 Chromium，再设置设备模拟与自定义 GPS。顶部资源栏会随标签变化自动刷新。

## 两种浏览模式

| 功能 | 本机 Google Chrome | 内嵌 Chromium |
| --- | --- | --- |
| 包类型 | 两种版本 | 完整版 |
| 登录状态、书签、历史 | 独立 Chrome 用户目录，支持 Chrome 自带功能 | 独立分区，内置书签、历史和下载管理 |
| 当前代理及评分 | 在管理器的环境卡片查看 | 管理器和浏览器顶部，可在当前会话重测 |
| 语言、时区、外观与隐私偏好 | 使用 Chrome 和系统设置 | 在环境设置中调整 |
| 任务 | 批量打开、搜索 | 批量打开、搜索 |
| 模拟定位与设备 | 使用浏览器原有设置 | 自定义经纬度、Pixel 8 或 Galaxy S23 |
| 资源占用 | 环境卡片 | 环境卡片及窗口顶部 |
| 窗口缩略图 | macOS 14 及以上可授权开启 | 支持 |

两个模式分别保存数据，切换后不会自动复制登录状态。Chromier 提供环境隔离和部分浏览偏好设置，无法保证设备指纹唯一或匿名。IP 纯净度是基于可用证据的估计，测速显示 HTTPS 响应延迟，单位为毫秒。

## 维护

- [使用指南](docs/guide.md)涵盖批量绑定、节点修改、评分公式、隐私和备份。
- [构建指南](docs/build.md)涵盖依赖、分平台打包、冒烟验证和发布检查。
- 网络组件与离线数据的来源和许可见 [sing-box](vendor/SOURCE)、[IPsum](vendor/DATA-NOTICE.txt) 和 [OpenASN](vendor/OpenASN-NOTICE.txt)。
- 报告问题时请附版本、系统、浏览模式、复现步骤与脱敏日志。请遮挡订阅链接、账号、密钥、真实 IP 和浏览内容。
