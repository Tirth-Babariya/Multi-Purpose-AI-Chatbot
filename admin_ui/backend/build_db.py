#!/usr/bin/env python3
import os, sys, redis, uuid, time, json, traceback
from datetime import datetime
from sentence_transformers import SentenceTransformer
from dotenv import load_dotenv

# Optional: PDF and DOCX support
import pdfplumber  # pip install pdfplumber
import docx        # pip install python-docx
import csv

load_dotenv()

if len(sys.argv) < 3:
    print("Usage: python build_db.py <filepath> <mode>")
    sys.exit(1)

filepath = sys.argv[1]
mode = sys.argv[2].lower()  # "update" or "replace"

# Redis connection
try:
    r = redis.Redis(
        host=os.getenv("REDIS_HOST"),
        port=int(os.getenv("REDIS_PORT")),
        username=os.getenv("REDIS_USERNAME") or None,
        password=os.getenv("REDIS_PASSWORD") or None,
        decode_responses=True
    )
    r.ping()
except redis.RedisError as e:
    print(f"Redis connection failed: {e}")
    sys.exit(1)

def log(msg: str):
    timestamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    full_msg = f"[{timestamp}] {msg}"
    print(full_msg, flush=True)
    try:
        if r:
            r.rpush("build_logs", full_msg)
    except Exception:
        pass

def read_file(filepath):
    """Read text from TXT, CSV, PDF, DOCX"""
    ext = filepath.rsplit(".", 1)[-1].lower()
    text = ""

    if ext in ["txt", "csv"]:
        if ext == "csv":
            with open(filepath, newline='', encoding="utf-8", errors="ignore") as f:
                reader = csv.reader(f)
                text = "\n".join([",".join(row) for row in reader])
        else:
            with open(filepath, "r", encoding="utf-8", errors="ignore") as f:
                text = f.read()
    elif ext == "pdf":
        with pdfplumber.open(filepath) as pdf:
            for page in pdf.pages:
                page_text = page.extract_text()
                if page_text:
                    text += page_text + "\n"
    elif ext == "docx":
        doc = docx.Document(filepath)
        text = "\n".join([p.text for p in doc.paragraphs])
    else:
        log(f"Unsupported file type: {ext}")
    return text

def chunk_text(text, chunk_size=500):
    """Split text into chunks of approx `chunk_size` characters"""
    text = text.replace("\r\n", "\n").strip()
    paragraphs = [p.strip() for p in text.split("\n\n") if p.strip()]

    chunks = []
    for para in paragraphs:
        if len(para) <= chunk_size:
            chunks.append(para)
        else:
            for i in range(0, len(para), chunk_size):
                chunks.append(para[i:i+chunk_size])
    return chunks

# Start build
start_time = time.time()
log("Connected to Redis")
log("Loading embedding model...")
model = SentenceTransformer('all-MiniLM-L6-v2')

if not os.path.exists(filepath):
    log(f"File not found: {filepath}")
    sys.exit(1)

try:
    log(f"Reading file: {filepath}")
    text = read_file(filepath)

    chunks = chunk_text(text, chunk_size=500)
    total_chunks = len(chunks)
    log(f"Chunked into {total_chunks} parts.")

    if mode == "replace":
        log("Clearing old database entries...")
        keys = list(r.scan_iter("doc:*"))
        if keys:
            r.delete(*keys)
            log(f"Deleted {len(keys)} old chunks.")

    log("Storing chunks into Redis...")
    for i, chunk in enumerate(chunks, start=1):
        chunk_id = f"doc:{uuid.uuid4()}"
        embedding_vector = model.encode(chunk).tolist()
        r.hset(chunk_id, mapping={
            "text": chunk,
            "vector": json.dumps(embedding_vector)
        })
        percent = int((i / total_chunks) * 100)
        log(f"Stored chunk {i}/{total_chunks} ({percent}%)")
        time.sleep(0.05)

    dur = time.time() - start_time
    log("Build completed successfully!")

    # Save history
    logs = r.lrange("build_logs", 0, -1) if r else []
    entry = {
        "id": str(uuid.uuid4()),
        "name": os.path.basename(filepath),
        "mode": mode,
        "status": "success",
        "duration": dur,
        "when": datetime.now().isoformat(),
        "logs": logs
    }
    r.rpush("history_items", json.dumps(entry))
    try:
        r.publish("doc_updates", "new_docs_uploaded")
        log("Notified chat app: new docs are ready!")
    except Exception as e:
        log(f"Failed to notify chat app: {e}")
    r.set("build_done", "1")

except Exception as exc:
    tb = traceback.format_exc()
    log(f"Build failed: {exc}")
    log(tb)
    dur = time.time() - start_time
    entry = {
        "id": str(uuid.uuid4()),
        "name": os.path.basename(filepath),
        "mode": mode,
        "status": "error",
        "duration": dur,
        "when": datetime.now().isoformat(),
        "logs": r.lrange("build_logs", 0, -1) if r else []
    }
    try:
        r.rpush("history_items", json.dumps(entry))
    except Exception:
        pass
    if r:
        r.set("build_done", "1")
    sys.exit(1)
