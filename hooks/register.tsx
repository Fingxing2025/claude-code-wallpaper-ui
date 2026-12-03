// wallpaper-ui：Claude Code 跟着壁纸画廊换颜色，并把会话信息画成图。
//
// 颜色来源和桌面美化里的 desk_theme.py 一致：
//   ~/.local/share/wallpaper-gallery/state.json → styles[current].color
// 每 3 秒看一眼这个文件和会话数据，变了才重画。终端里画的地方：
//   欢迎卡片 · 两行状态栏（干活时有流动波形）· 回合结束行 · /dash 仪表盘面板
// 桌面版 app 另收一套同色系主题。不写死任何主色。

import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, ThemeSetArgs, Timer } from 'claude-code'

import { makeColors } from './make-colors.js'
import type { ClawdPose, Limit, NowPlaying, Palette, Stats, TurnRecord, Usage } from '../types'

const paletteAtom = atom({ plugin: 'wallpaper-ui', key: 'palette' } as const, null)
const usageAtom = atom({ plugin: 'wallpaper-ui', key: 'usage' } as const, null, { shape: 'usage-2' })
const EMPTY_STATS: Stats = { history: [], tools: {}, turns: [] }
const statsAtom = atom({ plugin: 'wallpaper-ui', key: 'stats' } as const, EMPTY_STATS, { shape: 'stats-1' })
const frameAtom = atom({ plugin: 'wallpaper-ui', key: 'frame' } as const, 0)
const nowPlayingAtom = atom({ plugin: 'wallpaper-ui', key: 'nowPlaying' } as const, null, { shape: 'np-1' })
const musicFrameAtom = atom({ plugin: 'wallpaper-ui', key: 'musicFrame' } as const, 0)
const clawdAtom = atom({ plugin: 'wallpaper-ui', key: 'clawd' } as const, { blink: false, arm: 0, shine: -1 }, { shape: 'clawd-1' })

const PANE = 'wallpaper-dash'

/** Clawd，和 Claude Code 欢迎 Logo 里的一样，三行、每行 9 格 */
export const CLAWD = [' ▐▛███▜▌ ', '▝▜█████▛▘', '  ▘▘ ▝▝  ']

/** 按姿势出三行：blink 闭眼；arm 0 放下、1 半举、2 举高（右手） */
export function clawdRows(pose: ClawdPose): string[] {
  const eyes = pose.blink ? ' ▐█████▌' : ' ▐▛███▜▌'
  const hand = pose.arm === 1 ? '▗' : pose.arm === 2 ? '▝' : ' '
  return [eyes + hand, pose.arm === 0 ? '▝▜█████▛▘' : '▝▜█████▛ ', '  ▘▘ ▝▝  ']
}

const REST: ClawdPose = { blink: false, arm: 0, shine: -1 }

/** 一次小动作的逐帧姿势（每帧 100ms） */
export function burst(kind: 'blink' | 'shine' | 'wave'): ClawdPose[] {
  if (kind === 'blink') return [{ ...REST, blink: true }, { ...REST, blink: true }, REST]
  if (kind === 'shine') return [...Array.from({ length: 14 }, (_, i) => ({ ...REST, shine: i / 13 })), REST]
  const wave: ClawdPose[] = []
  for (let i = 0; i < 4; i++) wave.push({ ...REST, arm: 1 }, { ...REST, arm: 2 }, { ...REST, arm: 2 }, { ...REST, arm: 1 })
  return [...wave, REST]
}
const NEUTRAL = '#8c86a6' // 还没应用过壁纸时的柔和薰衣草灰，同 desk_theme.NEUTRAL
const HEX = /^#[0-9a-fA-F]{6}$/
const LEVELS = '▁▂▃▄▅▆▇█'

// ---------- 颜色：移植自 desk_theme.palette() ----------

type Rgb = [number, number, number]

const toRgb = (hex: string): Rgb => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) as Rgb

const toHex = ([r, g, b]: Rgb) =>
  '#' + [r, g, b].map(c => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, '0')).join('')

function rgbToHls([r, g, b]: Rgb): Rgb {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, l, 0]
  const d = max - min
  const s = l <= 0.5 ? d / (max + min) : d / (2 - max - min)
  const rc = (max - r) / d
  const gc = (max - g) / d
  const bc = (max - b) / d
  let h = r === max ? bc - gc : g === max ? 2 + rc - bc : 4 + gc - rc
  h = (((h / 6) % 1) + 1) % 1
  return [h, l, s]
}

function hlsToRgb(h: number, l: number, s: number): Rgb {
  if (s === 0) return [l, l, l]
  const m2 = l <= 0.5 ? l * (1 + s) : l + s - l * s
  const m1 = 2 * l - m2
  const v = (hue: number) => {
    hue = ((hue % 1) + 1) % 1
    if (hue < 1 / 6) return m1 + (m2 - m1) * hue * 6
    if (hue < 0.5) return m2
    if (hue < 2 / 3) return m1 + (m2 - m1) * (2 / 3 - hue) * 6
    return m1
  }
  return [v(h + 1 / 3), v(h), v(h - 1 / 3)]
}

const shade = (h: number, l: number, s: number) => toHex(hlsToRgb(h, l, s))

export function palette(color: string | null): Palette {
  const base = color ?? NEUTRAL
  const [h, , s] = rgbToHls(toRgb(base))
  const gray = s < 0.08 // 灰色壁纸保持灰，不随机冒出一个色相
  const vivid = gray ? s : Math.max(s, 0.62)
  return {
    base,
    accent: shade(h, 0.72, vivid),
    accent2: shade((h + 0.07) % 1, 0.76, vivid),
    light: shade(h, 0.92, gray ? s : Math.max(s, 0.7)),
    deep: shade(h, 0.085, gray ? s : Math.min(Math.max(s, 0.25), 0.4)),
    mid: shade(h, 0.3, gray ? s : Math.min(Math.max(s, 0.3), 0.45)),
  }
}

/** 两色之间按 t 插值，用来做渐变。 */
export function mix(a: string, b: string, t: number) {
  const [r1, g1, b1] = toRgb(a)
  const [r2, g2, b2] = toRgb(b)
  const k = Math.min(1, Math.max(0, t))
  return toHex([r1 + (r2 - r1) * k, g1 + (g2 - g1) * k, b1 + (b2 - b1) * k])
}

