# Steam 家庭库透视 / Steam Family Library Owners

[![Steam 家庭库透视，查看游戏持有者和份数，按成员筛选](assets/screenshots/cover.png)](assets/screenshots/cover.png)

[下载插件 / Download](https://github.com/Haku-Kuusaku/steam-family-library-owners/releases) · [安装与更新](#安装与更新) · [更新日志](CHANGELOG.md)

**家庭里谁有这款游戏？一共有几份？** 浏览 Steam 库时，游戏和软件的列表项与封面会显示持有者头像和份数。打开详情页，还能查看 Steam 提供的持有者名单。

想找两个人都有的游戏？在顶栏选中两人的头像，再点「共同持有」。只选头像时，会显示两人中任意一人持有的游戏。

**Steam Family Library Owners** is a community-made Millennium plugin. See who owns each game or app and how many copies your Steam Family has, right in your Steam Library. Select members to see titles owned by any of them, or choose **共同持有** to see only titles they all own.

本插件通过 **Millennium** 在 Steam 客户端中运行，无需开启 CEF 远程调试端口或额外运行常驻注入器。本项目由社区开发，与 Valve 和 Millennium 官方无隶属关系。

## 查看持有者和份数

左侧游戏列表和封面右上角的头像表示谁持有这款游戏或软件，旁边的数字表示份数。头像超过显示上限时，`+N` 表示另有 N 位持有者，份数仍按实际数量显示。收藏夹预览不显示角标。

[![Steam 库主页，左侧游戏列表和「最近游戏」卡片显示持有者头像与份数，右上角可按家庭成员筛选](assets/screenshots/library.png)](assets/screenshots/library.png)

打开详情页即可查看成员名单。下图中，家庭库里有 3 份 Aseprite，分别由 3 位成员持有。

![Aseprite 详情页右上角的持有者名单](assets/screenshots/owners.png)

试玩版标为「Demo」。其他项目根据 Steam 的免费标记或「免费游玩」标签显示「免费」，其余明确不支持家庭共享的项目显示「非共享」。商店标签仅供参考，实际借用权限以 Steam 为准。不可共享项目可能只显示部分持有者。

## 按成员筛选

顶栏头像下方显示每位成员持有的游戏和软件数量。点击头像选中成员，再次点击即可取消。

- **选择多位成员**时，默认显示其中任意一人持有的游戏（并集）。
- **共同持有**只显示所有已选成员都拥有的游戏（交集）。再次点击可返回并集。
- **全部**清空成员选择并恢复完整列表。

筛选会同步更新收藏夹和库主页的「所有游戏」，Steam 会自动重排卡片。单独选择自己或在并集中包含自己时，非 Steam 游戏也会保留。

## 自定义显示

点击顶栏右侧的齿轮，可让详情面板随封面滚动、常驻于详情页或隐藏。左侧列表和游戏卡片可分别设置头像上限和是否显示份数。

![家庭库透视显示设置，可调节面板位置、吸附间距、不透明度和头像上限](assets/screenshots/settings.png)

数值可拖动滑条调整，也可直接输入。按回车或移开焦点保存，按 Esc 取消输入。

## 安装与更新

[下载插件](https://github.com/Haku-Kuusaku/steam-family-library-owners/releases) · [查看更新日志](CHANGELOG.md)

1. 从 [Millennium 官方网站](https://steambrew.app/)安装 Millennium。
2. 在 Releases 中展开对应版本的 Assets，下载 `com.familylens.steamlibrary.star`。Source code ZIP 是源码压缩包。
3. 完全退出 Steam，将 `.star` 文件放入 Steam 安装目录下的 `millennium/plugins/` 文件夹，然后重新启动 Steam，在 Millennium 的插件页面确认已启用。

更新时先退出 Steam，再用新版 `.star` 替换同名文件。卸载时可先在 Millennium 中禁用插件；若要移除文件，请退出 Steam 后删除该 `.star`，再重新启动 Steam。通过本仓库下载并手动安装不代表插件已获 Millennium 商店审核。

## 自行构建（可选）

希望从源码核验或构建插件？请参阅 [Millennium 工程说明](millennium/README.md)。构建时需要 Node.js 24 与 pnpm 11，产物为 `build-local/com.familylens.steamlibrary.star`。在 Steam 正在运行的电脑上打包可能触发插件热重载，建议先退出 Steam。

## 隐私与项目状态

插件使用 Steam 客户端可见的家庭成员和库数据来渲染界面，并将显示偏好保存在本机 Steam UI 的存储中。具体读取、写入和安全边界见[数据与权限说明](SECURITY.md)。Steam 或 Millennium 更新后，插件可能需要适配；v0.2.1 的开发环境为 Windows 版 Steam 与 Millennium v3.7.0。

开发过程中使用了 AI 辅助；公开源码和自动测试不等于独立安全审计。本仓库目前未提供 `LICENSE` 文件，如需复用、修改或再分发源码，请先取得授权。
