import { expect, test } from 'claude-code/testing'
import type { TurnStepChunk, TurnStepResult } from 'claude-code'

import { SPIN, burst, colorFromJson, colorSources, estimateTokens, groupIcons, mprisNames, musicBars, parseMpris, toolIcon, clawdColor, clawdRows, columnChart, desktopLook, fmtMinutes, fmtTokens, homeOf, palette, sparkline, wave } from '../hooks/register'

// desk_theme.palette() 在 Python 里算出的值：两边必须一致，终端和桌面小部件才是同一套色
const REFERENCE = {
  '#7a3b5b': { accent: '#e48bb8', accent2: '#e89ca3', light: '#f9dceb', deep: '#1d0e16', mid: '#67324d' },
  '#5c8bc0': { accent: '#8bb5e4', accent2: '#9ca0e8', light: '#dceaf9', deep: '#0d151e', mid: '#2b4a6e' },
  '#666f7a': { accent: '#8bb3e4', accent2: '#9c9ee8', light: '#dce9f9', deep: '#10151b', mid: '#364a63' },
  '#ccb6ab': { accent: '#e4a98b', accent2: '#e8d59c', light: '#f9e6dc', deep: '#1b1410', mid: '#634536' },
  '#93b9b2': { accent: '#8be4d4', accent2: '#9cd6e8', light: '#dcf9f4', deep: '#101b19', mid: '#36635b' },
} as const

// 画廊 state.json 里出现过的全部颜色，外加纯灰和几种极端色
const GALLERY = [
  '#3b5d7a', '#3b687a', '#3d5080', '#4a5c7a', '#4b679d', '#5c8bc0', '#627ccc', '#666f7a',
  '#69657a', '#728872', '#75667b', '#7a3b5b', '#7a3b62', '#7a575d', '#7a6779', '#93b9b2',
  '#999db6', '#abb1cc', '#abc6cc', '#afabcc', '#bcabcc', '#bd899c', '#bfa0a2', '#c1a2b3',
  '#c2968f', '#cc7c71', '#cc848c', '#cc95ab', '#cc9c93', '#ccad9b', '#ccb6aa', '#ccb6ab',
  '#808080', '#000000', '#ffffff', '#ff0000', '#00ff00', '#ffff00',
]

test('终端配色和 desk_theme.palette() 一致', () => {
  for (const [color, want] of Object.entries(REFERENCE)) {
    expect(palette(color)).toEqual({ base: color, ...want })
  }
})

test('每张壁纸的颜色都做得出桌面版肯画的主题', () => {
  for (const color of GALLERY) {
    const { look, blocker } = desktopLook(color)
    expect(blocker).toBe(undefined)
    expect(look).not.toBe(null)
  }
})

test('小图形：迷你曲线、柱状图、波形、数字格式', () => {
  expect(sparkline([0, 50, 100])).toBe('▁▅█')
  // 高 2 行、最大 10：10 占满两格，5 占底下一格，0 空
  expect(columnChart([10, 5, 0], 2, 10)).toEqual(['█  ', '██ '])
  expect(columnChart([10], 2, 10, 2)).toEqual(['██', '██'])
  expect(wave(0, 10)).toHaveLength(10)
  expect(wave(1, 10).map(w => w.ch).join('')).not.toBe(wave(0, 10).map(w => w.ch).join(''))
  expect(fmtTokens(68_200)).toBe('68.2k')
  expect(fmtTokens(200_000)).toBe('200k')
  expect(fmtMinutes(133)).toBe('2h13m')
})

const STATE = JSON.stringify({ current: 'a', styles: { a: { color: '#7A3B5B' } } })
const NOW = 1_800_000_000_000