// ---------- 桌面版 app 的主题（终端不画主题，这部分只在桌面/手机端生效） ----------

export function desktopLook(base: string): { look: ThemeSetArgs | null; blocker?: string } {
  const [h, , s0] = rgbToHls(toRgb(base))
  const gray = s0 < 0.08
  const s = (want: number) => (gray ? s0 : want)
  const { theme, problems } = makeColors({
    label: 'Wallpaper',
    roles: {
      accent: shade(h, 0.6, s(0.62)),
      danger: '#d0505a',
      success: '#4fa36b',
      warning: '#c99a2e',
      pro: shade((h + 0.12) % 1, 0.62, s(0.5)),
    },
    light: {
      gray: {
        anchors: {
          'surface-0': shade(h, 0.925, s(0.3)),
          'surface-1': shade(h, 0.955, s(0.35)),
          'surface-2': shade(h, 0.98, s(0.4)),
          'text-primary': shade(h, 0.13, s(0.25)),
          'text-secondary': shade(h, 0.28, s(0.18)),
          'text-muted': shade(h, 0.38, s(0.14)),
        },
      },
    },
    dark: {
      gray: {
        anchors: {
          'surface-0': shade(h, 0.085, s(0.3)),
          'surface-1': shade(h, 0.115, s(0.26)),
          'surface-2': shade(h, 0.145, s(0.22)),
          'surface-3': shade(h, 0.17, s(0.2)),
          'text-primary': shade(h, 0.93, s(0.25)),
          'text-secondary': shade(h, 0.8, s(0.18)),
          'text-muted': shade(h, 0.66, s(0.14)),
        },
      },
    },
  })
  const blocker = problems.find(line => line.startsWith("Desktop won't paint"))
  return blocker ? { look: null, blocker } : { look: { colors: theme } }
}

// ---------- 小图形 ----------

/** 工具 → 图标 */
export function toolIcon(tool: string) {
  if (tool.startsWith('mcp__')) return '⬡'
  const icons: Record<string, string> = {
    Bash: '❯', BashOutput: '❯', KillShell: '❯', Read: '◉', Edit: '✎', MultiEdit: '✎', NotebookEdit: '✎', Write: '✚',
    Grep: '⌕', Glob: '⌕', WebFetch: '⊕', WebSearch: '⊕', Agent: '◆', Task: '◆', TodoWrite: '☑', Skill: '✧',
  }
  return icons[tool] ?? '•'
}

/** 一组调用 → 去重后的图标（最多 4 个），某种工具有一次出错就标红、还在跑就标运行中 */
export function groupIcons(calls: ReadonlyArray<{ tool: string; isRunning: boolean; isErrored: boolean }>) {
  const out: { icon: string; isErrored: boolean; isRunning: boolean }[] = []
  for (const c of calls) {
    const icon = toolIcon(c.tool)
    const seen = out.find(o => o.icon === icon)
    if (seen) {
      seen.isErrored ||= c.isErrored
      seen.isRunning ||= c.isRunning
    } else if (out.length < 4) {
      out.push({ icon, isErrored: c.isErrored, isRunning: c.isRunning })
    }
  }
  return out
}

/** GVariant 文本里的一个字符串：单引号或（含单引号时）双引号，反斜杠转义 */
const GV_STR = `'((?:[^'\\\\]|\\\\.)*)'|"((?:[^"\\\\]|\\\\.)*)"`
const unescapeGv = (m: RegExpExecArray | RegExpMatchArray) => (m[1] ?? m[2] ?? '').replace(/\\(.)/g, '$1')

/** gdbus ListNames 的输出 → MPRIS 播放器名 */
export function mprisNames(listNames: string) {
  return [...listNames.matchAll(/'(org\.mpris\.MediaPlayer2\.[^']+)'/g)].map(m => m[1] ?? '').filter(Boolean)
}

/** gdbus Properties.GetAll 的输出 → 播放状态、歌名、歌手 */
export function parseMpris(getAll: string): { status: string; title: string; artist: string } {
  const status = /'PlaybackStatus': <'([A-Za-z]+)'>/.exec(getAll)?.[1] ?? ''
  const titleM = new RegExp(`'xesam:title': <(?:${GV_STR})>`).exec(getAll)
  const artistBlock = /'xesam:artist': <\[(.*?)\]>/.exec(getAll)?.[1] ?? ''
  const artists = [...artistBlock.matchAll(new RegExp(GV_STR, 'g'))].map(unescapeGv).filter(Boolean)
  return { status, title: titleM ? unescapeGv(titleM) : '', artist: artists.join(' / ') }
}

/** 一小段假律动条：每根柱子按自己的节奏起伏 */
export function musicBars(frame: number, n = 8) {
  return Array.from({ length: n }, (_, i) => {
    const v = (Math.sin(frame * (0.9 + i * 0.37) + i * 1.7) + Math.sin(frame * 0.53 + i) + 2) / 4
    return { ch: LEVELS[Math.round(v * 7)] ?? '▁', t: i / Math.max(1, n - 1) }
  })
}

/** 原版转圈用的那组星形，来回播 */
export const SPIN = ['·', '✢', '✳', '✶', '✻', '✽', '✻', '✶', '✳', '✢']

/** 单词第 i 个字母在第 frame 帧的颜色：主色底，一道浅色流光从左往右扫 */
export function shimmerColor(pal: Palette, i: number, len: number, frame: number) {
  const base = mix(pal.accent, pal.accent2, i / Math.max(1, len - 1))
  const period = len + 8 // 扫完一遍再空几帧
  const head = frame % period
  const band = Math.max(0, 1 - Math.abs(i - head) / 2.5)
  return mix(base, pal.light, band * 0.85)
}

/** 粗估 tokens：ASCII 约 4 个字符一个，其它（中文等）约 1 个字一个 */
export function estimateTokens(text: string) {
  let ascii = 0
  let other = 0
  for (const ch of text) {
    if (ch.charCodeAt(0) < 128) ascii += 1
    else other += 1
  }
  return Math.ceil(ascii / 4) + other
}

