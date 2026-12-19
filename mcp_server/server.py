"""
BlackBook CRM MCP Server (`blackbook-mcp`)

Streamable HTTP MCP server exposing:
1. Read-only PostgreSQL CRM analytics tools (via `blackbook_ro` user).
2. Sandboxed code inspection/editing, async deployment, rollback, and container log tools.
"""

from __future__ import annotations

import hmac
import json
import os
import re
import subprocess
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx
import psycopg
from dotenv import load_dotenv
from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp_guard import CURRENT_CLIENT_KEY, LoopGuard, compute_client_key, make_tool_guard
from mcp.server.transport_security import TransportSecuritySettings
from mcp.types import ToolAnnotations
from psycopg.rows import dict_row
from starlette.applications import Starlette
from starlette.middleware import Middleware
from starlette.middleware.cors import CORSMiddleware
import uvicorn

# Load .env from runtime directory (~/apps/blackbook-mcp/.env) before importing oauth
RUNTIME_DIR = Path(__file__).resolve().parent
load_dotenv(RUNTIME_DIR / ".env")

from oauth import OAuthStore, RESOURCE_URL, PUBLIC_BASE_URL, build_oauth_routes  # noqa: E402

MCP_SECRET_TOKEN = os.getenv("MCP_SECRET_TOKEN", "").strip()
MCP_HOST = os.getenv("MCP_HOST", "127.0.0.1").strip()
MCP_PORT = int(os.getenv("MCP_PORT", "8095"))
PROJECT_ROOT = Path(os.getenv("CRM_PROJECT_DIR", "/opt/blackbook-crm")).resolve()
BACKUP_SCRIPT_PATH = Path(os.getenv("BACKUP_SCRIPT_PATH", "/opt/backups/backup_blackbook.sh"))
CRM_HEALTH_URL = os.getenv("CRM_HEALTH_URL", "http://127.0.0.1:8080/api/health").strip()
RO_DATABASE_URL = os.getenv("RO_DATABASE_URL", "").strip()
JOBS_DIR = (RUNTIME_DIR / "jobs").resolve()
JOBS_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_READ_ROOTS = ("backend", "frontend", "mcp_server")
ALLOWED_READ_FILES = {"docker-compose.yml", ".gitignore", ".env.example"}
ALLOWED_WRITE_ROOTS = ("backend", "frontend")

SKIP_DIR_NAMES = {
    ".git",
    "node_modules",
    "dist",
    "__pycache__",
    ".gradle",
    "build",
    "venv",
    ".venv",
    "uploads",
}

SENSITIVE_EXACT_NAMES = {
    ".env",
    ".backup.env",
    "backup.log",
    "backup_to_gdrive.sh",
    "backup_blackbook.sh",
    "cron.log",
}

SENSITIVE_SUFFIXES = (
    ".env",
    ".key",
    ".pem",
    ".crt",
    ".p12",
    ".pfx",
    ".sql",
    ".sql.gz",
    ".tar.gz",
    ".dump",
)

FORBIDDEN_SQL_TABLES = {
    "users",
    "login_rate_limits",
    "google_integrations",
    "audit_logs",
    "pg_shadow",
    "pg_authid",
    "pg_roles",
    "pg_user",
}

FORBIDDEN_SQL_KEYWORDS = re.compile(
    r"\b(insert|update|delete|drop|alter|truncate|create|grant|revoke|copy|execute|call|do|set|vacuum|analyze|cluster|lock|reindex|comment)\b",
    re.IGNORECASE,
)

SAFE_SHA_RE = re.compile(r"^[A-Za-z0-9_~^.-]{1,64}$")
SAFE_JOB_ID_RE = re.compile(r"^[a-f0-9]{8,32}$")
VALID_SERVICES = {"backend", "web", "db"}
VALID_GRADES = {"strong", "medium", "weak"}
VALID_ROLES = {"installer", "contractor", "reseller", "end_user"}
VALID_CHANNELS = {"whatsapp", "rubika", "eitaa", "telegram", "bale", "instagram"}


# ==================== SANDBOX & SECURITY HELPERS ====================

def _is_sensitive_path(resolved_path: Path) -> bool:
    try:
        rel = resolved_path.relative_to(PROJECT_ROOT)
    except ValueError:
        return True

    parts = rel.parts
    if any(part in {".git", "backups", "uploads"} for part in parts):
        return True

    name_lower = resolved_path.name.lower()
    if name_lower in SENSITIVE_EXACT_NAMES or name_lower.startswith(".env"):
        return True
    if any(name_lower.endswith(suf) for suf in SENSITIVE_SUFFIXES):
        return True
    return False


def _resolve_project_path(raw_path: str, *, for_write: bool = False) -> Path:
    if not raw_path or "\x00" in raw_path:
        raise ValueError("مسیر فایل نامعتبر است.")

    cleaned = raw_path.strip().lstrip("/")
    candidate = (PROJECT_ROOT / cleaned).resolve()

    if not candidate.is_relative_to(PROJECT_ROOT):
        raise ValueError("دسترسی خارج از مسیر پروژه مجاز نیست.")

    if _is_sensitive_path(candidate):
        raise ValueError("دسترسی به فایل‌های حساس (.env، کلیدها، .git و بکاپ) مسدود است.")

    rel = candidate.relative_to(PROJECT_ROOT)
    if not rel.parts:
        raise ValueError("مسیر فایل مشخص نشده است.")

    top = rel.parts[0]
    if for_write:
        if top not in ALLOWED_WRITE_ROOTS:
            raise ValueError("نوشتن و ویرایش فقط در پوشه‌های backend/ و frontend/ مجاز است.")
    else:
        if top not in ALLOWED_READ_ROOTS and str(rel).replace("\\", "/") not in ALLOWED_READ_FILES:
            raise ValueError("خواندن این مسیر مجاز نیست. فقط backend/، frontend/ و فایل‌های مجاز قابل خواندن هستند.")

    if any(part in SKIP_DIR_NAMES for part in rel.parts[:-1]):
        raise ValueError("دسترسی به دایرکتوری‌های بیلد یا وابستگی‌ها مجاز نیست.")

    return candidate


