<h1 align="center">🤖 Multi-Purpose AI Chatbot</h1>


An intelligent chatbot system built with **FastAPI**, **Redis Cloud**, and **SentenceTransformer embeddings**.  

It has **two separate portals**:

- **Public Chatbot UI** 🗣️ → End users interact with the chatbot (ask questions, get context-aware answers).  
- **Admin UI** 🔧 → Admins upload/manage documents, monitor logs, and control the Redis database.  

---

## 🎥 Project Demo

### 🔧 Admin Panel
![Admin Demo](docs/gifs/admin.gif)

### 💬 Public Chatbot
![Chatbot Demo](docs/gifs/chatbot.gif)

---

## 🌟 Features

### Public Chatbot UI
- Simple and clean interface for users to interact with the chatbot.
- Answers based on documents uploaded by the admin.
- Semantic search using **SentenceTransformer embeddings** for better accuracy.
- Fast responses using **Redis vector search**.

### Admin UI
- Secure login with an **admin password**.
- Upload supported documents (`PDF`, `TXT`, `CSV`).
- Automatic **text chunking** and **embedding generation**.
- Real-time **logs and progress tracking**.
- View **history of uploads** (filename, time, duration, status).
- Option to **clear Redis database** for performance testing.

---

## ⚙️ Tech Stack

- **Backend**: FastAPI  
- **Database / Vector Store**: Redis (hosted on Redis Cloud)  
- **Embeddings**: SentenceTransformer (`all-MiniLM-L6-v2`)  
- **Frontend**: HTML, CSS, JavaScript  
- **Deployment**: Uvicorn  

---


## 📂 Project Structure
```
project-root/
│── public_ui/  # Public chatbot 
│ ├── frontend/ 
│ │ ├── index.html
│ │ ├── style.css
│ │ ├── script.js
│ │
│ └── backend/ 
│ ├── app.py
│ ├── redis_connection.py
│ ├── demo.py
│ └── init.py
│
│── admin_ui/ # Admin portal
│ ├── frontend/ 
│ │ ├── index.html
│ │ ├── style.css
│ │ ├── script.js
│ │
│ └── backend/ 
│ ├── admin_app.py
│ ├── build_db.py
│ └── init.py
│
│── uploads/ # Uploaded files (PDF, TXT, CSV)
│── requirements.txt 
│── .env 
```

---

## ⚙️ Tech Stack

- **Frontend**: HTML, CSS, JavaScript  
- **Backend**: FastAPI (Python)  
- **Database**: Redis Cloud (vector storage & logs)  
- **AI Model**: SentenceTransformer (`all-MiniLM-L6-v2`)  
- **Integration**: Gemini API (LLM responses)  

---

## 📋 Prerequisites

Before setting up the project, ensure you have:

- Python 3.10 or later
- A Redis Cloud account
- A Gemini API key
- Git (to clone the repository)

---

## 🔑 Environment Variables

Create a `.env` file in the root folder with:
```
GEMINI_API_KEY=your_gemini_api_key
ADMIN_PASSWORD=your_admin_password

//Redis Cloud details

REDIS_HOST=your_redis_host
REDIS_PORT=your_redis_port
REDIS_USERNAME=default
REDIS_PASSWORD=your_redis_password
```
> ⚡ Note: We are using **Redis Cloud**, so no need to run Redis locally.

---

## 🚀 Setup & Installation

### 1️⃣ Clone the Repository
```bash
git clone https://github.com/Tirth-Babariya/Multi-Purpose-AI-Chatbot.git
cd multi-purpose-chatbot
```

### 2️⃣ Create Virtual Environment
```
python -m venv .venv
source .venv/bin/activate   # On Linux/Mac
.venv\Scripts\activate      # On Windows
```

### 3️⃣ Install Dependencies
```
pip install -r requirements.txt
```

### 4️⃣ Verify .env
Make sure you have filled all the environment variables correctly.

--- 

## Running the Applications

### Public Chatbot UI
```
cd public_ui/backend
uvicorn app:app --reload --port 8000
```
👉 Access Public Chatbot: http://localhost:8000/index.html

### Admin Panel
```
cd admin_ui/backend
uvicorn admin_app:app --reload --port 8001
```
👉 Access Admin Panel: http://localhost:8001/index.html

---

## 📌 Future Enhancements

- Add user authentication for chatbot usage.
- Support for more file types (Word, Excel).
- Improve UI/UX with modern frameworks like React or Vue.
- Enable analytics dashboard for admins.

## 📜 License

This project is licensed under the MIT License – free to use and modify.

<br>

<p align="center">
  👨‍💻 <b>Developed by Tirth Babariya</b>  <br>
🌙 Late Nights | ☕ Strong Coffee | 💡 Big Ideas  
</p>