const MODE_LABEL: Record<string, string> = {
  thinking: '思考中',
  requesting: '请求中',
  responding: '回复中',
  'tool-input': '写参数',
  'tool-use': '调用工具',
}

/** Clawd 某一格的颜色：从上到下主色→邻近色；流光带经过时提亮到浅色 */
export function clawdColor(pal: Palette, row: number, col: number, shine: number) {
  const base = mix(pal.accent, pal.accent2, row / 2)
  if (shine < 0) return base
  const d = (col + row * 2) / 12 // 斜着扫：0..1
  const band = Math.max(0, 1 - Math.abs(d - (shine * 1.4 - 0.2)) * 5)
  return mix(base, pal.light, band * 0.9)
}

/** 一行迷你曲线：0..max 的值映射到 ▁..█ */
export function sparkline(values: readonly number[], max = 100) {
  return values.map(v => LEVELS[Math.round((Math.min(max, Math.max(0, v)) / max) * 7)] ?? '▁').join('')
}

/** 多行柱状图，从上到下返回每一行；每个值占 colWidth 列 */
export function columnChart(values: readonly number[], height: number, max: number, colWidth = 1) {
  const rows: string[] = []
  for (let r = height - 1; r >= 0; r--) {
    let line = ''
    for (const v of values) {
      const level = (Math.max(0, v) / (max || 1)) * height - r // 这一格被填了多少（0..1）
      const ch = level >= 1 ? '█' : level > 0 ? (LEVELS[Math.max(0, Math.round(level * 8) - 1)] ?? ' ') : ' '
      line += ch.repeat(colWidth)
    }
    rows.push(line)
  }
  return rows
}

/** 持续流动的波形，frame 每次 +1 就往右流一格 */
export function wave(frame: number, width: number) {
  return Array.from({ length: width }, (_, i) => {
    const v = (Math.sin(i * 0.8 - frame * 0.55) + Math.sin(i * 0.33 - frame * 0.21) + 2) / 4
    return { ch: LEVELS[Math.round(v * 7)] ?? '▁', t: v }
  })
}

export const fmtTokens = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 100_000 ? 0 : 1)}k` : `${n}`)

export const fmtMinutes = (m: number) => (m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}m`)

const fmtDuration = (ms: number) => {
  const sec = Math.round(ms / 1000)
  if (sec < 60) return `${sec}s`
  const m = Math.floor(sec / 60)
  return m < 60 ? `${m}m ${sec % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`
}

const shortModel = (m: string) => m.replace(/^claude-/i, '').replace(/\s*\(.*\)\s*$/, '')

/** mcp__plugin_x__do_thing → do_thing */
const shortTool = (t: string) => (t.startsWith('mcp__') ? (t.split('__').pop() ?? t) : t)

const limitLabel = (kind: string) =>
  ({ five_hour: '5h', seven_day: '7d', seven_day_opus: '7d·opus', seven_day_sonnet: '7d·sonnet' } as Record<string, string>)[kind] ??
  kind.replace(/_/g, ' ')

/** 占用越高越偏警告色 */
const levelColor = (pct: number, pal: Palette) => (pct >= 85 ? 'error' : pct >= 65 ? 'warning' : pal.accent)

const topTools = (tools: Record<string, number>, n: number) =>
  Object.entries(tools)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)

// ---------- 读壁纸色和会话数据 ----------

/** 去哪读壁纸色：先读壁纸画廊（Linux），读不到再读 wallpaper_term.py 写的文件（Mac，或手动指定颜色时） */
export function colorSources(home: string) {
  return [`${home}/.local/share/wallpaper-gallery/state.json`, `${home}/.config/wallpaper-ui/color.json`]
}

/** 画廊 state.json（styles[current].color）或 color.json（{ "color": "#rrggbb" }）→ 颜色 */
export function colorFromJson(text: string): string | null {
  const data = JSON.parse(text)
  const color = typeof data?.color === 'string' ? data.color : data?.styles?.[data?.current]?.color
  return typeof color === 'string' && HEX.test(color) ? color.toLowerCase() : null
}

async function readWallpaperColor($: EngineInterface, paths: string[]): Promise<string | null> {
  for (const path of paths) {
    try {
      const color = colorFromJson(await $.fs.read(path))
      if (color !== null) return color
    } catch {
      // 这个来源没有，试下一个
    }
  }
  return null
}

async function readBranch($: EngineInterface): Promise<string | null> {
  try {
    const repo = await $.session.repo()
    if (repo === null) return null
    let head = (await $.fs.read(`${repo.root}/.git/HEAD`).catch(() => '')).trim()
    if (head === '') {
      // worktree：.git 是一个写着 gitdir: 的文件
      const pointer = (await $.fs.read(`${repo.root}/.git`)).trim()
      if (!pointer.startsWith('gitdir:')) return null
      head = (await $.fs.read(`${pointer.slice(7).trim()}/HEAD`)).trim()
    }
    return head.startsWith('ref: refs/heads/') ? head.slice(16) : head.slice(0, 7) || null
  } catch {
    return null
  }
}

/** 插件所在路径 → 家目录（插件可能在 ~/.claude/... 也可能在 ~/Desktop/...） */
export function homeOf(root: string) {
  const m = root.match(/^(\/home\/[^/]+|\/Users\/[^/]+|\/root)(?=\/|$)/)
  return m?.[1] ?? root.split('/.claude/')[0] ?? root
}

let warnedUnreadable = false

let lastColor: string | null | undefined
const toolStarted = new Map<string, number>()
const toolTook = new Map<string, number>()
let musicTimer: Timer | undefined
let musicPoll: Timer | undefined
let musicFailures = 0 // 连续读不到的次数；没有 gdbus（比如 Mac）时读 3 次就不再查
let timer: Timer | undefined
let waveTimer: Timer | undefined
let turnStartedAt = 0
let turnTools: Record<string, number> = {}
let ctxBefore: number | null = null
let turnOutTokens = 0 // 本回合已结束的请求的精确输出 tokens
let stepEstimate = 0 // 正在流的那次请求的估算
let turnEffort: string | null = null

