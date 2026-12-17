from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from ..services.visual import render_design

router = APIRouter()


class RenderDesignRequest(BaseModel):
    """完整设计稿渲染请求。

    DesignDoc -> HTML 由调用方（apps/api，复用 packages/shared 的 exportHtml）完成，
    这里只负责 HTML -> PNG/JPEG，保证渲染器只有一份。
    """

    html: str = Field(min_length=1)
    width: int = Field(gt=0, le=10000)
    height: int = Field(gt=0, le=10000)
    scale: float = Field(default=1, ge=0.5, le=3)
    format: Literal["png", "jpeg"] = "png"
    wait_timeout_ms: int = Field(default=8000, ge=500, le=60000)


@router.post("/design")
def render(req: RenderDesignRequest):
    return render_design(
        req.html,
        req.width,
        req.height,
        scale=req.scale,
        format=req.format,
        wait_timeout_ms=req.wait_timeout_ms,
    )
