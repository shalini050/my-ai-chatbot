/* ============================================================
   My AI Chatbot — Frontend Application Controller
   Real SSE streaming, SQLite persistence, Search, Export,
   Light/Dark Mode, Settings, Profile, Regenerate & Shortcuts
   ============================================================ */

(function () {
  'use strict';

  const state = {
    conversations: [],
    activeConversationId: null,
    activeMessages: [],
    settings: {
      provider: 'ollama',
      ollama_model: 'qwen2.5:3b',
      openai_model: 'gpt-4o-mini',
      temperature: '0.7',
      max_tokens: '2048',
      system_prompt: '',
      language_mode: 'auto',
      theme: 'light',
      profile_name: 'Guest User',
      profile_role: 'Learner & Builder',
      profile_email: ''
    },
    defaultSystemPrompt: '',
    status: null,
    isStreaming: false,
    abortController: null,
    searchQuery: '',
    userScrolledUp: false,
    confirmCallback: null,
    renameTargetId: null,
    selectedSettingsProvider: 'ollama'
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  const el = {
    appShell: $('appShell'),
    sidebar: $('sidebar'),
    sidebarScrim: $('sidebarScrim'),
    sidebarOpenBtn: $('sidebarOpenBtn'),
    sidebarCloseBtn: $('sidebarCloseBtn'),
    brandBtn: $('brandBtn'),
    newChatBtn: $('newChatBtn'),
    searchInput: $('searchInput'),
    searchClearBtn: $('searchClearBtn'),
    historyCount: $('historyCount'),
    chatHistoryList: $('chatHistoryList'),
    settingsBtn: $('settingsBtn'),
    settingsStatusDot: $('settingsStatusDot'),
    profileBtn: $('profileBtn'),
    profileAvatar: $('profileAvatar'),
    profileName: $('profileName'),
    profileRole: $('profileRole'),
    chatTitle: $('chatTitle'),
    modelPillBtn: $('modelPillBtn'),
    modelStatusDot: $('modelStatusDot'),
    modelPillLabel: $('modelPillLabel'),
    themeToggleBtn: $('themeToggleBtn'),
    downloadBtn: $('downloadBtn'),
    downloadMenu: $('downloadMenu'),
    clearChatBtn: $('clearChatBtn'),
    chatScroll: $('chatScroll'),
    welcomeScreen: $('welcomeScreen'),
    welcomeTitle: $('welcomeTitle'),
    messagesList: $('messagesList'),
    scrollBottomBtn: $('scrollBottomBtn'),
    composerForm: $('composerForm'),
    messageInput: $('messageInput'),
    sendBtn: $('sendBtn'),
    toastContainer: $('toastContainer'),

    // Settings Modal
    settingsModal: $('settingsModal'),
    settingsForm: $('settingsForm'),
    ollamaConfigBox: $('ollamaConfigBox'),
    openaiConfigBox: $('openaiConfigBox'),
    ollamaStatusBanner: $('ollamaStatusBanner'),
    openaiStatusBanner: $('openaiStatusBanner'),
    ollamaModelSelect: $('ollamaModelSelect'),
    refreshModelsBtn: $('refreshModelsBtn'),
    openaiModelInput: $('openaiModelInput'),
    temperatureInput: $('temperatureInput'),
    tempValueLabel: $('tempValueLabel'),
    maxTokensInput: $('maxTokensInput'),
    languageModeSelect: $('languageModeSelect'),
    themeSelect: $('themeSelect'),
    systemPromptInput: $('systemPromptInput'),
    resetPromptBtn: $('resetPromptBtn'),
    deleteAllChatsBtn: $('deleteAllChatsBtn'),

    // Profile Modal
    profileModal: $('profileModal'),
    profileForm: $('profileForm'),
    profileModalAvatar: $('profileModalAvatar'),
    profilePreviewName: $('profilePreviewName'),
    profilePreviewRole: $('profilePreviewRole'),
    profileNameInput: $('profileNameInput'),
    profileRoleInput: $('profileRoleInput'),
    profileEmailInput: $('profileEmailInput'),

    // Rename Modal
    renameModal: $('renameModal'),
    renameForm: $('renameForm'),
    renameInput: $('renameInput'),

    // Confirm Modal
    confirmModal: $('confirmModal'),
    confirmTitle: $('confirmTitle'),
    confirmMessage: $('confirmMessage'),
    confirmActionBtn: $('confirmActionBtn')
  };

  // ==================== UTILITIES ====================
  function initialsFromName(name) {
    const parts = String(name || 'GU').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'GU';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function formatTime(isoStr) {
    if (!isoStr) return '';
    try {
      const d = new Date(isoStr);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  }

  function dateGroupLabel(isoStr) {
    const now = new Date();
    const d = new Date(isoStr);
    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startDate = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const diffDays = Math.floor((startToday - startDate) / 86400000);
    if (diffDays <= 0) return 'Today';
    if (diffDays === 1) return 'Yesterday';
    if (diffDays <= 7) return 'Previous 7 Days';
    return 'Older';
  }

  function toast(message, type = 'info') {
    const node = document.createElement('div');
    node.className = `toast ${type === 'error' ? 'toast-error' : type === 'success' ? 'toast-success' : ''}`;
    node.textContent = message;
    el.toastContainer.appendChild(node);
    setTimeout(() => {
      node.style.opacity = '0';
      node.style.transform = 'translateY(-6px)';
      node.style.transition = 'all 0.2s ease';
      setTimeout(() => node.remove(), 220);
    }, 3000);
  }

  async function apiFetch(url, options = {}) {
    const resp = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options
    });
    if (!resp.ok) {
      let msg = `Request failed (${resp.status})`;
      try {
        const err = await resp.json();
        if (err.error) msg = err.error;
      } catch {}
      throw new Error(msg);
    }
    return resp.json();
  }

  function applyTheme(theme) {
    const t = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', t);
    try { localStorage.setItem('my_ai_theme', t); } catch {}
    state.settings.theme = t;
    if (el.themeSelect) el.themeSelect.value = t;
  }

  function isMobile() {
    return window.innerWidth <= 860;
  }

  function closeMobileSidebar() {
    el.appShell.classList.remove('mobile-sidebar-open');
    el.sidebarScrim.classList.remove('visible');
  }

  function toggleSidebar() {
    if (isMobile()) {
      const opening = !el.appShell.classList.contains('mobile-sidebar-open');
      el.appShell.classList.toggle('mobile-sidebar-open', opening);
      el.sidebarScrim.classList.toggle('visible', opening);
    } else {
      el.appShell.classList.toggle('sidebar-collapsed');
    }
  }

  function openModal(id) {
    const node = $(id);
    if (node) node.classList.remove('hidden');
  }

  function closeModal(id) {
    const node = $(id);
    if (node) node.classList.add('hidden');
  }

  function openConfirm({ title, message, confirmLabel = 'Delete', onConfirm }) {
    el.confirmTitle.textContent = title;
    el.confirmMessage.textContent = message;
    el.confirmActionBtn.textContent = confirmLabel;
    state.confirmCallback = onConfirm;
    openModal('confirmModal');
  }

  async function copyToClipboard(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        ta.remove();
        return true;
      } catch {
        ta.remove();
        return false;
      }
    }
  }

  function autoResizeInput() {
    const ta = el.messageInput;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(190, Math.max(44, ta.scrollHeight))}px`;
    updateSendButtonState();
  }

  function updateSendButtonState() {
    if (state.isStreaming) {
      el.sendBtn.disabled = false;
      el.sendBtn.classList.add('is-streaming');
      el.sendBtn.title = 'Stop generating';
      el.sendBtn.setAttribute('aria-label', 'Stop generating');
    } else {
      el.sendBtn.classList.remove('is-streaming');
      el.sendBtn.disabled = !el.messageInput.value.trim();
      el.sendBtn.title = 'Send message';
      el.sendBtn.setAttribute('aria-label', 'Send message');
    }
  }

  function scrollToBottom(force = false) {
    if (force) state.userScrolledUp = false;
    if (!state.userScrolledUp || force) {
      requestAnimationFrame(() => {
        el.chatScroll.scrollTop = el.chatScroll.scrollHeight;
      });
    }
  }

  function updateScrollButton() {
    const dist = el.chatScroll.scrollHeight - el.chatScroll.scrollTop - el.chatScroll.clientHeight;
    const scrolledUp = dist > 140;
    state.userScrolledUp = scrolledUp;
    el.scrollBottomBtn.classList.toggle('hidden', !scrolledUp || !state.activeMessages.length);
  }

  // ==================== PROFILE & HEADER UI ====================
  function renderProfileUI() {
    const name = state.settings.profile_name || 'Guest User';
    const role = state.settings.profile_role || 'Learner & Builder';
    const initials = initialsFromName(name);
    el.profileAvatar.textContent = initials;
    el.profileName.textContent = name;
    el.profileRole.textContent = role;

    const firstName = name.trim().split(/\s+/)[0] || name;
    el.welcomeTitle.textContent = name === 'Guest User'
      ? 'Hello, how can I help you today?'
      : `Hello, ${firstName} — how can I help?`;
  }

  function renderLanguageChips() {
    const mode = state.settings.language_mode || 'auto';
    document.querySelectorAll('.lang-chip').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.lang === mode);
    });
  }

  function renderModelStatusUI() {
    const st = state.status;
    if (!st) return;

    const provider = state.settings.provider || st.active_provider || 'ollama';
    const model = provider === 'openai'
      ? (state.settings.openai_model || st.openai?.default_model || 'gpt-4o-mini')
      : (state.settings.ollama_model || 'qwen2.5:3b');

    let healthy = false;
    if (provider === 'ollama') {
      healthy = Boolean(st.ollama?.available);
    } else {
      healthy = Boolean(st.openai?.api_key_configured);
    }

    el.modelPillLabel.textContent = provider === 'ollama' ? model : `${model} · API`;
    el.modelStatusDot.className = `status-dot ${healthy ? 'dot-ok' : 'dot-off'}`;
    el.settingsStatusDot.className = `status-dot ${healthy ? 'dot-ok' : 'dot-off'}`;
    el.settingsStatusDot.title = healthy ? `${provider} connected` : `${provider} needs attention`;

    // Update Settings modal banners
    if (st.ollama?.available) {
      const count = st.ollama.models.length;
      el.ollamaStatusBanner.innerHTML =
        `<span class="status-dot dot-ok"></span>` +
        `<span class="status-text">Ollama connected (${count} model${count === 1 ? '' : 's'} ready) at <code>${window.MarkdownRenderer.escapeHtml(st.ollama.host)}</code></span>` +
        `<button type="button" id="refreshModelsBtnInline" class="mini-btn">Refresh</button>`;
      populateOllamaModels(st.ollama.models);
    } else {
      el.ollamaStatusBanner.innerHTML =
        `<span class="status-dot dot-off"></span>` +
        `<span class="status-text">${window.MarkdownRenderer.escapeHtml(st.ollama?.error || 'Ollama is not running.')}</span>` +
        `<button type="button" id="refreshModelsBtnInline" class="mini-btn">Retry</button>`;
    }

    const inlineRefresh = $('refreshModelsBtnInline');
    if (inlineRefresh) {
      inlineRefresh.addEventListener('click', () => loadStatus(true));
    }

    if (st.openai?.api_key_configured) {
      el.openaiStatusBanner.innerHTML =
        `<span class="status-dot dot-ok"></span>` +
        `<span class="status-text">API key detected via <code>${window.MarkdownRenderer.escapeHtml(st.openai.api_key_source || 'ENV')}</code>. Endpoint: <code>${window.MarkdownRenderer.escapeHtml(st.openai.base_url)}</code></span>`;
    } else {
      el.openaiStatusBanner.innerHTML =
        `<span class="status-dot dot-off"></span>` +
        `<span class="status-text">No API key found in environment. Set <code>OPENAI_API_KEY</code> (or <code>GROQ_API_KEY</code> / <code>GEMINI_API_KEY</code>) in <code>.env</code>.</span>`;
    }
  }

  function populateOllamaModels(models) {
    const select = el.ollamaModelSelect;
    const current = state.settings.ollama_model || 'qwen2.5:3b';
    select.innerHTML = '';

    const list = Array.isArray(models) && models.length ? models : [];
    const seen = new Set();
    list.forEach((m) => {
      seen.add(m.name);
      const opt = document.createElement('option');
      opt.value = m.name;
      const meta = m.size_gb ? ` (${m.size_gb} GB)` : '';
      opt.textContent = `${m.name}${meta}`;
      select.appendChild(opt);
    });

    if (!seen.has(current)) {
      const opt = document.createElement('option');
      opt.value = current;
      opt.textContent = list.length ? `${current} (not installed)` : current;
      select.appendChild(opt);
    }
    select.value = current;
  }

  // ==================== HISTORY SIDEBAR ====================
  function renderHistoryList() {
    const list = state.conversations;
    el.historyCount.textContent = String(list.length);

    if (!list.length) {
      const emptyMsg = state.searchQuery
        ? `No conversations matching "${window.MarkdownRenderer.escapeHtml(state.searchQuery)}"`
        : 'No saved chats yet. Start a conversation!';
      el.chatHistoryList.innerHTML = `
        <div class="history-empty">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
          </svg>
          <span>${emptyMsg}</span>
        </div>
      `;
      return;
    }

    const groups = new Map();
    list.forEach((conv) => {
      const g = dateGroupLabel(conv.updated_at);
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(conv);
    });

    const frag = document.createDocumentFragment();
    groups.forEach((items, label) => {
      const gEl = document.createElement('div');
      gEl.className = 'history-group-label';
      gEl.textContent = label;
      frag.appendChild(gEl);

      items.forEach((conv) => {
        const row = document.createElement('div');
        row.className = `history-item${conv.id === state.activeConversationId ? ' active' : ''}`;
        row.setAttribute('role', 'listitem');
        row.dataset.id = conv.id;

        row.innerHTML = `
          <svg class="history-item-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
          </svg>
          <div class="history-item-body">
            <div class="history-item-title">${window.MarkdownRenderer.escapeHtml(conv.title || 'New Chat')}</div>
          </div>
          <div class="history-item-actions">
            <button type="button" class="history-action-btn rename" data-action="rename" title="Rename chat" aria-label="Rename chat">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg>
            </button>
            <button type="button" class="history-action-btn delete" data-action="delete" title="Delete chat" aria-label="Delete chat">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path></svg>
            </button>
          </div>
        `;

        row.addEventListener('click', (e) => {
          const actionBtn = e.target.closest('[data-action]');
          if (actionBtn) {
            e.stopPropagation();
            const action = actionBtn.dataset.action;
            if (action === 'rename') {
              openRenameModal(conv);
            } else if (action === 'delete') {
              confirmDeleteConversation(conv);
            }
            return;
          }
          selectConversation(conv.id);
          if (isMobile()) closeMobileSidebar();
        });

        frag.appendChild(row);
      });
    });

    el.chatHistoryList.innerHTML = '';
    el.chatHistoryList.appendChild(frag);
  }

  // ==================== MESSAGES RENDERING ====================
  function createMessageElement(msg, { isLastAssistant = false, isStreaming = false } = {}) {
    const row = document.createElement('div');
    row.className = `msg-row ${msg.role}`;
    if (msg.id) row.dataset.msgId = msg.id;

    const isUser = msg.role === 'user';
    const avatarHtml = isUser
      ? `<div class="msg-avatar">${window.MarkdownRenderer.escapeHtml(initialsFromName(state.settings.profile_name))}</div>`
      : `<div class="msg-avatar" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3z"></path></svg></div>`;

    const isError = msg.status === 'error';
    const bubbleContent = isUser
      ? window.MarkdownRenderer.escapeHtml(msg.content)
      : isStreaming && !msg.content
        ? `<div class="typing-indicator"><span class="typing-dot"></span><span class="typing-dot"></span><span class="typing-dot"></span><span class="typing-label">Thinking…</span></div>`
        : window.MarkdownRenderer.render(msg.content) + (isStreaming ? '<span class="streaming-cursor"></span>' : '');

    const errorActions = isError
      ? `<div class="error-card-actions">
           <button type="button" class="btn btn-sm btn-primary" data-msg-action="regenerate">Retry</button>
           <button type="button" class="btn btn-sm btn-ghost" data-msg-action="open-settings">Open Settings</button>
         </div>`
      : '';

    const timeStr = formatTime(msg.created_at);
    const modelTag = !isUser && msg.model ? `<span class="msg-model-tag">${window.MarkdownRenderer.escapeHtml(msg.model)}</span>` : '';

    const assistantActions = (!isUser && !isStreaming)
      ? `<div class="msg-actions">
           <button type="button" class="msg-action-btn" data-msg-action="copy" title="Copy response">
             <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
             <span>Copy</span>
           </button>
           ${isLastAssistant ? `
           <button type="button" class="msg-action-btn" data-msg-action="regenerate" title="Regenerate response">
             <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"></polyline><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path></svg>
             <span>Regenerate</span>
           </button>` : ''}
         </div>`
      : '';

    const userActions = isUser
      ? `<div class="msg-actions">
           <button type="button" class="msg-action-btn" data-msg-action="copy" title="Copy message">
             <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
             <span>Copy</span>
           </button>
         </div>`
      : '';

    row.innerHTML = isUser
      ? `<div class="msg-content-wrap">
           <div class="msg-bubble user">${bubbleContent}</div>
           <div class="msg-meta">${userActions}<span>${timeStr}</span></div>
         </div>${avatarHtml}`
      : `${avatarHtml}<div class="msg-content-wrap">
           <div class="msg-bubble assistant${isError ? ' is-error' : ''}">${bubbleContent}${errorActions}</div>
           <div class="msg-meta">${modelTag}<span>${isStreaming ? 'Generating…' : timeStr}</span>${assistantActions}</div>
         </div>`;

    // Bind message actions
    row.querySelectorAll('[data-msg-action]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const act = btn.dataset.msgAction;
        if (act === 'copy') {
          const ok = await copyToClipboard(msg.content);
          if (ok) {
            btn.classList.add('copied');
            const label = btn.querySelector('span');
            if (label) label.textContent = 'Copied!';
            setTimeout(() => {
              btn.classList.remove('copied');
              if (label) label.textContent = 'Copy';
            }, 1600);
          }
        } else if (act === 'regenerate') {
          regenerateLastResponse();
        } else if (act === 'open-settings') {
          openSettingsModal();
        }
      });
    });

    return row;
  }

  function renderMessages() {
    const msgs = state.activeMessages;
    const hasMessages = msgs.length > 0;

    el.welcomeScreen.classList.toggle('hidden', hasMessages);
    el.messagesList.classList.toggle('hidden', !hasMessages);

    if (!hasMessages) {
      el.messagesList.innerHTML = '';
      el.scrollBottomBtn.classList.add('hidden');
      return;
    }

    let lastAssistantIdx = -1;
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].role === 'assistant') {
        lastAssistantIdx = i;
        break;
      }
    }

    const frag = document.createDocumentFragment();
    msgs.forEach((m, idx) => {
      const node = createMessageElement(m, {
        isLastAssistant: idx === lastAssistantIdx && !state.isStreaming,
        isStreaming: Boolean(m._streaming)
      });
      frag.appendChild(node);
    });

    el.messagesList.innerHTML = '';
    el.messagesList.appendChild(frag);
  }

  function updateChatTitleUI() {
    const conv = state.conversations.find((c) => c.id === state.activeConversationId);
    el.chatTitle.textContent = conv?.title || 'New Chat';
  }

  // ==================== DATA LOADING ====================
  async function loadSettings() {
    const data = await apiFetch('/api/settings');
    state.settings = { ...state.settings, ...(data.settings || {}) };
    state.defaultSystemPrompt = data.default_system_prompt || '';
    applyTheme(state.settings.theme);
    renderProfileUI();
    renderLanguageChips();
  }

  async function loadStatus(showToastOnRefresh = false) {
    try {
      const data = await apiFetch('/api/status');
      state.status = data;
      renderModelStatusUI();
      if (showToastOnRefresh) {
        if (data.ollama?.available) {
          toast(`Connected to Ollama (${data.ollama.models.length} models)`, 'success');
        } else {
          toast('Ollama is not reachable right now', 'error');
        }
      }
    } catch (err) {
      el.modelPillLabel.textContent = 'Offline';
      el.modelStatusDot.className = 'status-dot dot-off';
      if (showToastOnRefresh) toast(err.message, 'error');
    }
  }

  async function loadConversations(search = '') {
    const qs = search ? `?q=${encodeURIComponent(search)}` : '';
    const data = await apiFetch(`/api/conversations${qs}`);
    state.conversations = data.conversations || [];
    renderHistoryList();
    updateChatTitleUI();
  }

  async function selectConversation(conversationId) {
    if (state.isStreaming) stopGeneration();
    try {
      const data = await apiFetch(`/api/conversations/${conversationId}`);
      const conv = data.conversation;
      state.activeConversationId = conv.id;
      state.activeMessages = conv.messages || [];
      el.chatTitle.textContent = conv.title || 'New Chat';
      renderHistoryList();
      renderMessages();
      scrollToBottom(true);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function startNewChat() {
    if (state.isStreaming) stopGeneration();
    state.activeConversationId = null;
    state.activeMessages = [];
    el.chatTitle.textContent = 'New Chat';
    renderHistoryList();
    renderMessages();
    el.messageInput.focus();
    if (isMobile()) closeMobileSidebar();
  }

  // ==================== STREAMING CHAT ====================
  function stopGeneration() {
    if (state.abortController) {
      state.abortController.abort();
      state.abortController = null;
    }
    state.isStreaming = false;
    updateSendButtonState();
    const last = state.activeMessages[state.activeMessages.length - 1];
    if (last && last._streaming) {
      last._streaming = false;
      if (!last.content) {
        state.activeMessages.pop();
      }
      renderMessages();
    }
  }

  async function consumeSSEStream(url, bodyPayload, tempAssistantMsg) {
    const controller = new AbortController();
    state.abortController = controller;
    state.isStreaming = true;
    updateSendButtonState();

    // Grab the live DOM bubble element for smooth incremental updates
    renderMessages();
    scrollToBottom(true);

    const getStreamingBubble = () => {
      const rows = el.messagesList.querySelectorAll('.msg-row.assistant');
      const lastRow = rows[rows.length - 1];
      return lastRow ? lastRow.querySelector('.msg-bubble.assistant') : null;
    };

    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
        signal: controller.signal
      });

      if (!resp.ok) {
        let msg = `Server returned HTTP ${resp.status}`;
        try {
          const err = await resp.json();
          if (err.error) msg = err.error;
        } catch {}
        throw new Error(msg);
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let renderScheduled = false;

      const flushBubble = () => {
        renderScheduled = false;
        const bubble = getStreamingBubble();
        if (bubble && tempAssistantMsg._streaming) {
          bubble.innerHTML =
            window.MarkdownRenderer.render(tempAssistantMsg.content) +
            '<span class="streaming-cursor"></span>';
          scrollToBottom(false);
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';

        for (const frame of frames) {
          const lines = frame.split('\n');
          for (const line of lines) {
            if (!line.startsWith('data:')) continue;
            const raw = line.slice(5).trim();
            if (!raw) continue;
            let event;
            try {
              event = JSON.parse(raw);
            } catch {
              continue;
            }

            if (event.type === 'meta') {
              if (event.conversation_id) {
                state.activeConversationId = event.conversation_id;
              }
              if (event.conversation) {
                el.chatTitle.textContent = event.conversation.title || 'New Chat';
                // Update sidebar immediately
                const existingIdx = state.conversations.findIndex((c) => c.id === event.conversation.id);
                if (existingIdx >= 0) {
                  state.conversations[existingIdx] = { ...state.conversations[existingIdx], ...event.conversation };
                } else {
                  state.conversations.unshift(event.conversation);
                }
                renderHistoryList();
              }
              if (event.user_message) {
                const idx = state.activeMessages.findIndex((m) => m._tempUser);
                if (idx >= 0) {
                  state.activeMessages[idx] = event.user_message;
                }
              }
              tempAssistantMsg.model = event.model || tempAssistantMsg.model;
              tempAssistantMsg.provider = event.provider || tempAssistantMsg.provider;
            } else if (event.type === 'token') {
              tempAssistantMsg.content += event.content || '';
              if (!renderScheduled) {
                renderScheduled = true;
                requestAnimationFrame(flushBubble);
              }
            } else if (event.type === 'done') {
              tempAssistantMsg._streaming = false;
              if (event.assistant_message) {
                Object.assign(tempAssistantMsg, event.assistant_message);
              }
            } else if (event.type === 'error') {
              tempAssistantMsg._streaming = false;
              if (event.assistant_message) {
                Object.assign(tempAssistantMsg, event.assistant_message);
              } else {
                tempAssistantMsg.content = tempAssistantMsg.content || event.error || 'AI generation failed.';
                tempAssistantMsg.status = 'error';
              }
              toast(event.error || 'AI error occurred', 'error');
            }
          }
        }
      }
    } catch (err) {
      tempAssistantMsg._streaming = false;
      if (err.name === 'AbortError') {
        if (!tempAssistantMsg.content.trim()) {
          state.activeMessages.pop();
        } else {
          toast('Generation stopped', 'info');
        }
      } else {
        tempAssistantMsg.status = 'error';
        tempAssistantMsg.content = err.message || 'Could not reach the server.';
        toast(tempAssistantMsg.content, 'error');
      }
    } finally {
      state.isStreaming = false;
      state.abortController = null;
      tempAssistantMsg._streaming = false;
      updateSendButtonState();
      renderMessages();
      scrollToBottom(false);
      await loadConversations(state.searchQuery);
    }
  }

  async function sendMessage(text) {
    const clean = String(text || '').trim();
    if (!clean || state.isStreaming) return;

    const provider = state.settings.provider || 'ollama';
    const model = provider === 'openai' ? state.settings.openai_model : state.settings.ollama_model;

    const tempUser = {
      id: `temp-u-${Date.now()}`,
      role: 'user',
      content: clean,
      created_at: new Date().toISOString(),
      status: 'done',
      _tempUser: true
    };
    const tempAssistant = {
      id: `temp-a-${Date.now()}`,
      role: 'assistant',
      content: '',
      model: model,
      provider: provider,
      created_at: new Date().toISOString(),
      status: 'done',
      _streaming: true
    };

    state.activeMessages.push(tempUser, tempAssistant);
    el.messageInput.value = '';
    autoResizeInput();

    await consumeSSEStream(
      '/api/chat',
      {
        conversation_id: state.activeConversationId,
        message: clean,
        provider,
        model
      },
      tempAssistant
    );
  }

  async function regenerateLastResponse() {
    if (state.isStreaming || !state.activeConversationId) return;

    // Pop trailing assistant message visually while backend replaces it
    if (
      state.activeMessages.length &&
      state.activeMessages[state.activeMessages.length - 1].role === 'assistant'
    ) {
      state.activeMessages.pop();
    }

    const provider = state.settings.provider || 'ollama';
    const model = provider === 'openai' ? state.settings.openai_model : state.settings.ollama_model;

    const tempAssistant = {
      id: `temp-r-${Date.now()}`,
      role: 'assistant',
      content: '',
      model,
      provider,
      created_at: new Date().toISOString(),
      status: 'done',
      _streaming: true
    };
    state.activeMessages.push(tempAssistant);

    await consumeSSEStream(
      `/api/conversations/${state.activeConversationId}/regenerate`,
      { provider, model },
      tempAssistant
    );
  }

  // ==================== CONVERSATION ACTIONS ====================
  function openRenameModal(conv) {
    state.renameTargetId = conv.id;
    el.renameInput.value = conv.title || '';
    openModal('renameModal');
    setTimeout(() => {
      el.renameInput.focus();
      el.renameInput.select();
    }, 60);
  }

  function confirmDeleteConversation(conv) {
    openConfirm({
      title: 'Delete Conversation',
      message: `Delete "${conv.title || 'New Chat'}" permanently? This cannot be undone.`,
      confirmLabel: 'Delete',
      onConfirm: async () => {
        try {
          await apiFetch(`/api/conversations/${conv.id}`, { method: 'DELETE' });
          if (state.activeConversationId === conv.id) {
            state.activeConversationId = null;
            state.activeMessages = [];
            el.chatTitle.textContent = 'New Chat';
            renderMessages();
          }
          await loadConversations(state.searchQuery);
          toast('Conversation deleted', 'success');
        } catch (err) {
          toast(err.message, 'error');
        }
      }
    });
  }

  function confirmClearCurrentChat() {
    if (!state.activeConversationId && !state.activeMessages.length) {
      toast('Conversation is already empty');
      return;
    }
    openConfirm({
      title: 'Clear Conversation',
      message: 'Remove all messages in this chat? Your chat history slot will remain empty.',
      confirmLabel: 'Clear Chat',
      onConfirm: async () => {
        if (!state.activeConversationId) {
          state.activeMessages = [];
          renderMessages();
          return;
        }
        try {
          await apiFetch(`/api/conversations/${state.activeConversationId}/clear`, { method: 'POST' });
          state.activeMessages = [];
          el.chatTitle.textContent = 'New Chat';
          renderMessages();
          await loadConversations(state.searchQuery);
          toast('Conversation cleared', 'success');
        } catch (err) {
          toast(err.message, 'error');
        }
      }
    });
  }

  function exportConversation(format) {
    el.downloadMenu.classList.add('hidden');
    if (!state.activeConversationId || !state.activeMessages.length) {
      toast('Start a conversation before downloading');
      return;
    }
    const url = `/api/conversations/${state.activeConversationId}/export?format=${encodeURIComponent(format)}`;
    const a = document.createElement('a');
    a.href = url;
    a.download = '';
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast(`Downloading conversation as .${format}`, 'success');
  }

  // ==================== SETTINGS & PROFILE ====================
  function syncSettingsProviderUI(provider) {
    state.selectedSettingsProvider = provider;
    document.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.provider === provider);
    });
    el.ollamaConfigBox.classList.toggle('hidden', provider !== 'ollama');
    el.openaiConfigBox.classList.toggle('hidden', provider !== 'openai');
  }

  function openSettingsModal() {
    syncSettingsProviderUI(state.settings.provider || 'ollama');
    el.openaiModelInput.value = state.settings.openai_model || 'gpt-4o-mini';
    el.temperatureInput.value = state.settings.temperature || '0.7';
    el.tempValueLabel.textContent = Number(el.temperatureInput.value).toFixed(2);
    el.maxTokensInput.value = state.settings.max_tokens || '2048';
    el.languageModeSelect.value = state.settings.language_mode || 'auto';
    el.themeSelect.value = state.settings.theme || 'light';
    el.systemPromptInput.value = state.settings.system_prompt || state.defaultSystemPrompt;
    renderModelStatusUI();
    openModal('settingsModal');
    loadStatus(false);
  }

  function openProfileModal() {
    el.profileNameInput.value = state.settings.profile_name || 'Guest User';
    el.profileRoleInput.value = state.settings.profile_role || '';
    el.profileEmailInput.value = state.settings.profile_email || '';
    updateProfileModalPreview();
    openModal('profileModal');
  }

  function updateProfileModalPreview() {
    const name = el.profileNameInput.value.trim() || 'Guest User';
    const role = el.profileRoleInput.value.trim() || 'Learner & Builder';
    el.profileModalAvatar.textContent = initialsFromName(name);
    el.profilePreviewName.textContent = name;
    el.profilePreviewRole.textContent = role;
  }

  // ==================== EVENT BINDING ====================
  function bindEvents() {
    // Sidebar controls
    el.sidebarOpenBtn.addEventListener('click', toggleSidebar);
    el.sidebarCloseBtn.addEventListener('click', toggleSidebar);
    el.sidebarScrim.addEventListener('click', closeMobileSidebar);
    el.brandBtn.addEventListener('click', startNewChat);
    el.newChatBtn.addEventListener('click', startNewChat);

    // Search with debounce
    let searchTimer = null;
    el.searchInput.addEventListener('input', () => {
      const val = el.searchInput.value;
      state.searchQuery = val.trim();
      el.searchClearBtn.classList.toggle('hidden', !val);
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => loadConversations(state.searchQuery), 180);
    });
    el.searchClearBtn.addEventListener('click', () => {
      el.searchInput.value = '';
      state.searchQuery = '';
      el.searchClearBtn.classList.add('hidden');
      loadConversations('');
      el.searchInput.focus();
    });

    // Header actions
    el.chatTitle.addEventListener('click', () => {
      if (!state.activeConversationId) return;
      const conv = state.conversations.find((c) => c.id === state.activeConversationId);
      if (conv) openRenameModal(conv);
    });
    el.modelPillBtn.addEventListener('click', openSettingsModal);
    el.settingsBtn.addEventListener('click', openSettingsModal);
    el.profileBtn.addEventListener('click', openProfileModal);
    el.clearChatBtn.addEventListener('click', confirmClearCurrentChat);

    // Theme toggle
    el.themeToggleBtn.addEventListener('click', async () => {
      const next = state.settings.theme === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      try {
        await apiFetch('/api/settings', {
          method: 'PUT',
          body: JSON.stringify({ theme: next })
        });
      } catch {}
    });

    // Download dropdown
    el.downloadBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = el.downloadMenu.classList.contains('hidden');
      el.downloadMenu.classList.toggle('hidden', !willOpen);
      el.downloadBtn.setAttribute('aria-expanded', String(willOpen));
    });
    el.downloadMenu.querySelectorAll('[data-export]').forEach((btn) => {
      btn.addEventListener('click', () => exportConversation(btn.dataset.export));
    });
    document.addEventListener('click', (e) => {
      if (!el.downloadMenu.contains(e.target) && e.target !== el.downloadBtn) {
        el.downloadMenu.classList.add('hidden');
        el.downloadBtn.setAttribute('aria-expanded', 'false');
      }
    });

    // Welcome quick prompts
    document.querySelectorAll('.prompt-card').forEach((card) => {
      card.addEventListener('click', () => {
        const prompt = card.dataset.prompt;
        if (prompt) sendMessage(prompt);
      });
    });

    // Language quick chips
    document.querySelectorAll('.lang-chip').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const lang = btn.dataset.lang;
        state.settings.language_mode = lang;
        renderLanguageChips();
        try {
          await apiFetch('/api/settings', {
            method: 'PUT',
            body: JSON.stringify({ language_mode: lang })
          });
          const names = { auto: 'Auto-detect', english: 'English', tamil: 'Tamil (தமிழ்)', tanglish: 'Tanglish' };
          toast(`Language mode: ${names[lang] || lang}`);
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });

    // Composer input & submit
    el.messageInput.addEventListener('input', autoResizeInput);
    el.messageInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        if (!state.isStreaming && el.messageInput.value.trim()) {
          sendMessage(el.messageInput.value);
        }
      }
    });
    el.composerForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (state.isStreaming) {
        stopGeneration();
      } else if (el.messageInput.value.trim()) {
        sendMessage(el.messageInput.value);
      }
    });

    // Scroll tracking
    el.chatScroll.addEventListener('scroll', updateScrollButton);
    el.scrollBottomBtn.addEventListener('click', () => scrollToBottom(true));

    // Delegated Copy Code buttons inside messages
    el.messagesList.addEventListener('click', async (e) => {
      const btn = e.target.closest('.copy-code-btn');
      if (!btn) return;
      const code = decodeURIComponent(btn.dataset.code || '');
      const ok = await copyToClipboard(code);
      if (ok) {
        btn.classList.add('copied');
        const span = btn.querySelector('span');
        if (span) span.textContent = 'Copied!';
        setTimeout(() => {
          btn.classList.remove('copied');
          if (span) span.textContent = 'Copy code';
        }, 1600);
      }
    });

    // Modals close buttons & backdrop click
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) closeModal(backdrop.id);
      });
    });

    // Settings controls
    document.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => syncSettingsProviderUI(btn.dataset.provider));
    });
    el.temperatureInput.addEventListener('input', () => {
      el.tempValueLabel.textContent = Number(el.temperatureInput.value).toFixed(2);
    });
    el.resetPromptBtn.addEventListener('click', () => {
      el.systemPromptInput.value = state.defaultSystemPrompt;
      toast('Default system prompt restored (click Save)');
    });
    if (el.refreshModelsBtn) {
      el.refreshModelsBtn.addEventListener('click', () => loadStatus(true));
    }

    el.settingsForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = {
        provider: state.selectedSettingsProvider,
        ollama_model: el.ollamaModelSelect.value,
        openai_model: el.openaiModelInput.value.trim() || 'gpt-4o-mini',
        temperature: el.temperatureInput.value,
        max_tokens: el.maxTokensInput.value,
        language_mode: el.languageModeSelect.value,
        theme: el.themeSelect.value,
        system_prompt: el.systemPromptInput.value.trim() || state.defaultSystemPrompt
      };
      try {
        const res = await apiFetch('/api/settings', {
          method: 'PUT',
          body: JSON.stringify(payload)
        });
        state.settings = { ...state.settings, ...(res.settings || payload) };
        applyTheme(state.settings.theme);
        renderLanguageChips();
        renderModelStatusUI();
        closeModal('settingsModal');
        toast('Settings saved', 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    el.deleteAllChatsBtn.addEventListener('click', () => {
      openConfirm({
        title: 'Delete All Conversations',
        message: 'Permanently delete every saved conversation? This action cannot be undone.',
        confirmLabel: 'Delete All',
        onConfirm: async () => {
          try {
            await apiFetch('/api/conversations', { method: 'DELETE' });
            state.conversations = [];
            state.activeConversationId = null;
            state.activeMessages = [];
            el.chatTitle.textContent = 'New Chat';
            renderHistoryList();
            renderMessages();
            closeModal('settingsModal');
            toast('All conversations deleted', 'success');
          } catch (err) {
            toast(err.message, 'error');
          }
        }
      });
    });

    // Profile form
    el.profileNameInput.addEventListener('input', updateProfileModalPreview);
    el.profileRoleInput.addEventListener('input', updateProfileModalPreview);
    el.profileForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = {
        profile_name: el.profileNameInput.value.trim() || 'Guest User',
        profile_role: el.profileRoleInput.value.trim(),
        profile_email: el.profileEmailInput.value.trim()
      };
      try {
        const res = await apiFetch('/api/settings', {
          method: 'PUT',
          body: JSON.stringify(payload)
        });
        state.settings = { ...state.settings, ...(res.settings || payload) };
        renderProfileUI();
        renderMessages();
        closeModal('profileModal');
        toast('Profile updated', 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    // Rename form
    el.renameForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const cid = state.renameTargetId;
      const title = el.renameInput.value.trim();
      if (!cid || !title) return;
      try {
        await apiFetch(`/api/conversations/${cid}`, {
          method: 'PATCH',
          body: JSON.stringify({ title })
        });
        await loadConversations(state.searchQuery);
        if (state.activeConversationId === cid) el.chatTitle.textContent = title;
        closeModal('renameModal');
        toast('Conversation renamed', 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    // Confirm modal button
    el.confirmActionBtn.addEventListener('click', async () => {
      const cb = state.confirmCallback;
      state.confirmCallback = null;
      closeModal('confirmModal');
      if (cb) await cb();
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        ['confirmModal', 'renameModal', 'profileModal', 'settingsModal'].forEach(closeModal);
        el.downloadMenu.classList.add('hidden');
        closeMobileSidebar();
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        startNewChat();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        el.searchInput.focus();
      }
    });

    window.addEventListener('resize', () => {
      if (!isMobile()) closeMobileSidebar();
    });
  }

  // ==================== BOOT ====================
  async function init() {
    bindEvents();
    autoResizeInput();
    try {
      await loadSettings();
      await Promise.all([loadConversations(''), loadStatus(false)]);
    } catch (err) {
      toast('Could not load initial app data: ' + err.message, 'error');
    }
    el.messageInput.focus();
  }

  init();
})();