// 颜色变了：存进 state（终端几处随之重画），并重设桌面主题
async function apply($: EngineInterface, color: string | null) {
  if (color === null && !warnedUnreadable) {
    warnedUnreadable = true
    $.ui.log('wallpaper-ui: 读不到壁纸色（壁纸画廊或 ~/.config/wallpaper-ui/color.json，后者由 terminal/wallpaper_term.py 生成），先用默认的薰衣草灰')
  }
  if (color === lastColor) return
  lastColor = color
  const pal = palette(color)
  await update($, paletteAtom, () => pal)
  const { look, blocker } = desktopLook(pal.base)
  if (look) {
    await $.theme.set(look).catch((err: unknown) => $.ui.log(`wallpaper-ui: ${String(err)}`))
  } else if (blocker) {
    $.ui.log(`wallpaper-ui: 这张壁纸的颜色做不出桌面主题，保持上一套（${blocker}）`)
  }
}

async function refreshUsage($: EngineInterface): Promise<Usage> {
  const [model, usage, branch, now] = await Promise.all([
    $.session.model(),
    $.session.usage(),
    readBranch($),
    $.clock.now(),
  ])
  const cache = usage.promptCache
  const limits: Limit[] = usage.rateLimits.map(l => ({
    kind: l.kind,
    percent: l.percentUsed,
    resetsInMin: l.resetsAt ? Math.max(0, Math.round((Date.parse(l.resetsAt) - now) / 60000)) : null,
  }))
  const fresh: Usage = {
    model: shortModel(model),
    percent: usage.context?.percent ?? null,
    tokens: usage.context?.tokens ?? null,
    window: usage.context?.window ?? null,
    costUsd: usage.cost?.usd ?? null,
    cacheWarm: cache ? cache.isWarm : null,
    cacheLeftMin: cache?.expiresAt ? Math.max(0, Math.round((cache.expiresAt - now) / 60000)) : null,
    limits,
    branch,
    minutes: Math.max(0, Math.floor((now - usage.startedAt) / 60000)),
  }
  const old = await read($, usageAtom)
  // 没变就不写，免得每 3 秒白白重画一次
  if (JSON.stringify(old) !== JSON.stringify(fresh)) {
    await update($, usageAtom, () => fresh)
  }
  // 上下文占用变了，记一个点进历史
  if (fresh.percent !== null && fresh.percent !== old?.percent) {
    const pct = fresh.percent
    await update($, statsAtom, s => ({ ...s, history: [...s.history, pct].slice(-60) }))
  }
  return fresh
}

let clawdIdle: Timer | undefined
let clawdBurst: Timer | undefined
let nextBlink = 3
let nextShine = 6
let nextWave = 45

function playBurst($: EngineInterface, frames: ClawdPose[]) {
  if (clawdBurst) return // 上一个动作还没播完
  const queue = [...frames]
  clawdBurst = $.clock.every(100, async () => {
    const pose = queue.shift()
    if (pose === undefined) {
      clawdBurst?.cancel()
      clawdBurst = undefined
      return
    }
    await update($, clawdAtom, () => pose)
  })
}

function startClawd($: EngineInterface) {
  clawdIdle?.cancel()
  clawdBurst?.cancel()
  clawdBurst = undefined
  nextBlink = 4
  nextShine = 9
  nextWave = 45
  playBurst($, burst('wave')) // 打个招呼
  clawdIdle = $.clock.every(1000, () => {
    nextBlink -= 1
    nextShine -= 1
    nextWave -= 1
    if (nextWave <= 0) {
      nextWave = 40 + Math.floor(Math.random() * 20)
      playBurst($, burst('wave'))
    } else if (nextShine <= 0) {
      nextShine = 13 + Math.floor(Math.random() * 6)
      playBurst($, burst('shine'))
    } else if (nextBlink <= 0) {
      nextBlink = 5 + Math.floor(Math.random() * 4)
      playBurst($, burst('blink'))
    }
  })
}

async function readNowPlaying($: EngineInterface): Promise<NowPlaying | null> {
  const bus = ['gdbus', 'call', '--session']
  const list = await $.process.run([...bus, '--dest', 'org.freedesktop.DBus', '--object-path', '/org/freedesktop/DBus',
    '--method', 'org.freedesktop.DBus.ListNames'], { timeoutMs: 3000 })
  for (const name of mprisNames(list.stdout)) {
    const got = await $.process.run([...bus, '--dest', name, '--object-path', '/org/mpris/MediaPlayer2',
      '--method', 'org.freedesktop.DBus.Properties.GetAll', 'org.mpris.MediaPlayer2.Player'], { timeoutMs: 3000 })
    const info = parseMpris(got.stdout)
    if (info.status === 'Playing' && info.title) return { title: info.title, artist: info.artist }
  }
  return null
}

async function refreshMusic($: EngineInterface) {
  let failed = false
  const now = await readNowPlaying($).catch((err: unknown) => {
    failed = true
    $.ui.log(`wallpaper-ui: 读不到正在播放的歌：${String(err)}`, { to: 'debug' })
    return null
  })
  musicFailures = failed ? musicFailures + 1 : 0
  if (musicFailures >= 3 && musicPoll) {
    musicPoll.cancel()
    musicPoll = undefined
    $.ui.log('wallpaper-ui: 这台机器上没有 MPRIS（gdbus），不再显示正在播放', { to: 'debug' })
  }
  const old = await read($, nowPlayingAtom)
  if (JSON.stringify(now) !== JSON.stringify(old)) await update($, nowPlayingAtom, () => now)
  // 放着歌时律动条慢慢跳（约 3 帧/秒），停了就不再重画
  if (now && !musicTimer) {
    musicTimer = $.clock.every(330, async () => {
      await update($, musicFrameAtom, f => (f + 1) % 100000)
    })
  } else if (!now && musicTimer) {
    musicTimer.cancel()
    musicTimer = undefined
  }
}

function stopWave() {
  waveTimer?.cancel()
  waveTimer = undefined
}

