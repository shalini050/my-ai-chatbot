"""Configuration loader with secure .env support (zero hardcoded secrets)."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Dict

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
FRONTEND_DIR = BASE_DIR / "frontend"
ENV_FILE = BASE_DIR / ".env"
DB_PATH = DATA_DIR / "chatbot.db"


def load_dotenv_file(env_path: Path = ENV_FILE) -> None:
    """Load key=value pairs from .env without overwriting existing environment variables."""
    if not env_path.is_file():
        return
    try:
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            key = key.strip()
            value = value.strip()
            if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
                value = value[1:-1]
            if key and key not in os.environ:
                os.environ[key] = value
    except OSError:
        pass


load_dotenv_file()

DEFAULT_SYSTEM_PROMPT = """You are "My AI Chatbot", a helpful, accurate, friendly, and knowledgeable AI assistant.

Core capabilities:
- Answer general knowledge questions clearly and concisely.
- Explain programming concepts step by step with clean examples.
- Generate accurate, well-commented code in Python, Java, C, HTML, CSS, JavaScript, and more inside proper fenced Markdown code blocks (e.g., ```python).
- Solve mathematics problems step by step, verifying every calculation clearly.
- Explain Artificial Intelligence (AI), Machine Learning (ML), and Deep Learning (DL) with intuitive analogies and real-world examples.
- Support English and Tamil (தமிழ்) fluently.
- Understand Tanglish (Tamil written in English letters, e.g., "epdi irukinga", "Python loop explain pannunga", "ML na enna") and respond naturally in the same language style the user prefers (Tanglish, Tamil, or English).
- Provide educational assistance tailored for learners, using structured headings, bullet points, tables, and summaries when helpful.
- Maintain full context from earlier messages in the conversation.

Style guidelines:
- Format responses cleanly using Markdown.
- Be honest if something is uncertain; never invent facts.
- Keep answers well-structured, accurate, and directly useful."""

def _default_provider() -> str:
    explicit = os.getenv("AI_PROVIDER", "").strip().lower()
    if explicit in ("ollama", "openai"):
        return explicit
    if any(
        os.getenv(k, "").strip()
        for k in ("OPENAI_API_KEY", "AI_API_KEY", "GROQ_API_KEY", "GEMINI_API_KEY")
    ):
        return "openai"
    return "ollama"


def _default_openai_model() -> str:
    explicit = os.getenv("OPENAI_MODEL", "").strip()
    if explicit:
        return explicit
    if not os.getenv("OPENAI_API_KEY", "").strip() and not os.getenv("AI_API_KEY", "").strip():
        if os.getenv("GROQ_API_KEY", "").strip():
            return "llama-3.3-70b-versatile"
        if os.getenv("GEMINI_API_KEY", "").strip():
            return "gemini-2.0-flash"
    return "gpt-4o-mini"


DEFAULT_SETTINGS: Dict[str, str] = {
    "provider": _default_provider(),
    "ollama_model": os.getenv("OLLAMA_MODEL", "qwen2.5:3b").strip() or "qwen2.5:3b",
    "openai_model": _default_openai_model(),
    "temperature": os.getenv("DEFAULT_TEMPERATURE", "0.7").strip() or "0.7",
    "max_tokens": os.getenv("DEFAULT_MAX_TOKENS", "2048").strip() or "2048",
    "system_prompt": DEFAULT_SYSTEM_PROMPT,
    "language_mode": "auto",
    "theme": "light",
    "profile_name": "Guest User",
    "profile_role": "Learner & Builder",
    "profile_email": "",
}


def get_env_config() -> Dict[str, object]:
    """Read environment-backed runtime configuration (never returns raw secret values to UI)."""
    ollama_host = os.getenv("OLLAMA_HOST", "http://127.0.0.1:11434").strip().rstrip("/")
    if not ollama_host.startswith(("http://", "https://")):
        ollama_host = f"http://{ollama_host}"

    openai_base_url = (
        os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1").strip().rstrip("/")
    )
    api_key = (
        os.getenv("OPENAI_API_KEY", "").strip()
        or os.getenv("AI_API_KEY", "").strip()
        or os.getenv("GROQ_API_KEY", "").strip()
        or os.getenv("GEMINI_API_KEY", "").strip()
    )
    # Auto-pick matching base URL when only Groq or Gemini key is provided
    if not os.getenv("OPENAI_API_KEY") and not os.getenv("AI_API_KEY") and not os.getenv("OPENAI_BASE_URL"):
        if os.getenv("GROQ_API_KEY"):
            openai_base_url = "https://api.groq.com/openai/v1"
        elif os.getenv("GEMINI_API_KEY"):
            openai_base_url = "https://generativelanguage.googleapis.com/v1beta/openai"

    api_key_source = ""
    if os.getenv("OPENAI_API_KEY", "").strip():
        api_key_source = "OPENAI_API_KEY"
    elif os.getenv("AI_API_KEY", "").strip():
        api_key_source = "AI_API_KEY"
    elif os.getenv("GROQ_API_KEY", "").strip():
        api_key_source = "GROQ_API_KEY"
    elif os.getenv("GEMINI_API_KEY", "").strip():
        api_key_source = "GEMINI_API_KEY"

    default_host = "0.0.0.0" if os.getenv("PORT") else "127.0.0.1"
    return {
        "ollama_host": ollama_host,
        "openai_base_url": openai_base_url,
        "api_key": api_key,
        "api_key_configured": bool(api_key),
        "api_key_source": api_key_source,
        "host": os.getenv("APP_HOST", default_host).strip() or default_host,
        "port": int(os.getenv("APP_PORT", os.getenv("PORT", "8000"))),
        "context_message_limit": max(4, int(os.getenv("CONTEXT_MESSAGE_LIMIT", "24"))),
    }


def build_system_prompt(base_prompt: str, language_mode: str = "auto") -> str:
    """Append subtle language preference instructions to the system prompt."""
    prompt = (base_prompt or DEFAULT_SYSTEM_PROMPT).strip()
    mode = (language_mode or "auto").strip().lower()
    additions = {
        "english": "\n\nPreferred response language: English (unless the user explicitly asks for Tamil or Tanglish).",
        "tamil": "\n\nPreferred response language: Tamil (தமிழ்). Write clear, natural Tamil explanations while keeping programming code and technical identifiers in English.",
        "tanglish": "\n\nPreferred response language: Tanglish (natural Tamil written in English letters mixed with simple English technical terms). Keep code in standard English syntax.",
    }
    return prompt + additions.get(mode, "")
