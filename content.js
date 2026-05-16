(function () {
  const ROOT_ID = "chatgpt-history-copy-root";
  const BUTTON_ID = "chatgpt-history-copy-button";
  const STATUS_ID = "chatgpt-history-copy-status";

  function getFence(text) {
    const matches = text.match(/`+/g) || [];
    const maxRun = matches.reduce((max, run) => Math.max(max, run.length), 0);
    return "`".repeat(Math.max(4, maxRun + 1));
  }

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

  async function readClipboardText() {
    const text = await navigator.clipboard.readText();
    return normalizeText(text);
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

    button.click();
    await delay(400);
    return readClipboardText();
  }

  function formatChat(chat, index) {
    const number = String(index + 1).padStart(4, "0");
    const userText = normalizeText(chat.user);
    const assistantText = normalizeText(chat.assistant);
    const combined = `${userText}\n${assistantText}`;
    const fence = getFence(combined);

    return [
      `# Chat ${number}`,
      "## User",
      fence,
      userText,
      fence,
      "",
      "## GPT",
      fence,
      assistantText,
      fence,
    ].join("\n");
  }

  async function buildMarkdown() {
    const chats = collectTurns();

    if (!chats.length) {
      return "";
    }

    for (const chat of chats) {
      if (!chat.assistantSection) {
        continue;
      }

      chat.assistant = await copyAssistantMarkdown(chat.assistantSection);
    }

    return chats.map(formatChat).join("\n\n");
  }

  async function copyMarkdown() {
    const status = document.getElementById(STATUS_ID);
    status.textContent = "Dang thu thap noi dung";
    const markdown = await buildMarkdown();

    if (!markdown) {
      status.textContent = "Khong tim thay chat de copy";
      return;
    }

    try {
      await navigator.clipboard.writeText(markdown);
      const count = collectTurns().length;
      status.textContent = `Da copy ${count} chat`;
    } catch (error) {
      status.textContent = "Copy that bai";
      console.error("Failed to copy chat history:", error);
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
    button.textContent = "Copy chat history";
    button.addEventListener("click", copyMarkdown);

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
