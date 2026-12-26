"""Main entry point for My AI Chatbot."""

from __future__ import annotations

import uvicorn

from backend.config import get_env_config


def main() -> None:
    env = get_env_config()
    host = str(env["host"])
    port = int(env["port"])
    print("=" * 52)
    print("  My AI Chatbot is starting...")
    print(f"  Open in browser: http://{host}:{port}")
    print(f"  Ollama endpoint: {env['ollama_host']}")
    print("=" * 52)
    uvicorn.run(
        "backend.server:app",
        host=host,
        port=port,
        reload=False,
        log_level="info",
    )


if __name__ == "__main__":
    main()
