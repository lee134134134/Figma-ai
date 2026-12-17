import threading
import time
import uuid
from typing import Any


class TaskStore:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._tasks: dict[str, dict[str, Any]] = {}

    def create(self, payload: dict[str, Any]) -> dict[str, Any]:
        now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        task = {
            "id": payload.get("id") or str(uuid.uuid4()),
            "status": "pending",
            "stage": "verify",
            "iteration": 0,
            "max_iterations": int(payload.get("max_iterations", 10)),
            "stop_requested": False,
            "pause_requested": False,
            "passed": False,
            "failures": [],
            "history": [],
            "screenshots": [],
            "diffs": [],
            "standards": payload.get("standards") or {},
            "created_at": now,
            "updated_at": now,
            **payload,
        }
        with self._lock:
            self._tasks[task["id"]] = task
        return task

    def get(self, task_id: str) -> dict[str, Any] | None:
        with self._lock:
            t = self._tasks.get(task_id)
            return dict(t) if t else None

    def update(self, task_id: str, **patch: Any) -> dict[str, Any] | None:
        with self._lock:
            t = self._tasks.get(task_id)
            if not t:
                return None
            t.update(patch)
            t["updated_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
            return dict(t)

    def stop(self, task_id: str) -> dict[str, Any] | None:
        return self.update(task_id, stop_requested=True, status="stopped", stage="fix")

    def pause(self, task_id: str) -> dict[str, Any] | None:
        return self.update(task_id, pause_requested=True, status="paused")

    def resume(self, task_id: str) -> dict[str, Any] | None:
        return self.update(task_id, pause_requested=False, status="running")


task_store = TaskStore()
