"""Starlette HTTP + SSE backend server for My AI Chatbot."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, AsyncIterator, Dict, List

from starlette.applications import Starlette
from starlette.middleware import Middleware
from starlette.middleware.cors import CORSMiddleware
from starlette.requests import Request
from starlette.responses import FileResponse, JSONResponse, Response, StreamingResponse
from starlette.routing import Mount, Route
from starlette.staticfiles import StaticFiles

from backend.config import (
    DEFAULT_SYSTEM_PROMPT,
    FRONTEND_DIR,
    build_system_prompt,
    get_env_config,
)
from backend.database import ChatDatabase, make_title_from_text
from backend.llm_service import LLMError, check_ollama_status, stream_chat_completion


def _sse_event(payload: Dict[str, Any]) -> str:
    """Format a JSON dict as a Server-Sent Event frame."""
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


def _clamp_float(value: Any, low: float, high: float, default: float) -> float:
    try:
        num = float(value)
        return max(low, min(high, num))
    except (TypeError, ValueError):
        return default


def _clamp_int(value: Any, low: int, high: int, default: int) -> int:
    try:
        num = int(float(value))
        return max(low, min(high, num))
    except (TypeError, ValueError):
        return default


def _safe_filename(name: str, ext: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", (name or "conversation").strip())
    cleaned = cleaned.strip("._") or "conversation"
    return f"{cleaned[:64]}.{ext}"


def _build_model_messages(
    db_messages: List[Dict[str, Any]],
    system_prompt: str,
    context_limit: int,
) -> List[Dict[str, str]]:
    """Construct the provider message list preserving recent conversation context."""
    valid = [
        {"role": m["role"], "content": m["content"]}
        for m in db_messages
        if m.get("role") in ("user", "assistant")
        and m.get("status", "done") != "error"
        and (m.get("content") or "").strip()
    ]
    trimmed = valid[-context_limit:] if len(valid) > context_limit else valid
    return [{"role": "system", "content": system_prompt}, *trimmed]


def _pick_effective_model(settings: Dict[str, str], provider: str, requested_model: str = "") -> str:
    if requested_model and requested_model.strip():
        return requested_model.strip()
    if provider == "openai":
        return settings.get("openai_model", "gpt-4o-mini").strip() or "gpt-4o-mini"
    return settings.get("ollama_model", "qwen2.5:3b").strip() or "qwen2.5:3b"


def create_app(db: ChatDatabase | None = None) -> Starlette:
    """Create and configure the Starlette application."""
    store = db or ChatDatabase()

    async def index(_: Request) -> Response:
        index_path = Path(FRONTEND_DIR) / "index.html"
        if not index_path.is_file():
            return JSONResponse({"error": "Frontend files not found."}, status_code=500)
        return FileResponse(str(index_path))

    async def api_health(_: Request) -> JSONResponse:
        return JSONResponse({"status": "ok", "app": "My AI Chatbot"})

    async def api_status(_: Request) -> JSONResponse:
        env = get_env_config()
        settings = store.get_settings()
        ollama_info = await check_ollama_status(timeout=3.5)
        active_provider = settings.get("provider", "ollama").lower()
        active_model = _pick_effective_model(settings, active_provider)
        return JSONResponse(
            {
                "app": "My AI Chatbot",
                "active_provider": active_provider,
                "active_model": active_model,
                "ollama": ollama_info,
                "openai": {
                    "api_key_configured": bool(env["api_key_configured"]),
                    "api_key_source": env["api_key_source"],
                    "base_url": env["openai_base_url"],
                    "default_model": settings.get("openai_model", "gpt-4o-mini"),
                },
            }
        )

    async def api_get_settings(_: Request) -> JSONResponse:
        env = get_env_config()
        settings = store.get_settings()
        return JSONResponse(
            {
                "settings": settings,
                "default_system_prompt": DEFAULT_SYSTEM_PROMPT,
                "env": {
                    "ollama_host": env["ollama_host"],
                    "openai_base_url": env["openai_base_url"],
                    "api_key_configured": bool(env["api_key_configured"]),
                    "api_key_source": env["api_key_source"],
                    "context_message_limit": env["context_message_limit"],
                },
            }
        )

    async def api_update_settings(request: Request) -> JSONResponse:
        try:
            body = await request.json()
        except Exception:
            return JSONResponse({"error": "Invalid JSON body."}, status_code=400)

        updates: Dict[str, Any] = {}
        if "provider" in body:
            prov = str(body["provider"]).strip().lower()
            if prov in ("ollama", "openai"):
                updates["provider"] = prov
        if "ollama_model" in body:
            updates["ollama_model"] = str(body["ollama_model"]).strip()[:120]
        if "openai_model" in body:
            updates["openai_model"] = str(body["openai_model"]).strip()[:120]
        if "temperature" in body:
            updates["temperature"] = f"{_clamp_float(body['temperature'], 0.0, 2.0, 0.7):.2f}"
        if "max_tokens" in body:
            updates["max_tokens"] = str(_clamp_int(body["max_tokens"], 128, 8192, 2048))
        if "system_prompt" in body:
            sp = str(body["system_prompt"]).strip()
            updates["system_prompt"] = sp[:4000] if sp else DEFAULT_SYSTEM_PROMPT
        if "language_mode" in body:
            lang = str(body["language_mode"]).strip().lower()
            if lang in ("auto", "english", "tamil", "tanglish"):
                updates["language_mode"] = lang
        if "theme" in body:
            theme = str(body["theme"]).strip().lower()
            if theme in ("light", "dark"):
                updates["theme"] = theme
        if "profile_name" in body:
            name = str(body["profile_name"]).strip()[:60]
            updates["profile_name"] = name or "Guest User"
        if "profile_role" in body:
            updates["profile_role"] = str(body["profile_role"]).strip()[:80]
        if "profile_email" in body:
            updates["profile_email"] = str(body["profile_email"]).strip()[:120]

        saved = store.update_settings(updates)
        return JSONResponse({"settings": saved})

    async def api_list_conversations(request: Request) -> JSONResponse:
        search = request.query_params.get("q", "")
        conversations = store.list_conversations(search=search)
        return JSONResponse({"conversations": conversations})

    async def api_create_conversation(request: Request) -> JSONResponse:
        body: Dict[str, Any] = {}
        try:
            raw = await request.body()
            if raw:
                body = json.loads(raw)
        except Exception:
            body = {}
        settings = store.get_settings()
        provider = str(body.get("provider") or settings.get("provider", "ollama")).strip().lower()
        if provider not in ("ollama", "openai"):
            provider = "ollama"
        model = _pick_effective_model(settings, provider, str(body.get("model") or ""))
        title = str(body.get("title") or "New Chat").strip() or "New Chat"
        conv = store.create_conversation(title=title, model=model, provider=provider)
        return JSONResponse({"conversation": conv}, status_code=201)

    async def api_get_conversation(request: Request) -> JSONResponse:
        cid = request.path_params["conversation_id"]
        conv = store.get_conversation(cid)
        if not conv:
            return JSONResponse({"error": "Conversation not found."}, status_code=404)
        return JSONResponse({"conversation": conv})

    async def api_update_conversation(request: Request) -> JSONResponse:
        cid = request.path_params["conversation_id"]
        try:
            body = await request.json()
        except Exception:
            return JSONResponse({"error": "Invalid JSON body."}, status_code=400)
        conv = store.update_conversation(
            cid,
            title=body.get("title") if "title" in body else None,
            model=body.get("model") if "model" in body else None,
            provider=body.get("provider") if "provider" in body else None,
        )
        if not conv:
            return JSONResponse({"error": "Conversation not found."}, status_code=404)
        return JSONResponse({"conversation": conv})

    async def api_delete_conversation(request: Request) -> JSONResponse:
        cid = request.path_params["conversation_id"]
        deleted = store.delete_conversation(cid)
        if not deleted:
            return JSONResponse({"error": "Conversation not found."}, status_code=404)
        return JSONResponse({"deleted": True, "id": cid})

    async def api_delete_all_conversations(_: Request) -> JSONResponse:
        count = store.delete_all_conversations()
        return JSONResponse({"deleted": True, "count": count})

    async def api_clear_conversation(request: Request) -> JSONResponse:
        cid = request.path_params["conversation_id"]
        cleared = store.clear_conversation_messages(cid)
        if not cleared:
            return JSONResponse({"error": "Conversation not found."}, status_code=404)
        conv = store.get_conversation(cid)
        return JSONResponse({"conversation": conv})

    async def api_export_conversation(request: Request) -> Response:
        cid = request.path_params["conversation_id"]
        fmt = request.query_params.get("format", "md").strip().lower()
        conv = store.get_conversation(cid)
        if not conv:
            return JSONResponse({"error": "Conversation not found."}, status_code=404)

        messages = conv.get("messages", [])
        title = conv.get("title") or "Conversation"

        if fmt == "json":
            content = json.dumps(conv, indent=2, ensure_ascii=False)
            return Response(
                content=content,
                media_type="application/json; charset=utf-8",
                headers={
                    "Content-Disposition": f'attachment; filename="{_safe_filename(title, "json")}"'
                },
            )

        if fmt == "txt":
            lines = [title, "=" * len(title), ""]
            for m in messages:
                role = "You" if m["role"] == "user" else "My AI Chatbot"
                lines.append(f"[{role}] ({m['created_at']})")
                lines.append(m["content"])
                lines.append("")
            return Response(
                content="\n".join(lines),
                media_type="text/plain; charset=utf-8",
                headers={
                    "Content-Disposition": f'attachment; filename="{_safe_filename(title, "txt")}"'
                },
            )

        # Default: Markdown
        lines = [f"# {title}", "", f"*Exported from My AI Chatbot — {conv['updated_at']}*", ""]
        for m in messages:
            if m["role"] == "user":
                lines.append("## You")
            else:
                badge = f" ({m['provider']}/{m['model']})" if m.get("model") else ""
                lines.append(f"## My AI Chatbot{badge}")
            lines.append("")
            lines.append(m["content"])
            lines.append("")
            lines.append("---")
            lines.append("")
        return Response(
            content="\n".join(lines),
            media_type="text/markdown; charset=utf-8",
            headers={
                "Content-Disposition": f'attachment; filename="{_safe_filename(title, "md")}"'
            },
        )

    async def _stream_reply(
        request: Request,
        conv_id: str,
        provider: str,
        model: str,
        temperature: float,
        max_tokens: int,
        system_prompt: str,
        context_limit: int,
        user_message: Dict[str, Any] | None = None,
        conv_meta: Dict[str, Any] | None = None,
    ) -> AsyncIterator[str]:
        meta_payload: Dict[str, Any] = {
            "type": "meta",
            "conversation_id": conv_id,
            "provider": provider,
            "model": model,
        }
        if conv_meta:
            meta_payload["conversation"] = conv_meta
        if user_message:
            meta_payload["user_message"] = user_message
        yield _sse_event(meta_payload)

        history = store.get_messages(conv_id)
        model_messages = _build_model_messages(history, system_prompt, context_limit)

        collected_parts: List[str] = []
        errored = False
        error_text = ""

        try:
            async for token in stream_chat_completion(
                provider=provider,
                model=model,
                messages=model_messages,
                temperature=temperature,
                max_tokens=max_tokens,
            ):
                if await request.is_disconnected():
                    break
                collected_parts.append(token)
                yield _sse_event({"type": "token", "content": token})
        except LLMError as exc:
            errored = True
            error_text = str(exc)
        except Exception as exc:
            errored = True
            error_text = f"Unexpected error while generating response: {exc}"

        full_text = "".join(collected_parts)
        if errored:
            if full_text.strip():
                saved_msg = store.add_message(
                    conv_id,
                    role="assistant",
                    content=full_text,
                    model=model,
                    provider=provider,
                    status="done",
                )
                yield _sse_event(
                    {
                        "type": "error",
                        "error": error_text,
                        "assistant_message": saved_msg,
                    }
                )
            else:
                saved_err = store.add_message(
                    conv_id,
                    role="assistant",
                    content=error_text,
                    model=model,
                    provider=provider,
                    status="error",
                )
                yield _sse_event(
                    {
                        "type": "error",
                        "error": error_text,
                        "assistant_message": saved_err,
                    }
                )
            return

        if not full_text.strip():
            # Save friendly notice if stopped before any tokens arrived or empty model output
            if not await request.is_disconnected():
                msg = "The model returned an empty response. Please try again or pick another model in Settings."
                saved_err = store.add_message(
                    conv_id,
                    role="assistant",
                    content=msg,
                    model=model,
                    provider=provider,
                    status="error",
                )
                yield _sse_event({"type": "error", "error": msg, "assistant_message": saved_err})
            return

        saved_msg = store.add_message(
            conv_id,
            role="assistant",
            content=full_text,
            model=model,
            provider=provider,
            status="done",
        )
        yield _sse_event({"type": "done", "assistant_message": saved_msg})

    async def api_chat_stream(request: Request) -> Response:
        try:
            body = await request.json()
        except Exception:
            return JSONResponse({"error": "Invalid JSON body."}, status_code=400)

        message_text = str(body.get("message") or "").strip()
        if not message_text:
            return JSONResponse({"error": "Message cannot be empty."}, status_code=400)

        env = get_env_config()
        settings = store.get_settings()
        provider = str(body.get("provider") or settings.get("provider", "ollama")).strip().lower()
        if provider not in ("ollama", "openai"):
            provider = "ollama"
        model = _pick_effective_model(settings, provider, str(body.get("model") or ""))
        temperature = _clamp_float(settings.get("temperature"), 0.0, 2.0, 0.7)
        max_tokens = _clamp_int(settings.get("max_tokens"), 128, 8192, 2048)
        system_prompt = build_system_prompt(
            settings.get("system_prompt", DEFAULT_SYSTEM_PROMPT),
            settings.get("language_mode", "auto"),
        )
        context_limit = int(env["context_message_limit"])

        conv_id = str(body.get("conversation_id") or "").strip()
        conv = store.get_conversation(conv_id) if conv_id else None
        if not conv:
            title = make_title_from_text(message_text)
            conv = store.create_conversation(title=title, model=model, provider=provider)
            conv_id = conv["id"]
        else:
            existing_msgs = conv.get("messages", [])
            new_title = make_title_from_text(message_text) if not existing_msgs or conv["title"] == "New Chat" else None
            conv = store.update_conversation(conv_id, title=new_title, model=model, provider=provider)

        user_msg = store.add_message(
            conv_id,
            role="user",
            content=message_text,
            model=model,
            provider=provider,
            status="done",
        )

        # Refresh conversation metadata after inserting user message
        conv_summary = store.update_conversation(conv_id, model=model, provider=provider)

        return StreamingResponse(
            _stream_reply(
                request=request,
                conv_id=conv_id,
                provider=provider,
                model=model,
                temperature=temperature,
                max_tokens=max_tokens,
                system_prompt=system_prompt,
                context_limit=context_limit,
                user_message=user_msg,
                conv_meta=conv_summary,
            ),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache, no-transform",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    async def api_regenerate_stream(request: Request) -> Response:
        cid = request.path_params["conversation_id"]
        conv = store.get_conversation(cid)
        if not conv:
            return JSONResponse({"error": "Conversation not found."}, status_code=404)

        body: Dict[str, Any] = {}
        try:
            raw = await request.body()
            if raw:
                body = json.loads(raw)
        except Exception:
            body = {}

        # Remove the trailing assistant message so we regenerate from the preceding user turn
        store.delete_last_assistant_message(cid)
        messages = store.get_messages(cid)
        if not messages or messages[-1]["role"] != "user":
            return JSONResponse(
                {"error": "No user message found to regenerate a response for."},
                status_code=400,
            )

        env = get_env_config()
        settings = store.get_settings()
        provider = str(body.get("provider") or settings.get("provider", "ollama")).strip().lower()
        if provider not in ("ollama", "openai"):
            provider = "ollama"
        model = _pick_effective_model(settings, provider, str(body.get("model") or ""))
        temperature = _clamp_float(settings.get("temperature"), 0.0, 2.0, 0.7)
        max_tokens = _clamp_int(settings.get("max_tokens"), 128, 8192, 2048)
        system_prompt = build_system_prompt(
            settings.get("system_prompt", DEFAULT_SYSTEM_PROMPT),
            settings.get("language_mode", "auto"),
        )
        context_limit = int(env["context_message_limit"])
        conv_summary = store.update_conversation(cid, model=model, provider=provider)

        return StreamingResponse(
            _stream_reply(
                request=request,
                conv_id=cid,
                provider=provider,
                model=model,
                temperature=temperature,
                max_tokens=max_tokens,
                system_prompt=system_prompt,
                context_limit=context_limit,
                conv_meta=conv_summary,
            ),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache, no-transform",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    routes = [
        Route("/", index, methods=["GET"]),
        Route("/api/health", api_health, methods=["GET"]),
        Route("/api/status", api_status, methods=["GET"]),
        Route("/api/settings", api_get_settings, methods=["GET"]),
        Route("/api/settings", api_update_settings, methods=["PUT"]),
        Route("/api/conversations", api_list_conversations, methods=["GET"]),
        Route("/api/conversations", api_create_conversation, methods=["POST"]),
        Route("/api/conversations", api_delete_all_conversations, methods=["DELETE"]),
        Route("/api/conversations/{conversation_id}", api_get_conversation, methods=["GET"]),
        Route("/api/conversations/{conversation_id}", api_update_conversation, methods=["PATCH"]),
        Route("/api/conversations/{conversation_id}", api_delete_conversation, methods=["DELETE"]),
        Route("/api/conversations/{conversation_id}/clear", api_clear_conversation, methods=["POST"]),
        Route("/api/conversations/{conversation_id}/export", api_export_conversation, methods=["GET"]),
        Route("/api/conversations/{conversation_id}/regenerate", api_regenerate_stream, methods=["POST"]),
        Route("/api/chat", api_chat_stream, methods=["POST"]),
        Mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static"),
    ]

    middleware = [
        Middleware(
            CORSMiddleware,
            allow_origins=["*"],
            allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
            allow_headers=["*"],
        )
    ]

    return Starlette(debug=False, routes=routes, middleware=middleware)


app = create_app()
