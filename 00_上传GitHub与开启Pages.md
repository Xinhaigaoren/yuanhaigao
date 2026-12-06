# 上传 GitHub 与开启 Pages

这是元海高 3.2 正式版的完整仓库目录，包含源码、当前 Blender 模型和 iPhone 主屏幕网页应用。发布网页已生成在 `docs/`。

## 1. 创建空仓库

在你的 GitHub 账号中新建仓库，名称可用 `yuanhaigao`。使用免费账号发布 Pages 时，仓库可见性选择 Public。创建时保持仓库为空，README、.gitignore 和许可证选项留空。项目已经提供 README 和 .gitignore。

复制新仓库的 HTTPS 地址，例如 `https://github.com/你的用户名/yuanhaigao.git`。

## 2. 推送当前电脑上的目录

当前目录已初始化 Git，默认分支为 `main`。用 `git status` 核对正式版改动。工作区有待发布的改动时，先执行 `git add -A` 和 `git commit -m "Release YuanHaiGao 3.2"`。然后在 PowerShell 中执行以下命令，将仓库地址替换成你自己的地址。

```powershell
Set-Location 'D:\海高\元海高\github-yuanhaigao'
git remote add origin https://github.com/你的用户名/yuanhaigao.git
git push -u origin main
```

Git 弹出 GitHub 登录窗口时，使用你在 Edge 中登录的账号完成授权。若 GitHub 账号已启用双因素验证，按登录页面提示操作。

如果你用的是整理后的 ZIP，将 ZIP 解压后进入包含 README.md、docs 和 game 的那一层目录，先执行以下命令，然后再执行上面的 remote 和 push 命令。

```powershell
git init -b main
git add .
git commit -m "Add YuanHaiGao 3.2"
```

首次提交若提示未设置姓名和邮箱，按 Git 提示设置 `user.name` 和 `user.email` 后重新执行提交。ZIP 版包含工程文件，当前电脑上的仓库还保留本地提交历史。

工程中最大的校园 GLB 约 57 MiB，使用 Git 客户端推送。GitHub 网页上传单文件上限为 25 MiB，普通 Git 推送单文件上限为 100 MiB，当前文件均在普通 Git 限制内。[GitHub 文件大小说明](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github)

## 3. 开启 GitHub Pages

1. 打开仓库的 Settings → Pages。
2. 在 Build and deployment 中，将 Source 选为 GitHub Actions。
3. 打开仓库 Actions，选择 Deploy GitHub Pages。如果首次推送的运行发生在 Pages 开启前，选择 Re-run all jobs，或点 Run workflow，分支选择 main。
4. 等 Deploy 成功，回到 Settings → Pages，点击 Visit site，即可取得玩家使用的正式版网址。

已配置的工作流会发布 `docs/`。之后向 `main` 推送更新，会再次发布。普通项目仓库网址通常为 `https://你的用户名.github.io/仓库名/`，最终以 Pages 页面显示的地址为准。[GitHub Pages 发布说明](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## 4. iPhone 玩家进入

用 Safari 打开 Pages 网址，点分享按钮，选择「添加到主屏幕」。若显示「作为网页 App 打开」，开启它。首次进入保持联网，在游戏设置中看到「离线资源已准备好」后，可以断网进入单机校园。

完整说明见 [iPhone 主屏幕版](webapp/README_iPhone.md)。当前版本仍待真实 iPhone 验证画面、内存占用与多点触控。

## 工程目录

| 位置 | 内容 |
| --- | --- |
| docs/ | 可直接发布的网页、安装图标与离线缓存 |
| .github/workflows/pages.yml | GitHub Pages 发布工作流 |
| game/ | 游戏源码、碰撞与场地数据、Three.js |
| models/ | 当前 v17 校园与蛋形角色的 Blender 文件 |
| android/ | Android 应用和房间服务器源码、模型资产 |
| desktop/ | 电脑局域网房间源码 |
| webapp/ | iPhone 安装与缓存源码、图标和说明 |
| tools/ | iPhone 网页打包与图标转换脚本 |
| toolchain/ | Android 构建与签名脚本 |

仓库的公开内容由本目录中的文件组成。历史模型和照片资料保存在原项目目录，安卓签名资料由维护者另外保管。
