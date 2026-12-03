# wallpaper-ui

让 Claude Code 的终端界面整体跟着壁纸换颜色，并把会话信息画成图。
Linux 上颜色来自自己写的壁纸画廊；Mac 上来自当前桌面壁纸（或手动指定一个颜色）。

## 效果

- **欢迎区**：Clawd 按壁纸色上下渐变重画，会眨眼、挥手、流光；右边是版本、模型 · 套餐、目录。
- **状态栏两行**：模型、目录、分支、时长、干活时的波形 │ 上下文曲线和占用 │ 5h、7d 额度条和重置倒计时 │ 估算费用 │ 提示缓存冷热。
- **干活那一行**：`✽ Crunching… (12s · ↓ 1.2k tokens · 思考中 · high)`，星形和流光换成壁纸色。
- **你发的消息**：左边一条主色竖条。
- **工具调用行**：前面一个主色图标（Bash ❯、Read ◉、Edit ✎、Write ✚、搜索 ⌕、网页 ⊕、子代理 ◆、MCP ⬡），跑完右边写耗时。
- **代码块**：上下两条主色细线，顶上写「语言 · 行数」。
- **正在播放**（只在 Linux，靠 MPRIS）：输入框上方「♪ 歌名 — 歌手」和律动条。
- **回合结束行**、**/dash 仪表盘**（上下文、工具直方图、回合耗时、额度）。
- **其余所有颜色**：代码高亮、diff 增删、成功 ✓、警告、用量条、权限模式、你消息的底色、正文字色……都由终端调色板决定，调色板整套从壁纸色派生，见下面「原理」。

## 原理（修改流程）

插件能重画的地方（欢迎区、状态栏、工具行等）直接用壁纸色画。插件够不着的地方（← 子代理列表、/usage、diff、语法高亮……）
用的是 Claude Code 的主题色，所以做了两步：

1. Claude Code 主题设成 **`dark-ansi`**：它不用自己的固定颜色，全部取终端的 16 色调色板。
2. 终端（Ghostty）的 16 色调色板**整套从壁纸色派生**（`terminal/wallpaper_term.py` 生成 `~/.config/ghostty/themes/wallpaper`）：

| 调色板格 | Claude Code 里用在 | 派生方式 |
|---|---|---|
| 9 亮红 | Clawd、主色、diff 删除行号、报错 | 壁纸主色 |
| 11 亮黄 | auto mode 等权限模式 | 邻近色相 |
| 3 黄 | /usage 用量条、警告字 | 主色往暖色偏 ~15° |
| 10 亮绿 / 2 绿 | 成功 ✓、diff 新增行 | 主色往冷色偏、更亮 |
| 1 红 | 报错、diff 删除 | 主色往红色偏、更深更艳 |
| 4/12、5/13、6/14 | 代码高亮（关键字、函数名、字符串……） | 主色的几个邻近色相 |
| 8 亮黑 | 你发的消息的底色 | 带壁纸色调的深灰 |
| 0、7、15、正文字色 | 灰阶和文字 | 带壁纸色调 |
| 背景、光标、选区 | — | 很深的壁纸色、主色、中深壁纸色 |

每种颜色在背景上的对比度都 ≥ 4.5（有测试），增删两色在任何壁纸下都分得开。灰色壁纸得到一套灰。

## 在 Mac 上装

需要：[Ghostty](https://ghostty.org)、Claude Code、`python3`（`xcode-select --install` 自带）。

```sh
git clone https://github.com/Fingxing2025/claude-code-wallpaper-ui.git ~/claude-code-wallpaper-ui
cd ~/claude-code-wallpaper-ui
python3 terminal/wallpaper_term.py          # 取当前壁纸色，生成 Ghostty 主题和 ~/.config/wallpaper-ui/color.json
```

第一次跑时 macOS 会问「是否允许 Ghostty 控制 System Events」，选允许，否则读不到壁纸（只会退回默认薰衣草灰）。
想固定一个颜色：`python3 terminal/wallpaper_term.py --color '#7a3b5b'`；改回跟壁纸：`--follow`。

然后手动改三处配置（脚本不碰你的配置文件）：

**1. Ghostty 用这个主题。** 在 `~/.config/ghostty/config`（没有就新建；或 `~/Library/Application Support/com.mitchellh.ghostty/config`）里写一行，原来的 `theme = …` 删掉：

```
theme = wallpaper
```

在 Ghostty 里按 `⌘⇧,` 重载配置。

**2. Claude Code 用 dark-ansi 主题。** 在 Claude Code 里输入 `/theme`，选 **Dark mode (ANSI colors only)**。
（或在 `~/.claude/settings.json` 里加 `"theme": "dark-ansi"`。）

**3. 每个会话都加载本插件。** 在 `~/.claude/settings.json` 的 `env` 里加（路径换成你 clone 的位置，要写绝对路径）：

```json
{
  "env": {
    "CLAUDE_CODE_PLUGIN_DIRS": "/Users/你的用户名/claude-code-wallpaper-ui"
  }
}
```

开一个新的 `claude` 会话就能看到效果。

### 换壁纸后自动跟着变（可选）

脚本只在你运行时取一次色。想换壁纸后自动变色，自己加一个 launchd 任务，每分钟跑一次（壁纸没换时只问一下壁纸路径，不缩图，几乎不占资源）。
新建 `~/Library/LaunchAgents/com.wallpaper-ui.term.plist`，路径换成你的：

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.wallpaper-ui.term</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/bin/python3</string>
    <string>/Users/你的用户名/claude-code-wallpaper-ui/terminal/wallpaper_term.py</string>
  </array>
  <key>StartInterval</key><integer>60</integer>
  <key>RunAtLoad</key><true/>
</dict>
</plist>
```

```sh
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.wallpaper-ui.term.plist   # 启用
launchctl bootout   gui/$(id -u) ~/Library/LaunchAgents/com.wallpaper-ui.term.plist   # 停用
```

插件每 3 秒读一次 `color.json`，状态栏、Clawd 这些会自己变；Ghostty 的调色板在 Mac 上要按 `⌘⇧,` 重载（或新开窗口）才换。

### 卸载

删掉 `env` 里那一行、`/theme` 换回原来的主题、Ghostty 配置换回原来的 `theme`，停用上面的 launchd 任务（如果装了）。

## 在 Linux 上

桌面美化的 `desk.py` 已经在换壁纸时生成 Ghostty 主题并用 D-Bus 让 Ghostty 重载，不用跑脚本；
只需要上面的第 2、3 步（插件路径换成 Linux 上的位置）。没有桌面美化时，也可以照 Mac 的方式手动跑脚本。

## 开发

- 插件：`hooks/register.tsx`，测试 `claude plugin test .`，类型检查 `tsc -p .`，校验 `claude plugin validate .`。
- 取色脚本：`python3 -m unittest discover terminal`。
- 插件读颜色的顺序：`~/.local/share/wallpaper-gallery/state.json`（画廊）→ `~/.config/wallpaper-ui/color.json`（脚本写的）→ 默认薰衣草灰。
