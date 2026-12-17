import os
import threading

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .routers import health, pipeline, render, verify
from .services.visual import warmup_render

app = FastAPI(title="RunUI AI Service", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health.router)
app.include_router(pipeline.router, prefix="/pipeline", tags=["pipeline"])
app.include_router(verify.router, prefix="/verify", tags=["verify"])
app.include_router(render.router, prefix="/render", tags=["render"])


@app.on_event("startup")
def _warmup_render() -> None:
    if os.getenv("RENDER_WARMUP", "1") != "1":
        return

    def _run() -> None:
        try:
            print("[render] warmup start")
            r = warmup_render()
            print(f"[render] warmup done engine={r.get('engine')}")
        except Exception as e:  # noqa: BLE001
            print(f"[render] warmup failed: {e}")

    threading.Thread(target=_run, daemon=True).start()