function engine(on: any, state: string, colorJson?: string) {
  on('fs.read', (_: unknown, e: any) => {
    const args = JSON.stringify(e)
    if (args.includes('HEAD')) return { value: 'ref: refs/heads/main\n' }
    // 只在家目录推对了的时候才给壁纸色，推错了就像真机一样读不到
    if (/"\/(home\/[^/"]+|root)\/\.local\/share\/wallpaper-gallery\/state\.json"/.test(args)) return { value: state }
    if (colorJson !== undefined && /"\/(home\/[^/"]+|root)\/\.config\/wallpaper-ui\/color\.json"/.test(args)) return { value: colorJson }
    throw new Error('ENOENT')
  })
  on('session.model', () => ({ value: 'Opus 5.5 (high)' }))
  on('session.repo', () => ({ value: { root: '/home/me/proj', remote: null, internal: false, name: null } }))
  on('session.turns', () => ({ value: 7 }))
  on('clock.now', () => ({ value: NOW }))
  on('session.usage', () => ({
    value: {
      startedAt: NOW - 23 * 60_000,
      context: { percent: 42, tokens: 84_000, window: 200_000 },
      rateLimits: [{ kind: 'five_hour', percentUsed: 30, resetsAt: new Date(NOW + 133 * 60_000).toISOString() }],
      cost: { usd: 1.234 },
      promptCache: { isWarm: true, ttl: '5m', expiresAt: NOW + 4 * 60_000 },
    },
  }))
  on('session.cwd', () => ({ value: '/home/me/Desktop/projects/桌面美化' }))
  on('theme.set', () => ({ value: { isDrawn: false, reason: 'terminal' } }))
  on('command.register', () => ({ value: { command: 'dash' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
}

const STATUS = {
  plugin: 'wallpaper-ui',
  component: 'StatusLine',
  requestId: 'site:status',
  surface: 'terminal',
  props: { text: null, isManaged: false, isWorking: false, maxRows: 3, columns: 120 },
} as const

test('Clawd 的动作：每帧三行同宽，眨眼、挥手、流光都会变', () => {
  const rest = clawdRows({ blink: false, arm: 0, shine: -1 })
  expect(rest).toEqual([' ▐▛███▜▌ ', '▝▜█████▛▘', '  ▘▘ ▝▝  '])
  for (const kind of ['blink', 'shine', 'wave'] as const) {
    const frames = burst(kind)
    expect(frames.at(-1)).toEqual({ blink: false, arm: 0, shine: -1 }) // 播完回到原样
    for (const f of frames) expect(clawdRows(f).map(r => [...r].length)).toEqual([9, 9, 9])
  }
  expect(clawdRows({ blink: true, arm: 0, shine: -1 })[0]).toBe(' ▐█████▌ ')
  expect(clawdRows({ blink: false, arm: 2, shine: -1 })[0]).toBe(' ▐▛███▜▌▝')
  const pal = palette('#7a3b5b')
  expect(clawdColor(pal, 0, 1, -1)).toBe(pal.accent)
  expect(clawdColor(pal, 0, 4, 0.3)).not.toBe(pal.accent) // 流光经过时变亮
})

test('家目录：插件放在 ~/.claude 下或 ~/Desktop 下都推得对', () => {
  expect(homeOf('/home/me/.claude/dev-mods/abc/wallpaper-ui')).toBe('/home/me')
  expect(homeOf('/home/me/Desktop/projects/桌面美化/claude-code-ui')).toBe('/home/me')
  expect(homeOf('/Users/me/x')).toBe('/Users/me')
  expect(homeOf('/root/mods/x')).toBe('/root')
})

test('取色来源：先画廊，再 ~/.config/wallpaper-ui/color.json（Mac）', () => {
  expect(colorSources('/Users/me')).toEqual([
    '/Users/me/.local/share/wallpaper-gallery/state.json',
    '/Users/me/.config/wallpaper-ui/color.json',
  ])
  expect(colorFromJson(STATE)).toBe('#7a3b5b')
  expect(colorFromJson('{"color": "#3B5D7A", "source": "mac-wallpaper"}')).toBe('#3b5d7a')
  expect(colorFromJson('{"color": "blue"}')).toBe(null)
})

test('Mac 上没有画廊：从 ~/.config/wallpaper-ui/color.json 取色', async ($, on) => {
  engine(on, 'no gallery here', '{"color": "#3b5d7a", "source": "mac-wallpaper"}')
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const props = { version: '2.1.335', model: 'Opus 5.5', plan: 'Claude Max', cwd: '~', agent: null, isLive: true }
  const ui = await $.ui.mount({ plugin: 'wallpaper-ui', component: 'Welcome', requestId: 'site:welcome', surface: 'terminal', props })
  expect((await ui.find({ type: 'Text', text: '▐' }))?.props.color).toBe(palette('#3b5d7a').accent)
  await ui.unmount()
})

test('欢迎区画壁纸配色的 Clawd 和原版三行信息', async ($, on) => {
  engine(on, STATE)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({
    plugin: 'wallpaper-ui',
    component: 'Welcome',
    requestId: 'site:welcome',
    surface: 'terminal',
    props: { version: '2.1.335', model: 'Opus 5.5', plan: 'Claude Max', cwd: '~/Desktop/projects/桌面美化', agent: null, isLive: true },
  })
  const pal = palette('#7a3b5b') // 说明从真实路径读到了壁纸色，而不是退回默认紫
  expect((await ui.find({ type: 'Text', text: '▐' }))?.props.color).toBe(pal.accent)
  expect((await ui.find({ type: 'Text', text: '▘' }))?.props.color).not.toBe(undefined)
  expect(await ui.find({ type: 'Text', text: / v2\.1\.335/ })).not.toBe(null)
  expect(await ui.find({ type: 'Text', text: 'Opus 5.5 · Claude Max' })).not.toBe(null)
  expect(await ui.find({ type: 'Text', text: '~/Desktop/projects/桌面美化' })).not.toBe(null)
  expect((await ui.find({ type: 'Text', text: '━' }))?.props.color).toBe(pal.accent)
  await ui.unmount()
})

test('状态栏两行：模型、目录、分支、时长、上下文、额度、费用、缓存', async ($, on) => {
  engine(on, STATE)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount(STATUS)
  expect((await ui.find({ type: 'Text', text: /Opus 5\.5/ }))?.text).toContain('✦ Opus 5.5')
  expect(await ui.find({ type: 'Text', text: /桌面美化/ })).not.toBe(null)
  expect(await ui.find({ type: 'Text', text: /⎇ main/ })).not.toBe(null)
  expect(await ui.find({ type: 'Text', text: /⏱ 23m/ })).not.toBe(null)
  expect(await ui.find({ type: 'Text', text: /^42%$/ })).not.toBe(null)
  expect(await ui.find({ type: 'Text', text: /84\.0k\/200k/ })).not.toBe(null)
  expect(await ui.find({ type: 'Text', text: /↻2h13m/ })).not.toBe(null)
  expect(await ui.find({ type: 'Text', text: /≈\$1\.23/ })).not.toBe(null)
  expect(await ui.find({ type: 'Text', text: /缓存 4m/ })).not.toBe(null)
  await ui.unmount()
})

test('窄终端只画第一行', async ($, on) => {
  engine(on, STATE)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ ...STATUS, props: { ...STATUS.props, columns: 60 } })
  expect(await ui.find({ type: 'Text', text: /Opus 5\.5/ })).not.toBe(null)
  expect(await ui.find({ type: 'Text', text: /≈\$/ })).toBe(undefined)
  await ui.unmount()
})

test('用户自己配了 statusLine 命令时不抢', async ($, on) => {
  engine(on, STATE)
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ ...STATUS, props: { ...STATUS.props, text: 'my line' } })
  expect((await ui.find({ type: 'Text', text: /engine/ }))?.text).toBe('engine')
  await ui.unmount()
})

