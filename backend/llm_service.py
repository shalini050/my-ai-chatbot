"""Real AI model streaming service supporting Ollama (local/free) and OpenAI-compatible APIs."""

from __future__ import annotations

import json
from typing import Any, AsyncIterator, Dict, List

import httpx

from backend.config import get_env_config


class LLMError(Exception):
    """User-friendly error raised when an AI provider fails."""


async def check_ollama_status(timeout: float = 4.0) -> Dict[str, Any]:
    """Check if Ollama is reachable and list installed local models."""
    env = get_env_config()
    host = str(env["ollama_host"])
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.get(f"{host}/api/tags")
            resp.raise_for_status()
            data = resp.json()
            models = []
            for item in data.get("models", []):
                name = item.get("name") or item.get("model")
                if not name:
                    continue
                size_bytes = item.get("size") or 0
                details = item.get("details") or {}
                models.append(
                    {
                        "name": name,
                        "size_gb": round(size_bytes / (1024**3), 2) if size_bytes else None,
                        "parameter_size": details.get("parameter_size") or "",
                        "family": details.get("family") or "",
                    }
                )
            return {
                "available": True,
                "host": host,
                "models": models,
                "error": None,
            }
    except httpx.ConnectError:
        return {
            "available": False,
            "host": host,
            "models": [],
            "error": (
                f"Cannot connect to Ollama at {host}. "
                "Start Ollama (run `ollama serve` or open the Ollama app) and try again."
            ),
        }
    except Exception as exc:
        return {
            "available": False,
            "host": host,
            "models": [],
            "error": f"Ollama status check failed: {exc}",
        }


async def stream_ollama_chat(
    messages: List[Dict[str, str]],
    model: str,
    temperature: float = 0.7,
    max_tokens: int = 2048,
) -> AsyncIterator[str]:
    """Stream real tokens from a local Ollama server via /api/chat."""
    env = get_env_config()
    host = str(env["ollama_host"])
    chosen_model = (model or "").strip() or "qwen2.5:3b"

    payload = {
        "model": chosen_model,
        "messages": messages,
        "stream": True,
        "options": {
            "temperature": float(temperature),
            "num_predict": int(max_tokens),
        },
    }

    timeout = httpx.Timeout(connect=10.0, read=180.0, write=15.0, pool=10.0)
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            async with client.stream("POST", f"{host}/api/chat", json=payload) as resp:
                if resp.status_code != 200:
                    raw = (await resp.aread()).decode("utf-8", errors="ignore")
                    detail = raw
                    try:
                        parsed = json.loads(raw)
                        detail = parsed.get("error") or raw
                    except Exception:
                        pass
                    if resp.status_code == 404 or "not found" in detail.lower():
                        raise LLMError(
                            f"Model `{chosen_model}` is not pulled in Ollama. "
                            f"Run `ollama pull {chosen_model}` or choose an installed model in Settings."
                        )
                    raise LLMError(f"Ollama returned HTTP {resp.status_code}: {detail}")

                async for line in resp.aiter_lines():
                    if not line:
                        continue
                    try:
                        chunk = json.loads(line)
                    except json.JSONDecodeError:
                        continue
                    if chunk.get("error"):
                        raise LLMError(f"Ollama error: {chunk['error']}")
                    msg = chunk.get("message") or {}
                    token = msg.get("content") or ""
                    if token:
                        yield token
                    if chunk.get("done"):
                        break
    except LLMError:
        raise
    except httpx.ConnectError as exc:
        raise LLMError(
            f"Could not connect to Ollama at {host}. "
            "Make sure Ollama is running (`ollama serve`), or switch to an API provider in Settings."
        ) from exc
    except httpx.ReadTimeout as exc:
        raise LLMError(
            "Ollama took too long to respond. Try a smaller model (e.g. `qwen2.5:0.5b`) or a shorter prompt."
        ) from exc
    except Exception as exc:
        raise LLMError(f"Unexpected Ollama error: {exc}") from exc


async def stream_openai_compatible_chat(
    messages: List[Dict[str, str]],
    model: str,
    temperature: float = 0.7,
    max_tokens: int = 2048,
) -> AsyncIterator[str]:
    """Stream real tokens from any OpenAI-compatible API (OpenAI, Groq, Gemini OpenAI endpoint, etc.)."""
    env = get_env_config()
    api_key = str(env["api_key"])
    base_url = str(env["openai_base_url"]).rstrip("/")

    if not api_key:
        raise LLMError(
            "No API key is configured. Add `OPENAI_API_KEY` (or `GROQ_API_KEY` / `GEMINI_API_KEY`) "
            "to your `.env` file, restart the server, or switch to free local **Ollama** in Settings."
        )

    chosen_model = (model or "").strip() or "gpt-4o-mini"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    payload = {
        "model": chosen_model,
        "messages": messages,
        "temperature": float(temperature),
        "max_tokens": int(max_tokens),
        "stream": True,
    }

    timeout = httpx.Timeout(connect=12.0, read=180.0, write=15.0, pool=10.0)
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            async with client.stream(
                "POST",
                f"{base_url}/chat/completions",
                headers=headers,
                json=payload,
            ) as resp:
                if resp.status_code != 200:
                    raw = (await resp.aread()).decode("utf-8", errors="ignore")
                    detail = raw
                    try:
                        parsed = json.loads(raw)
                        err_obj = parsed.get("error")
                        if isinstance(err_obj, dict):
                            detail = err_obj.get("message") or raw
                        elif err_obj:
                            detail = str(err_obj)
                    except Exception:
                        pass
                    if resp.status_code == 401:
                        raise LLMError(
                            "API authentication failed (HTTP 401). Please verify your API key in `.env`."
                        )
                    if resp.status_code == 429:
                        raise LLMError(
                            f"Rate limit or quota reached (HTTP 429): {detail}"
                        )
                    raise LLMError(f"AI API returned HTTP {resp.status_code}: {detail}")

                async for raw_line in resp.aiter_lines():
                    line = raw_line.strip()
                    if not line or line.startswith(":"):
                        continue
                    if not line.startswith("data:"):
                        continue
                    data_str = line[5:].strip()
                    if data_str == "[DONE]":
                        break
                    try:
                        chunk = json.loads(data_str)
                    except json.JSONDecodeError:
                        continue
                    choices = chunk.get("choices") or []
                    if not choices:
                        continue
                    delta = choices[0].get("delta") or {}
                    token = delta.get("content") or ""
                    if token:
                        yield token
    except LLMError:
        raise
    except httpx.ConnectError as exc:
        raise LLMError(
            f"Could not reach API endpoint `{base_url}`. Check your internet connection and `OPENAI_BASE_URL`."
        ) from exc
    except httpx.ReadTimeout as exc:
        raise LLMError("The AI API timed out before completing the response. Please retry.") from exc
    except Exception as exc:
        raise LLMError(f"Unexpected API error: {exc}") from exc


async def stream_chat_completion(
    provider: str,
    model: str,
    messages: List[Dict[str, str]],
    temperature: float = 0.7,
    max_tokens: int = 2048,
) -> AsyncIterator[str]:
    """Dispatch streaming completion to the selected AI provider."""
    chosen_provider = (provider or "ollama").strip().lower()
    if chosen_provider == "openai":
        async for token in stream_openai_compatible_chat(
            messages=messages,
            model=model,
            temperature=temperature,
            max_tokens=max_tokens,
        ):
            yield token
    else:
        async for token in stream_ollama_chat(
            messages=messages,
            model=model,
            temperature=temperature,
            max_tokens=max_tokens,
        ):
            yield token