async function finishTurn($: EngineInterface) {
  stopWave()
  if (turnStartedAt === 0) return
  const ms = (await $.clock.now()) - turnStartedAt
  turnStartedAt = 0
  const after = (await refreshUsage($).catch(() => null))?.percent ?? null
  const record: TurnRecord = { ms, tools: turnTools, ctxBefore, ctxAfter: after }
  turnTools = {}
  await update($, statsAtom, s => ({ ...s, turns: [...s.turns, record].slice(-40) }))
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const sources = colorSources(homeOf($.plugin.root))
    lastColor = undefined
    stopWave()
    await apply($, await readWallpaperColor($, sources))
    await refreshUsage($).catch(() => {})
    timer?.cancel()
    timer = $.clock.every(3000, async () => {
      await apply($, await readWallpaperColor($, sources))
      await refreshUsage($).catch(() => {})
    })
    startClawd($)
    musicTimer?.cancel()
    musicTimer = undefined
    musicPoll?.cancel()
    musicFailures = 0
    musicPoll = $.clock.every(5000, async () => {
      await refreshMusic($).catch(() => {})
    })
    await refreshMusic($).catch(() => {})
    await $.command.register({ name: 'dash', description: '打开 Claude Code 仪表盘（上下文、工具、回合、额度）' })
    return next(e)
  })

  on('command.run', { command: 'dash' }, async $ => {
    await $.ui.open({ id: PANE, title: '✦ 仪表盘' })
    return { text: '仪表盘已打开（ctrl+x x 关闭）' }
  })

  on('turn.start', async ($, e, next) => {
    turnStartedAt = await $.clock.now()
    turnTools = {}
    turnOutTokens = 0
    stepEstimate = 0
    turnEffort = null
    ctxBefore = (await read($, usageAtom))?.percent ?? null
    stopWave()
    let ticks = 0
    waveTimer = $.clock.every(220, async () => {
      ticks += 1
      if (ticks > 8000) stopWave() // 约半小时还没结束就不动了，免得一直重画
      await update($, frameAtom, f => (f + 1) % 100000)
    })
    return next(e)
  })

  // 每次向模型发请求：原样转发回复流，顺手数输出 tokens、记思考强度（只算主会话）
  on('turn.step', async function* ($, e, next) {
    if (e.agentId !== undefined) return yield* next(e)
    if (e.effort !== undefined) turnEffort = String(e.effort)
    stepEstimate = 0
    const stream = next(e)
    for await (const chunk of stream) {
      if (chunk.kind === 'text' || chunk.kind === 'thinking') stepEstimate += estimateTokens(chunk.text)
      else if (chunk.kind === 'input') stepEstimate += estimateTokens(chunk.json)
      yield chunk
    }
    const result = await stream.result
    turnOutTokens += result.usage?.output_tokens ?? stepEstimate
    stepEstimate = 0
    return result
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    await finishTurn($)
    return result
  })

  on('turn.abort', async ($, e, next) => {
    const result = await next(e)
    await finishTurn($)
    return result
  }).catch(($, e, next) => next(e))

  // 只是计数，不拦工具；出错也照常放行
  on('tool.call', async ($, e, next) => {
    const started = await $.clock.now()
    toolStarted.set(e.tool_use_id, started)
    const name = shortTool(e.tool)
    turnTools = { ...turnTools, [name]: (turnTools[name] ?? 0) + 1 }
    await update($, statsAtom, s => ({ ...s, tools: { ...s.tools, [name]: (s.tools[name] ?? 0) + 1 } }))
    const result = await next(e)
    toolTook.set(e.tool_use_id, (await $.clock.now()) - started)
    if (toolTook.size > 500) toolTook.delete(toolTook.keys().next().value ?? '')
    toolStarted.delete(e.tool_use_id)
    return result
  }).catch(($, e, next) => next(e))

  // ---------- 欢迎区：壁纸配色的 Clawd + 原版的三行信息 + 渐变线 ----------
  // 引擎画的 Logo 对插件是不透明的，改不了颜色，所以照原样重画 Clawd。
  on('ui.render', { component: 'Welcome' }, async ($, e, next) => {
    const pal = await read($, paletteAtom)
    if (pal === null || e.surface !== 'terminal') return next(e)
    const { Box, Text } = $.ui.resolve(e)
    const width = Math.max(12, Math.min(44, (e.viewport?.columns ?? 80) - 24))
    const info = [e.props.model, e.props.plan].filter(Boolean).join(' · ')
    const title = [...'Claude Code']
    const pose = await read($, clawdAtom)

    return (
      <Box flexDirection="column">
        <Box flexDirection="row" gap={2}>
          <Box flexDirection="column">
            {clawdRows(pose).map((row, r) => (
              <Box key={`c${r}`} flexDirection="row">
                {[...row].map((ch, c) => (
                  <Text key={`c${r}-${c}`} color={clawdColor(pal, r, c, pose.shine)}>
                    {ch}
                  </Text>
                ))}
              </Box>
            ))}
          </Box>
          <Box flexDirection="column">
            <Text>
              {title.map((c, i) => (
                <Text key={`t${i}`} color={mix(pal.accent, pal.accent2, i / (title.length - 1))} weight="bold">
                  {c}
                </Text>
              ))}
              <Text dimColor> v{e.props.version}</Text>
              {e.props.agent ? <Text color={pal.accent2}> · {e.props.agent}</Text> : null}
            </Text>
            <Text dimColor wrap="truncate-end">
              {info}
            </Text>
            <Text dimColor wrap="truncate-start">
              {e.props.cwd}
            </Text>
          </Box>
        </Box>
        <Box paddingLeft={1} marginTop={1}>
          {Array.from({ length: width }, (_, i) => (
            <Text key={`g${i}`} color={mix(pal.accent, pal.accent2, i / (width - 1))}>
              ━
            </Text>
          ))}
          <Text color={pal.accent}>  ✦ </Text>
          <Text dimColor>/dash 仪表盘</Text>
        </Box>
      </Box>
    )
  })

  // ---------- 状态栏：两行 ----------
  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    const pal = await read($, paletteAtom)
    // 用户自己配了 statusLine 命令就让它画，不抢
    if (pal === null || e.props.text !== null || e.props.isManaged || e.props.maxRows < 1) return next(e)
    const [usage, stats, frame, cwd] = await Promise.all([
      read($, usageAtom),
      read($, statsAtom),
      read($, frameAtom),
      $.session.cwd(),
    ])
    if (!e.props.isWorking && waveTimer) stopWave()
    const folder = cwd.split('/').filter(Boolean).pop() ?? cwd
    const { Box, Text } = $.ui.resolve(e)
    const wide = e.props.columns >= 70
    const pct = usage?.percent ?? null
    const beneath = await next(e)

    const row1 = (
      <Box key="r1">
        <Text color={pal.accent}></Text>
        <Text backgroundColor={pal.accent} color={pal.deep} weight="bold">
          {' '}✦ {usage?.model ?? 'Claude'}{' '}
        </Text>
        <Text backgroundColor={pal.mid} color={pal.accent}></Text>
        <Text backgroundColor={pal.mid} color={pal.light}>
          {' '}{folder}{' '}
        </Text>
        {usage?.branch ? (
          <Text>
            <Text backgroundColor={pal.deep} color={pal.mid}></Text>
            <Text backgroundColor={pal.deep} color={pal.accent2}>
              {' '}⎇ {usage.branch}{' '}
            </Text>
            <Text color={pal.deep}></Text>
          </Text>
        ) : (
          <Text color={pal.mid}></Text>
        )}
        {usage ? <Text dimColor>  ⏱ {fmtMinutes(usage.minutes)}</Text> : null}
        {e.props.isWorking ? (
          <Text>
            <Text>  </Text>
            {wave(frame, 10).map((w, i) => (
              <Text key={`w${i}`} color={mix(pal.accent, pal.accent2, w.t)}>
                {w.ch}
              </Text>
            ))}
          </Text>
        ) : stats.turns.length > 0 ? (
          <Text color={pal.accent2}>  ✓</Text>
        ) : null}
      </Box>
    )

    if (e.props.maxRows < 2 || !wide || usage === null) {
      return (
        <Box flexDirection="column">
          {row1}
          {beneath}
        </Box>
      )
    }

    const spark = stats.history.slice(-14)
    const row2 = (
      <Box key="r2">
        <Text dimColor> ctx </Text>
        {spark.length > 1 ? <Text color={pal.accent2}>{sparkline(spark)} </Text> : null}
        {pct !== null ? <Text color={levelColor(pct, pal)}>{Math.round(pct)}%</Text> : <Text dimColor>—</Text>}
        {usage.tokens !== null && usage.window ? (
          <Text dimColor>
            {' '}
            {fmtTokens(usage.tokens)}/{fmtTokens(usage.window)}
          </Text>
        ) : null}
        {usage.limits.map(l => {
          const cells = 6
          const filled = Math.min(cells, Math.round((l.percent / 100) * cells))
          return (
            <Text key={`l-${l.kind}`}>
              <Text color={pal.mid}>  │ </Text>
              <Text dimColor>{limitLabel(l.kind)} </Text>
              <Text color={levelColor(l.percent, pal)}>{'━'.repeat(filled)}</Text>
              <Text color={pal.mid}>{'━'.repeat(cells - filled)}</Text>
              <Text color={levelColor(l.percent, pal)}> {Math.round(l.percent)}%</Text>
              {l.resetsInMin !== null ? <Text dimColor> ↻{fmtMinutes(l.resetsInMin)}</Text> : null}
            </Text>
          )
        })}
        {usage.costUsd !== null ? (
          <Text>
            <Text color={pal.mid}>  │ </Text>
            <Text color={pal.light}>≈${usage.costUsd.toFixed(2)}</Text>
          </Text>
        ) : null}
        {usage.cacheWarm !== null ? (
          <Text>
            <Text color={pal.mid}>  │ </Text>
            <Text color={usage.cacheWarm ? pal.accent : pal.mid}>●</Text>
            <Text dimColor>
              {' '}缓存{usage.cacheWarm && usage.cacheLeftMin !== null ? ` ${usage.cacheLeftMin}m` : usage.cacheWarm ? '' : ' 冷'}
            </Text>
          </Text>
        ) : null}
      </Box>
    )

    return (
      <Box flexDirection="column">
        {row1}
        {row2}
        {beneath}
      </Box>
    )
  })

  // ---------- 干活时那一行：「✽ Crunching… (12s · ↓ 1.2k tokens · 思考中 · high)」 ----------
  // 只有整行重画才能换颜色；时长、tokens、思考强度由上面的 turn.start / turn.step 钩子自己记。
  on('ui.render', { component: 'Spinner' }, async ($, e, next) => {
    const pal = await read($, paletteAtom)
    if (pal === null || e.surface !== 'terminal') return next(e)
    const [frame, now] = await Promise.all([read($, frameAtom), $.clock.now()])
    const { Box, Text } = $.ui.resolve(e)
    const text = e.props.message ?? e.props.word
    const chars = [...text]
    const tokens = turnOutTokens + stepEstimate
    const extras = [
      turnStartedAt > 0 ? fmtDuration(now - turnStartedAt) : null,
      tokens > 0 ? `↓ ${fmtTokens(tokens)} tokens` : null,
      MODE_LABEL[e.props.mode] ?? null,
      turnEffort,
    ].filter(Boolean)

    return (
      <Box flexDirection="row">
        <Text color={mix(pal.accent, pal.accent2, (frame % 10) / 9)}>{SPIN[frame % SPIN.length]} </Text>
        {chars.map((c, i) => (
          <Text key={`s${i}`} color={shimmerColor(pal, i, chars.length, frame)}>
            {c}
          </Text>
        ))}
        <Text color={pal.accent}>{e.props.suffix}</Text>
        {extras.length > 0 ? <Text dimColor> ({extras.join(' · ')})</Text> : null}
      </Box>
    )
  })

  // ---------- 你发的消息：左边一条壁纸主色竖条 ----------
  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    const pal = await read($, paletteAtom)
    const mine = e.props.origin.kind === 'composer' || e.props.origin.kind === 'bridge'
    if (pal === null || e.surface !== 'terminal' || !mine || e.props.task || e.props.from) return next(e)
    const row = await next(e)
    const { Box } = $.ui.resolve(e)
    return (
      <Box flexDirection="row" alignItems="stretch">
        <Box key="wallpaper-bar" width={1} backgroundColor={pal.accent} />
        <Box flexDirection="column" flexGrow={1} paddingLeft={1}>
          {row}
        </Box>
      </Box>
    )
  })

  // ---------- 工具调用行：前面一个图标，跑完在旁边写耗时 ----------
  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    const pal = await read($, paletteAtom)
    if (pal === null || e.surface !== 'terminal') return next(e)
    const row = await next(e)
    const { Box, Text } = $.ui.resolve(e)
    const took = toolTook.get(e.props.tool_use_id)
    const color = e.props.isErrored ? 'error' : e.props.isRunning ? pal.accent2 : pal.accent
    return (
      // 引擎画的行自带上边距（空一行），图标和耗时也往下挪一行，才和「● Bash(...)」对齐
      <Box flexDirection="row">
        <Box flexShrink={0} marginTop={1}>
          <Text color={color}>{toolIcon(e.props.tool)} </Text>
        </Box>
        <Box flexDirection="column" flexGrow={1} flexShrink={1}>
          {row}
        </Box>
        {took !== undefined && !e.props.isRunning ? (
          <Box flexShrink={0} marginTop={1}>
            <Text dimColor> {took < 1000 ? `${Math.max(1, Math.round(took))}ms` : fmtDuration(took)}</Text>
          </Box>
        ) : null}
      </Box>
    )
  })

  // ---------- 折叠的工具组（「Read 3 files, ran 2 shell commands」）：前面放组内工具的图标，末尾写总耗时 ----------
  on('ui.render', { component: 'ToolGroup' }, async ($, e, next) => {
    const pal = await read($, paletteAtom)
    if (pal === null || e.surface !== 'terminal' || e.props.isExpanded) return next(e)
    const row = await next(e)
    const { Box, Text } = $.ui.resolve(e)
    const icons = groupIcons(e.props.calls)
    const times = e.props.calls.map(c => (c.tool_use_id ? toolTook.get(c.tool_use_id) : undefined))
    const done = !e.props.calls.some(c => c.isRunning) && times.every(t => t !== undefined)
    const total = times.reduce<number>((a, t) => a + (t ?? 0), 0)
    return (
      <Box flexDirection="row">
        <Box flexShrink={0} marginTop={1}>
          {icons.map((icon, i) => (
            <Text key={`gi${i}`} color={icon.isErrored ? 'error' : icon.isRunning ? pal.accent2 : pal.accent}>
              {icon.icon}
            </Text>
          ))}
          <Text> </Text>
        </Box>
        <Box flexDirection="column" flexGrow={1} flexShrink={1}>
          {row}
        </Box>
        {done && total > 0 ? (
          <Box flexShrink={0} marginTop={1}>
            <Text dimColor> {total < 1000 ? `${Math.max(1, Math.round(total))}ms` : fmtDuration(total)}</Text>
          </Box>
        ) : null}
      </Box>
    )
  })

  // ---------- 代码块：上下两条壁纸色细线，顶上写语言和行数（左右不加框，复制代码时不会带上边框字符） ----------
  on('ui.render', { component: 'CodeBlock' }, async ($, e, next) => {
    const pal = await read($, paletteAtom)
    if (pal === null || e.surface !== 'terminal' || !e.props.isClosed) return next(e)
    const code = await next(e)
    const { Box, Text } = $.ui.resolve(e)
    const lines = e.props.source.replace(/\n$/, '').split('\n').length
    const label = `${e.props.language || 'text'} · ${lines} 行`
    const width = Math.max(16, Math.min(60, (e.viewport?.columns ?? 80) - 8))
    const rest = Math.max(2, width - [...label].length - 5)
    return (
      <Box flexDirection="column">
        <Text>
          <Text color={pal.mid}>╭─ </Text>
          <Text color={pal.accent} weight="bold">
            {e.props.language || 'text'}
          </Text>
          <Text dimColor> · {lines} 行 </Text>
          <Text color={pal.mid}>{'─'.repeat(rest)}</Text>
        </Text>
        {code}
        <Text color={pal.mid}>╰{'─'.repeat(width - 1)}</Text>
      </Box>
    )
  })

  // ---------- 输入框上方：正在播放 ----------
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.plugin !== undefined && e.plugin !== 'wallpaper-ui') return next(e)
    const [pal, song, frame] = await Promise.all([read($, paletteAtom), read($, nowPlayingAtom), read($, musicFrameAtom)])
    if (pal === null || song === null || e.props.hasSurvey) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="row">
        <Text color={pal.accent}>♪ </Text>
        <Text color={pal.light} wrap="truncate-end">
          {song.title}
        </Text>
        {song.artist ? <Text dimColor wrap="truncate-end"> — {song.artist}</Text> : null}
        <Text>  </Text>
        {musicBars(frame).map((b, i) => (
          <Text key={`m${i}`} color={mix(pal.accent, pal.accent2, b.t)}>
            {b.ch}
          </Text>
        ))}
      </Box>
    )
  })

  // ---------- 回合结束行：「✦ Baked for 12s · 5 次工具 Bash×3 Edit×2 · ctx +4% ───」 ----------
  on('ui.render', { component: 'TurnDuration' }, async ($, e, next) => {
    const pal = await read($, paletteAtom)
    if (pal === null || e.surface !== 'terminal' || e.props.waitingFor || e.props.isExpanded) return next(e)
    const stats = await read($, statsAtom)
    // 用时长配对是哪一回合（这一行只告诉我们时长）
    const turn = [...stats.turns].reverse().find(t => Math.abs(t.ms - e.props.durationMs) < 2500)
    const count = turn ? Object.values(turn.tools).reduce((a, b) => a + b, 0) : 0
    const delta = turn && turn.ctxBefore !== null && turn.ctxAfter !== null ? turn.ctxAfter - turn.ctxBefore : null
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box>
        <Text color={pal.accent}>✦ </Text>
        <Text color={pal.light}>{e.props.word}</Text>
        <Text dimColor> for {fmtDuration(e.props.durationMs)}</Text>
        {count > 0 && turn ? (
          <Text>
            <Text color={pal.mid}> · </Text>
            <Text color={pal.accent2}>{count}</Text>
            <Text dimColor> 次工具 </Text>
            <Text dimColor>
              {topTools(turn.tools, 3)
                .map(([n, c]) => `${n}×${c}`)
                .join(' ')}
            </Text>
          </Text>
        ) : null}
        {delta !== null && Math.round(delta) !== 0 ? (
          <Text>
            <Text color={pal.mid}> · </Text>
            <Text dimColor>ctx </Text>
            <Text color={delta > 0 ? pal.accent : pal.accent2}>
              {delta > 0 ? '+' : ''}
              {Math.round(delta)}%
            </Text>
          </Text>
        ) : null}
        <Text color={pal.mid}> {'─'.repeat(16)}</Text>
      </Box>
    )
  })

  // ---------- /dash 仪表盘 ----------
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const pal = (await read($, paletteAtom)) ?? palette(null)
    const [usage, stats, turns] = await Promise.all([read($, usageAtom), read($, statsAtom), $.session.turns()])
    const W = Math.max(30, e.props.bodyColumns)
    const barW = Math.max(10, Math.min(48, W - 24))

    const heading = (text: string) => (
      <Box marginTop={1}>
        <Text color={pal.accent}>◆ </Text>
        <Text color={pal.light} weight="bold">
          {text}
        </Text>
      </Box>
    )

    // 渐变填充的进度条：每格一个颜色
    const gauge = (pct: number, width: number, key: string) => {
      const filled = Math.round((Math.min(100, Math.max(0, pct)) / 100) * width)
      return (
        <Text key={key}>
          {Array.from({ length: filled }, (_, i) => (
            <Text key={`${key}${i}`} color={pct >= 85 ? 'error' : mix(pal.accent, pal.accent2, i / Math.max(1, width - 1))}>
              █
            </Text>
          ))}
          <Text color={pal.mid}>{'░'.repeat(width - filled)}</Text>
        </Text>
      )
    }

    // 多行柱状图，越往上越偏第二主色
    const chart = (values: number[], height: number, max: number, colWidth: number, key: string) =>
      columnChart(values, height, max, colWidth).map((row, r) => (
        <Text key={`${key}${r}`} color={mix(pal.accent2, pal.accent, r / Math.max(1, height - 1))}>
          {'  '}
          {row}
        </Text>
      ))

    const pct = usage?.percent ?? null
    const history = stats.history.slice(-Math.floor((W - 4) / 2))
    const turnMs = stats.turns.slice(-Math.floor((W - 4) / 2)).map(t => t.ms / 1000)
    const maxTurn = Math.max(1, ...turnMs)
    const tools = topTools(stats.tools, 8)
    const maxTool = Math.max(1, ...tools.map(([, c]) => c))
    const nameW = Math.min(14, Math.max(4, ...tools.map(([n]) => n.length)))
    const totalTools = Object.values(stats.tools).reduce((a, b) => a + b, 0)

    return (
      <Box flexDirection="column">
        <Box>
          <Text color={pal.accent}>✦ </Text>
          {[...'Claude Code'].map((c, i) => (
            <Text key={`h${i}`} color={mix(pal.accent, pal.accent2, i / 10)} weight="bold">
              {c}
            </Text>
          ))}
          <Text dimColor>
            {'  '}
            {usage?.model ?? ''} · ⏱ {fmtMinutes(usage?.minutes ?? 0)} · {turns} 回合
            {usage?.branch ? ` · ⎇ ${usage.branch}` : ''}
          </Text>
        </Box>

        {heading('上下文')}
        <Box>
          <Text>{'  '}</Text>
          {gauge(pct ?? 0, barW, 'ctx')}
          <Text color={pct !== null ? levelColor(pct, pal) : pal.mid}> {pct !== null ? `${Math.round(pct)}%` : '—'}</Text>
          {usage?.tokens != null && usage.window ? (
            <Text dimColor>
              {'  '}
              {fmtTokens(usage.tokens)} / {fmtTokens(usage.window)}
            </Text>
          ) : null}
        </Box>
        {history.length > 1 ? chart(history, 4, 100, 2, 'hist') : <Text dimColor>{'  '}再聊几轮就有曲线了</Text>}

        {heading(`工具调用 · 共 ${totalTools} 次`)}
        {tools.length === 0 ? <Text dimColor>{'  '}还没有调用过工具</Text> : null}
        {tools.map(([name, c], i) => {
          const len = Math.max(1, Math.round((c / maxTool) * barW))
          return (
            <Text key={`tool-${name}`}>
              {'  '}
              <Text color={pal.light}>{name.slice(0, nameW).padEnd(nameW)} </Text>
              <Text color={mix(pal.accent, pal.accent2, i / Math.max(1, tools.length - 1))}>{'▇'.repeat(len)}</Text>
              <Text dimColor> {c}</Text>
            </Text>
          )
        })}

        {heading(`回合耗时 · 最近 ${turnMs.length} 回合 · 最长 ${fmtDuration(maxTurn * 1000)}`)}
        {turnMs.length > 0 ? chart(turnMs, 4, maxTurn, 2, 'turn') : <Text dimColor>{'  '}这一轮结束后开始记录</Text>}

        {usage && usage.limits.length > 0 ? heading('额度') : null}
        {usage?.limits.map(l => (
          <Box key={`lim-${l.kind}`}>
            <Text dimColor>{'  '}{limitLabel(l.kind).padEnd(9)}</Text>
            {gauge(l.percent, Math.max(10, barW - 9), `g-${l.kind}`)}
            <Text color={levelColor(l.percent, pal)}> {Math.round(l.percent)}%</Text>
            {l.resetsInMin !== null ? <Text dimColor>  {fmtMinutes(l.resetsInMin)} 后重置</Text> : null}
          </Box>
        ))}

        {heading('其它')}
        <Text>
          {'  '}
          {usage?.costUsd != null ? (
            <Text>
              <Text dimColor>费用 </Text>
              <Text color={pal.light}>≈${usage.costUsd.toFixed(2)}</Text>
              <Text color={pal.mid}>   │   </Text>
            </Text>
          ) : null}
          <Text dimColor>提示缓存 </Text>
          {usage?.cacheWarm == null ? (
            <Text dimColor>—</Text>
          ) : (
            <Text>
              <Text color={usage.cacheWarm ? pal.accent : pal.mid}>● </Text>
              <Text color={pal.light}>{usage.cacheWarm ? '热' : '冷'}</Text>
              {usage.cacheWarm && usage.cacheLeftMin !== null ? <Text dimColor> 还剩 {usage.cacheLeftMin}m</Text> : null}
            </Text>
          )}
        </Text>
      </Box>
    )
  })
}
