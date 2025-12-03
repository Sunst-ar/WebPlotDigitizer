import os
import re
import tempfile
from datetime import datetime
from pathlib import Path

from flask import Flask, abort, jsonify, request, send_file
from urllib.parse import unquote

PROJECT_ROOT = Path(os.environ.get("WPD_PROJECT_ROOT", "Input Your Path Here")).resolve()
ALLOWED_ID = re.compile(r"^[a-zA-Z0-9._-]+$")  # 只允许字母、数字、点号、下划线、横线

app = Flask(__name__)


def _ensure_storage():
    PROJECT_ROOT.mkdir(parents=True, exist_ok=True)


def _normalize_project_id(project_id: str) -> Path:
    if not project_id:
        abort(400, description="Invalid project id")
    normalized = unquote(project_id).replace("\\", "/").strip("/")
    parts = [part for part in normalized.split("/") if part]
    if not parts:
        abort(400, description="Invalid project id")
    for part in parts:
        if not ALLOWED_ID.match(part):
            abort(400, description="Invalid project id")
    relative_dir = Path(*parts[:-1]) if len(parts) > 1 else Path()
    filename = f"{parts[-1]}.tar"
    candidate = (PROJECT_ROOT / relative_dir / filename).resolve()
    try:
        candidate.relative_to(PROJECT_ROOT)
    except ValueError:
        abort(400, description="Invalid project id")
    return candidate


def _project_path(project_id: str) -> Path:
    _ensure_storage()
    return _normalize_project_id(project_id)


@app.get("/projects")
def list_projects():
    _ensure_storage()
    items = []
    for tar_path in sorted(PROJECT_ROOT.rglob("*.tar")):
        rel_path = tar_path.relative_to(PROJECT_ROOT)
        # 确保使用正斜杠作为路径分隔符（跨平台兼容）
        project_id = str(rel_path.with_suffix("")).replace("\\", "/")
        filename = str(rel_path).replace("\\", "/")
        stat = tar_path.stat()
        items.append(
            {
                "id": project_id,
                "filename": filename,
                "size": stat.st_size,
                "modified": datetime.fromtimestamp(stat.st_mtime).isoformat(),
            }
        )
    return jsonify({"projects": items})


@app.get("/projects/")
def list_projects_slash():
    return list_projects()


@app.get("/projects/<path:project_id>")
def download_project(project_id: str):
    tar_path = _project_path(project_id)
    if not tar_path.exists():
        abort(404, description="Project not found")
    return send_file(
        tar_path,
        mimetype="application/x-tar",
        as_attachment=False,
        download_name=tar_path.name,
        max_age=0,
    )


@app.post("/projects/<path:project_id>")
def upload_project(project_id: str):
    tar_path = _project_path(project_id)
    if request.content_length == 0:
        abort(400, description="Empty payload")

    with tempfile.NamedTemporaryFile(delete=False, dir=str(PROJECT_ROOT)) as tmp:
        tmp.write(request.get_data())
        tmp_path = Path(tmp.name)

    tar_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path.replace(tar_path)
    return jsonify(
        {
            "id": project_id,
            "filename": tar_path.name,
            "size": tar_path.stat().st_size,
        }
    )


if __name__ == "__main__":
    port = int(os.environ.get("MARKINGTOOL_SERVER_PORT", "5001"))
    app.run(host="127.0.0.1", port=port)
