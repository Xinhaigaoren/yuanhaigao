# 元海高 iPhone 主屏幕版 2.6

适用于 Safari 的主屏幕网页应用，沿用元海高 2.6 的校园、角色、昼夜和烟花玩法，包含十类可选升空礼花、四档普通规格，以及约三分钟的超长混合礼花。建议使用 iOS 17 或更新版本。当前已完成打包与离线逻辑检查，仍需要在真实 iPhone 上验证画面、内存与多点触控。

## 安装

1. 将发布包中的全部文件放到同一 HTTPS 网站目录，保留文件之间的位置关系。GitHub Pages 可以直接发布此目录。
2. 用 iPhone 的 Safari 打开发布后的网址。
3. 点 Safari 分享按钮，选择「添加到主屏幕」。若显示「作为网页 App 打开」，请开启它。
4. 从主屏幕进入元海高，横放手机。在游戏设置里等待「离线资源已准备好」，之后可断网进入单机校园。

首次需要下载完整校园资源。离线缓存失败时，游戏设置会提供重试按钮。系统清理缓存、清除网站数据或更换网址后，需要重新联网保存。当前发布网址尚待 GitHub 连接和发布完成，直接打开本地 HTML 文件无法完成离线安装。

## 联机

由现有 2.6 安卓应用或电脑开房程序创建房间。iPhone 与房主连接同一 Wi-Fi，在 Safari 打开房主显示的局域网网址进入房间。该方式使用原有服务器的游戏页面与聊天、指令和烟花同步。iPhone 端暂由安卓或电脑开房，公开 HTTPS 页面跳转到局域网网址时可能转至 Safari。

## 更新

首次打开新版本时会下载更新，设置中会提示新版本已备好。关闭全部元海高窗口，再从主屏幕进入。更新流程保留当前游戏会话，之后启动再启用新缓存。

## 开发

主屏幕版由原有离线 HTML 加入安装元数据、图标与缓存文件生成，校园模型与游戏脚本沿用 2.6 版本。

```powershell
py -3.12 tools/build_iphone.py --source /path/to/YuanHaiGao_Explore.html --output docs
```

图标 PNG 已附在 webapp/icons 中。需要重新导出图标时，在 Windows 运行 tools/render_iphone_icons.ps1，将现有 Android 矢量图标导出为 PNG。

本发布包用于网站部署。生成独立 iOS 安装包和经 TestFlight 分发还需 Xcode 构建、签名及 Apple Developer Program。

Apple 官方安装说明 https://support.apple.com/en-lamr/guide/iphone/iphea86e5236/ios