def _resolve_search_roots(subdir: str = "") -> list[Path]:
    cleaned = (subdir or "").strip().strip("/")
    if not cleaned:
        return [PROJECT_ROOT / "backend", PROJECT_ROOT / "frontend"]

    target = (PROJECT_ROOT / cleaned).resolve()
    if not target.is_relative_to(PROJECT_ROOT):
        raise ValueError("دسترسی خارج از مسیر پروژه مجاز نیست.")
    if _is_sensitive_path(target):
        raise ValueError("دسترسی به این مسیر مسدود است.")

    rel = target.relative_to(PROJECT_ROOT)
    if not rel.parts or rel.parts[0] not in ALLOWED_READ_ROOTS:
        raise ValueError("subdir باید داخل backend/ یا frontend/ باشد.")
    if not target.exists():
        raise ValueError(f"مسیر پیدا نشد: {cleaned}")
    return [target]


def _iter_safe_files(roots: list[Path]):
    for root in roots:
        if not root.exists():
            continue
        if root.is_file():
            if not _is_sensitive_path(root):
                yield root
            continue
        for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
            dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIR_NAMES and not d.startswith("."))
            for fname in sorted(filenames):
                fpath = Path(dirpath, fname).resolve()
                if fpath.is_relative_to(PROJECT_ROOT) and not _is_sensitive_path(fpath):
                    yield fpath


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


# ==================== READ-ONLY POSTGRESQL HELPERS ====================

def _get_ro_conn() -> psycopg.Connection:
    if not RO_DATABASE_URL:
        raise RuntimeError("RO_DATABASE_URL در فایل تنظیمات .env تعریف نشده است.")
    return psycopg.connect(RO_DATABASE_URL, autocommit=True, row_factory=dict_row)


def _json_safe(val: Any) -> Any:
    if isinstance(val, datetime):
        return val.isoformat()
    if isinstance(val, list):
        return [_json_safe(x) for x in val]
    if isinstance(val, dict):
        return {k: _json_safe(v) for k, v in val.items()}
    return val


# ==================== BACKGROUND DEPLOY / ROLLBACK JOBS ====================

def _job_paths(job_id: str) -> tuple[Path, Path]:
    if not SAFE_JOB_ID_RE.fullmatch(job_id):
        raise ValueError("شناسه job نامعتبر است.")
    return JOBS_DIR / f"{job_id}.json", JOBS_DIR / f"{job_id}.log"


def _write_job_state(job_id: str, state: dict[str, Any]) -> None:
    meta_path, _ = _job_paths(job_id)
    tmp_path = meta_path.with_suffix(".json.tmp")
    tmp_path.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp_path.replace(meta_path)


def _append_job_log(job_id: str, text: str) -> None:
    _, log_path = _job_paths(job_id)
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
    with log_path.open("a", encoding="utf-8") as f:
        for line in text.splitlines():
            f.write(f"[{stamp}] {line}\n")


def _run_step(job_id: str, step_name: str, cmd: list[str], cwd: Path | None = None, timeout: int = 300) -> str:
    _append_job_log(job_id, f"==> {step_name}: {' '.join(cmd)}")
    proc = subprocess.run(
        cmd,
        cwd=str(cwd or PROJECT_ROOT),
        capture_output=True,
        text=True,
        timeout=timeout,
        shell=False,
    )
    if proc.stdout:
        _append_job_log(job_id, proc.stdout.strip())
    if proc.stderr:
        _append_job_log(job_id, proc.stderr.strip())
    if proc.returncode != 0:
        raise RuntimeError(f"مرحله «{step_name}» با کد خطای {proc.returncode} متوقف شد.")
    return proc.stdout.strip()


def _verify_health(job_id: str, attempts: int = 15, delay_s: float = 2.0) -> None:
    _append_job_log(job_id, f"==> Health check: {CRM_HEALTH_URL}")
    last_err = ""
    for attempt in range(1, attempts + 1):
        try:
            resp = httpx.get(CRM_HEALTH_URL, timeout=5.0)
            if resp.status_code == 200 and '"ok"' in resp.text:
                _append_job_log(job_id, f"Health check PASSED on attempt {attempt}: {resp.text.strip()}")
                return
            last_err = f"HTTP {resp.status_code}: {resp.text[:200]}"
        except Exception as exc:
            last_err = str(exc)
        time.sleep(delay_s)
    raise RuntimeError(f"تست سلامت پس از دیپلوی ناموفق بود: {last_err}")


def _run_backup_if_present(job_id: str) -> None:
    if BACKUP_SCRIPT_PATH.is_file():
        _run_step(job_id, "Database pre-deploy backup", ["bash", str(BACKUP_SCRIPT_PATH)], cwd=BACKUP_SCRIPT_PATH.parent, timeout=180)
    else:
        _append_job_log(job_id, f"Backup script not found at {BACKUP_SCRIPT_PATH}; skipping pre-deploy backup.")


def _python_compile_check(job_id: str) -> None:
    py_files = sorted(str(p) for p in (PROJECT_ROOT / "backend").rglob("*.py") if "__pycache__" not in p.parts)
    if py_files:
        _run_step(job_id, "Python syntax check (py_compile)", ["python3", "-m", "py_compile", *py_files], timeout=60)


