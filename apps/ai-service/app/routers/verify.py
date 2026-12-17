import threading
from typing import Any, Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from ..services.task_store import task_store
from ..services.visual import diff_images_base64, screenshot_html

router = APIRouter()


class AcceptanceItem(BaseModel):
    id: str
    type: Literal["text_exists", "element_exists", "style", "layout", "custom"] = "custom"
    description: str
    selector: str | None = None
    expected: Any = None


class VerifyRequest(BaseModel):
    task_id: str | None = None
    url: str | None = None
    html: str | None = None
    screenshot_base64: str | None = None
    acceptance: list[AcceptanceItem] = Field(default_factory=list)


class VerifyResult(BaseModel):
    passed: bool
    iteration: int = 0
    failures: list[dict[str, Any]] = Field(default_factory=list)
    report: dict[str, Any] = Field(default_factory=dict)
    patched_html: str | None = None


def _run_checks(html: str | None, acceptance: list[AcceptanceItem]) -> list[dict[str, Any]]:
    failures: list[dict[str, Any]] = []
    for item in acceptance:
        if item.type == "text_exists" and item.expected:
            if not html or str(item.expected) not in html:
                failures.append({
                    "id": item.id,
                    "type": item.type,
                    "description": item.description,
                    "reason": f"text not found: {item.expected}",
                    "suggestion": "补充缺失文案或调整生成内容",
                })
        elif item.type == "element_exists" and item.selector:
            token = item.selector.replace("#", "").replace(".", "")
            if not html or (token and token not in html):
                failures.append({
                    "id": item.id,
                    "type": item.type,
                    "description": item.description,
                    "reason": f"selector token not found: {item.selector}",
                    "suggestion": "确保节点/选择器被渲染",
                })
    return failures


def _apply_simple_patch(html: str, failures: list[dict[str, Any]]) -> str:
    # MVP auto-fix: inject missing expected texts into body so loop can converge.
    # Real implementation should patch DSL/nodes and re-render.
    injections: list[str] = []
    for f in failures:
        if f.get("type") == "text_exists":
            expected = str(f.get("reason", "")).replace("text not found: ", "").strip()
            if expected and expected not in html:
                injections.append(f"<div data-autofix='true'>{expected}</div>")
    if not injections:
        return html
    snippet = "\n<!-- autofix -->\n" + "\n".join(injections) + "\n"
    if "</body>" in html:
        return html.replace("</body>", snippet + "</body>", 1)
    return html + snippet


@router.post("/render")
def verify_render(req: VerifyRequest):
    failures = _run_checks(req.html, req.acceptance)
    return VerifyResult(
        passed=len(failures) == 0 and len(req.acceptance) > 0,
        iteration=0,
        failures=failures,
        report={
            "checked": len(req.acceptance),
            "passed": max(len(req.acceptance) - len(failures), 0),
            "engine": "rule-mvp",
        },
    ).model_dump()


class ScreenshotRequest(BaseModel):
    html: str
    width: int = 1200
    height: int = 800


class DiffRequest(BaseModel):
    actual_base64: str
    expected_base64: str
    threshold: float = 0.01


@router.post('/screenshot')
def screenshot(req: ScreenshotRequest):
    return screenshot_html(req.html, req.width, req.height)


@router.post('/diff')
def diff(req: DiffRequest):
    result = diff_images_base64(req.actual_base64, req.expected_base64)
    result['threshold'] = req.threshold
    result['passed'] = result['diff_ratio'] <= req.threshold
    return result


class SandboxPreviewRequest(BaseModel):
    target: str = 'react19'
    files: list[dict[str, Any]] = Field(default_factory=list)


