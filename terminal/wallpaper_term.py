#!/usr/bin/env python3
"""壁纸色 → Ghostty 的整套 16 色主题 + 插件（wallpaper-ui）读的颜色文件。Mac、Linux 都能跑，只用标准库。

    python3 wallpaper_term.py                    # 取色，写主题和 color.json（没变就什么都不写）
    python3 wallpaper_term.py --color '#7a3b5b'  # 不跟壁纸，固定用这个颜色
    python3 wallpaper_term.py --follow           # 取消固定颜色，重新跟壁纸

只写这两个文件，不改任何配置：
    ~/.config/ghostty/themes/wallpaper        Ghostty 主题（配置里写 theme = wallpaper 才会用上）
    ~/.config/wallpaper-ui/color.json         插件读的颜色

取色顺序：--color 固定的颜色 → 壁纸画廊 state.json（Linux 桌面美化）→ Mac 当前桌面壁纸的主色 → 默认薰衣草灰。
配色算法和 桌面美化/desk_theme.palette()、app_sync.ansi_colors() 一致（那边有测试对照）。
"""
import colorsys
import json
import os
import re
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

HOME = Path.home()
CONFIG = Path(os.environ.get("XDG_CONFIG_HOME", HOME / ".config"))
GALLERY = Path(os.environ.get("XDG_DATA_HOME", HOME / ".local/share")) / "wallpaper-gallery/state.json"
COLOR_FILE = CONFIG / "wallpaper-ui/color.json"
GHOSTTY_THEME = CONFIG / "ghostty/themes/wallpaper"
HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
NEUTRAL = "#8c86a6"
IS_MAC = sys.platform == "darwin"


# ---------- 配色（和 desk_theme.palette、app_sync.ansi_colors 一致） ----------

def rgb(hex_color):
    return tuple(int(hex_color[i:i + 2], 16) / 255 for i in (1, 3, 5))


def to_hex(r, g, b):
    return "#" + "".join(f"{round(min(1, max(0, c)) * 255):02x}" for c in (r, g, b))


def _shade(h, s, lightness, saturation):
    return to_hex(*colorsys.hls_to_rgb(h, lightness, saturation))


def palette(color):
    h, _l, s = colorsys.rgb_to_hls(*rgb(color or NEUTRAL))
    gray = s < 0.08
    vivid = s if gray else max(s, 0.62)
    return {
        "accent": _shade(h, s, 0.72, vivid),
        "accent2": _shade((h + 0.07) % 1.0, s, 0.76, vivid),
        "light": _shade(h, s, 0.92, s if gray else max(s, 0.7)),
        "term_bg": _shade(h, s, 0.085, s if gray else min(max(s, 0.25), 0.4)),
        "selection": _shade(h, s, 0.3, s if gray else min(max(s, 0.3), 0.45)),
    }


def _toward(h, target_deg, most):
    d = (target_deg / 360 - h + 0.5) % 1.0 - 0.5
    return max(-most, min(most, d))


def ansi_colors(pal):
    """壁纸配色 → {0..15: 颜色, 'foreground': 颜色}。Claude Code 的 dark-ansi 主题全部颜色都取这里：
    9 = 主色（Clawd、删除行），11 = 邻近色（权限模式），3 = 用量条和警告，10 = 成功 ✓ 和新增行，
    8 = 你发的消息底色，4/12 5/13 6/14 = 代码高亮，1/2 = 报错和 diff。"""
    h, _l, s = colorsys.rgb_to_hls(*rgb(pal["accent"]))
    gray = s < 0.08

    def shade(dh, lightness, want):
        return to_hex(*colorsys.hls_to_rgb((h + dh) % 1.0, lightness, s if gray else want))

    red = _toward(h, 0, 0.07)
    cool = -0.05 if _toward(h, 0, 0.5) >= 0 else 0.05
    colors = {
        1: shade(red, 0.68, 0.78),
        2: shade(cool, 0.77, 0.55), 10: shade(cool, 0.85, 0.65),
        3: shade(_toward(h, 60, 0.04), 0.72, 0.65),
    }
    colors.update({
        0: shade(0, 0.14, 0.3), 8: shade(0, 0.33, 0.25),
        7: shade(0, 0.82, 0.25), 15: shade(0, 0.94, 0.35),
        9: pal["accent"], 11: pal["accent2"],
        4: shade(-0.10, 0.72, 0.62), 12: shade(-0.10, 0.78, 0.7),
        5: shade(0.06, 0.72, 0.55), 13: shade(0.06, 0.80, 0.6),
        6: shade(-0.22, 0.74, 0.55), 14: shade(-0.22, 0.80, 0.6),
        "foreground": shade(0, 0.89, 0.3),
    })
    return colors


def ghostty_text(pal):
    ansi = ansi_colors(pal)
    return "\n".join([
        "# 由 wallpaper_term.py 按当前壁纸自动生成，手改会被覆盖",
        *(f"palette = {i}={ansi[i]}" for i in range(16)),
        f"foreground = {ansi['foreground']}",
        f"background = {pal['term_bg']}",
        f"cursor-color = {pal['accent']}",
        f"cursor-text = {pal['term_bg']}",
        f"selection-background = {pal['selection']}",
        f"selection-foreground = {ansi['foreground']}",
    ]) + "\n"


# ---------- 取色 ----------

def gallery_color(path=None):
    try:
        data = json.loads(Path(path or GALLERY).read_text())
        color = data["styles"][data["current"]]["color"]
    except (OSError, ValueError, KeyError, TypeError):
        return None
    return color.lower() if isinstance(color, str) and HEX_RE.match(color) else None