def _git_pull_rebase_safely(job_id: str) -> None:
    """Sync local main with origin/main safely before push, aborting cleanly on rebase conflict."""
    try:
        _run_step(
            job_id,
            "Git sync (pull --rebase --autostash origin main)",
            ["git", "pull", "--rebase", "--autostash", "origin", "main"],
            timeout=120,
        )
    except RuntimeError as exc:
        rebase_merge = PROJECT_ROOT / ".git" / "rebase-merge"
        rebase_apply = PROJECT_ROOT / ".git" / "rebase-apply"
        if rebase_merge.exists() or rebase_apply.exists():
            abort_proc = subprocess.run(
                ["git", "rebase", "--abort"],
                cwd=str(PROJECT_ROOT),
                capture_output=True,
                text=True,
                timeout=30,
                shell=False,
            )
            abort_out = ((abort_proc.stdout or "") + "\n" + (abort_proc.stderr or "")).strip()
            _append_job_log(
                job_id,
                f"==> Rebase aborted cleanly (rc={abort_proc.returncode}): {abort_out}",
            )
            raise RuntimeError(
                "تعارض (Rebase Conflict) هنگام همگام‌سازی با origin/main رخ داد؛ "
                "عملیات rebase با 'git rebase --abort' به‌صورت ایمن لغو شد تا مخزن خراب نشود.\n"
                f"{exc}"
            ) from exc
        raise


def _deploy_worker(job_id: str, commit_message: str) -> None:
    state: dict[str, Any] = {
        "job_id": job_id,
        "action": "deploy",
        "status": "running",
        "step": "starting",
        "commit_message": commit_message,
        "started_at": datetime.now(timezone.utc).isoformat(),
        "finished_at": None,
        "error": None,
    }
    _write_job_state(job_id, state)
    try:
        state["step"] = "py_compile"
        _write_job_state(job_id, state)
        _python_compile_check(job_id)

        state["step"] = "backup"
        _write_job_state(job_id, state)
        _run_backup_if_present(job_id)

        state["step"] = "git_commit_push"
        _write_job_state(job_id, state)
        status_out = _run_step(job_id, "Check git status", ["git", "status", "--porcelain"])
        if status_out:
            _run_step(job_id, "Git add backend/frontend", ["git", "add", "--", "backend", "frontend"])
            staged_files = _run_step(job_id, "Verify staged files", ["git", "diff", "--cached", "--name-only"])
            if not staged_files:
                _append_job_log(job_id, "No changes staged under backend/ or frontend/.")
                _git_pull_rebase_safely(job_id)
            else:
                for rel in staged_files.splitlines():
                    if _is_sensitive_path((PROJECT_ROOT / rel).resolve()):
                        _run_step(job_id, "Unstage sensitive file", ["git", "reset", "HEAD", "--", rel])
                        raise RuntimeError(f"فایل حساس {rel} اجازه کامیت ندارد.")
                _run_step(job_id, "Git commit", ["git", "commit", "-m", commit_message])
                _git_pull_rebase_safely(job_id)
                _run_step(job_id, "Git push origin main", ["git", "push", "origin", "main"], timeout=120)
        else:
            _git_pull_rebase_safely(job_id)
            _append_job_log(job_id, "Working tree clean; synced with origin/main and proceeding to rebuild containers.")

        state["step"] = "docker_compose_build"
        _write_job_state(job_id, state)
        _run_step(job_id, "Docker compose up -d --build", ["docker", "compose", "up", "-d", "--build"], timeout=600)

        state["step"] = "health_check"
        _write_job_state(job_id, state)
        _verify_health(job_id)

        state["status"] = "succeeded"
        state["step"] = "completed"
        state["finished_at"] = datetime.now(timezone.utc).isoformat()
        _write_job_state(job_id, state)
        _append_job_log(job_id, "DEPLOY SUCCEEDED.")
    except Exception as exc:
        state["status"] = "failed"
        state["error"] = str(exc)
        state["finished_at"] = datetime.now(timezone.utc).isoformat()
        _write_job_state(job_id, state)
        _append_job_log(job_id, f"DEPLOY FAILED: {exc}")


def _rollback_worker(job_id: str, target_sha: str, mode: str) -> None:
    state: dict[str, Any] = {
        "job_id": job_id,
        "action": "rollback",
        "status": "running",
        "step": "starting",
        "target_commit": target_sha,
        "mode": mode,
        "started_at": datetime.now(timezone.utc).isoformat(),
        "finished_at": None,
        "error": None,
    }
    _write_job_state(job_id, state)
    try:
        state["step"] = "backup"
        _write_job_state(job_id, state)
        _run_backup_if_present(job_id)

        state["step"] = "git_rollback"
        _write_job_state(job_id, state)
        if mode == "revert":
            _run_step(job_id, "Git revert", ["git", "revert", "--no-edit", target_sha])
            _run_step(job_id, "Git push origin main", ["git", "push", "origin", "main"], timeout=120)
        else:
            _run_step(job_id, "Git reset --hard", ["git", "reset", "--hard", target_sha])
            _run_step(job_id, "Git push --force-with-lease", ["git", "push", "--force-with-lease", "origin", "main"], timeout=120)

        state["step"] = "docker_compose_build"
        _write_job_state(job_id, state)
        _run_step(job_id, "Docker compose up -d --build", ["docker", "compose", "up", "-d", "--build"], timeout=600)

        state["step"] = "health_check"
        _write_job_state(job_id, state)
        _verify_health(job_id)

        state["status"] = "succeeded"
        state["step"] = "completed"
        state["finished_at"] = datetime.now(timezone.utc).isoformat()
        _write_job_state(job_id, state)
        _append_job_log(job_id, "ROLLBACK SUCCEEDED.")
    except Exception as exc:
        state["status"] = "failed"
        state["error"] = str(exc)
        state["finished_at"] = datetime.now(timezone.utc).isoformat()
        _write_job_state(job_id, state)
        _append_job_log(job_id, f"ROLLBACK FAILED: {exc}")


# ==================== MCP SERVER & TOOLS ====================

mcp = MCPServer(
    name="blackbook-mcp",
    instructions=(
        "BlackBook CRM MCP server for read-only PostgreSQL CRM analytics and "
        "sandboxed code editing, safe async deployment, rollback, and container log inspection."
    ),
)


READ_ONLY_ANNOTATIONS = ToolAnnotations(
    readOnlyHint=True,
    destructiveHint=False,
    idempotentHint=True,
    openWorldHint=False,
)

MUTATING_ANNOTATIONS = ToolAnnotations(
    readOnlyHint=False,
    destructiveHint=True,
    idempotentHint=False,
    openWorldHint=False,
)

