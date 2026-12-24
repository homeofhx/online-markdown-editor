function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}

const Editor = {
    config: {
        debounceDelay: 300,
        mathJaxProcessing: false,
        localStorageKey: 'markdownEditorContent',
        autosaveInterval: 5000,
    },
    state: {
        currentMathEngine: 'katex',
        currentMarkdownEngine: 'markdown-it',
        lastText: '',
        lastRenderedHTML: '',
        mathJaxRunning: false,
        libsReady: {
            mathJax: false,
            katex: false,
            mermaid: false,
            hljs: false,
            markdownIt: false,
            marked: false
        },
        isInitialized: false,
        mathPlaceholders: {},
        isMobileView: false,
        currentMobilePane: 'editor',
        lastSavedTime: null,
    },
    elements: {
        textarea: null,
        editorTools: null,
        previewContent: null,
        previewPane: null,
        toolbar: null,
        markdownItBtn: null,
        markedBtn: null,
        mathJaxBtn: null,
        kaTeXBtn: null,
        downloadBtn: null,
        downloadPdfBtn: null,
        downloadMdBtn: null,
        downloadTxtBtn: null,
        customCssInput: null,
        applyCssBtn: null,
        customStyleTag: null,
        buffer: null,
        showEditorBtn: null,
        showPreviewBtn: null,
        autosaveIndicator: null,
        settingsBtn: null,
        settingsPopup: null,
        appearanceSelector: null,
        darkThemeStylesheet: null,
    },
    markdownItInstance: null,
    markedInstance: null,
    debouncedUpdate: null,
    autosaveTimer: null,

    Init: function () {
        this.getElements();
        this.createBufferElement();
        this.setupMarkdownRenderers();
        this.InitializeMermaid();
        this.setupColorSchemeListener();
        this.debouncedUpdate = debounce(this.UpdatePreview.bind(this), this.config.debounceDelay);
        this.setupEventListeners();
        this.initializeResponsiveUI();
        this.setupAutosave();
        this.initializeSettings();
        this.LoadCustomCSS();
        this.setupPaneResizer();
        this.LoadFromLocalStorage();
        this.state.lastText = this.elements.textarea.value;

        // Immediate initial rendering (don't wait for library check)
        if (this.elements.textarea.value) {
            this.UpdatePreview(true); // Force update regardless of lastText comparison
        }

        this.CheckLibraries();
    },

    getElements: function () {
        this.elements.textarea = document.getElementById("markdown-input");
        this.elements.editorTools = document.getElementById("editor-tools");
        this.elements.previewContent = document.getElementById("preview-content");
        this.elements.previewPane = document.getElementById("preview-pane");
        this.elements.toolbar = document.querySelector(".toolbar");
        this.elements.markdownItBtn = document.getElementById("btn-markdown-it");
        this.elements.markedBtn = document.getElementById("btn-marked");
        this.elements.mathJaxBtn = document.getElementById("btn-mathjax");
        this.elements.kaTeXBtn = document.getElementById("btn-katex");
        this.elements.downloadBtn = document.getElementById("btn-download");
        this.elements.downloadPdfBtn = document.getElementById("btn-download-pdf");
        this.elements.downloadMdBtn = document.getElementById("btn-download-md");
        this.elements.downloadTxtBtn = document.getElementById("btn-download-txt");
        this.elements.customCssInput = document.getElementById("custom-css-input");
        this.elements.applyCssBtn = document.getElementById("btn-apply-css");
        this.elements.customStyleTag = document.getElementById("custom-styles-output");
        this.elements.showEditorBtn = document.getElementById("btn-show-editor");
        this.elements.showPreviewBtn = document.getElementById("btn-show-preview");
        this.elements.autosaveIndicator = document.getElementById("autosave-indicator");
        this.elements.settingsBtn = document.getElementById("btn-settings");
        this.elements.settingsPopup = document.getElementById("settings-popup");
        this.elements.appearanceSelector = document.getElementById("appearance-selector");
        this.elements.darkThemeStylesheet = document.getElementById("dark-theme-stylesheet");

        if (!this.elements.textarea || !this.elements.previewContent || !this.elements.previewPane) {
            console.error("Critical elements not found. Aborting initialization.");
            alert("Error initializing editor: Required elements missing.");
            return false;
        }
        return true;
    },

    createBufferElement: function () {
        this.elements.buffer = document.createElement('div');
        this.elements.buffer.id = "mathjax-buffer";
        this.elements.buffer.style.display = 'none';
        document.body.appendChild(this.elements.buffer);
    },

    setupMarkdownRenderers: function () {
        if (typeof markdownit !== 'function') {
            console.error("markdown-it library not loaded.");
            alert("Error initializing editor: markdown-it library failed to load.");
            return false;
        } else {
            this.state.libsReady.markdownIt = true;
        }

        this.markdownItInstance = window.markdownit({
            html: true,
            linkify: true,
            typographer: true,
            highlight: (str, lang) => this.handleCodeHighlighting(str, lang)
        });

        if (typeof markdownitFootnote === 'function') {
            this.markdownItInstance = this.markdownItInstance.use(markdownitFootnote);
        }

        if (typeof marked !== 'undefined') {
            this.state.libsReady.marked = true;
            marked.setOptions({
                renderer: new marked.Renderer(),
                highlight: (code, lang) => this.handleCodeHighlighting(code, lang),
                pedantic: false,
                gfm: true,
                breaks: false,
                sanitize: false,
                smartLists: true,
                smartypants: false,
                xhtml: false
            });
            this.markedInstance = marked;
        }
        return true;
    },

    handleCodeHighlighting: function (code, lang) {
        if (lang && lang === 'mermaid') {
            return `<pre class="mermaid">${this.EscapeHtml(code)}</pre>`;
        }
        if (lang && typeof hljs !== 'undefined' && hljs.getLanguage(lang)) {
            try {
                const highlightedCode = hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
                return `<pre class="hljs language-${lang}"><code>${highlightedCode}</code></pre>`;
            } catch (e) {
                console.warn("Highlight.js error:", e);
            }
        }
        return `<pre class="hljs"><code>${this.markdownItInstance?.utils.escapeHtml(code) || code}</code></pre>`;
    },
 // Detect lines with LaTeX even without brackets nd wrap them in $$...$$ 🤔
    processLatexPaste: function(text) {
        const lines = text.split('\n');
        return lines.map(line => {
            const trimmed = line.trim();
            if (trimmed && 
                !trimmed.startsWith('$$') && 
                !trimmed.startsWith('\\[') && 
                !trimmed.endsWith('$$') && 
                !trimmed.endsWith('\\]') && 
                !/\$.*\$/.test(trimmed) && // Check if line already has $ delimiters
                !/\\[()\[\]]/.test(trimmed) && // Check if line already has \( \) or \[ \] delimiters
                /\\[a-zA-Z]+\b/.test(trimmed)) { // Has LaTeX commands
                return `$$${trimmed}$$`;
            }
            return line;
        }).join('\n');
    },

    setupEventListeners: function () {
        this.elements.textarea.addEventListener('input', () => {
            this.SaveToLocalStorage();
            this.debouncedUpdate();
        });

        // Replace the existing paste listener with this
        this.elements.textarea.addEventListener('paste', (e) => {
            const clipboardData = e.clipboardData || window.clipboardData;
            const pastedText = clipboardData.getData('text/plain');
            const processedText = this.processLatexPaste(pastedText);
            
            // Prevent default paste and insert modified text
            e.preventDefault();
            document.execCommand('insertText', false, processedText);
            
            // Trigger update
            setTimeout(() => this.UpdatePreview(true), 0);
        });

        this.elements.editorTools.addEventListener('mousedown', event => {
            if (event.target.closest('[data-editor-tool]')) event.preventDefault();
        });
        this.elements.editorTools.addEventListener('click', event => {
            const button = event.target.closest('[data-editor-tool]');
            if (button) this.ApplyEditorTool(button.dataset.editorTool);
        });

        this.elements.markdownItBtn.addEventListener('click', () => this.SetMarkdownEngine('markdown-it'));
        this.elements.markedBtn.addEventListener('click', () => this.SetMarkdownEngine('marked'));
        this.elements.mathJaxBtn.addEventListener('click', () => this.SetMathEngine('mathjax'));
        this.elements.kaTeXBtn.addEventListener('click', () => this.SetMathEngine('katex'));
        this.elements.downloadPdfBtn.addEventListener('click', () => this.DownloadAs('pdf'));
        this.elements.downloadMdBtn.addEventListener('click', () => this.DownloadAs('md'));
        this.elements.downloadTxtBtn.addEventListener('click', () => this.DownloadAs('txt'));
        this.elements.applyCssBtn.addEventListener('click', this.ApplyCustomCSS.bind(this));
        this.elements.appearanceSelector.addEventListener('click', event => {
            const button = event.target.closest('[data-appearance]');
            if (button) this.SetAppearance(button.dataset.appearance);
        });
        this.setupSettingsPopup();
    },

    ApplyEditorTool: function (tool) {
        const textarea = this.elements.textarea;
        const value = textarea.value;
        const selectionStart = textarea.selectionStart;
        const selectionEnd = textarea.selectionEnd;
        const selectedText = value.slice(selectionStart, selectionEnd);

        if (tool === 'undo' || tool === 'redo') {
            textarea.focus();
            document.execCommand(tool);
            return;
        }

        let replacement;
        let selectStart;
        let selectEnd;
        const wrapSelection = (before, after, placeholder) => {
            const content = selectedText || placeholder;
            replacement = `${before}${content}${after}`;
            selectStart = before.length;
            selectEnd = selectStart + content.length;
        };
        const prefixLines = prefix => {
            const lineStart = value.lastIndexOf('\n', selectionStart - 1) + 1;
            const lineSearchFrom = Math.max(selectionStart, selectionEnd - 1);
            const newlineAt = value.indexOf('\n', lineSearchFrom);
            const lineEnd = newlineAt === -1 ? value.length : newlineAt;
            replaceEnd = lineEnd;
            const lines = value.slice(lineStart, lineEnd);
            replacement = lines.split('\n').map(line => `${prefix}${line}`).join('\n');

            if (selectionStart === selectionEnd) {
                selectStart = selectEnd = prefix.length;
            } else {
                selectStart = prefix.length;
                selectEnd = replacement.length;
            }
            return lineStart;
        };

        let replaceStart = selectionStart;
        let replaceEnd = selectionEnd;

        switch (tool) {
            case 'bold':
                wrapSelection('**', '**', 'bold text');
                break;
            case 'italic':
                wrapSelection('*', '*', 'italic text');
                break;
            case 'strike':
                wrapSelection('~~', '~~', 'strikethrough text');
                break;
            case 'inline-code':
                wrapSelection('`', '`', 'code');
                break;
            case 'block-code':
                wrapSelection('```\n', '\n```', 'code');
                break;
            case 'quote':
                replaceStart = prefixLines('> ');
                break;
            case 'unordered-list':
                replaceStart = prefixLines('- ');
                break;
            case 'ordered-list':
                replaceStart = prefixLines('1. ');
                break;
            case 'check-list':
                replaceStart = prefixLines('- [ ] ');
                break;
            case 'heading-1':
            case 'heading-2':
            case 'heading-3':
            case 'heading-4':
            case 'heading-5':
            case 'heading-6':
                replaceStart = prefixLines(`${'#'.repeat(Number(tool.slice(-1)))} `);
                break;
            case 'link':
            case 'reference-link': {
                const text = selectedText || 'link text';
                const reference = tool === 'reference-link';
                const leadingNewline = reference && selectionStart > 0 && value[selectionStart - 1] !== '\n'
                    ? '\n'
                    : '';
                const before = `${leadingNewline}[${text}]${reference ? '[reference]' : '('}`;
                const after = reference ? '\n\n[reference]: URL\n' : 'URL)';
                replacement = `${before}${after}`;
                selectStart = leadingNewline.length + 1;
                selectEnd = selectStart + text.length;
                replaceEnd = selectionEnd;
                break;
            }
            case 'image': {
                const altText = selectedText || 'alt text';
                replacement = `![${altText}](URL)`;
                selectStart = 2;
                selectEnd = selectStart + altText.length;
                break;
            }
            case 'table': {
                const table = [
                    '| Header 1 | Header 2 | Header 3 |',
                    '| --- | --- | --- |',
                    '| Cell | Cell | Cell |',
                    '| Cell | Cell | Cell |',
                    '| Cell | Cell | Cell |',
                ].join('\n');
                replacement = `${selectionStart > 0 && value[selectionStart - 1] !== '\n' ? '\n' : ''}${table}\n`;
                selectStart = replacement.indexOf('Header 1');
                selectEnd = selectStart + 'Header 1'.length;
                break;
            }
            case 'horizontal-rule':
                replacement = `${selectionStart > 0 && value[selectionStart - 1] !== '\n' ? '\n' : ''}---\n`;
                selectStart = selectEnd = replacement.length;
                break;
            default:
                return;
        }

        textarea.focus();
        const inserted = document.execCommand('insertText', false, replacement);
        if (!inserted) {
            textarea.setRangeText(replacement, replaceStart, replaceEnd, 'end');
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
        }
        textarea.setSelectionRange(replaceStart + selectStart, replaceStart + selectEnd);
    },

    initializeResponsiveUI: function () {
        this.CheckMobileView();
        window.addEventListener('resize', this.CheckMobileView.bind(this));

        if (this.elements.showEditorBtn && this.elements.showPreviewBtn) {
            this.elements.showEditorBtn.addEventListener('click', () => this.SetMobilePane('editor'));
            this.elements.showPreviewBtn.addEventListener('click', () => this.SetMobilePane('preview'));
        }

    },

    initializeSettings: function () {
        let appearance = 'system';
        try {
            appearance = localStorage.getItem('markdownEditorAppearance') || appearance;
        } catch (err) {
            console.error("Error loading appearance setting:", err);
        }
        if (!['system', 'light', 'dark'].includes(appearance)) appearance = 'system';
        this.SetAppearance(appearance);
    },

    SetAppearance: function (appearance) {
        this.elements.appearanceSelector.querySelectorAll('[data-appearance]').forEach(button => {
            button.classList.toggle('active', button.dataset.appearance === appearance);
        });
        this.elements.darkThemeStylesheet.media = appearance === 'dark'
            ? 'all'
            : appearance === 'light' ? 'not all' : '(prefers-color-scheme: dark)';
        document.documentElement.style.colorScheme = appearance === 'system' ? '' : appearance;
        try {
            localStorage.setItem('markdownEditorAppearance', appearance);
        } catch (err) {
            console.error("Error saving appearance setting:", err);
        }
        this.InitializeMermaid();
        this.UpdatePreview(true);
    },

    setupSettingsPopup: function () {
        const closePopup = () => {
            this.elements.settingsPopup.hidden = true;
            this.elements.settingsBtn.setAttribute('aria-expanded', 'false');
        };
        this.elements.settingsBtn.addEventListener('click', () => {
            const isOpen = !this.elements.settingsPopup.hidden;
            this.elements.settingsPopup.hidden = isOpen;
            this.elements.settingsBtn.setAttribute('aria-expanded', String(!isOpen));
        });
        document.addEventListener('click', event => {
            if (!this.elements.settingsPopup.contains(event.target) &&
                !this.elements.settingsBtn.contains(event.target)) closePopup();
        });
        document.addEventListener('keydown', event => {
            if (event.key === 'Escape') closePopup();
        });
    },

    setupPaneResizer: function () {
        const resizer = document.getElementById('pane-resizer');
        const container = document.querySelector('.container');
        let dragging = false;
        let editorWidthPercent = 50;

        const setEditorWidth = width => {
            editorWidthPercent = Math.max(25, Math.min(75, width));
            const availableWidth = container.clientWidth - resizer.offsetWidth;
            container.style.setProperty('--editor-width', `${availableWidth * editorWidthPercent / 100}px`);
            resizer.setAttribute('aria-valuenow', String(Math.round(editorWidthPercent)));
        };
        const setWidthFromPointer = clientX => {
            const bounds = container.getBoundingClientRect();
            const availableWidth = bounds.width - resizer.offsetWidth;
            setEditorWidth(((clientX - bounds.left - resizer.offsetWidth / 2) / availableWidth) * 100);
        };

        resizer.addEventListener('pointerdown', event => {
            if (this.state.isMobileView) return;
            dragging = true;
            resizer.setPointerCapture(event.pointerId);
            event.preventDefault();
        });
        resizer.addEventListener('pointermove', event => {
            if (dragging) setWidthFromPointer(event.clientX);
        });
        resizer.addEventListener('pointerup', () => { dragging = false; });
        resizer.addEventListener('pointercancel', () => { dragging = false; });
        resizer.addEventListener('keydown', event => {
            if (this.state.isMobileView) return;
            if (event.key === 'ArrowLeft') setEditorWidth(editorWidthPercent - 2);
            else if (event.key === 'ArrowRight') setEditorWidth(editorWidthPercent + 2);
            else if (event.key === 'Home') setEditorWidth(25);
            else if (event.key === 'End') setEditorWidth(75);
            else return;
            event.preventDefault();
        });
        window.addEventListener('resize', () => {
            if (!this.state.isMobileView) setEditorWidth(editorWidthPercent);
        });
        setEditorWidth(editorWidthPercent);
    },

    LoadCustomCSS: function () {
        try {
            const savedCSS = localStorage.getItem('markdownEditorCustomCSS') || '';
            this.elements.customCssInput.value = savedCSS;
            this.elements.customStyleTag.textContent = savedCSS;
        } catch (err) {
            console.error("Error loading custom CSS:", err);
        }
    },

    setupAutosave: function () {
        this.autosaveTimer = setInterval(() => {
            if (this.elements.textarea.value !== this.state.lastText) {
                this.SaveToLocalStorage();
                this.state.lastText = this.elements.textarea.value;
            }
        }, this.config.autosaveInterval);

        if (this.elements.autosaveIndicator) {
            this.updateAutosaveIndicator();
        }
    },

    updateAutosaveIndicator: function () {
        if (!this.elements.autosaveIndicator) return;

        const now = new Date();
        if (this.state.lastSavedTime) {
            const secondsAgo = Math.floor((now - this.state.lastSavedTime) / 1000);
            if (secondsAgo < 60) {
                this.elements.autosaveIndicator.textContent = `Saved ${secondsAgo}s ago`;
            } else {
                const minutesAgo = Math.floor(secondsAgo / 60);
                this.elements.autosaveIndicator.textContent = `Saved ${minutesAgo}m ago`;
            }
        } else {
            this.elements.autosaveIndicator.textContent = "Auto-saved";
        }
    },

    CheckLibraries: function () {
        if (typeof MathJax !== 'undefined' && MathJax.Hub) {
            this.state.libsReady.mathJax = true;
        }

        if (typeof katex !== 'undefined' && typeof renderMathInElement === 'function') {
            this.state.libsReady.katex = true;
        }

        if (typeof mermaid !== 'undefined' && typeof mermaid.mermaidAPI !== 'undefined') {
            this.state.libsReady.mermaid = true;
        }

        if (typeof hljs !== 'undefined') {
            this.state.libsReady.hljs = true;
        }

        if (this.AllLibrariesReady() && !this.state.isInitialized) {
            this.state.isInitialized = true;
            this.UpdatePreview(true); // Force update to ensure preview reflects current content
        } else if (!this.state.isInitialized) {
            setTimeout(() => this.CheckLibraries(), 300);
        }
    },

    AllLibrariesReady: function () {
        return (this.state.libsReady.markdownIt || this.state.libsReady.marked) &&
            (this.state.libsReady.mathJax || this.state.libsReady.katex);
    },

    InitializeMermaid: function () {
        if (typeof mermaid !== 'undefined') {
            try {
                mermaid.initialize({
                    startOnLoad: false,
                    theme: this.elements.appearanceSelector?.querySelector('.active')?.dataset.appearance === 'dark' ||
                        (this.elements.appearanceSelector?.querySelector('.active')?.dataset.appearance === 'system' &&
                            window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'default',
                    securityLevel: 'loose',
                    fontFamily: 'sans-serif',
                    logLevel: 'fatal',
                });
                this.state.libsReady.mermaid = true;
            } catch (e) {
                console.error("Failed to initialize Mermaid:", e);
            }
        }
    },

    setupColorSchemeListener: function () {
        window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
            if (this.elements.appearanceSelector.querySelector('.active')?.dataset.appearance !== 'system') return;
            this.InitializeMermaid();
            this.UpdatePreview(true);
        });
    },

    UpdatePreview: function (force = false) {
        const text = this.elements.textarea.value;
        if (!force && text === this.state.lastText && this.state.lastText !== '') return;

        try {
            const scrollPercent = this.elements.previewPane.scrollTop /
                (this.elements.previewPane.scrollHeight - this.elements.previewPane.clientHeight);

            if (this.state.currentMarkdownEngine === 'markdown-it' && this.state.libsReady.markdownIt) {
                this.state.lastRenderedHTML = this.markdownItInstance.render(text);
                this.elements.previewContent.innerHTML = this.state.lastRenderedHTML;
                this.ProcessMath();
                this.ProcessMermaid();
            }
            else if (this.state.currentMarkdownEngine === 'marked' && this.state.libsReady.marked) {
                this.RenderWithMarked(text, scrollPercent);
                return;
            }
            else {
                // Try to use any available engine rather than showing error
                if (this.state.libsReady.markdownIt) {
                    this.state.lastRenderedHTML = this.markdownItInstance.render(text);
                    this.elements.previewContent.innerHTML = this.state.lastRenderedHTML;
                    this.ProcessMath();
                    this.ProcessMermaid();
                } else if (this.state.libsReady.marked) {
                    this.RenderWithMarked(text, scrollPercent);
                    return;
                } else {
                    console.error("No valid markdown engine available");
                    this.elements.previewContent.innerHTML = '<p>Error: No valid markdown renderer available</p>';
                    return;
                }
            }

            this._restoreScrollPosition(scrollPercent);
            this.state.lastText = text;

        } catch (err) {
            console.error("Error during rendering:", err);
            this.elements.previewContent.innerHTML = `<p style='color: red; font-weight: bold;'>Error rendering preview. Check console for details.</p><pre>${this.EscapeHtml(err.stack || err.message)}</pre>`;
        }
    },

    RenderWithMarked: function (text, scrollPercent) {
        if (!this.elements.buffer) {
            this.createBufferElement();
        }

        if (this.state.currentMathEngine === 'mathjax') {
            try {
                if (!this.state.mathJaxRunning) {
                    this.state.mathJaxRunning = true;
                    const escapedText = this.EscapeHtml(text);
                    this.elements.buffer.innerHTML = escapedText;

                    MathJax.Hub.Queue(
                        ["resetEquationNumbers", MathJax.InputJax.TeX],
                        ["Typeset", MathJax.Hub, this.elements.buffer],
                        () => {
                            try {
                                const mathJaxProcessedHtml = this.elements.buffer.innerHTML;
                                const finalHtml = marked.parse(mathJaxProcessedHtml);
                                this.elements.previewContent.innerHTML = finalHtml;
                                this.ProcessMermaid();
                                this._restoreScrollPosition(scrollPercent);
                                this.state.lastText = text;
                            } catch (err) {
                                console.error("Error updating preview after MathJax:", err);
                                this.elements.previewContent.innerHTML = `<p style='color: red;'>Error updating preview with MathJax.</p>`;
                            } finally {
                                this.state.mathJaxRunning = false;
                            }
                        }
                    );
                }
            } catch (err) {
                console.error("Error during MathJax+marked rendering:", err);
                this.elements.previewContent.innerHTML = `<p style='color: red;'>Error rendering preview with MathJax.</p>`;
                this.state.mathJaxRunning = false;
            }
        } else {
            try {
                const html = marked.parse(text);
                this.elements.previewContent.innerHTML = html;

                if (this.state.currentMathEngine === 'katex') {
                    this.ProcessMath();
                }

                this.ProcessMermaid();
                this._restoreScrollPosition(scrollPercent);
                this.state.lastText = text;
            } catch (err) {
                console.error("Error during standard marked rendering:", err);
                this.elements.previewContent.innerHTML = `<p style='color: red;'>Error rendering preview with marked.</p>`;
            }
        }
    },

    _restoreScrollPosition: function (scrollPercent) {
        requestAnimationFrame(() => {
            const newScrollHeight = this.elements.previewPane.scrollHeight;
            const newScrollTop = scrollPercent * (newScrollHeight - this.elements.previewPane.clientHeight);
            if (isFinite(scrollPercent) && newScrollHeight > this.elements.previewPane.clientHeight) {
                this.elements.previewPane.scrollTop = newScrollTop;
            } else {
                this.elements.previewPane.scrollTop = 0;
            }
        });
    },

    ProcessMath: function () {
        if (!this.elements.previewContent) return;

        try {
            if (this.state.currentMathEngine === 'katex' && this.state.libsReady.katex) {
                if (typeof renderMathInElement === 'function') {
                    renderMathInElement(this.elements.previewContent, {
                        delimiters: [
                            { left: "$$", right: "$$", display: true },
                            { left: "\\[", right: "\\]", display: true },
                            { left: "$", right: "$", display: false },
                            { left: "\\(", right: "\\)", display: false }
                        ],
                        throwOnError: false
                    });
                }
            } else if (this.state.currentMathEngine === 'mathjax' && this.state.libsReady.mathJax) {
                if (typeof MathJax !== 'undefined' && MathJax.Hub) {
                    if (this.config.mathJaxProcessing) return;
                    this.config.mathJaxProcessing = true;
                    MathJax.Hub.Queue(
                        ["Typeset", MathJax.Hub, this.elements.previewContent],
                        () => { this.config.mathJaxProcessing = false; }
                    );
                }
            }
        } catch (err) {
            console.error(`Error processing math:`, err);
            const errorDiv = document.createElement('div');
            errorDiv.style.color = 'orange';
            errorDiv.textContent = `Math processing error. Check console.`;
            this.elements.previewContent.prepend(errorDiv);
        }
    },

    ProcessMermaid: function () {
        if (typeof mermaid === 'undefined' || !this.elements.previewContent) return;

        const mermaidBlocks = this.elements.previewContent.querySelectorAll('pre.mermaid');
        if (mermaidBlocks.length === 0) return;

        try {
            mermaid.init(undefined, mermaidBlocks);
        } catch (err) {
            console.error("Error initializing mermaid diagrams:", err);
            mermaidBlocks.forEach((block, index) => {
                try {
                    const container = document.createElement('div');
                    container.className = 'mermaid-diagram';
                    const code = this.UnescapeHtml(block.textContent || "").trim();
                    container.textContent = code;

                    if (block.parentNode) {
                        block.parentNode.replaceChild(container, block);
                        mermaid.init(undefined, container);
                    }
                } catch (blockErr) {
                    console.error(`Error rendering mermaid block ${index}:`, blockErr);
                    const errorDiv = document.createElement('div');
                    errorDiv.className = 'mermaid-error';
                    errorDiv.innerHTML = `
                        <strong>Mermaid Diagram Error</strong><br>
                        <p>There was a problem rendering this diagram. Check your syntax.</p>
                        <details>
                            <summary>View Error Details</summary>
                            <pre>${this.EscapeHtml(blockErr.message || String(blockErr))}</pre>
                        </details>
                        <details>
                            <summary>View Diagram Source</summary>
                            <pre>${this.EscapeHtml(block.textContent || "")}</pre>
                        </details>
                    `;
                    if (block.parentNode) {
                        block.parentNode.replaceChild(errorDiv, block);
                    }
                }
            });
        }
    },

    CheckMobileView: function () {
        const wasMobile = this.state.isMobileView;
        this.state.isMobileView = window.innerWidth <= 768;

        if (wasMobile !== this.state.isMobileView) {
            if (this.state.isMobileView) {
                this.SetMobilePane(this.state.currentMobilePane);
            } else {
                if (this.elements.textarea && this.elements.textarea.parentElement) {
                    this.elements.textarea.parentElement.style.display = 'flex';
                }
                if (this.elements.previewPane) {
                    this.elements.previewPane.style.display = 'flex';
                }
            }
        }
    },

    SetMobilePane: function (pane) {
        if (!this.state.isMobileView) return;

        this.state.currentMobilePane = pane;

        if (this.elements.showEditorBtn && this.elements.showPreviewBtn) {
            this.elements.showEditorBtn.classList.toggle('active', pane === 'editor');
            this.elements.showPreviewBtn.classList.toggle('active', pane === 'preview');
        }

        if (this.elements.textarea && this.elements.textarea.parentElement) {
            this.elements.textarea.parentElement.style.display = pane === 'editor' ? 'flex' : 'none';
        }

        if (this.elements.previewPane) {
            this.elements.previewPane.style.display = pane === 'preview' ? 'flex' : 'none';
        }

        if (pane === 'preview') {
            this.UpdatePreview();
        }
    },

    SetMarkdownEngine: function (engine) {
        if (engine !== this.state.currentMarkdownEngine) {
            this.state.currentMarkdownEngine = engine;
            this.elements.markdownItBtn.classList.toggle('active', engine === 'markdown-it');
            this.elements.markedBtn.classList.toggle('active', engine === 'marked');
            this.state.lastText = '';
            this.UpdatePreview();
        }
    },

    SetMathEngine: function (engine) {
        if (engine !== this.state.currentMathEngine) {
            this.state.currentMathEngine = engine;
            this.elements.mathJaxBtn.classList.toggle('active', engine === 'mathjax');
            this.elements.kaTeXBtn.classList.toggle('active', engine === 'katex');
            this.state.lastText = '';
            this.UpdatePreview();
        }
    },

    ApplyCustomCSS: function () {
        const css = this.elements.customCssInput.value;
        this.elements.customStyleTag.textContent = css;
        try {
            localStorage.setItem('markdownEditorCustomCSS', css);
        } catch (err) {
            console.error("Error saving custom CSS:", err);
        }
    },

    DownloadAs: function (format) {
        const text = this.state.lastText;
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const filename = `markdown_export_${timestamp}.${format}`;

        if (format === 'txt' || format === 'md') {
            const blob = new Blob([text], { type: format === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8' });
            this._triggerDownload(blob, filename);
        } else if (format === 'pdf') {
            this._generatePdf(filename);
        }
    },

    _triggerDownload: function (blob, filename) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        }, 100);
    },

    _generatePdf: async function (filename) {
        if (typeof html2canvas === 'undefined' || typeof jspdf === 'undefined') {
            alert('PDF generation libraries not loaded yet. Please try again in a moment.');
            return;
        }

        const previewContent = this.elements.previewContent;
        if (!previewContent) return;

        const downloadButtons = [
            this.elements.downloadPdfBtn,
            document.getElementById('btn-download-pdf-mobile')
        ].filter(Boolean);
        if (downloadButtons.some(button => button.disabled)) return;
        downloadButtons.forEach(button => {
            button.textContent = 'Generating...';
            button.disabled = true;
        });

        const exportContainer = document.createElement('div');
        const imageUrls = [];

        try {
            if (this.elements.textarea.value !== this.state.lastText) {
                this.UpdatePreview();
            }
            const mathJax = this.state.currentMathEngine === 'mathjax' && window.MathJax?.Hub;
            if (mathJax) {
                await new Promise(resolve => mathJax.Queue(resolve));
            }

            const { jsPDF } = jspdf;
            const pdf = new jsPDF('p', 'pt', 'a4');
            const margin = 40;
            const contentWidth = pdf.internal.pageSize.getWidth() - 2 * margin;
            const contentHeight = pdf.internal.pageSize.getHeight() - 2 * margin;
            const captureWidth = Math.floor(contentWidth * 96 / 72);
            const pointsPerPixel = contentWidth / captureWidth;
            const captureHeight = Math.floor(contentHeight / pointsPerPixel);

            exportContainer.className = 'pdf-container';
            exportContainer.style.width = `${captureWidth}px`;
            exportContainer.innerHTML = previewContent.innerHTML;
            document.body.appendChild(exportContainer);

            const previewImages = previewContent.querySelectorAll('img');
            const exportImages = exportContainer.querySelectorAll('img');
            await Promise.all(Array.from(exportImages, (image, index) => {
                const source = previewImages[index].currentSrc || image.getAttribute('src');
                return this._preparePdfImage(image, source, captureWidth, captureHeight, imageUrls);
            }));

            if (mathJax) {
                await new Promise(resolve => mathJax.Queue(['Typeset', mathJax, exportContainer], resolve));
            }
            await document.fonts.ready;

            const pageEnds = this._getPdfPageEnds(exportContainer, captureHeight);
            let pageTop = 0;
            for (const pageEnd of pageEnds) {
                const height = pageEnd - pageTop;
                // Capture only this page's content so adjacent pages cannot paint into its margins.
                const canvas = await html2canvas(exportContainer, {
                    y: pageTop,
                    width: captureWidth,
                    height,
                    scale: 2,
                    useCORS: true,
                    backgroundColor: '#ffffff',
                    logging: false
                });
                if (pageTop > 0) pdf.addPage();
                pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG',
                    margin, margin, contentWidth, height * pointsPerPixel);
                pageTop = pageEnd;
            }
            pdf.save(filename);
        } catch (error) {
            console.error('Error generating PDF:', error);
            alert(`Error generating PDF: ${error.message || 'Unknown error'}`);
        } finally {
            exportContainer.remove();
            imageUrls.forEach(url => URL.revokeObjectURL(url));
            downloadButtons.forEach(button => {
                button.textContent = 'Save as PDF';
                button.disabled = false;
            });
        }
    },

    _preparePdfImage: async function (image, source, pageWidth, pageHeight, imageUrls) {
        try {
            if (!source) throw new Error('Missing image source');
            const url = new URL(source, document.baseURI);
            let imageSrc = url.href;

            if (url.protocol === 'https:' || url.protocol === 'http:') {
                // GitHub's public attachment redirects lack CORS headers. Relay only canonical attachment URLs.
                const githubAttachment = /^https:\/\/github\.com\/user-attachments\/assets\/[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
                if (githubAttachment.test(url.href)) {
                    imageSrc = `https://wsrv.nl/?url=${encodeURIComponent(url.href)}`;
                }

                const response = await fetch(imageSrc, {
                    referrerPolicy: 'no-referrer',
                    signal: AbortSignal.timeout(15000)
                });
                if (!response.ok) throw new Error('Image request failed');
                imageSrc = URL.createObjectURL(await response.blob());
                imageUrls.push(imageSrc);
            }

            image.closest('picture')?.querySelectorAll('source').forEach(source => source.remove());
            image.removeAttribute('srcset');
            image.loading = 'eager';
            image.src = imageSrc;
            await image.decode();

            const imageAspectRatio = image.naturalWidth / image.naturalHeight;
            // Leave room for rounding the image's bounds to whole capture pixels.
            const maxWidth = Math.min(pageWidth, (pageHeight - 1) * imageAspectRatio);
            image.style.maxWidth = `min(100%, ${maxWidth}px)`;
            image.style.height = 'auto';
        } catch {
            const placeholder = document.createElement('span');
            placeholder.textContent = image.alt ? `[Image unavailable: ${image.alt}]` : '[Image unavailable]';
            image.replaceWith(placeholder);
        }
    },

    _getPdfPageEnds: function (container, pageHeight) {
        const bounds = container.getBoundingClientRect();
        const contentHeight = Math.max(1, Math.ceil(bounds.height));
        const ranges = [];
        const keepTogether = rect => {
            const top = Math.floor(rect.top - bounds.top);
            const bottom = Math.ceil(rect.bottom - bounds.top);
            if (rect.width && bottom > top && bottom - top <= pageHeight) {
                ranges.push({ top, bottom });
            }
        };

        container.querySelectorAll('img, svg').forEach(element => keepTogether(element.getBoundingClientRect()));
        const textNodes = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        while (textNodes.nextNode()) {
            if (!textNodes.currentNode.textContent.trim()) continue;
            range.selectNodeContents(textNodes.currentNode);
            Array.from(range.getClientRects()).forEach(keepTogether);
        }
        ranges.sort((a, b) => b.top - a.top);

        const pageEnds = [];
        for (let top = 0; top < contentHeight;) {
            let bottom = Math.min(top + pageHeight, contentHeight);
            if (bottom < contentHeight) {
                // Move a break above each line or image that it would cut through.
                for (const range of ranges) {
                    if (range.top <= top) break;
                    if (range.top < bottom && range.bottom > bottom) bottom = range.top;
                }
            }
            pageEnds.push(bottom);
            top = bottom;
        }
        return pageEnds;
    },

    EscapeHtml: function (str) {
        if (!str) return "";
        return str
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    },

    UnescapeHtml: function (str) {
        if (!str) return "";
        try {
            const doc = new DOMParser().parseFromString(str, 'text/html');
            return doc.documentElement.textContent || "";
        } catch (e) {
            console.error("Error unescaping HTML:", e);
            return str;
        }
    },

    SaveToLocalStorage: function () {
        try {
            const content = this.elements.textarea.value;
            localStorage.setItem(this.config.localStorageKey, content);
            this.state.lastSavedTime = new Date();
            this.updateAutosaveIndicator();
        } catch (err) {
            console.error("Error saving to localStorage:", err);
        }
    },

    LoadFromLocalStorage: function () {
        try {
            const savedContent = localStorage.getItem(this.config.localStorageKey);
            if (savedContent) {
                this.elements.textarea.value = savedContent;
                // We'll update the preview in Init after setting lastText
            }

            const savedCSS = localStorage.getItem('markdownEditorCustomCSS');
            if (savedCSS && this.elements.customStyleTag) {
                this.elements.customStyleTag.innerHTML = savedCSS;
                if (this.elements.customCssInput) {
                    this.elements.customCssInput.value = savedCSS;
                }
            }
        } catch (err) {
            console.error("Error loading from localStorage:", err);
        }
    },
};

document.addEventListener('DOMContentLoaded', () => {
    Editor.Init();
});

if (document.readyState === 'complete' || document.readyState === 'interactive') {
    setTimeout(() => {
        if (!Editor.state.isInitialized) {
            Editor.Init();
        }
    }, 1);
}