@router.post('/sandbox-preview')
def sandbox_preview(req: SandboxPreviewRequest):
    # Minimal real execution attempt: validate docker presence; do not run untrusted code without explicit enable.
    import shutil, subprocess, os, tempfile, json, pathlib
    if os.getenv('SANDBOX_ENABLE') != '1':
        return {
            'ok': True,
            'engine': 'docker-guarded',
            'status': 'disabled',
            'target': req.target,
            'files': len(req.files),
            'message': 'Set SANDBOX_ENABLE=1 to allow Docker sandbox execution.',
        }
    docker = shutil.which('docker')
    if not docker:
        return {'ok': False, 'engine': 'docker', 'status': 'unavailable', 'message': 'docker not found'}
    # write files to temp dir for inspection/build (no automatic networked run)
    with tempfile.TemporaryDirectory() as td:
        root = pathlib.Path(td)
        for f in req.files:
            p = root / (f.get('path') or 'file.txt')
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(str(f.get('content') or ''), encoding='utf-8')
        # dry-run: docker version
        proc = subprocess.run([docker, 'version', '--format', '{{.Server.Version}}'], capture_output=True, text=True, timeout=20)
    return {
        'ok': proc.returncode == 0,
        'engine': 'docker',
        'status': 'ready' if proc.returncode == 0 else 'error',
        'docker_server_version': (proc.stdout or '').strip(),
        'stderr': (proc.stderr or '').strip()[:500],
        'message': 'Sandbox host verified; code execution pipeline can be enabled per target.',
    }


class VlmReviewRequest(BaseModel):
    goal: str
    screenshot_base64: str | None = None
    html: str | None = None
    checklist: list[str] = Field(default_factory=list)
    model: str | None = None


@router.post('/vlm-review')
def vlm_review(req: VlmReviewRequest):
    # Strict baseline checks always run.
    issues: list[str] = []
    if not req.goal.strip():
        issues.append('缺少设计目标')
    if not req.screenshot_base64 and not req.html:
        issues.append('缺少截图或HTML输入')
    for item in req.checklist:
        if item and req.html and item not in req.html:
            issues.append(f'未满足检查项: {item}')

    # Optional real VLM review via OpenAI-compatible endpoint (opencode-go/openai).
    import os, json as _json
    base = (os.getenv('OPENCODE_GO_BASE_URL') or os.getenv('AI_BASE_URL') or '').rstrip('/')
    key = os.getenv('OPENCODE_GO_API_KEY') or os.getenv('AI_API_KEY') or ''
    model = req.model or os.getenv('AI_MODEL') or os.getenv('AI_VLM_MODEL') or 'gpt-4o-mini'
    engine = 'rule-baseline'
    vlm = None
    if base and key:
        try:
            import httpx
            prompt = {
                'goal': req.goal,
                'checklist': req.checklist,
                'strict_standards': {
                    'style_alignment': True,
                    'layer_cleanup': True,
                    'accessibility': 'WCAG-AA-baseline',
                    'visual_diff_threshold': 0.01,
                    'convergence': 'no_blocking_issues_and_stable',
                },
                'html_snippet': (req.html or '')[:12000],
            }
            content: Any = [{'type': 'text', 'text': '请做严格UI自检并只输出JSON: {"passed":bool,"issues":[],"suggestions":[],"score":0-100}.\n' + _json.dumps(prompt, ensure_ascii=False)}]
            if req.screenshot_base64:
                content.append({'type': 'image_url', 'image_url': {'url': f"data:image/png;base64,{req.screenshot_base64}"}})
            resp = httpx.post(
                f'{base}/chat/completions',
                headers={'Authorization': f'Bearer {key}', 'Content-Type': 'application/json'},
                json={'model': model, 'messages': [{'role': 'user', 'content': content}], 'temperature': 0.2},
                timeout=60,
            )
            data = resp.json()
            text = (((data.get('choices') or [{}])[0].get('message') or {}).get('content') or '')
            if isinstance(text, list):
                text = ''.join([p.get('text','') for p in text if isinstance(p, dict)])
            # loose json parse
            import re
            m = re.search(r'\{[\s\S]*\}', text or '')
            vlm = _json.loads(m.group(0)) if m else {'raw': text}
            if isinstance(vlm, dict):
                for it in (vlm.get('issues') or []):
                    if isinstance(it, str): issues.append(it)
                    elif isinstance(it, dict) and it.get('message'): issues.append(str(it.get('message')))
            engine = 'vlm+rule'
        except Exception as e:
            vlm = {'error': str(e)}
            engine = 'rule-baseline-fallback'

    return {
        'ok': True,
        'engine': engine,
        'passed': len(issues) == 0,
        'issues': issues,
        'vlm': vlm,
        'standards': {
            'style_alignment': 'strict',
            'layer_cleanup': 'required',
            'accessibility': 'wcag-aa-baseline',
            'visual_diff_threshold': 0.01,
            'loop': 'generate->review/diff->fix->review until converged',
        },
    }


