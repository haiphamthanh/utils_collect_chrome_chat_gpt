(function () {
  const ROOT_ID = "chatgpt-history-copy-root";
  const BUTTON_ID = "chatgpt-history-copy-button";
  const STATUS_ID = "chatgpt-history-copy-status";
  const SERVER_URL = "http://localhost:3131";
  const SCAN_STEP_RATIO = 0.85;
  const SCAN_SETTLE_DELAY_MS = 350;
  const COPY_CAPTURE_TIMEOUT_MS = 5000;
  const COPY_EVENT_NAME = "chatgpt-history-copy-captured";
  const COPY_READY_EVENT_NAME = "chatgpt-history-copy-bridge-ready";
  const COPY_REQUEST_ID_ATTR = "data-chatgpt-history-copy-request-id";
  let pendingCopyResolver = null;
  let bridgeInstalled = false;
  let bridgeReadyPromise = null;
  let localCopyListenerInstalled = false;

  function normalizeText(text) {
    return (text || "")
      .replace(/\u00a0/g, " ")
      .replace(/\r\n/g, "\n")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function stripUiNoise(root) {
    const selectors = [
      "button",
      "svg",
      "input",
      "label[data-testid='collapsible-user-message-toggle']",
      "[data-testid='copy-turn-action-button']",
      ".sr-only",
      "[aria-label='Copy']",
    ];

    selectors.forEach((selector) => {
      root.querySelectorAll(selector).forEach((node) => node.remove());
    });
  }

  function extractText(node) {
    if (!node) {
      return "";
    }

    const clone = node.cloneNode(true);
    stripUiNoise(clone);
    return normalizeText(clone.innerText || clone.textContent || "");
  }

  function getMessageNode(section, role) {
    return section.querySelector(`[data-message-author-role="${role}"]`);
  }

  function getAssistantCopyButton(section) {
    return section.querySelector("[data-testid='copy-turn-action-button']");
  }

  function delay(ms) {
    return new Promise((resolve) => {
      window.setTimeout(resolve, ms);
    });
  }

  function getChatSignature(chat) {
    return `${normalizeText(chat.user)}\n\n---\n\n${normalizeText(chat.assistant)}`;
  }

  function resolvePendingCopy(detail) {
    if (!pendingCopyResolver) {
      return;
    }

    pendingCopyResolver(detail || {});
    pendingCopyResolver = null;
  }

  function installLocalCopyListener() {
    if (localCopyListenerInstalled) {
      return;
    }

    localCopyListenerInstalled = true;
    document.addEventListener(
      "copy",
      (event) => {
        const text = event.clipboardData?.getData("text/plain");
        const requestId =
          document.documentElement.getAttribute(COPY_REQUEST_ID_ATTR) || "";
        if (!text || !requestId) {
          return;
        }

        resolvePendingCopy({
          requestId,
          text,
        });
      },
      true,
    );
  }

  function installCopyBridge() {
    installLocalCopyListener();

    if (bridgeInstalled) {
      return bridgeReadyPromise || Promise.resolve();
    }

    bridgeInstalled = true;
    window.addEventListener(COPY_EVENT_NAME, (event) => {
      resolvePendingCopy(event.detail || {});
    });

    bridgeReadyPromise = new Promise((resolve, reject) => {
      const runtime =
        globalThis.chrome?.runtime?.getURL || globalThis.browser?.runtime?.getURL
          ? globalThis.chrome?.runtime || globalThis.browser?.runtime
          : null;

      if (!runtime?.getURL) {
        resolve();
        return;
      }

      const timeoutId = window.setTimeout(() => {
        window.removeEventListener(COPY_READY_EVENT_NAME, handleReady);
        reject(new Error("Timed out waiting for copy bridge"));
      }, 3000);

      function handleReady() {
        window.clearTimeout(timeoutId);
        window.removeEventListener(COPY_READY_EVENT_NAME, handleReady);
        resolve();
      }

      window.addEventListener(COPY_READY_EVENT_NAME, handleReady, {
        once: true,
      });

      const script = document.createElement("script");
      script.src = runtime.getURL("page-bridge.js");
      script.onerror = () => {
        window.clearTimeout(timeoutId);
        window.removeEventListener(COPY_READY_EVENT_NAME, handleReady);
        reject(new Error("Failed to load copy bridge"));
      };
      (document.documentElement || document.head || document.body).appendChild(
        script,
      );
    }).catch((error) => {
      bridgeInstalled = false;
      bridgeReadyPromise = null;
      throw error;
    });

    return bridgeReadyPromise;
  }

  async function captureCopiedText(button) {
    await installCopyBridge();

    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    document.documentElement.setAttribute(COPY_REQUEST_ID_ATTR, requestId);

    const copied = await new Promise((resolve, reject) => {
      const timeoutId = window.setTimeout(
        () => {
          if (pendingCopyResolver) {
            pendingCopyResolver = null;
          }
          document.documentElement.removeAttribute(COPY_REQUEST_ID_ATTR);
          reject(new Error("Timed out waiting for copied text"));
        },
        COPY_CAPTURE_TIMEOUT_MS,
      );

      pendingCopyResolver = (detail) => {
        if (!detail || detail.requestId !== requestId) {
          return;
        }

        window.clearTimeout(timeoutId);
        resolve(normalizeText(detail.text));
      };

      button.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          composed: true,
        }),
      );
    });

    document.documentElement.removeAttribute(COPY_REQUEST_ID_ATTR);
    return copied;
  }

  async function postJson(path, body) {
    const response = await fetch(`${SERVER_URL}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const message = await response.text();
      throw new Error(`Request failed ${response.status}: ${message}`);
    }

    return response.json();
  }

  function getConversationTitle() {
    const headerTitle = document.querySelector("header h1");
    const headerText = normalizeText(headerTitle?.textContent);
    if (headerText) {
      return headerText;
    }

    return normalizeText(document.title.replace(/\s*\|\s*ChatGPT\s*$/i, ""));
  }

  function isScrollable(node) {
    if (!node || !(node instanceof HTMLElement)) {
      return false;
    }

    return node.scrollHeight > node.clientHeight + 40;
  }

  function findScrollableAncestor(node) {
    let current = node;

    while (current && current !== document.body) {
      if (isScrollable(current)) {
        return current;
      }

      current = current.parentElement;
    }

    return null;
  }

  function getScrollRoot() {
    const dataScrollRoot = document.querySelector("[data-scroll-root]");
    if (isScrollable(dataScrollRoot)) {
      return dataScrollRoot;
    }

    const firstTurn = document.querySelector("section[data-turn]");
    const turnScrollRoot = findScrollableAncestor(firstTurn);
    if (turnScrollRoot) {
      return turnScrollRoot;
    }

    return document.scrollingElement || document.documentElement;
  }

  function getScrollStep(root) {
    return Math.max(200, Math.floor(root.clientHeight * SCAN_STEP_RATIO));
  }

  function setStatus(message) {
    const status = document.getElementById(STATUS_ID);
    if (status) {
      status.textContent = message;
    }
  }

  function setButtonBusy(isBusy) {
    const button = document.getElementById(BUTTON_ID);
    if (!button) {
      return;
    }

    button.disabled = isBusy;
    button.textContent = isBusy ? "Dang quet..." : "Save full chat";
  }

  function collectTurns() {
    const sections = Array.from(
      document.querySelectorAll("section[data-turn]"),
    );
    const chats = [];
    let pendingUser = null;

    sections.forEach((section) => {
      const turn = section.getAttribute("data-turn");

      if (turn === "user") {
        const userNode =
          section.querySelector(
            "[data-testid='collapsible-user-message-content']",
          ) || getMessageNode(section, "user");
        const userText = extractText(userNode);

        if (!userText) {
          return;
        }

        pendingUser = { user: userText, assistant: "" };
        chats.push(pendingUser);
        return;
      }

      if (turn === "assistant") {
        if (!pendingUser) {
          chats.push({ user: "", assistant: "", assistantSection: section });
          return;
        }

        if (pendingUser.assistantSection) {
          chats.push({ user: "", assistant: "", assistantSection: section });
          return;
        }

        pendingUser.assistantSection = section;
      }
    });

    return chats;
  }

  async function copyAssistantMarkdown(section) {
    const button = getAssistantCopyButton(section);

    if (!button) {
      const assistantNode =
        section.querySelector(
          "[data-message-author-role='assistant'] .markdown",
        ) || getMessageNode(section, "assistant");
      return extractText(assistantNode);
    }

    return captureCopiedText(button);
  }

  async function startServerSession() {
    return postJson("/api/conversations/start", {
      title: getConversationTitle(),
      conversationPath: window.location.pathname,
    });
  }

  async function saveMessageChunk(sessionId, sequence, chat) {
    return postJson(`/api/conversations/${sessionId}/messages`, {
      sequence,
      user: chat.user,
      assistant: chat.assistant,
    });
  }

  async function finalizeServerSession(sessionId) {
    return postJson(`/api/conversations/${sessionId}/finalize`, {
      fileName: getConversationTitle(),
    });
  }

  async function collectVisibleChats(state, sessionId) {
    const chats = collectTurns();
    let added = 0;

    for (const chat of chats) {
      if (!chat.user || !chat.assistantSection) {
        continue;
      }

      chat.assistant = await copyAssistantMarkdown(chat.assistantSection);
      const normalizedChat = {
        user: normalizeText(chat.user),
        assistant: normalizeText(chat.assistant),
      };
      const signature = getChatSignature(normalizedChat);

      if (state.signatures.has(signature)) {
        continue;
      }

      state.signatures.add(signature);
      state.count += 1;
      await saveMessageChunk(sessionId, state.count, normalizedChat);
      added += 1;
    }

    return added;
  }

  async function scrollToTop(root) {
    const step = getScrollStep(root);
    let stablePasses = 0;

    while (stablePasses < 2) {
      const before = root.scrollTop;
      root.scrollTo({ top: Math.max(0, before - step) });
      await delay(SCAN_SETTLE_DELAY_MS);

      if (root.scrollTop === before || root.scrollTop <= 0) {
        stablePasses += 1;
      } else {
        stablePasses = 0;
      }
    }
  }

  async function scanConversation() {
    const root = getScrollRoot();
    const startingScrollTop = root.scrollTop;
    const state = {
      count: 0,
      signatures: new Set(),
    };
    const session = await startServerSession();

    try {
      setStatus("Dang cuon len dau cuoc hoi thoai");
      await scrollToTop(root);
      await delay(SCAN_SETTLE_DELAY_MS);

      const step = getScrollStep(root);
      let stablePasses = 0;

      while (stablePasses < 2) {
        const added = await collectVisibleChats(state, session.sessionId);
        setStatus(`Dang quet: ${state.count} chat, moi them ${added}`);

        const before = root.scrollTop;
        const maxScrollTop = Math.max(0, root.scrollHeight - root.clientHeight);
        const nextTop = Math.min(maxScrollTop, before + step);
        root.scrollTo({ top: nextTop });
        await delay(SCAN_SETTLE_DELAY_MS);

        if (root.scrollTop === before || root.scrollTop >= maxScrollTop) {
          stablePasses += 1;
        } else {
          stablePasses = 0;
        }
      }

      await collectVisibleChats(state, session.sessionId);
      return finalizeServerSession(session.sessionId);
    } finally {
      root.scrollTo({ top: startingScrollTop });
    }
  }

  async function saveMarkdown() {
    setButtonBusy(true);
    setStatus("Dang thu thap noi dung");

    try {
      const result = await scanConversation();

      if (!result.count) {
        setStatus("Khong tim thay chat de luu");
        return;
      }

      setStatus(`Da luu ${result.count} chat vao ${result.outputPath}`);
    } catch (error) {
      setStatus("Luu that bai");
      console.error("Failed to save chat history:", error);
    } finally {
      setButtonBusy(false);
    }
  }

  function ensureUi() {
    if (document.getElementById(ROOT_ID)) {
      return;
    }

    const root = document.createElement("div");
    root.id = ROOT_ID;

    const button = document.createElement("button");
    button.id = BUTTON_ID;
    button.type = "button";
    button.textContent = "Save full chat";
    button.addEventListener("click", saveMarkdown);

    const status = document.createElement("div");
    status.id = STATUS_ID;
    status.textContent = "San sang";

    root.appendChild(button);
    root.appendChild(status);
    document.body.appendChild(root);
  }

  function init() {
    ensureUi();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