_loop_guard = LoopGuard(
    window_seconds=50.0,
    max_calls=3,
    max_error_repeats=2,
    poll_max_calls=6,
    poll_tools={"get_deploy_status"},
)
guard_tool = make_tool_guard(_loop_guard)


@mcp.tool(annotations=READ_ONLY_ANNOTATIONS)
@guard_tool("get_crm_overview")
def get_crm_overview() -> dict[str, Any]:
    """[BlackBook CRM] دریافت آمار کلی لایه‌های CRM (active, pool, phonebook)، پوشه‌ها، سطح، نقش و پیام‌رسان اصلی."""
    with _get_ro_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT COALESCE(stage, 'active') AS stage, COUNT(*)::int AS count
                FROM businesses
                GROUP BY COALESCE(stage, 'active')
                ORDER BY count DESC;
                """
            )
            by_stage = cur.fetchall()

            cur.execute(
                """
                SELECT f.name, f.color, COUNT(bf.business_id)::int AS count
                FROM folders f
                LEFT JOIN business_folders bf ON bf.folder_id = f.id
                GROUP BY f.id, f.name, f.color
                ORDER BY count DESC, f.name ASC;
                """
            )
            by_folder = cur.fetchall()

            cur.execute(
                """
                SELECT COALESCE(customer_grade, 'unset') AS grade, COUNT(*)::int AS count
                FROM businesses
                WHERE stage = 'active'
                GROUP BY COALESCE(customer_grade, 'unset')
                ORDER BY count DESC;
                """
            )
            by_grade = cur.fetchall()

            cur.execute(
                """
                SELECT COALESCE(customer_role, 'unset') AS role, COUNT(*)::int AS count
                FROM businesses
                WHERE stage = 'active'
                GROUP BY COALESCE(customer_role, 'unset')
                ORDER BY count DESC;
                """
            )
            by_role = cur.fetchall()

            cur.execute(
                """
                SELECT COALESCE(preferred_channel, 'unset') AS channel, COUNT(*)::int AS count
                FROM businesses
                GROUP BY COALESCE(preferred_channel, 'unset')
                ORDER BY count DESC;
                """
            )
            by_channel = cur.fetchall()

            cur.execute("SELECT COUNT(*)::int AS total_messages FROM whatsapp_messages;")
            wa_total = cur.fetchone()["total_messages"]

            cur.execute("SELECT COUNT(*)::int AS total_interactions FROM interactions;")
            inter_total = cur.fetchone()["total_interactions"]

    return {
        "by_stage": _json_safe(by_stage),
        "by_folder": _json_safe(by_folder),
        "active_by_grade": _json_safe(by_grade),
        "active_by_role": _json_safe(by_role),
        "by_preferred_channel": _json_safe(by_channel),
        "total_whatsapp_messages": wa_total,
        "total_interactions": inter_total,
    }


@mcp.tool(annotations=READ_ONLY_ANNOTATIONS)
@guard_tool("segment_customers")
def segment_customers(
    folder_name: str = "",
    customer_grade: str = "",
    customer_role: str = "",
    preferred_channel: str = "",
    inactive_days: int = -1,
    stage: str = "",
    limit: int = 50,
) -> dict[str, Any]:
    """[BlackBook CRM] فیلتر ترکیبی (AND) روی مشتریان بر اساس پوشه، سطح، نقش، پیام‌رسان اصلی و روزهای بی‌فعالیتی."""
    safe_limit = max(1, min(int(limit or 50), 100))
    conditions: list[str] = []
    params: list[Any] = []

    if stage and stage.strip():
        conditions.append("b.stage = %s")
        params.append(stage.strip())

    if folder_name and folder_name.strip():
        conditions.append(
            "EXISTS (SELECT 1 FROM business_folders bf JOIN folders f ON f.id = bf.folder_id "
            "WHERE bf.business_id = b.id AND f.name ILIKE %s ESCAPE '\\')"
        )
        params.append(f"%{_escape_like(folder_name.strip())}%")

    if customer_grade and customer_grade.strip():
        g = customer_grade.strip()
        if g not in VALID_GRADES:
            raise ValueError(f"customer_grade نامعتبر است. مقادیر مجاز: {sorted(VALID_GRADES)}")
        conditions.append("b.customer_grade = %s")
        params.append(g)

    if customer_role and customer_role.strip():
        r = customer_role.strip()
        if r not in VALID_ROLES:
            raise ValueError(f"customer_role نامعتبر است. مقادیر مجاز: {sorted(VALID_ROLES)}")
        conditions.append("b.customer_role = %s")
        params.append(r)

    if preferred_channel and preferred_channel.strip():
        ch = preferred_channel.strip()
        if ch == "none":
            conditions.append("b.preferred_channel IS NULL")
        elif ch not in VALID_CHANNELS:
            raise ValueError(f"preferred_channel نامعتبر است. مقادیر مجاز: {sorted(VALID_CHANNELS)}")
        else:
            conditions.append("b.preferred_channel = %s")
            params.append(ch)

    if inactive_days is not None and int(inactive_days) >= 0:
        days_int = int(inactive_days)
        conditions.append(
            "(b.wa_days_inactive >= %s OR (b.wa_days_inactive IS NULL AND b.updated_at <= NOW() - make_interval(days => %s)))"
        )
        params.extend([days_int, days_int])

    where_sql = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    sql = f"""
        SELECT
            b.id,
            b.name,
            b.phone_normalized,
            b.city,
            b.district,
            b.stage,
            b.customer_grade,
            b.customer_role,
            b.preferred_channel,
            b.lead_source,
            b.wa_tier,
            b.wa_classification,
            b.wa_days_inactive,
            b.wa_msg_count,
            b.updated_at,
            COALESCE(
                (SELECT ARRAY_AGG(f.name ORDER BY f.name)
                 FROM business_folders bf JOIN folders f ON f.id = bf.folder_id
                 WHERE bf.business_id = b.id),
                ARRAY[]::text[]
            ) AS folders
        FROM businesses b
        {where_sql}
        ORDER BY b.wa_days_inactive ASC NULLS LAST, b.updated_at DESC, b.id DESC
        LIMIT %s;
    """
    params.append(safe_limit)

    with _get_ro_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            rows = cur.fetchall()

    return {"count": len(rows), "limit": safe_limit, "customers": _json_safe(rows)}


@mcp.tool(annotations=READ_ONLY_ANNOTATIONS)
@guard_tool("search_whatsapp_insights")
def search_whatsapp_insights(keyword: str, limit: int = 30) -> dict[str, Any]:
    """[BlackBook CRM] جستجوی کلیدواژه در پیام‌های واتساپ و برگرداندن تعداد تکرار و مشتریان مرتبط."""
    kw = (keyword or "").strip()
    if len(kw) < 2:
        raise ValueError("کلیدواژه جستجو باید حداقل ۲ کاراکتر باشد.")
    safe_limit = max(1, min(int(limit or 30), 100))
    like_pat = f"%{_escape_like(kw)}%"

    with _get_ro_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    COUNT(*)::int AS total_matching_messages,
                    COUNT(DISTINCT business_id)::int AS unique_customers_count
                FROM whatsapp_messages
                WHERE text ILIKE %s ESCAPE '\\';
                """,
                (like_pat,),
            )
            totals = cur.fetchone()

            cur.execute(
                """
                WITH matched AS (
                    SELECT
                        wm.business_id,
                        COUNT(*)::int AS match_count,
                        MAX(wm.id) AS last_match_id,
                        (ARRAY_AGG(LEFT(wm.text, 180) ORDER BY wm.id DESC))[1:3] AS sample_snippets
                    FROM whatsapp_messages wm
                    WHERE wm.text ILIKE %s ESCAPE '\\'
                    GROUP BY wm.business_id
                )
                SELECT
                    b.id AS business_id,
                    b.name,
                    b.phone_normalized,
                    b.stage,
                    b.customer_grade,
                    b.customer_role,
                    b.preferred_channel,
                    m.match_count,
                    m.sample_snippets
                FROM matched m
                JOIN businesses b ON b.id = m.business_id
                ORDER BY m.match_count DESC, m.last_match_id DESC
                LIMIT %s;
                """,
                (like_pat, safe_limit),
            )
            customers = cur.fetchall()

    return {
        "keyword": kw,
        "total_matching_messages": totals["total_matching_messages"],
        "unique_customers_count": totals["unique_customers_count"],
        "customers": _json_safe(customers),
    }