def read_bmp(data):
    """sips 转出来的小 BMP（24/32 位、不压缩）→ [(r, g, b), ...]，0..1"""
    if data[:2] != b"BM":
        raise ValueError("不是 BMP")
    offset = struct.unpack_from("<I", data, 10)[0]
    width, height = struct.unpack_from("<ii", data, 18)
    bpp, compression = struct.unpack_from("<HI", data, 28)
    if bpp not in (24, 32) or compression not in (0, 3):
        raise ValueError(f"不支持的 BMP：{bpp} 位，压缩 {compression}")
    step = bpp // 8
    stride = (width * step + 3) & ~3
    pixels = []
    for row in range(abs(height)):
        base = offset + row * stride
        for col in range(width):
            b, g, r = data[base + col * step: base + col * step + 3]
            pixels.append((r / 255, g / 255, b / 255))
    return pixels


def dominant_color(pixels):
    """一张图的代表色：按色相分 24 格、用彩度加权投票，取得票最多那格的平均色；
    整张图几乎没有彩色时返回平均灰（palette() 会让灰壁纸保持灰）。"""
    bins = [[0.0, 0.0, 0.0, 0.0] for _ in range(24)]  # 权重、r、g、b
    total = [0.0, 0.0, 0.0]
    chroma_sum = 0.0
    for r, g, b in pixels:
        total[0] += r
        total[1] += g
        total[2] += b
        h, l, s = colorsys.rgb_to_hls(r, g, b)
        chroma = s * (1 - abs(2 * l - 1))
        chroma_sum += chroma
        if chroma < 0.04:
            continue
        cell = bins[int(h * 24) % 24]
        cell[0] += chroma
        cell[1] += r * chroma
        cell[2] += g * chroma
        cell[3] += b * chroma
    n = max(1, len(pixels))
    best = max(bins, key=lambda c: c[0])
    if chroma_sum / n < 0.03 or best[0] == 0:
        return to_hex(*(t / n for t in total))
    return to_hex(best[1] / best[0], best[2] / best[0], best[3] / best[0])


def mac_wallpaper():
    """Mac 当前桌面壁纸的文件路径；取不到（比如会动的航拍壁纸）就是 None"""
    try:
        out = subprocess.run(["osascript", "-e", 'tell application "System Events" to get picture of current desktop'],
                             capture_output=True, text=True, timeout=10).stdout.strip()
    except (OSError, subprocess.TimeoutExpired):
        return None
    return Path(out) if out and Path(out).is_file() else None


def image_color(path):
    with tempfile.TemporaryDirectory() as tmp:
        bmp = Path(tmp) / "small.bmp"
        subprocess.run(["sips", "-s", "format", "bmp", "-z", "48", "48", str(path), "--out", str(bmp)],
                       capture_output=True, timeout=30, check=True)
        return dominant_color(read_bmp(bmp.read_bytes()))


def previous():
    try:
        return json.loads(COLOR_FILE.read_text())
    except (OSError, ValueError):
        return {}


def pick_color(forced=None, follow=False):
    """→ (颜色, 来源, 壁纸文件签名或 None)"""
    if forced:
        if not HEX_RE.match(forced):
            sys.exit(f"颜色要写成 #rrggbb，收到的是 {forced!r}")
        return forced.lower(), "fixed", None
    old = previous()
    if old.get("source") == "fixed" and not follow and HEX_RE.match(old.get("color", "")):
        return old["color"], "fixed", None  # 固定过颜色：不跟壁纸，直到 --follow
    color = gallery_color()
    if color:
        return color, "wallpaper-gallery", None
    if IS_MAC:
        wall = mac_wallpaper()
        if wall:
            stamp = f"{wall}:{wall.stat().st_mtime_ns}"
            if old.get("wallpaper") == stamp and HEX_RE.match(old.get("color", "")):
                return old["color"], "mac-wallpaper", stamp  # 壁纸没换，不用再缩图
            try:
                return image_color(wall), "mac-wallpaper", stamp
            except (OSError, ValueError, subprocess.SubprocessError) as err:
                print(f"读不了壁纸 {wall}：{err}", file=sys.stderr)
    return NEUTRAL, "default", None


def write_if_changed(path, text):
    path = Path(path)
    try:
        if path.read_text() == text:
            return False
    except OSError:
        pass
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(text)
    tmp.replace(path)
    return True


def reload_ghostty():
    """Linux：让开着的 Ghostty 重读配置（只用 D-Bus，不发信号）。Mac 版没有外部重载接口，按 ⌘⇧, 重载。"""
    if IS_MAC:
        return
    try:
        subprocess.run(["gdbus", "call", "--session", "--dest", "com.mitchellh.ghostty", "--object-path",
                        "/com/mitchellh/ghostty", "--method", "org.gtk.Actions.Activate", "reload-config", "[]", "{}"],
                       capture_output=True, timeout=5)
    except (OSError, subprocess.SubprocessError):
        pass


def sync(forced=None, follow=False):
    color, source, stamp = pick_color(forced, follow)
    pal = palette(color)
    info = {"color": color, "source": source}
    if stamp:
        info["wallpaper"] = stamp
    wrote_color = write_if_changed(COLOR_FILE, json.dumps(info, ensure_ascii=False, indent=2) + "\n")
    wrote_theme = write_if_changed(GHOSTTY_THEME, ghostty_text(pal))
    if wrote_theme:
        reload_ghostty()
    if wrote_color or wrote_theme:
        print(f"壁纸色 {color}（{source}）→ {GHOSTTY_THEME}")
    return color


def main(argv):
    forced = None
    if "--color" in argv:
        i = argv.index("--color")
        if i + 1 >= len(argv):
            sys.exit(__doc__)
        forced = argv[i + 1]
    sync(forced, follow="--follow" in argv)


if __name__ == "__main__":
    main(sys.argv[1:])
