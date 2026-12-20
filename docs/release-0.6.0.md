## Chromier v0.6.0

- 左侧新增「任务」。按名称、环境和关键词查找，批量修改操作、内容和目标环境。可打开指定网址，或在 Google、Bing、百度和 DuckDuckGo 执行关键词搜索。
- 运行前展示执行次数和目标，运行时显示进度和失败原因。停止操作会取消剩余队列，已打开的标签继续保留。
- 内嵌 Chromium 增加按环境设置的模拟 GPS，以及 Pixel 8 和 Galaxy S23 移动网页测试模式。定位默认关闭，请求时由用户选择是否分享模拟坐标。未修改操作系统位置或网卡 MAC 地址。
- 顶部显示 IP、GPS、标签数量、内存、物理内存占比和磁盘使用。通过「测速」获取当前出口与 HTTPS 延迟。环境卡片也会刷新运行中浏览器的资源占用。

## 下载与升级

Apple 芯片 Mac 选 arm64，Windows x64 选 windows-x64。要使用模拟定位、设备模拟和内嵌工具栏，请下载不带 lite 的完整版并选择「内嵌 Chromium」。本机 Chrome 模式支持批量任务和管理器资源显示。

下载后对照 SHA256SUMS.txt。Mac 包使用临时签名，未公证。Windows 包未做发布者签名。升级前请备份并退出旧版，完整解压后启动。任务网址、关键词及模拟坐标保存在本机，避免填写凭据。

[使用指南](https://github.com/wenkesong-li/chromier/blob/v0.6.0/docs/guide.md) · [构建与验证](https://github.com/wenkesong-li/chromier/blob/v0.6.0/docs/build.md) · [网络组件来源](https://github.com/wenkesong-li/chromier/blob/v0.6.0/vendor/SOURCE)