@mcp.tool(annotations=READ_ONLY_ANNOTATIONS)
@guard_tool("get_customer_dossier")
def get_customer_dossier(business_id: int) -> dict[str, Any]:
    """[BlackBook CRM] پروفایل کامل مشتری شامل اطلاعات اصلی، پیام‌رسان‌ها، اشخاص، یادداشت‌ها و آخرین ۳۰ پیام واتساپ."""
    bid = int(business_id)
    with _get_ro_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    id, name, city, district, address, phone_normalized,
                    source, lead_source, contact_suffix, stage,
                    customer_grade, customer_role, preferred_channel,
                    wa_tier, wa_classification, wa_days_inactive,
                    wa_last_sender, wa_msg_count, wa_first_msg_date,
                    wa_last_msg_date, wa_last_customer_date, wa_last_out_msg_date,
                    extra_data, created_by_name, created_at, updated_at
                FROM businesses
                WHERE id = %s;
                """,
                (bid,),
            )
            biz = cur.fetchone()
            if not biz:
                raise ValueError(f"مشتری با شناسه {bid} پیدا نشد.")

            cur.execute(
                """
                SELECT f.id, f.name, f.color
                FROM business_folders bf
                JOIN folders f ON f.id = bf.folder_id
                WHERE bf.business_id = %s
                ORDER BY f.name;
                """,
                (bid,),
            )
            folders = cur.fetchall()

            cur.execute(
                """
                SELECT t.id, t.name, t.category, t.color
                FROM business_tags bt
                JOIN tags t ON t.id = bt.tag_id
                WHERE bt.business_id = %s
                ORDER BY t.name;
                """,
                (bid,),
            )
            tags = cur.fetchall()

            cur.execute(
                """
                SELECT id, full_name, role, mobile_normalized, notes, created_at
                FROM contacts
                WHERE business_id = %s
                ORDER BY id DESC;
                """,
                (bid,),
            )
            contacts = cur.fetchall()

            cur.execute(
                """
                SELECT id, platform, value, note, created_at
                FROM business_social_contacts
                WHERE business_id = %s
                ORDER BY id ASC;
                """,
                (bid,),
            )
            social_contacts = cur.fetchall()

            cur.execute(
                """
                SELECT id, status, summary, next_followup_at, created_by_name, created_at
                FROM interactions
                WHERE business_id = %s
                ORDER BY created_at DESC, id DESC
                LIMIT 50;
                """,
                (bid,),
            )
            interactions = cur.fetchall()

            cur.execute(
                """
                SELECT id, ts, from_me, msg_type, text
                FROM whatsapp_messages
                WHERE business_id = %s
                ORDER BY id DESC
                LIMIT 30;
                """,
                (bid,),
            )
            recent_msgs = list(reversed(cur.fetchall()))

    return {
        "business": _json_safe(biz),
        "folders": _json_safe(folders),
        "tags": _json_safe(tags),
        "contacts": _json_safe(contacts),
        "social_contacts": _json_safe(social_contacts),
        "interactions": _json_safe(interactions),
        "recent_whatsapp_messages": _json_safe(recent_msgs),
    }


@mcp.tool(annotations=READ_ONLY_ANNOTATIONS)
@guard_tool("run_readonly_sql")
def run_readonly_sql(query: str) -> dict[str, Any]:
    """[BlackBook CRM] اجرای امن کوئری SELECT فقط-خواندنی با کاربر blackbook_ro و سقف اجباری LIMIT 100."""
    raw = (query or "").strip()
    if raw.endswith(";"):
        raw = raw[:-1].strip()
    if not raw:
        raise ValueError("کوئری نمی‌تواند خالی باشد.")
    if ";" in raw:
        raise ValueError("فقط یک دستور SELECT مجاز است (کاراکتر ; در میان کوئری مجاز نیست).")
    if "--" in raw or "/*" in raw:
        raise ValueError("کامنت SQL در کوئری مجاز نیست.")

    lowered = raw.lower()
    if not (lowered.startswith("select ") or lowered.startswith("with ")):
        raise ValueError("فقط دستورات SELECT یا WITH (Read-Only) مجاز هستند.")
    if FORBIDDEN_SQL_KEYWORDS.search(lowered):
        raise ValueError("کلمه کلیدی غیرمجاز در کوئری فقط-خواندنی تشخیص داده شد.")

    for tbl in FORBIDDEN_SQL_TABLES:
        if re.search(rf"\b{re.escape(tbl)}\b", lowered):
            raise ValueError(f"دسترسی به جدول {tbl} مجاز نیست.")

    wrapped = f"SELECT * FROM ({raw}) AS _mcp_ro_subq LIMIT 100;"
    with _get_ro_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(wrapped)
            rows = cur.fetchall()

    return {"row_count": len(rows), "limit_enforced": 100, "rows": _json_safe(rows)}


# ==================== CODE, DEPLOY & ROLLBACK TOOLS ====================

@mcp.tool(annotations=READ_ONLY_ANNOTATIONS)
@guard_tool("list_project_files")
def list_project_files(subdir: str = "") -> dict[str, Any]:
    """[BlackBook CRM] لیست فایل‌های کد پروژه داخل backend/ و frontend/."""
    roots = _resolve_search_roots(subdir)
    files = [
        str(p.relative_to(PROJECT_ROOT)).replace("\\", "/")
        for p in _iter_safe_files(roots)
    ]
    return {"count": len(files), "files": files[:1000], "truncated": len(files) > 1000}


@mcp.tool(annotations=READ_ONLY_ANNOTATIONS)
@guard_tool("search_code")
def search_code(pattern: str, subdir: str = "") -> dict[str, Any]:
    """[BlackBook CRM] جستجوی متن یا Regex در کدهای پروژه داخل backend/ و frontend/."""
    pat = (pattern or "").strip()
    if not pat:
        raise ValueError("الگوی جستجو نمی‌تواند خالی باشد.")
    try:
        regex = re.compile(pat, re.IGNORECASE)
    except re.error:
        regex = re.compile(re.escape(pat), re.IGNORECASE)

    roots = _resolve_search_roots(subdir)
    matches: list[dict[str, Any]] = []
    max_matches = 100

    for fpath in _iter_safe_files(roots):
        if fpath.stat().st_size > 1_000_000:
            continue
        try:
            text = fpath.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue
        rel = str(fpath.relative_to(PROJECT_ROOT)).replace("\\", "/")
        for idx, line in enumerate(text.splitlines(), start=1):
            if regex.search(line):
                matches.append({"file": rel, "line": idx, "text": line[:240]})
                if len(matches) >= max_matches:
                    return {"count": len(matches), "truncated": True, "matches": matches}

    return {"count": len(matches), "truncated": False, "matches": matches}


@mcp.tool(annotations=READ_ONLY_ANNOTATIONS)
@guard_tool("read_file")
def read_file(path: str, start_line: int = 1, end_line: int = 250) -> dict[str, Any]:
    """[BlackBook CRM] خواندن بخش‌به‌بخش فایل مجاز در پروژه (حداکثر ۴۰۰ خط در هر درخواست)."""
    target = _resolve_project_path(path, for_write=False)
    if not target.is_file():
        raise ValueError(f"فایل پیدا نشد: {path}")

    s_line = max(1, int(start_line or 1))
    e_line = max(s_line, min(int(end_line or (s_line + 249)), s_line + 399))

    all_lines = target.read_text(encoding="utf-8").splitlines()
    total = len(all_lines)
    slice_lines = all_lines[s_line - 1 : e_line]
    numbered = "\n".join(f"{i}: {line}" for i, line in enumerate(slice_lines, start=s_line))

    return {
        "path": str(target.relative_to(PROJECT_ROOT)).replace("\\", "/"),
        "total_lines": total,
        "start_line": s_line,
        "end_line": min(e_line, total),
        "content": numbered,
    }


@mcp.tool(annotations=MUTATING_ANNOTATIONS)
@guard_tool("patch_file")
def patch_file(path: str, old_text: str, new_text: str) -> dict[str, Any]:
    """[BlackBook CRM] ویرایش دقیق بخشی از فایل (فقط داخل backend/ یا frontend/)."""
    target = _resolve_project_path(path, for_write=True)
    if not target.is_file():
        raise ValueError(f"فایل پیدا نشد: {path}")
    if not old_text:
        raise ValueError("old_text نمی‌تواند خالی باشد.")

    content = target.read_text(encoding="utf-8")
    occurrences = content.count(old_text)
    if occurrences == 0:
        raise ValueError("متن old_text در فایل پیدا نشد.")
    if occurrences > 1:
        raise ValueError(f"متن old_text تعداد {occurrences} بار تکرار شده است؛ لطفاً متن یکتاتری بدهید.")

    updated = content.replace(old_text, new_text, 1)
    target.write_text(updated, encoding="utf-8")
    return {
        "ok": True,
        "path": str(target.relative_to(PROJECT_ROOT)).replace("\\", "/"),
        "bytes_written": len(updated.encode("utf-8")),
    }


@mcp.tool(annotations=MUTATING_ANNOTATIONS)
@guard_tool("write_file")
def write_file(path: str, content: str) -> dict[str, Any]:
    """[BlackBook CRM] ایجاد یا بازنویسی فایل (فقط داخل backend/ یا frontend/)."""
    target = _resolve_project_path(path, for_write=True)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(content, encoding="utf-8")
    return {
        "ok": True,
        "path": str(target.relative_to(PROJECT_ROOT)).replace("\\", "/"),
        "bytes_written": len(content.encode("utf-8")),
    }


@mcp.tool(annotations=READ_ONLY_ANNOTATIONS)
@guard_tool("git_status_and_log")
def git_status_and_log(limit: int = 10) -> dict[str, Any]:
    """[BlackBook CRM] مشاهده وضعیت تغییرات فعلی و لیست آخرین کامیت‌های گیت پروژه."""
    safe_limit = max(1, min(int(limit or 10), 50))
    status_proc = subprocess.run(
        ["git", "status", "--short", "--branch"],
        cwd=str(PROJECT_ROOT),
        capture_output=True,
        text=True,
        timeout=15,
        shell=False,
    )
    log_proc = subprocess.run(
        ["git", "log", f"-n{safe_limit}", "--pretty=format:%h|%ad|%an|%s", "--date=iso-strict"],
        cwd=str(PROJECT_ROOT),
        capture_output=True,
        text=True,
        timeout=15,
        shell=False,
    )
    commits = []
    for line in (log_proc.stdout or "").splitlines():
        parts = line.split("|", 3)
        if len(parts) == 4:
            commits.append({"sha": parts[0], "date": parts[1], "author": parts[2], "message": parts[3]})

    return {
        "branch_and_status": (status_proc.stdout or "").strip(),
        "commits": commits,
    }


@mcp.tool(annotations=MUTATING_ANNOTATIONS)
@guard_tool("deploy_changes")
def deploy_changes(commit_message: str) -> dict[str, Any]:
    """[BlackBook CRM] اجرای غیرهمزمان: تست سینتکس، بکاپ دیتابیس، کامیت و پوش گیت، بیلد داکر و تست سلامت."""
    msg = (commit_message or "").strip()
    if len(msg) < 3 or len(msg) > 200 or "\n" in msg:
        raise ValueError("commit_message باید یک خط معتبر بین ۳ تا ۲۰۰ کاراکتر باشد.")

    job_id = uuid.uuid4().hex[:12]
    _write_job_state(
        job_id,
        {
            "job_id": job_id,
            "action": "deploy",
            "status": "queued",
            "step": "queued",
            "commit_message": msg,
            "started_at": datetime.now(timezone.utc).isoformat(),
            "finished_at": None,
            "error": None,
        },
    )
    thread = threading.Thread(target=_deploy_worker, args=(job_id, msg), daemon=False)
    thread.start()
    return {
        "job_id": job_id,
        "status": "running",
        "message": "دیپلوی در پس‌زمینه شروع شد. برای بررسی نتیجه get_deploy_status را صدا بزنید.",
    }


@mcp.tool(annotations=READ_ONLY_ANNOTATIONS)
@guard_tool("get_deploy_status")
def get_deploy_status(job_id: str) -> dict[str, Any]:
    """[BlackBook CRM] بررسی وضعیت زنده یا نتیجه نهایی دیپلوی / Rollback به همراه آخرین خطوط لاگ."""
    meta_path, log_path = _job_paths((job_id or "").strip())
    if not meta_path.is_file():
        raise ValueError(f"Job با شناسه {job_id} پیدا نشد.")

    state = json.loads(meta_path.read_text(encoding="utf-8"))
    log_tail = ""
    if log_path.is_file():
        lines = log_path.read_text(encoding="utf-8", errors="replace").splitlines()
        log_tail = "\n".join(lines[-80:])
    state["log_tail"] = log_tail
    return state


@mcp.tool(annotations=MUTATING_ANNOTATIONS)
@guard_tool("rollback_to_commit")
def rollback_to_commit(commit_sha: str = "HEAD~1", mode: str = "reset") -> dict[str, Any]:
    """[BlackBook CRM] بازگردانی پروژه به یک کامیت قبلی (reset یا revert) و دیپلوی مجدد در پس‌زمینه."""
    sha = (commit_sha or "HEAD~1").strip()
    if not SAFE_SHA_RE.fullmatch(sha):
        raise ValueError("فرمت commit_sha نامعتبر است.")
    if mode not in ("reset", "revert"):
        raise ValueError("mode فقط می‌تواند 'reset' یا 'revert' باشد.")

    check = subprocess.run(
        ["git", "rev-parse", "--verify", sha],
        cwd=str(PROJECT_ROOT),
        capture_output=True,
        text=True,
        timeout=15,
        shell=False,
    )
    if check.returncode != 0:
        raise ValueError(f"کامیت '{sha}' در ریپوزیتوری پیدا نشد.")
    resolved_sha = check.stdout.strip()

    job_id = uuid.uuid4().hex[:12]
    _write_job_state(
        job_id,
        {
            "job_id": job_id,
            "action": "rollback",
            "status": "queued",
            "step": "queued",
            "target_commit": resolved_sha,
            "mode": mode,
            "started_at": datetime.now(timezone.utc).isoformat(),
            "finished_at": None,
            "error": None,
        },
    )
    thread = threading.Thread(target=_rollback_worker, args=(job_id, resolved_sha, mode), daemon=False)
    thread.start()
    return {
        "job_id": job_id,
        "status": "running",
        "target_commit": resolved_sha,
        "mode": mode,
        "message": "بازگردانی در پس‌زمینه شروع شد. وضعیت را با get_deploy_status چک کنید.",
    }


@mcp.tool(annotations=READ_ONLY_ANNOTATIONS)
@guard_tool("get_container_logs")
def get_container_logs(service: str = "backend", lines: int = 80) -> dict[str, Any]:
    """[BlackBook CRM] دریافت آخرین خطوط لاگ کانتینرهای backend، web یا db."""
    svc = (service or "backend").strip().lower()
    if svc not in VALID_SERVICES:
        raise ValueError(f"سرویس نامعتبر است. مقادیر مجاز: {sorted(VALID_SERVICES)}")
    safe_lines = max(1, min(int(lines or 80), 500))

    proc = subprocess.run(
        ["docker", "compose", "logs", "--no-color", "--tail", str(safe_lines), svc],
        cwd=str(PROJECT_ROOT),
        capture_output=True,
        text=True,
        timeout=20,
        shell=False,
    )
    return {
        "service": svc,
        "lines": safe_lines,
        "returncode": proc.returncode,
        "logs": (proc.stdout or "") + (proc.stderr or ""),
    }


# ==================== ASGI AUTH & OAUTH DISPATCHER ====================

PROTECTED_RESOURCE_METADATA_URL = f"{PUBLIC_BASE_URL}/.well-known/oauth-protected-resource"
OAUTH_PUBLIC_PREFIXES = (
    "/.well-known/oauth-protected-resource",
    "/.well-known/oauth-authorization-server",
    "/.well-known/openid-configuration",
    "/oauth/",
)


class MCPGatewayASGIMiddleware:
    """Routes OAuth/Discovery requests publicly and protects /mcp with OAuth access tokens or MCP_SECRET_TOKEN."""

    def __init__(self, mcp_app, oauth_app, oauth_store: OAuthStore):
        self.mcp_app = mcp_app
        self.oauth_app = oauth_app
        self.oauth_store = oauth_store

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.mcp_app(scope, receive, send)
            return

        path = scope.get("path", "")
        if any(path.startswith(prefix) for prefix in OAUTH_PUBLIC_PREFIXES):
            await self.oauth_app(scope, receive, send)
            return

        if not MCP_SECRET_TOKEN or len(MCP_SECRET_TOKEN) < 32:
            await self._send_json(send, 500, {"error": "Server auth token is not configured."})
            return

        headers = {k.lower(): v for k, v in scope.get("headers", [])}
        method = (scope.get("method") or "GET").upper()
        session_id = headers.get(b"mcp-session-id", b"").decode("latin-1").strip()
        if method == "DELETE" and path in ("/mcp", "/mcp/") and session_id:
            normalized_scope = {**scope, "path": "/mcp"} if path == "/mcp/" else scope
            await self._forward_delete_session(normalized_scope, receive, send)
            return

        auth_val = headers.get(b"authorization", b"").decode("latin-1").strip()
        bearer_token = ""
        if auth_val.lower().startswith("bearer "):
            bearer_token = auth_val[7:].strip()

        is_static_valid = bool(bearer_token) and hmac.compare_digest(bearer_token, MCP_SECRET_TOKEN)
        is_oauth_valid = bool(bearer_token) and self.oauth_store.verify_access_token(bearer_token)

        if not (is_static_valid or is_oauth_valid):
            www_auth = f'Bearer resource_metadata="{PROTECTED_RESOURCE_METADATA_URL}"'
            await self._send_json(
                send,
                401,
                {"error": "Unauthorized", "resource_metadata": PROTECTED_RESOURCE_METADATA_URL},
                extra_headers=[(b"www-authenticate", www_auth.encode("ascii"))],
            )
            return

        # Normalize /mcp/ trailing slash if forwarded by reverse proxy
        if path == "/mcp/":
            scope = {**scope, "path": "/mcp"}

        client_info = scope.get("client") or ("", 0)
        client_key = compute_client_key(session_id, bearer_token, str(client_info[0]))
        token_ctx = CURRENT_CLIENT_KEY.set(client_key)
        try:
            await self.mcp_app(scope, receive, send)
        finally:
            CURRENT_CLIENT_KEY.reset(token_ctx)

    async def _forward_delete_session(self, scope, receive, send):
        intercepted_status: list[int] = []
        buffered_headers: list[tuple[bytes, bytes]] = []
        body_chunks: list[bytes] = []

        async def capture_send(message):
            if message["type"] == "http.response.start":
                intercepted_status.append(int(message["status"]))
                buffered_headers.extend(message.get("headers", []))
            elif message["type"] == "http.response.body":
                body_chunks.append(message.get("body", b""))
                if not message.get("more_body", False):
                    st = intercepted_status[0] if intercepted_status else 200
                    if st in (400, 404):
                        await send({"type": "http.response.start", "status": 204, "headers": [(b"content-length", b"0")]})
                        await send({"type": "http.response.body", "body": b""})
                    else:
                        await send({"type": "http.response.start", "status": st, "headers": buffered_headers})
                        await send({"type": "http.response.body", "body": b"".join(body_chunks)})

        await self.mcp_app(scope, receive, capture_send)

    @staticmethod
    async def _send_json(send, status_code: int, payload: dict[str, Any], extra_headers=None):
        body = json.dumps(payload).encode("utf-8")
        headers = [
            (b"content-type", b"application/json"),
            (b"content-length", str(len(body)).encode("ascii")),
            *(extra_headers or []),
        ]
        await send({"type": "http.response.start", "status": status_code, "headers": headers})
        await send({"type": "http.response.body", "body": body})


def build_app():
    oauth_store = OAuthStore(
        db_path=(RUNTIME_DIR / "oauth.db").resolve(),
        csrf_secret=MCP_SECRET_TOKEN,
    )
    oauth_app = Starlette(
        routes=build_oauth_routes(oauth_store),
        middleware=[
            Middleware(
                CORSMiddleware,
                allow_origins=["*"],
                allow_methods=["GET", "POST", "OPTIONS"],
                allow_headers=["*"],
            )
        ],
    )

    security = TransportSecuritySettings(
        enable_dns_rebinding_protection=True,
        allowed_hosts=[
            "127.0.0.1:*",
            "localhost:*",
            "crm.example.com",
            "crm.example.com:*",
        ],
        allowed_origins=[
            "https://crm.example.com",
            "http://127.0.0.1:*",
            "http://localhost:*",
        ],
    )
    inner_app = mcp.streamable_http_app(
        streamable_http_path="/mcp",
        stateless_http=True,
        json_response=True,
        transport_security=security,
        host=MCP_HOST,
    )
    return MCPGatewayASGIMiddleware(inner_app, oauth_app, oauth_store)


app = build_app()

if __name__ == "__main__":
    uvicorn.run(
        app,
        host=MCP_HOST,
        port=MCP_PORT,
        workers=1,
        log_level="info",
    )
