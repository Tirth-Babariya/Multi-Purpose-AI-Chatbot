# app.py
import hmac
from fastapi import FastAPI, File, Form, UploadFile, Path, Body
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import JSONResponse
from werkzeug.utils import secure_filename
from dotenv import load_dotenv
import os, sys, redis, threading, subprocess, json, time
from datetime import datetime

load_dotenv()

UPLOAD_FOLDER = "uploads"
ALLOWED_EXTENSIONS = {"txt", "csv", "pdf", "docx"}
os.makedirs(UPLOAD_FOLDER, exist_ok=True)

app = FastAPI(title="Admin Panel API")

# CORS: wildcard origins are invalid when allow_credentials=True (browsers will
# reject it), so use an explicit origin from env instead of "*".
app.add_middleware(
    CORSMiddleware,
    allow_origins=[os.getenv("FRONTEND_ORIGIN", "http://127.0.0.1:5500")],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Redis connection
try:
    redis_port = os.getenv("REDIS_PORT")
    if not redis_port:
        raise ValueError("REDIS_PORT must be set in .env file")

    r = redis.Redis(
        host=os.getenv("REDIS_HOST"),
        port=int(redis_port),
        username=os.getenv("REDIS_USERNAME") or None,
        password=os.getenv("REDIS_PASSWORD") or None,
        decode_responses=True
    )
    r.ping()
    print("✅ Redis connected")
except Exception as e:
    print(f"❌ Redis connection failed: {e}")
    r = None

def allowed_file(filename):
    return "." in filename and filename.rsplit(".", 1)[1].lower() in ALLOWED_EXTENSIONS

@app.post("/api/upload")
async def upload_file(mode: str = Form(...), file: UploadFile = File(...)):
    if mode.lower() not in ["update", "replace"]:
        return JSONResponse(status_code=400, content={"error": "Invalid mode"})
    if not allowed_file(file.filename):
        return JSONResponse(status_code=400, content={"error": "Invalid file format"})

    filename = secure_filename(file.filename)
    filepath = os.path.join(UPLOAD_FOLDER, filename)
    with open(filepath, "wb") as f:
        f.write(await file.read())

    if r:
        try:
            r.delete("build_logs")
            r.set("build_done", "0")
        except Exception:
            pass

    def run_build_bg():
        subprocess.Popen([sys.executable, "build_db.py", filepath, mode],
                         stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)

    threading.Thread(target=run_build_bg, daemon=True).start()
    return {"message": f"Upload started: {filename}"}

@app.get("/api/logs")
async def get_logs():
    if not r:
        return {"logs": [], "done": True}
    try:
        logs = r.lrange("build_logs", 0, -1)
        done = r.get("build_done") == "1"
        return {"logs": logs, "done": done}
    except Exception:
        return {"logs": [], "done": True}

@app.get("/api/status")
async def get_status():
    if not r:
        return JSONResponse(status_code=500, content={"error": "Redis not connected"})
    keys = list(r.scan_iter("doc:*"))
    return {"redis_status": "connected", "total_chunks": len(keys)}

@app.get("/api/redis_health")
def redis_health():
    try:
        if not r:
            return {"ok": False}
        r.ping()
        return {"ok": True}
    except Exception:
        return {"ok": False}

# ------------------ HISTORY (metadata + on-demand log fetch) ------------------
@app.get("/api/history")
async def get_history(limit: int = 5):
    """
    Return the most recent `limit` history items as metadata only (no logs).
    Newest-first.
    """
    if not r:
        return {"items": []}

    try:
        raw = r.lrange("history_items", -limit, -1)  # oldest->newest for that slice
        items = []
        for s in raw:
            try:
                entry = json.loads(s)
            except Exception:
                continue
            meta = {
                "id": entry.get("id"),
                "name": entry.get("name"),
                "mode": entry.get("mode"),
                "status": entry.get("status"),
                "duration": entry.get("duration"),
                "when": entry.get("when")
            }
            items.append(meta)
        items.reverse()  # newest-first
        return {"items": items}
    except Exception:
        return {"items": []}

@app.get("/api/history/{entry_id}")
async def get_history_item(entry_id: str = Path(..., description="history entry id")):
    """
    Return full history entry (including logs) for the given entry_id.
    Uses fast lookup if history:{id} key exists, otherwise scans list.
    """
    if not r:
        return JSONResponse(status_code=404, content={"error": "History not available"})

    try:
        # Fast path: try direct key
        raw = r.get(f"history:{entry_id}")
        if raw:
            try:
                return json.loads(raw)
            except Exception:
                return JSONResponse(status_code=500, content={"error": "Malformed entry stored"})
        # Fallback: scan list (rare)
        raw_list = r.lrange("history_items", 0, -1)
        for s in reversed(raw_list):
            try:
                entry = json.loads(s)
            except Exception:
                continue
            if entry.get("id") == entry_id:
                return entry
        return JSONResponse(status_code=404, content={"error": "Entry not found"})
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "Failed reading history", "detail": str(e)})

# ------------------ ADMIN: clear redis (protected) ------------------
@app.post("/api/admin/clear")
async def admin_clear(payload: dict = Body(...)):
    """
    Body expected: { "password": "...", "mode": "flushdb"|"delete-docs", "backup": true }
    - flushdb: destructive flush of current Redis DB
    - delete-docs: delete only keys matching "doc:*" and trim large lists (safer)
    """
    if not r:
        return JSONResponse(status_code=500, content={"error": "Redis not available"})

    ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD")
    if not ADMIN_PASSWORD:
        return JSONResponse(status_code=503, content={"error": "ADMIN_PASSWORD not configured on server"})

    pwd = (payload or {}).get("password")
    # Use constant-time comparison to avoid timing attacks on the password check
    if not pwd or not hmac.compare_digest(pwd, ADMIN_PASSWORD):
        return JSONResponse(status_code=403, content={"error": "Invalid password"})

    mode = (payload or {}).get("mode", "flushdb")
    do_backup = bool((payload or {}).get("backup", True))

    backup_err = None
    backup_key = None
    try:
        if do_backup:
            raw = r.lrange("history_items", 0, -1)
            if raw:
                ts = int(time.time())
                bkey = f"history_backup:{ts}"
                # push all items
                r.rpush(bkey, *raw)
                # expire backup after 7 days
                r.expire(bkey, 60 * 60 * 24 * 7)
                backup_key = bkey
    except Exception as e:
        backup_err = str(e)

    try:
        if mode == "delete-docs":
            # delete only doc:* keys and trim big lists
            keys = list(r.scan_iter("doc:*"))
            if keys:
                r.delete(*keys)
            try:
                r.ltrim("build_logs", -50, -1)
                r.ltrim("history_items", -50, -1)
            except Exception:
                pass
            action = "deleted doc:* keys and trimmed lists"
        else:
            # destructive: flush this Redis DB
            r.flushdb()
            action = "flushed DB (flushdb)"

        # log admin action
        try:
            ts = datetime.utcnow().isoformat()
            r.rpush("build_logs", f"[{ts}] ADMIN: performed redis clear ({mode})")
            r.set("admin_last_cleared", ts)
        except Exception:
            pass

        resp = {"ok": True, "action": action}
        if backup_err:
            resp["backup_warning"] = f"Backup attempt failed: {backup_err}"
        if backup_key:
            resp["backup_key"] = backup_key
        return resp

    except Exception as exc:
        return JSONResponse(status_code=500, content={"error": "Failed to clear Redis", "detail": str(exc)})


# Serve frontend files
app.mount("/", StaticFiles(directory="admin_ui/frontend", html=True), name="frontend")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8001, reload=True)
