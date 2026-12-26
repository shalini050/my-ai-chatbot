# My AI Chatbot

A modern, ChatGPT-inspired AI chatbot web application built with a **Python (Starlette + Uvicorn + SQLite)** backend and a responsive **glassmorphism** frontend featuring a clean white background, dark black chat message blocks, Light/Dark mode, streaming typing animation, Markdown rendering, syntax-highlighted code blocks, and full support for **English, Tamil (தமிழ்), and Tanglish**.

## Features

- **Modern ChatGPT-inspired UI**: Clean white canvas, crisp dark black user message blocks, frosted glassmorphism sidebar/header/composer/modals, responsive desktop & mobile drawer layout.
- **Full Sidebar**: New Chat, grouped Chat History (Today / Yesterday / Previous 7 Days / Older), live Search across titles & messages, Rename Chat, Delete Chat, Settings, and editable User Profile.
- **Rich Chat Interface**: Welcome screen with capability chips and quick-start cards, auto-expanding composer, Enter to send (`Shift+Enter` for newline), real-time token streaming typing animation, stop generation button, smart auto-scroll with Jump-to-Latest pill, Copy response, Regenerate response, and Clear conversation.
- **Real AI Model Integration (No Fake Responses)**:
  - **Free Local AI via Ollama** (default — works offline with models like `qwen2.5:3b`, `qwen2.5:0.5b`, `llama3.2`, etc.).
  - **Cloud OpenAI-Compatible APIs** (OpenAI, Groq, Google Gemini OpenAI endpoint, OpenRouter, LM Studio, etc.) configured securely via `.env` environment variables.
- **Multilingual & Educational**: Tuned for general knowledge, Python/Java/C/HTML/CSS code generation, step-by-step math, AI/ML/Deep Learning concepts, **English**, **Tamil**, and **Tanglish** — with full conversation context memory.
- **Extras**: Light & Dark mode, Markdown rendering, syntax highlighting with one-click Copy Code, Download conversation (`.md`, `.txt`, `.json`), SQLite chat persistence, error handling & retry controls.

## Quick Start (Windows)

### 1. Ensure dependencies are installed
The core dependencies are lightweight Python packages:
```powershell
pip install -r requirements.txt
```

### 2. Run with Free Local Ollama (Recommended)
1. Install [Ollama](https://ollama.com) if not already installed.
2. Pull a model (this machine already has `qwen2.5:3b` and `qwen2.5:0.5b` installed):
   ```powershell
   ollama pull qwen2.5:3b
   ```
3. Start the app by double-clicking **`start.bat`**, or run:
   ```powershell
   python app.py
   ```
4. Open **http://127.0.0.1:8000** in your browser.

### 3. (Optional) Use a Cloud API Key Instead of Ollama
1. Copy `.env.example` to `.env`:
   ```powershell
   Copy-Item .env.example .env
   ```
2. Set `AI_PROVIDER=openai` and add one of:
   - `OPENAI_API_KEY=...` (default `https://api.openai.com/v1`)
   - `GROQ_API_KEY=...` (auto-detected)
   - `GEMINI_API_KEY=...` (auto-detected)
   - Or any custom `OPENAI_BASE_URL` + `OPENAI_MODEL`
3. Restart `python app.py` and select **Cloud API (OpenAI-Compat)** in Settings.

> API keys are read only by the Python backend from environment variables/`.env` and are **never** exposed to the browser.

## Keyboard Shortcuts

- `Enter` — Send message
- `Shift + Enter` — New line
- `Ctrl + K` — Focus search conversations
- `Ctrl + Shift + O` — Start a new chat
- `Esc` — Close modals / menus / mobile sidebar

## Project Structure

```text
d:\Chatbot\
├── app.py                   # Application entry point
├── start.bat                # One-click Windows launcher
├── requirements.txt         # Python dependencies
├── .env.example             # Environment variable template
├── backend/
│   ├── config.py            # .env loader, defaults, multilingual system prompt
│   ├── database.py          # SQLite persistence (conversations, messages, settings)
│   ├── llm_service.py       # Real streaming Ollama & OpenAI-compatible integrations
│   └── server.py            # Starlette REST + SSE API & static file server
├── frontend/
│   ├── index.html           # Semantic HTML shell & glass modals
│   ├── styles.css           # Light/Dark themes, glassmorphism & responsive layout
│   ├── markdown.js          # Zero-dependency Markdown + syntax highlighter
│   └── app.js               # SPA controller, SSE streaming, CRUD, search & export
├── data/
│   └── chatbot.db           # Auto-created SQLite database
└── tests/
    └── test_app.py          # Automated backend & API test suite
```
