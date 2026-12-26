/* ============================================================
   Zero-dependency Markdown Renderer & Syntax Highlighter
   Supports: Python, Java, C/C++, HTML, CSS, JS/TS, SQL, JSON, Bash
   Safe HTML escaping + streaming-safe unclosed code fences
   ============================================================ */

(function (global) {
  'use strict';

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const KEYWORDS = {
    python: new Set([
      'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break',
      'class', 'continue', 'def', 'del', 'elif', 'else', 'except', 'finally',
      'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'nonlocal',
      'not', 'or', 'pass', 'raise', 'return', 'try', 'while', 'with', 'yield', 'print', 'range', 'len', 'self'
    ]),
    java: new Set([
      'abstract', 'assert', 'boolean', 'break', 'byte', 'case', 'catch', 'char', 'class',
      'const', 'continue', 'default', 'do', 'double', 'else', 'enum', 'extends', 'final',
      'finally', 'float', 'for', 'if', 'implements', 'import', 'instanceof', 'int',
      'interface', 'long', 'new', 'null', 'package', 'private', 'protected', 'public',
      'return', 'short', 'static', 'super', 'switch', 'synchronized', 'this', 'throw',
      'throws', 'true', 'false', 'try', 'void', 'while', 'String', 'System', 'var'
    ]),
    c: new Set([
      'auto', 'break', 'case', 'char', 'const', 'continue', 'default', 'do', 'double',
      'else', 'enum', 'extern', 'float', 'for', 'goto', 'if', 'inline', 'int', 'long',
      'register', 'return', 'short', 'signed', 'sizeof', 'static', 'struct', 'switch',
      'typedef', 'union', 'unsigned', 'void', 'volatile', 'while', 'include', 'define',
      'NULL', 'bool', 'true', 'false', 'class', 'namespace', 'public', 'private', 'std', 'cout', 'cin', 'printf', 'scanf'
    ]),
    javascript: new Set([
      'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger',
      'default', 'delete', 'do', 'else', 'export', 'extends', 'false', 'finally', 'for',
      'from', 'function', 'if', 'import', 'in', 'instanceof', 'let', 'new', 'null', 'of',
      'return', 'static', 'super', 'switch', 'this', 'throw', 'true', 'try', 'typeof',
      'undefined', 'var', 'void', 'while', 'with', 'yield', 'console'
    ]),
    sql: new Set([
      'SELECT', 'FROM', 'WHERE', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE',
      'CREATE', 'TABLE', 'DROP', 'ALTER', 'JOIN', 'LEFT', 'RIGHT', 'INNER', 'ON',
      'GROUP', 'BY', 'ORDER', 'ASC', 'DESC', 'LIMIT', 'AS', 'AND', 'OR', 'NOT', 'NULL',
      'IS', 'IN', 'LIKE', 'COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'DISTINCT', 'PRIMARY', 'KEY'
    ]),
    bash: new Set([
      'echo', 'cd', 'ls', 'pwd', 'mkdir', 'rm', 'cp', 'mv', 'cat', 'grep', 'export',
      'source', 'python', 'python3', 'pip', 'ollama', 'git', 'curl', 'if', 'then',
      'else', 'fi', 'for', 'do', 'done', 'while', 'exit', 'true', 'false', 'uvicorn'
    ])
  };

  function normalizeLang(lang) {
    const raw = (lang || '').trim().toLowerCase();
    const map = {
      py: 'python', python3: 'python',
      js: 'javascript', jsx: 'javascript', ts: 'javascript', tsx: 'javascript', mjs: 'javascript', node: 'javascript',
      cpp: 'c', cc: 'c', cxx: 'c', h: 'c', hpp: 'c', 'c++': 'c',
      htm: 'html', xml: 'html', svg: 'html',
      scss: 'css', sass: 'css', less: 'css',
      sh: 'bash', shell: 'bash', zsh: 'bash', powershell: 'bash', ps1: 'bash', cmd: 'bash', bat: 'bash',
      jsonc: 'json'
    };
    return map[raw] || raw || 'text';
  }

  function highlightHtml(code) {
    const pattern = /(<!--[\s\S]*?-->|<\/?[A-Za-z][\w:-]*|\s[A-Za-z_:][\w:.-]*(?==)|"[^"]*"|'[^']*'|\/?>)/g;
    let out = '';
    let last = 0;
    let match;
    while ((match = pattern.exec(code)) !== null) {
      out += escapeHtml(code.slice(last, match.index));
      const tok = match[0];
      if (tok.startsWith('<!--')) {
        out += `<span class="tok-com">${escapeHtml(tok)}</span>`;
      } else if (tok.startsWith('<')) {
        out += `<span class="tok-tag">${escapeHtml(tok)}</span>`;
      } else if (tok === '>' || tok === '/>') {
        out += `<span class="tok-tag">${escapeHtml(tok)}</span>`;
      } else if (tok.startsWith('"') || tok.startsWith("'")) {
        out += `<span class="tok-str">${escapeHtml(tok)}</span>`;
      } else {
        out += `<span class="tok-attr">${escapeHtml(tok)}</span>`;
      }
      last = pattern.lastIndex;
    }
    out += escapeHtml(code.slice(last));
    return out;
  }

  function highlightCss(code) {
    const pattern = /(\/\*[\s\S]*?\*\/|"[^"]*"|'[^']*'|#[0-9a-fA-F]{3,8}\b|\b\d+(?:\.\d+)?(?:px|em|rem|%|vh|vw|s|ms|deg)?\b|@[a-z-]+|[a-z-]+(?=\s*:)|[.#][A-Za-z_-][\w-]*)/g;
    let out = '';
    let last = 0;
    let match;
    while ((match = pattern.exec(code)) !== null) {
      out += escapeHtml(code.slice(last, match.index));
      const tok = match[0];
      if (tok.startsWith('/*')) {
        out += `<span class="tok-com">${escapeHtml(tok)}</span>`;
      } else if (tok.startsWith('"') || tok.startsWith("'")) {
        out += `<span class="tok-str">${escapeHtml(tok)}</span>`;
      } else if (tok.startsWith('@')) {
        out += `<span class="tok-kw">${escapeHtml(tok)}</span>`;
      } else if (tok.startsWith('#') && /^#[0-9a-fA-F]{3,8}$/.test(tok)) {
        out += `<span class="tok-num">${escapeHtml(tok)}</span>`;
      } else if (/^\d/.test(tok)) {
        out += `<span class="tok-num">${escapeHtml(tok)}</span>`;
      } else if (tok.startsWith('.') || tok.startsWith('#')) {
        out += `<span class="tok-tag">${escapeHtml(tok)}</span>`;
      } else {
        out += `<span class="tok-attr">${escapeHtml(tok)}</span>`;
      }
      last = pattern.lastIndex;
    }
    out += escapeHtml(code.slice(last));
    return out;
  }

  function highlightJson(code) {
    const pattern = /("(?:\\.|[^"\\])*"(?=\s*:)|"(?:\\.|[^"\\])*"|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;
    let out = '';
    let last = 0;
    let match;
    while ((match = pattern.exec(code)) !== null) {
      out += escapeHtml(code.slice(last, match.index));
      const tok = match[0];
      if (tok.startsWith('"')) {
        const after = code.slice(pattern.lastIndex).match(/^\s*:/);
        out += after
          ? `<span class="tok-attr">${escapeHtml(tok)}</span>`
          : `<span class="tok-str">${escapeHtml(tok)}</span>`;
      } else if (/^(true|false|null)$/.test(tok)) {
        out += `<span class="tok-kw">${escapeHtml(tok)}</span>`;
      } else {
        out += `<span class="tok-num">${escapeHtml(tok)}</span>`;
      }
      last = pattern.lastIndex;
    }
    out += escapeHtml(code.slice(last));
    return out;
  }

  function highlightGeneric(code, lang) {
    const kwSet = KEYWORDS[lang] || new Set();
    const supportsHashComment = lang === 'python' || lang === 'bash' || lang === 'c';
    const pattern = supportsHashComment
      ? /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*|"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*\b)/g
      : /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|--[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*\b)/g;

    let out = '';
    let last = 0;
    let match;
    while ((match = pattern.exec(code)) !== null) {
      out += escapeHtml(code.slice(last, match.index));
      const tok = match[0];
      if (
        tok.startsWith('//') ||
        tok.startsWith('/*') ||
        (lang === 'sql' && tok.startsWith('--')) ||
        (tok.startsWith('#') && lang !== 'c')
      ) {
        out += `<span class="tok-com">${escapeHtml(tok)}</span>`;
      } else if (tok.startsWith('#') && lang === 'c') {
        out += `<span class="tok-kw">${escapeHtml(tok)}</span>`;
      } else if (tok.startsWith('"') || tok.startsWith("'") || tok.startsWith('`')) {
        out += `<span class="tok-str">${escapeHtml(tok)}</span>`;
      } else if (/^\d/.test(tok)) {
        out += `<span class="tok-num">${escapeHtml(tok)}</span>`;
      } else if (kwSet.has(tok) || (lang === 'sql' && kwSet.has(tok.toUpperCase()))) {
        out += `<span class="tok-kw">${escapeHtml(tok)}</span>`;
      } else if (code[pattern.lastIndex] === '(') {
        out += `<span class="tok-fn">${escapeHtml(tok)}</span>`;
      } else if (/^[A-Z][A-Za-z0-9_]+$/.test(tok)) {
        out += `<span class="tok-type">${escapeHtml(tok)}</span>`;
      } else {
        out += escapeHtml(tok);
      }
      last = pattern.lastIndex;
    }
    out += escapeHtml(code.slice(last));
    return out;
  }

  function highlightCode(code, lang) {
    const norm = normalizeLang(lang);
    if (norm === 'html') return highlightHtml(code);
    if (norm === 'css') return highlightCss(code);
    if (norm === 'json') return highlightJson(code);
    if (norm === 'text') return escapeHtml(code);
    return highlightGeneric(code, norm);
  }

  function renderCodeCard(lang, code) {
    const displayLang = (lang || 'code').trim().toLowerCase() || 'code';
    const highlighted = highlightCode(code, displayLang);
    const encoded = encodeURIComponent(code);
    return (
      `<div class="code-card">` +
        `<div class="code-card-header">` +
          `<span class="code-lang">${escapeHtml(displayLang)}</span>` +
          `<button type="button" class="copy-code-btn" data-code="${encoded}">` +
            `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>` +
            `<span>Copy code</span>` +
          `</button>` +
        `</div>` +
        `<pre><code>${highlighted}</code></pre>` +
      `</div>`
    );
  }

  function renderInline(text) {
    const inlineCodes = [];
    let s = text.replace(/`([^`\n]+)`/g, function (_, code) {
      const idx = inlineCodes.push(`<code class="md-inline-code">${escapeHtml(code)}</code>`) - 1;
      return `\u0000IC${idx}\u0000`;
    });

    const mathInlines = [];
    s = s.replace(/\\\((.+?)\\\)/g, function (_, expr) {
      const idx = mathInlines.push(`<span class="math-inline">${escapeHtml(expr.trim())}</span>`) - 1;
      return `\u0000MI${idx}\u0000`;
    });

    s = escapeHtml(s);

    // Safe links [text](url)
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    // Bold + Italic
    s = s.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^\*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
    s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');

    s = s.replace(/\u0000MI(\d+)\u0000/g, (_, idx) => mathInlines[Number(idx)]);
    s = s.replace(/\u0000IC(\d+)\u0000/g, (_, idx) => inlineCodes[Number(idx)]);
    return s;
  }

  function renderMarkdown(rawText) {
    if (!rawText) return '';
    let text = String(rawText).replace(/\r\n/g, '\n');

    // 1. Protect fenced code blocks (including unclosed block during live streaming!)
    const codeBlocks = [];
    text = text.replace(/```([A-Za-z0-9_+#.-]*)\n([\s\S]*?)```/g, function (_, lang, code) {
      const idx = codeBlocks.push(renderCodeCard(lang, code.replace(/\n$/, ''))) - 1;
      return `\n\u0000CB${idx}\u0000\n`;
    });
    text = text.replace(/```([A-Za-z0-9_+#.-]*)\n([\s\S]*)$/, function (_, lang, code) {
      const idx = codeBlocks.push(renderCodeCard(lang, code)) - 1;
      return `\n\u0000CB${idx}\u0000\n`;
    });

    // 2. Protect display math blocks $$...$$ and \[...\]
    const mathBlocks = [];
    text = text.replace(/\$\$([\s\S]*?)\$\$/g, function (_, expr) {
      const idx = mathBlocks.push(`<div class="math-block">${escapeHtml(expr.trim())}</div>`) - 1;
      return `\n\u0000MB${idx}\u0000\n`;
    });
    text = text.replace(/\\\[([\s\S]*?)\\\]/g, function (_, expr) {
      const idx = mathBlocks.push(`<div class="math-block">${escapeHtml(expr.trim())}</div>`) - 1;
      return `\n\u0000MB${idx}\u0000\n`;
    });

    // 3. Block-level parsing
    const lines = text.split('\n');
    const html = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      // Placeholders
      const cbMatch = trimmed.match(/^\u0000CB(\d+)\u0000$/);
      if (cbMatch) {
        html.push(codeBlocks[Number(cbMatch[1])]);
        i++;
        continue;
      }
      const mbMatch = trimmed.match(/^\u0000MB(\d+)\u0000$/);
      if (mbMatch) {
        html.push(mathBlocks[Number(mbMatch[1])]);
        i++;
        continue;
      }

      // Horizontal rule
      if (/^([-*_])\1{2,}$/.test(trimmed)) {
        html.push('<hr />');
        i++;
        continue;
      }

      // Headings
      const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (hMatch) {
        const level = hMatch[1].length;
        html.push(`<h${level}>${renderInline(hMatch[2])}</h${level}>`);
        i++;
        continue;
      }

      // Blockquote
      if (trimmed.startsWith('>')) {
        const quoteLines = [];
        while (i < lines.length && lines[i].trim().startsWith('>')) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
          i++;
        }
        html.push(`<blockquote>${quoteLines.map(renderInline).join('<br />')}</blockquote>`);
        continue;
      }

      // GFM Table
      if (
        trimmed.includes('|') &&
        i + 1 < lines.length &&
        /^\|?\s*[:\-]+\s*(\|\s*[:\-]+\s*)+\|?$/.test(lines[i + 1].trim())
      ) {
        const parseCells = (row) =>
          row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
        const headers = parseCells(lines[i]);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim().includes('|') && !lines[i].trim().match(/^\u0000/)) {
          rows.push(parseCells(lines[i]));
          i++;
        }
        let tableHtml = '<div class="md-table-wrap"><table><thead><tr>';
        headers.forEach((h) => { tableHtml += `<th>${renderInline(h)}</th>`; });
        tableHtml += '</tr></thead><tbody>';
        rows.forEach((r) => {
          tableHtml += '<tr>';
          headers.forEach((_, idx) => { tableHtml += `<td>${renderInline(r[idx] || '')}</td>`; });
          tableHtml += '</tr>';
        });
        tableHtml += '</tbody></table></div>';
        html.push(tableHtml);
        continue;
      }

      // Unordered list
      if (/^[-*+]\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*[-*+]\s+/, ''));
          i++;
        }
        html.push('<ul>' + items.map((item) => `<li>${renderInline(item)}</li>`).join('') + '</ul>');
        continue;
      }

      // Ordered list
      if (/^\d+\.\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
          i++;
        }
        html.push('<ol>' + items.map((item) => `<li>${renderInline(item)}</li>`).join('') + '</ol>');
        continue;
      }

      // Paragraph
      const pLines = [];
      while (i < lines.length) {
        const cur = lines[i].trim();
        if (
          !cur ||
          /^\u0000(CB|MB)\d+\u0000$/.test(cur) ||
          /^(#{1,4})\s+/.test(cur) ||
          /^([-*_])\1{2,}$/.test(cur) ||
          cur.startsWith('>') ||
          /^[-*+]\s+/.test(cur) ||
          /^\d+\.\s+/.test(cur)
        ) {
          break;
        }
        pLines.push(lines[i]);
        i++;
      }
      if (pLines.length) {
        html.push(`<p>${pLines.map(renderInline).join('<br />')}</p>`);
      }
    }

    return `<div class="md-body">${html.join('\n')}</div>`;
  }

  global.MarkdownRenderer = {
    render: renderMarkdown,
    escapeHtml: escapeHtml
  };
})(window);
