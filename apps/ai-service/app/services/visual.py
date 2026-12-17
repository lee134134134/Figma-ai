import base64
import io
import os
from typing import Any

from PIL import Image, ImageChops, ImageStat

# Docker/CI 内无沙箱、无 /dev/shm 大空间时必需的启动参数
_CHROMIUM_ARGS = ["--headless=new", "--no-sandbox", "--disable-dev-shm-usage"]


def _placeholder_png(width: int = 1200, height: int = 800) -> str:
    img = Image.new("RGB", (width, height), "#f5f5f5")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode("utf-8")


def _launch_chromium(p: Any) -> Any:
    """优先系统已装 Chrome（channel='chrome'，免下载 Playwright 浏览器），失败再试自带 chromium。"""
    last_err: Exception | None = None
    for kwargs in ({"channel": "chrome"}, {}):
        try:
            return p.chromium.launch(headless=True, args=_CHROMIUM_ARGS, **kwargs)
        except Exception as e:  # noqa: BLE001 - 逐个候选降级
            last_err = e
    raise last_err or RuntimeError("chromium launch failed")


def render_design(
    html: str,
    width: int,
    height: int,
    scale: float = 1.0,
    format: str = "png",
    wait_timeout_ms: int = 8000,
) -> dict[str, Any]:
    """把完整设计稿 HTML 渲染成精确尺寸的 PNG/JPEG（CPU，Chromium 截图）。

    截图用 clip 限定在文档区域 [0,0,width,height]，避免阴影/溢出把尺寸撑大；
    device_scale_factor=scale 实现 1x/2x 高清导出，输出尺寸 = width*scale × height*scale。
    """
    width = int(width)
    height = int(height)
    scale = float(scale or 1)
    fmt = "jpeg" if format == "jpeg" else "png"
    out_w, out_h = round(width * scale), round(height * scale)
    try:
        from playwright.sync_api import sync_playwright  # type: ignore

        with sync_playwright() as p:
            browser = _launch_chromium(p)
            page = browser.new_page(
                viewport={"width": width, "height": height},
                device_scale_factor=scale,
            )
            warning: str | None = None
            try:
                page.set_content(html or "<html><body></body></html>", wait_until="networkidle", timeout=wait_timeout_ms)
            except Exception:  # noqa: BLE001 - 远程图片慢/挂掉不应让整体渲染失败
                warning = f"networkidle 等待超时({wait_timeout_ms}ms)，用已加载内容截图"
                try:
                    page.wait_for_load_state("load", timeout=wait_timeout_ms)
                except Exception:  # noqa: BLE001
                    pass
            # 等待图片解码完成（data URL/远程图），避免导出空白图
            try:
                page.evaluate(
                    """() => Promise.all(Array.from(document.images || []).map(img => {
                        if (img.complete && img.naturalWidth > 0) return;
                        return new Promise(res => { img.addEventListener('load', res, {once:true}); img.addEventListener('error', res, {once:true}); });
                    }))"""
                )
            except Exception:  # noqa: BLE001
                pass
            shot = page.screenshot(
                full_page=False,
                clip={"x": 0, "y": 0, "width": width, "height": height},
                type=fmt,
                **({"quality": 80} if fmt == "jpeg" else {}),
            )
            browser.close()
        out: dict[str, Any] = {
            "ok": True,
            "engine": "playwright",
            "width": out_w,
            "height": out_h,
            "image_base64": base64.b64encode(shot).decode("utf-8"),
            "format": fmt,
        }
        if warning:
            out["warning"] = warning
        return out
    except Exception as e:  # noqa: BLE001 - 与 screenshot_html 一致的降级策略
        return {
            "ok": True,
            "engine": "placeholder",
            "width": out_w,
            "height": out_h,
            "image_base64": _placeholder_png(out_w, out_h),
            "format": "png",
            "warning": f"playwright unavailable: {e}",
        }


def warmup_render() -> dict[str, Any]:
    """预热 Chromium/Playwright，减少首张导出冷启动。"""
    html = "<!doctype html><html><body style='margin:0;background:#fff'></body></html>"
    return render_design(html, 64, 64, scale=1, format="png", wait_timeout_ms=3000)


def screenshot_html(html: str, width: int = 1200, height: int = 800) -> dict[str, Any]:
    # Real screenshot when Playwright is available; fallback keeps pipeline runnable.
    try:
        from playwright.sync_api import sync_playwright  # type: ignore

        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": width, "height": height})
            page.set_content(html or "<html><body></body></html>", wait_until="load")
            png = page.screenshot(full_page=True)
            browser.close()
        return {
            "ok": True,
            "engine": "playwright",
            "width": width,
            "height": height,
            "screenshot_base64": base64.b64encode(png).decode("utf-8"),
            "html_len": len(html or ""),
        }
    except Exception as e:
        return {
            "ok": True,
            "engine": "placeholder",
            "width": width,
            "height": height,
            "screenshot_base64": _placeholder_png(width, height),
            "html_len": len(html or ""),
            "warning": f"playwright unavailable: {e}",
        }


def diff_images_base64(a_b64: str, b_b64: str) -> dict[str, Any]:
    a = Image.open(io.BytesIO(base64.b64decode(a_b64))).convert("RGBA")
    b = Image.open(io.BytesIO(base64.b64decode(b_b64))).convert("RGBA")
    if a.size != b.size:
        b = b.resize(a.size)
    diff = ImageChops.difference(a, b)
    stat = ImageStat.Stat(diff)
    mean = sum(stat.mean) / (len(stat.mean) * 255)
    bbox = diff.getbbox()
    out = io.BytesIO()
    diff.save(out, format="PNG")
    return {
        "ok": True,
        "diff_ratio": round(mean, 6),
        "changed": mean > 0.001,
        "bbox": list(bbox) if bbox else None,
        "diff_png_base64": base64.b64encode(out.getvalue()).decode("utf-8"),
    }
