from typing import Any, Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

router = APIRouter()

PipelineStage = Literal[
    "understand",
    "plan",
    "dsl",
    "generate",
    "render",
    "verify",
    "fix",
    "package",
]


class UnderstandRequest(BaseModel):
    prompt: str
    context: dict[str, Any] | None = None


class PlanRequest(BaseModel):
    requirement: dict[str, Any]
    target: Literal["vue3", "react19", "nestjs", "fastapi"] = "react19"


class TaskStatus(BaseModel):
    task_id: str
    stage: PipelineStage
    status: Literal["pending", "running", "passed", "failed", "stopped"] = "pending"
    iteration: int = 0
    message: str = ""


@router.post("/understand")
def understand(req: UnderstandRequest):
    prompt = req.prompt.strip()
    return {
        "requirement": {
            "summary": prompt[:120],
            "goals": [prompt] if prompt else [],
            "pages": [],
            "constraints": [],
            "acceptance": [],
        }
    }


@router.post("/plan")
def plan(req: PlanRequest):
    req_summary = req.requirement.get("summary", "")
    return {
        "plan": {
            "target": req.target,
            "summary": req_summary,
            "steps": [
                {"id": "understand", "name": "输入理解", "dependsOn": []},
                {"id": "plan", "name": "规划编排", "dependsOn": ["understand"]},
                {"id": "dsl", "name": "DSL 中间表示", "dependsOn": ["plan"]},
                {"id": "generate", "name": "生成渲染", "dependsOn": ["dsl"]},
                {"id": "verify", "name": "本地运行验证", "dependsOn": ["generate"]},
                {"id": "fix", "name": "自动修复循环", "dependsOn": ["verify"]},
                {"id": "package", "name": "一键生成 Docker", "dependsOn": ["verify"]},
            ],
        }
    }


@router.get("/tasks/{task_id}")
def get_task(task_id: str):
    return TaskStatus(task_id=task_id, stage="understand", status="pending").model_dump()
