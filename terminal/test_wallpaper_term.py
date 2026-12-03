import json
import struct
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import wallpaper_term as wt


def bmp(width, height, pixel, bpp=24, top_down=False):
    """生成一张纯色（pixel(x, y) → (r, g, b) 0..255）小 BMP，和 sips 输出同格式"""
    step = bpp // 8
    stride = (width * step + 3) & ~3
    rows = []
    for y in range(height):
        row = bytearray()
        for x in range(width):
            r, g, b = pixel(x, y)
            row += bytes([b, g, r] + ([255] if step == 4 else []))
        rows.append(bytes(row) + b"\0" * (stride - len(row)))
    body = b"".join(rows)
    header = b"BM" + struct.pack("<IHHI", 54 + len(body), 0, 0, 54)
    info = struct.pack("<IiiHHIIiiII", 40, width, -height if top_down else height, 1, bpp, 0, len(body), 2835, 2835, 0, 0)
    return header + info + body


class Colors(unittest.TestCase):
    def test_ghostty_theme_has_all_16_slots(self):
        lines = wt.ghostty_text(wt.palette("#7a3b5b")).splitlines()
        for i in range(16):
            self.assertEqual(sum(l.startswith(f"palette = {i}=") for l in lines), 1)
        self.assertIn("palette = 9=" + wt.palette("#7a3b5b")["accent"], lines)

    def test_gray_wallpaper_stays_gray(self):
        ansi = wt.ansi_colors(wt.palette("#808080"))
        for key, color in ansi.items():
            r, g, b = wt.rgb(color)
            self.assertLess(max(r, g, b) - min(r, g, b), 0.02, (key, color))


class Image(unittest.TestCase):
    def test_read_bmp_24_and_32_bit_both_orientations(self):
        for bpp in (24, 32):
            for top_down in (False, True):
                px = wt.read_bmp(bmp(5, 3, lambda x, y: (200, 40, 90), bpp, top_down))
                self.assertEqual(len(px), 15)
                self.assertEqual(wt.to_hex(*px[0]), "#c8285a")

    def test_dominant_color_picks_the_colorful_part(self):
        # 左边三分之二是暗灰，右边是玫红：代表色应该是玫红那一类，而不是灰
        data = bmp(30, 10, lambda x, y: (40, 40, 44) if x < 20 else (180, 60, 110))
        color = wt.dominant_color(wt.read_bmp(data))
        self.assertEqual(color, "#b43c6e")

    def test_dominant_color_of_gray_image_is_gray(self):
        color = wt.dominant_color(wt.read_bmp(bmp(8, 8, lambda x, y: (90 + x, 90 + x, 90 + x))))
        r, g, b = wt.rgb(color)
        self.assertAlmostEqual(r, g, places=2)
        self.assertAlmostEqual(g, b, places=2)

    def test_rejects_non_bmp(self):
        with self.assertRaises(ValueError):
            wt.read_bmp(b"PNG....")


class Sync(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        patches = {
            "COLOR_FILE": self.tmp / "wallpaper-ui/color.json",
            "GHOSTTY_THEME": self.tmp / "ghostty/themes/wallpaper",
            "GALLERY": self.tmp / "no-gallery.json",
            "IS_MAC": False,
            "reload_ghostty": lambda: None,
        }
        for name, value in patches.items():
            p = mock.patch.object(wt, name, value)
            p.start()
            self.addCleanup(p.stop)

    def color_json(self):
        return json.loads(wt.COLOR_FILE.read_text())

    def test_fixed_color_sticks_until_follow(self):
        wt.sync("#3B5D7A")
        self.assertEqual(self.color_json(), {"color": "#3b5d7a", "source": "fixed"})
        self.assertIn("palette = 9=" + wt.palette("#3b5d7a")["accent"], wt.GHOSTTY_THEME.read_text())
        wt.sync()  # 没说 --follow：还是固定色
        self.assertEqual(self.color_json()["source"], "fixed")
        wt.sync(follow=True)  # 没画廊、不是 Mac：退回默认
        self.assertEqual(self.color_json(), {"color": wt.NEUTRAL, "source": "default"})

    def test_gallery_wins_over_default(self):
        wt.GALLERY.write_text(json.dumps({"current": "a", "styles": {"a": {"color": "#7A3B5B"}}}))
        self.assertEqual(wt.sync(), "#7a3b5b")
        self.assertEqual(self.color_json()["source"], "wallpaper-gallery")

    def test_mac_wallpaper_is_cached_until_it_changes(self):
        wall = self.tmp / "wall.heic"
        wall.write_bytes(b"x")
        with mock.patch.object(wt, "IS_MAC", True), mock.patch.object(wt, "mac_wallpaper", lambda: wall), \
                mock.patch.object(wt, "image_color", mock.Mock(return_value="#5c8bc0")) as shrink:
            self.assertEqual(wt.sync(), "#5c8bc0")
            wt.sync()
            self.assertEqual(shrink.call_count, 1)  # 壁纸文件没变，第二次不再缩图
        self.assertEqual(self.color_json()["source"], "mac-wallpaper")

    def test_unchanged_color_writes_nothing(self):
        wt.sync("#7a3b5b")
        before = wt.GHOSTTY_THEME.stat().st_mtime_ns
        self.assertFalse(wt.write_if_changed(wt.GHOSTTY_THEME, wt.ghostty_text(wt.palette("#7a3b5b"))))
        self.assertEqual(wt.GHOSTTY_THEME.stat().st_mtime_ns, before)

    def test_bad_color_is_refused(self):
        with self.assertRaises(SystemExit):
            wt.sync("blue")


if __name__ == "__main__":
    unittest.main()
