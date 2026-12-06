# 元海高

海林市高级中学校园探索项目，当前版本 3.0。支持第三人称角色、教学楼探索、交互门、昼夜、局域网房间、聊天与管理员指令，以及手持烟花棒、喷射烟花箱和升空礼花。

升空礼花支持球形、爱心、星形、2027、完整校徽、“前程似锦”祝福，以及双层、锦冠、闪星、游星十类，每类包含小、中、大、特大四档。小型 4 发约 10 秒，中型 8 发约 18 秒，大型 16 发约 30 秒，特大型 28 发约 45 秒。另有超长混合礼花，120 发约 3 分钟，穿插自然花型与主题图案。烟花采用疏密变化的燃放编排与多种自然花型，包含弯曲尾迹、独立余辉和双色转色。通过管理员指令领取，操作与示例见 [礼花说明](README_Android.md#升空礼花)。

3.0 恢复原有礼花和超长混合礼花的 2.5 编排与质感；双层、锦冠、闪星和游星仍可单独领取，并收敛了亮点与拖尾。

3.0 新增窜天猴、飞天水母、地面陀螺、七彩转轮、彩珠筒、鞭炮六种独立道具，以及自动／手动四季、冬景与飘雪。联机由房主统一气候，设置中可调烟火音量。原有礼花继续使用已恢复的 2.5 质感基准。

首次上传和开启网站请看 [上传 GitHub 与开启 Pages](00_上传GitHub与开启Pages.md)。

## 目录

- `docs/index.html` 为完整离线网页版，也是 GitHub Pages 的发布入口。
- `docs/` 已加入 iPhone 主屏幕安装与离线缓存，安装说明见 [iPhone 说明](webapp/README_iPhone.md)。
- `game/` 为网页源码、碰撞数据和 Three.js 依赖。
- `android/` 为 Android 应用与局域网服务源码及游戏资产。
- `desktop/` 为电脑局域网房间源码。
- `models/` 保存当前校园与蛋形角色的 Blender 文件。
- `toolchain/` 提供 Android 构建和签名脚本。

## GitHub Pages

仓库默认分支为 `main`。在仓库 Settings → Pages 选择 GitHub Actions 作为发布来源，之后推送 `main` 会运行 `.github/workflows/pages.yml`，发布 `docs/`。

Pages 网页可直接单机游玩。局域网服务运行在 Android 应用或电脑开房程序中。浏览器是否允许 HTTPS 页面访问局域网 HTTP 服务，取决于浏览器限制及房间配置。

## 本地运行与构建

直接用浏览器打开 `docs/index.html` 即可单机游玩。重新编译网页和 Android 的操作参见 [Android 说明](README_Android.md)，电脑开房参见 [电脑房间说明](desktop/README.md)。构建脚本需要 Python、esbuild，Android 还需要对应 SDK 和 Java 环境。签名密钥由维护者单独保存。

更新源码后应重新生成离线网页并更新 `docs/index.html`，再提交发布。

生成 iPhone 主屏幕版时运行 `py -3.12 tools/build_iphone.py --source /path/to/YuanHaiGao_Explore.html --output docs`，将生成的全部文件一起发布。

Three.js 的许可证位于 `game/vendor/three/LICENSE`。
