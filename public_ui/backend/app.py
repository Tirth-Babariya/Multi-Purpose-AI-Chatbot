import os, json, uuid, time, threading
import redis
import numpy as np
from dotenv import load_dotenv
from fastapi import FastAPI
from pydantic import BaseModel
from fastapi.middleware.cors import CORSMiddleware
from sentence_transformers import SentenceTransformer
from fastapi.staticfiles import StaticFiles
import google.generativeai as genai
from fastapi.responses import StreamingResponse
from concurrent.futures import ThreadPoolExecutor

# ------------------ ENV & CONFIG ------------------
load_dotenv()
COMPANY_NAME = os.getenv("COMPANY_NAME", "According to the text below")
if not COMPANY_NAME:
    raise ValueError("COMPANY_NAME must be set in .env file")

# ------------------ REDIS ------------------
r = redis.Redis(
    host=os.getenv("REDIS_HOST"),
    port=int(os.getenv("REDIS_PORT")),
    username=os.getenv("REDIS_USERNAME"),
    password=os.getenv("REDIS_PASSWORD"),
    decode_responses=True
)

# ------------------ GEMINI ------------------
genai.configure(api_key=os.getenv("GEMINI_API_KEY"))

# ------------------ EMBEDDING MODEL ------------------
model = SentenceTransformer('all-MiniLM-L6-v2')

# ------------------ LOAD DOCS ------------------
all_docs = []
lock = threading.Lock()  # to prevent race conditions

def load_all_docs():
    """Reload all docs from Redis into memory"""
    docs = []
    for key in r.scan_iter("doc:*"):
        data = r.hgetall(key)
        if "vector" not in data:
            continue
        vec = np.array(json.loads(data["vector"]))
        docs.append({"text": data["text"], "vector": vec})
    print(f"🔄 Reloaded {len(docs)} docs into memory")
    return docs

def reload_docs():
    global all_docs
    with lock:
        all_docs = load_all_docs()

# Initial load
reload_docs()

# ------------------ PUB/SUB WATCHER ------------------
def watch_doc_updates():
    pubsub = r.pubsub()
    pubsub.subscribe("doc_updates")
    print("👀 Watching Redis channel: doc_updates")
    for message in pubsub.listen():
        if message["type"] == "message":
            print("🔔 Detected doc update, reloading memory...")
            reload_docs()

threading.Thread(target=watch_doc_updates, daemon=True).start()

# ------------------ FASTAPI APP ------------------
app = FastAPI(title="Company AI Chatbot")
origins = ["http://127.0.0.1:5500"]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ------------------ DATA MODEL ------------------
class Query(BaseModel):
    question: str

# ------------------ VECTOR SEARCH ------------------
def get_context(query, top_k=3):
    query_vec = model.encode(query)
    query_norm = np.linalg.norm(query_vec)
    sims = []
    with lock:  # ensure thread-safety while reading all_docs
        for doc in all_docs:
            sim = np.dot(query_vec, doc["vector"]) / (query_norm * np.linalg.norm(doc["vector"]))
            sims.append((sim, doc["text"]))
    sims.sort(key=lambda x: x[0], reverse=True)
    return "\n".join([text for _, text in sims[:top_k]])

# ------------------ GEMINI LLM ------------------
def ask_gemini(prompt):
    model_gemini = genai.GenerativeModel("gemini-2.0-flash")
    response = model_gemini.generate_content(prompt)
    return response.text

executor = ThreadPoolExecutor(max_workers=2)

# ------------------ ENDPOINTS ------------------
@app.post("/chat")
async def chat_endpoint(query: Query):
    session_id = str(uuid.uuid4())
    start_time = time.time()
    context = get_context(query.question)
    final_prompt = f"""
You are a friendly and professional company representative for {COMPANY_NAME}.
- No Markdown, use simple hyphen bullets.
Context:
{context}
Question:
{query.question}
"""
    answer = await executor.submit(ask_gemini, final_prompt)
    elapsed = round(time.time() - start_time, 3)
    return {"session_id": session_id, "response": answer, "time_taken": elapsed}

@app.post("/chat/stream")
async def chat_stream(query: Query):
    context = get_context(query.question)
    final_prompt = f"""
You are a friendly and professional company representative for {COMPANY_NAME}. When answering: - Do NOT use Markdown formatting like *, **, or ###. - Always present lists with simple hyphen (-) bullets, each on its own line. - Keep responses clean and readable for plain text chat. Only use the information from the context below. If the answer is not in the context, politely apologize. Context: {context} Question: {query.question}
"""

    def word_generator():
        answer = ask_gemini(final_prompt)
        words = answer.split()
        for word in words:
            yield f"data: {word}\n\n"
            time.sleep(0.02)
        yield "data: [DONE]\n\n"

    return StreamingResponse(word_generator(), media_type="text/event-stream")

app.mount("/", StaticFiles(directory="public_ui/frontend", html=True), name="frontend")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000, reload=True)