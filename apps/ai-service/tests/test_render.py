"""方案 A：/render/design HTML -> PNG 渲染测试。

fixture 是与 packages/shared 的 exportHtml() 输出同构的静态 HTML：
DesignDoc -> HTML 的唯一实现在 packages/shared，Python 服务只负责 HTML -> 位图。
浏览器不可用时（engine=placeholder）相关用例跳过，保证 CI 无 Chrome 也能跑通。
"""
import base64
import io

import pytest
from PIL import Image, ImageStat

from app.services.visual import render_design

SAMPLE_HTML = """<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="UTF-8" /><title>RunUI 示例</title><style>
  * { margin:0; padding:0; box-sizing:border-box; }
  html,body { background:#ffffff; }
  body { font-family:-apple-system,"PingFang SC",sans-serif; -webkit-font-smoothing:antialiased; }
  .fig-root { position:relative; width:400px; min-height:300px; background:#ffffff; overflow:hidden; }
  .card { position:absolute; left:24px; top:24px; width:352px; height:120px; background:#4f46e5; border-radius:16px; }
  .title { position:absolute; left:40px; top:52px; font-size:28px; font-weight:700; color:#ffffff; }
  .body { position:absolute; left:24px; top:168px; width:352px; font-size:14px; color:#1f2329; line-height:1.6; }
  .thumb { position:absolute; left:24px; top:220px; width:120px; height:56px; border-radius:8px;
           background:linear-gradient(135deg, #f97316, #db2777); }
</style></head><body><div class="fig-root">
  <div class="card"></div>
  <div class="title">RunUI 设计稿</div>
  <div class="body">渲染测试示例：包含色块、文字与图片占位。</div>
  <div class="thumb"></div>
</div></body></html>"""


def _decode(result: dict) -> Image.Image:
    assert result["ok"] is True
    img = Image.open(io.BytesIO(base64.b64decode(result["image_base64"])))
    img.load()
    return img


def _require_browser(result: dict) -> None:
    if result.get("engine") != "playwright":
        pytest.skip(f"playwright/chrome 不可用: {result.get('warning')}")


def test_render_png_size_and_non_placeholder():
    result = render_design(SAMPLE_HTML, 400, 300)
    _require_browser(result)
    img = _decode(result)
    assert img.format == "PNG"
    assert img.size == (400, 300)
    # 非纯色占位：像素标准差应明显大于 0
    stddev = ImageStat.Stat(img.convert("RGB")).stddev
    assert sum(stddev) / len(stddev) > 5


def test_render_2x_scales_dimensions():
    result = render_design(SAMPLE_HTML, 400, 300, scale=2)
    _require_browser(result)
    img = _decode(result)
    assert img.size == (800, 600)


def test_render_jpeg_format():
    result = render_design(SAMPLE_HTML, 400, 300, format="jpeg")
    _require_browser(result)
    img = _decode(result)
    assert img.format == "JPEG"
    assert result["format"] == "jpeg"


def test_remote_image_timeout_still_returns_full_screenshot():
    html = SAMPLE_HTML.replace(
        "</div></body>",
        '<img class="remote" src="http://10.255.255.1/never.png" style="position:absolute;left:160px;top:220px;width:56px;height:56px" /></div></body>',
    )
    result = render_design(html, 400, 300, wait_timeout_ms=1000)
    _require_browser(result)
    img = _decode(result)
    assert img.size == (400, 300)
    assert result.get("warning")


def test_router_validates_payload():
    from fastapi.testclient import TestClient

    from app.main import app

    client = TestClient(app)
    # 缺 width/height/html -> 422
    assert client.post("/render/design", json={}).status_code == 422
    assert client.post("/render/design", json={"html": "<p>x</p>", "width": 0, "height": 10}).status_code == 422


def test_router_renders_via_endpoint():
    from fastapi.testclient import TestClient

    from app.main import app

    client = TestClient(app)
    res = client.post("/render/design", json={"html": SAMPLE_HTML, "width": 200, "height": 150, "scale": 1})
    assert res.status_code == 200
    result = res.json()
    _require_browser(result)
    assert _decode(result).size == (200, 150)