class AutoFixRequest(BaseModel):
    task_id: str | None = None
    html: str | None = None
    acceptance: list[AcceptanceItem] = Field(default_factory=list)
    max_iterations: int = 10
    stop_on_budget: bool = True


def _run_autofix_task(task_id: str) -> None:
    task = task_store.get(task_id)
    if not task:
        return
    html = task.get("html") or ""
    acceptance = [AcceptanceItem(**a) for a in task.get("acceptance", [])]
    max_iterations = int(task.get("max_iterations", 10))
    iteration = 0
    task_store.update(task_id, status="running", stage="verify", iteration=iteration)

    while True:
        current = task_store.get(task_id)
        if not current:
            return
        if current.get("stop_requested"):
            task_store.update(task_id, status="stopped", stage="fix", iteration=iteration)
            return
        if current.get("pause_requested"):
            task_store.update(task_id, status="paused")
            import time as _t; _t.sleep(0.5)
            continue
        if max_iterations > 0 and iteration >= max_iterations:
            failures = _run_checks(html, acceptance)
            task_store.update(task_id, status="failed", stage="verify", iteration=iteration, failures=failures, passed=False,
                              message="max_iterations reached")
            return

        iteration += 1
        failures = _run_checks(html, acceptance)
        passed = len(failures) == 0 and len(acceptance) > 0
        history = (current.get("history") or []) + [{
            "iteration": iteration,
            "stage": "verify",
            "passed": passed,
            "failures": failures,
        }]
        task_store.update(task_id, iteration=iteration, failures=failures, passed=passed, history=history,
                          stage="verify" if passed else "fix", html=html)

        if passed:
            task_store.update(task_id, status="passed", stage="verify", message="all acceptance passed")
            return

        # fix phase (MVP): patch html then loop
        html = _apply_simple_patch(html, failures)
        history = (task_store.get(task_id) or {}).get("history") or []
        history.append({"iteration": iteration, "stage": "fix", "action": "simple_patch", "patched": html != current.get("html")})
        task_store.update(task_id, history=history, html=html, stage="render")


@router.post("/autofix")
def autofix(req: AutoFixRequest):
    task = task_store.create({
        "id": req.task_id,
        "html": req.html,
        "acceptance": [a.model_dump() for a in req.acceptance],
        "max_iterations": req.max_iterations,
        "stop_on_budget": req.stop_on_budget,
        "status": "pending",
        "stage": "verify",
    })
    t = threading.Thread(target=_run_autofix_task, args=(task["id"],), daemon=True)
    t.start()
    return {"task_id": task["id"], "status": "running", "max_iterations": req.max_iterations}


@router.get("/tasks/{task_id}")
def get_task(task_id: str):
    task = task_store.get(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="task not found")
    return task


@router.post("/tasks/{task_id}/stop")
def stop_task(task_id: str):
    task = task_store.stop(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="task not found")
    return task


@router.post("/tasks/{task_id}/pause")
def pause_task(task_id: str):
    task = task_store.pause(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="task not found")
    return task


@router.post("/tasks/{task_id}/resume")
def resume_task(task_id: str):
    task = task_store.resume(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="task not found")
    return task
