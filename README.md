# Steam 家庭库透视 / Steam Family Library Owners

在 Steam 库里查看游戏和软件由哪些家庭成员持有、共有几份，并按成员筛选库内容。

See who owns each game or app in your Steam Family, how many copies there are, and filter your library by member.

本插件通过 **Millennium** 在 Steam 客户端中运行。使用前需要安装 Millennium；不需要开启 Steam 的 CEF 远程调试端口，也不需要让额外的注入器常驻。本项目不是 Valve 或 Millennium 的官方产品。

## 功能

- 在游戏列表及实际游戏卡片显示持有成员头像和份数；收藏夹预览卡不显示游戏角标。
- 在游戏或软件详情页显示家庭持有成员及份数；列表和卡片优先标注试玩版「Demo」，其次按 Steam 的免费标记或「免费游玩」商店标签显示「免费」，其余明确不支持家庭共享的项目显示「非共享」。商店标签仅辅助显示，不代表实时售价或许可状态。不可共享项目的详情页仅列出目前可确认的持有成员。
- 顶部成员控件显示各成员的游戏/软件数量。选择成员后默认按「总共持有」（并集）筛选；「共同持有」切换为交集，「全部」清空成员选择。筛选会作用于收藏夹及库主页“所有游戏”，并由 Steam 重新排列卡片。筛选本人或包含本人的并集时保留非 Steam 游戏。
- 详情面板采用紧凑布局，默认常驻于详情页。所有数值均可拖动滑条或直接输入，按回车或移开焦点保存，按 Esc 取消输入。左侧列表与游戏卡片的副本数字可分别开关，两处角标最多展示的头像数量也可分别设置。超出上限以 `+N` 标注，真实副本份数不被截断。

## 如何使用

启动 Steam 并打开“库”后，顶部会出现家庭成员筛选按钮。未选成员时显示全部游戏；点击成员头像后默认显示所选成员持有游戏的并集，再次点击头像可取消该成员。点击「共同持有」改为交集，再次点击可返回并集；点击「全部」清空所有成员选择。打开某个游戏或软件的详情页，可查看持有成员和份数。设置中的详情面板状态为「随封面滚动」「常驻于详情页」「不显示详情面板」。

数量和可共享状态来自当前 Steam 客户端可见的数据，不能替代 Steam 的实际借用或许可判定。对于不可共享项目，家庭共享接口可能无法完整显示其他成员是否也拥有它；未显示某位成员不代表该成员没有购买。

## 安装与更新

[下载插件](https://github.com/Haku-Kuusaku/steam-family-library-owners/releases) · [查看更新日志](CHANGELOG.md)

1. 从 [Millennium 官方网站](https://steambrew.app/)安装 Millennium。
2. 在 Releases 中展开对应版本的 Assets，下载 `com.familylens.steamlibrary.star`。Source code ZIP 是源码压缩包。
3. 完全退出 Steam，将 `.star` 文件放入 Steam 安装目录下的 `millennium/plugins/` 文件夹，然后重新启动 Steam，在 Millennium 的插件页面确认已启用。

更新时先退出 Steam，再用新版 `.star` 替换同名文件。卸载时可先在 Millennium 中禁用插件；若要移除文件，请退出 Steam 后删除该 `.star`，再重新启动 Steam。通过本仓库下载并手动安装不代表插件已获 Millennium 商店审核。

## 自行构建（可选）

希望从源码核验或构建插件？请参阅 [Millennium 工程说明](millennium/README.md)。构建时需要 Node.js 24 与 pnpm 11，产物为 `build-local/com.familylens.steamlibrary.star`。在 Steam 正在运行的电脑上打包可能触发插件热重载，建议先退出 Steam。

## 隐私与项目状态

插件使用 Steam 客户端可见的家庭成员和库数据来渲染界面，并将显示偏好保存在本机 Steam UI 的存储中。具体读取、写入和安全边界见[数据与权限说明](SECURITY.md)。Steam 或 Millennium 更新后，插件可能需要适配；v0.2.0 的开发环境为 Windows 版 Steam 与 Millennium v3.7.0。

开发过程中使用了 AI 辅助；公开源码和自动测试不等于独立安全审计。本仓库目前未提供 `LICENSE` 文件，如需复用、修改或再分发源码，请先取得授权。