test('干活那一行在终端里换成壁纸色，桌面版保持原样', async ($, on) => {
  engine(on, STATE)
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const props = { word: 'Crunching', message: null, suffix: '…', mode: 'thinking' } as const
  const pal = palette('#7a3b5b')
  const ui = await $.ui.mount({ plugin: 'wallpaper-ui', component: 'Spinner', requestId: 'site:spinner', surface: 'terminal', props })
  const glyph = await ui.find({ type: 'Text', text: new RegExp(`^[${SPIN.join('')}] $`) })
  expect(glyph).not.toBe(undefined)
  expect(glyph?.props.color).not.toBe('claude') // 不再是原版橙色
  expect((await ui.find({ type: 'Text', text: 'C' }))?.props.color).toMatch(/^#[0-9a-f]{6}$/)
  expect(await ui.find({ type: 'Text', text: '…' })).not.toBe(undefined)
  expect(await ui.find({ type: 'Text', text: /\(思考中\)/ })).not.toBe(undefined)
  expect(await ui.find({ type: 'Text', text: /engine/ })).toBe(undefined)
  await ui.unmount()
  void pal

  const desk = await $.ui.mount({ plugin: 'wallpaper-ui', component: 'Spinner', requestId: 'site:spinner', surface: 'desktop', props })
  expect((await desk.find({ type: 'Text', text: /engine/ }))?.text).toBe('engine')
  await desk.unmount()
})

test('tokens 粗估：英文约 4 字符一个，中文一字一个', () => {
  expect(estimateTokens('abcdefgh')).toBe(2)
  expect(estimateTokens('你好')).toBe(2)
  expect(estimateTokens('')).toBe(0)
})

test('回复流原样通过插件，tokens 和思考强度显示在干活那一行', async ($, on) => {
  engine(on, STATE)
  const CHUNKS: TurnStepChunk[] = [
    { kind: 'thinking', index: 0, text: 'abcdabcd' },
    { kind: 'text', index: 1, text: '你好' },
    { kind: 'input', index: 2, json: '{"a":1}' },
  ]
  // 下层：模拟模型回复，最后报告精确的 1234 个输出 tokens
  on('turn.step', async function* () {
    for (const c of CHUNKS) yield c
    const result: TurnStepResult = {
      turnId: 't1', index: 0, answer: '你好', toolUses: [], stopReason: 'end_turn',
      usage: { model: 'opus', input_tokens: 10, output_tokens: 1234, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    }
    return result
  })
  on('turn.start', () => ({ turnId: 't1' }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await ($ as any).turn.start({ turnId: 't1' })

  const stream = ($ as any).turn.step({ turnId: 't1', index: 0, model: 'opus', effort: 'high', messageCount: 1 })
  const seen: unknown[] = []
  let result: any
  for (;;) {
    const step = await stream.next()
    if (step.done) {
      result = step.value
      break
    }
    seen.push(step.value)
  }
  expect(seen).toEqual(CHUNKS) // 一个不少、原样通过
  expect(result?.usage?.output_tokens).toBe(1234) // 结果也原样交回

  const ui = await $.ui.mount({
    plugin: 'wallpaper-ui', component: 'Spinner', requestId: 'site:spinner', surface: 'terminal',
    props: { word: 'Crunching', message: null, suffix: '…', mode: 'responding' },
  })
  expect(await ui.find({ type: 'Text', text: /↓ 1\.2k tokens · 回复中 · high/ })).not.toBe(undefined)
  await ui.unmount()
})

// 真实 gdbus 输出（临时起的假播放器，歌名带中文和单引号）
const GETALL = "({'PlaybackStatus': <'Playing'>, 'Metadata': <{'xesam:title': <\"\u6674\u5929 (Live) it's\">, 'xesam:artist': <['\u5468\u6770\u4f26', 'Guest']>, 'mpris:length': <int64 269000000>, 'mpris:trackid': <objectpath '/t/1'>}>},)"
const LISTNAMES = "(['org.freedesktop.DBus', ':1.7', 'org.mpris.MediaPlayer2.fakeprobe0b7d', 'org.gnome.Shell'],)"

test('MPRIS：从真实 gdbus 输出读出播放器、状态、歌名、歌手', () => {
  expect(mprisNames(LISTNAMES)).toEqual(['org.mpris.MediaPlayer2.fakeprobe0b7d'])
  expect(parseMpris(GETALL)).toEqual({ status: 'Playing', title: "晴天 (Live) it's", artist: '周杰伦 / Guest' })
  expect(parseMpris("({'PlaybackStatus': <'Paused'>, 'Metadata': <{'xesam:title': <'a\\'b'>}>},)")).toEqual({ status: 'Paused', title: "a'b", artist: '' })
  expect(parseMpris('garbage')).toEqual({ status: '', title: '', artist: '' })
})

test('工具图标和律动条', () => {
  expect(toolIcon('Bash')).toBe('❯')
  expect(toolIcon('mcp__x__y')).toBe('⬡')
  expect(toolIcon('Unknown')).toBe('•')
  expect(musicBars(0)).toHaveLength(8)
  expect(musicBars(3).map(b => b.ch).join('')).not.toBe(musicBars(4).map(b => b.ch).join(''))
})

function engineRow(on: any) {
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
}

test('你发的消息加主色竖条；后台通知不加', async ($, on) => {
  engine(on, STATE)
  engineRow(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const mount = (origin: any) =>
    $.ui.mount({ plugin: 'wallpaper-ui', component: 'UserMessage', requestId: 'u1', surface: 'terminal', props: { text: 'hi', origin, isExpanded: false } })
  const mine = await mount({ kind: 'composer' })
  expect(await mine.find({ type: 'Text', text: /engine/ })).not.toBe(undefined) // 原版内容还在
  expect((await mine.find({ type: 'Box', key: 'wallpaper-bar' }))?.props.backgroundColor).toBe(palette('#7a3b5b').accent)
  await mine.unmount()
  const note = await mount({ kind: 'task-notification' })
  expect(await note.find({ type: 'Box', key: 'wallpaper-bar' })).toBe(undefined)
  await note.unmount()
})

test('工具行：图标 + 原版内容 + 跑完显示耗时', async ($, on) => {
  engine(on, STATE)
  engineRow(on)
  on('tool.call', () => ({ result: {} }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: 'ls', tool_use_id: 'tu1' } as any)
  const ui = await $.ui.mount({
    plugin: 'wallpaper-ui', component: 'ToolUse', requestId: 'tu1', surface: 'terminal',
    props: { tool_use_id: 'tu1', tool: 'Bash', input: { command: 'ls' }, isRunning: false, isErrored: false, isInterrupted: false },
  })
  expect((await ui.find({ type: 'Text', text: '❯ ' }))?.props.color).toBe(palette('#7a3b5b').accent)
  expect(await ui.find({ type: 'Text', text: /engine/ })).not.toBe(undefined)
  await ui.unmount()
})

test('折叠的工具组：图标去重、出错标红，原版那一行保留', async ($, on) => {
  const calls = [
    { tool: 'Grep', input: {}, isRunning: false, isErrored: false, isInterrupted: false, tool_use_id: 'g1' },
    { tool: 'Read', input: {}, isRunning: false, isErrored: false, isInterrupted: false, tool_use_id: 'g2' },
    { tool: 'Glob', input: {}, isRunning: false, isErrored: true, isInterrupted: false, tool_use_id: 'g3' },
  ]
  expect(groupIcons(calls)).toEqual([
    { icon: '⌕', isErrored: true, isRunning: false }, // Grep 和 Glob 同一个图标，其中一次出错
    { icon: '◉', isErrored: false, isRunning: false },
  ])
  engine(on, STATE)
  engineRow(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({
    plugin: 'wallpaper-ui', component: 'ToolGroup', requestId: 'grp', surface: 'terminal',
    props: { calls, isActive: false, isExpanded: false },
  })
  expect((await ui.find({ type: 'Text', text: '⌕' }))?.props.color).toBe('error')
  expect((await ui.find({ type: 'Text', text: '◉' }))?.props.color).toBe(palette('#7a3b5b').accent)
  expect(await ui.find({ type: 'Text', text: /engine/ })).not.toBe(undefined)
  await ui.unmount()
})

test('代码块：写完才加上下细线和「语言 · 行数」，原版高亮内容保留', async ($, on) => {
  engine(on, STATE)
  engineRow(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const mount = (isClosed: boolean) =>
    $.ui.mount({ plugin: 'wallpaper-ui', component: 'CodeBlock', requestId: 'c1', surface: 'terminal', props: { language: 'python', source: 'a = 1\nb = 2\nprint(a + b)\n', isClosed } })
  const done = await mount(true)
  expect(await done.find({ type: 'Text', text: /python · 3 行/ })).not.toBe(undefined)
  expect(await done.find({ type: 'Text', text: /engine/ })).not.toBe(undefined)
  await done.unmount()
  const streaming = await mount(false)
  expect((await streaming.find({ type: 'Text', text: /engine/ }))?.text).toBe('engine')
  expect(await streaming.find({ type: 'Text', text: /行/ })).toBe(undefined)
  await streaming.unmount()
})

test('正在播放：有歌在放时显示歌名、歌手和律动条', async ($, on) => {
  engine(on, STATE)
  engineRow(on)
  on('process.run', (_, e) => {
    const out = e.argv.some(a => a.endsWith('.ListNames')) ? LISTNAMES : GETALL
    return { value: { exitCode: 0, stdout: out, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const props = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10 }
  const ui = await $.ui.mount({ plugin: 'wallpaper-ui', component: 'AbovePrompt', requestId: 'band', surface: 'terminal', props } as any)
  expect(await ui.find({ type: 'Text', text: "晴天 (Live) it's" })).not.toBe(undefined)
  expect(await ui.find({ type: 'Text', text: / — 周杰伦 \/ Guest/ })).not.toBe(undefined)
  await ui.unmount()
})

test('仪表盘画出上下文、工具直方图和额度', async ($, on) => {
  engine(on, STATE)
  on('tool.call', () => ({ result: {} }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  await $.tool.call({ tool: 'Bash', command: 'pwd' })
  await $.tool.call({ tool: 'Read', file_path: '/x' })
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({
      plugin: 'wallpaper-ui',
      component: 'Pane',
      requestId: 'wallpaper-dash',
      surface,
      props: { title: '✦ 仪表盘', isFocused: false, bodyColumns: 80, placement: 'inline', scroll: { offset: 0, bodyRows: 40 }, view: {} },
    })
    expect(await ui.find({ type: 'Text', text: /工具调用 · 共 3 次/ })).not.toBe(null)
    expect(await ui.find({ type: 'Text', text: /Bash/ })).not.toBe(null)
    expect(await ui.find({ type: 'Text', text: /7 回合/ })).not.toBe(null)
    expect(await ui.find({ type: 'Text', text: /2h13m 后重置/ })).not.toBe(null)
    await ui.unmount()
  }
})
