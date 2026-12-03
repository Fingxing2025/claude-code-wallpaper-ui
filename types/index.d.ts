export type Palette = {
  /** 壁纸画廊记录的原色 */
  base: string
  /** 亮、饱和的主色 */
  accent: string
  /** 邻近色相的第二主色 */
  accent2: string
  /** 近白的浅色 */
  light: string
  /** 很深的底色（和 Ghostty 背景同源） */
  deep: string
  /** 中深的选区色 */
  mid: string
}

export type Limit = { kind: string; percent: number; resetsInMin: number | null }

/** 状态栏和仪表盘要的会话数据，定时刷新，变了才写 */
export type Usage = {
  model: string
  percent: number | null
  tokens: number | null
  window: number | null
  costUsd: number | null
  cacheWarm: boolean | null
  cacheLeftMin: number | null
  limits: Limit[]
  branch: string | null
  /** 会话已进行的分钟数 */
  minutes: number
}

/** 一个已结束的回合 */
export type TurnRecord = {
  ms: number
  tools: Record<string, number>
  ctxBefore: number | null
  ctxAfter: number | null
}

export type Stats = {
  /** 上下文占用的历史（百分比），最多 60 个点 */
  history: number[]
  /** 整个会话各工具调用次数 */
  tools: Record<string, number>
  /** 最近的回合，最多 40 个 */
  turns: TurnRecord[]
}

/** Clawd 的姿势：闭眼、右手高度、流光位置（-1 没有） */
export type ClawdPose = { blink: boolean; arm: 0 | 1 | 2; shine: number }

/** 正在播放的歌（MPRIS） */
export type NowPlaying = { title: string; artist: string }

declare module 'claude-code' {
  interface PluginState {
    'wallpaper-ui': {
      palette: Palette | null
      usage: Shaped<Usage | null>
      stats: Shaped<Stats>
      /** 干活时的动画帧号 */
      frame: number
      clawd: Shaped<ClawdPose>
      nowPlaying: Shaped<NowPlaying | null>
      musicFrame: number
    }
  }
}
