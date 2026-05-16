(function () {
  const eventName = "chatgpt-history-copy-captured";
  const readyEventName = "chatgpt-history-copy-bridge-ready";
  const attrName = "data-chatgpt-history-copy-request-id";

  if (window.__chatHistoryCopyBridgeInstalled) {
    window.dispatchEvent(new CustomEvent(readyEventName));
    return;
  }

  window.__chatHistoryCopyBridgeInstalled = true;

  function dispatchCopy(text) {
    const requestId = document.documentElement.getAttribute(attrName) || "";
    if (!requestId || !text) {
      return;
    }

    window.dispatchEvent(
      new CustomEvent(eventName, {
        detail: {
          requestId,
          text: String(text || ""),
        },
      }),
    );
  }

  document.addEventListener(
    "copy",
    (event) => {
      const copiedText = event.clipboardData?.getData("text/plain");
      if (copiedText) {
        dispatchCopy(copiedText);
      }
    },
    false,
  );

  const originalSetData = DataTransfer.prototype.setData;
  if (!originalSetData.__chatHistoryPatched) {
    const patchedSetData = function (format, data) {
      if (String(format).toLowerCase() === "text/plain" && data) {
        dispatchCopy(data);
      }

      return originalSetData.call(this, format, data);
    };

    patchedSetData.__chatHistoryPatched = true;
    DataTransfer.prototype.setData = patchedSetData;
  }

  const clipboard = navigator.clipboard;
  if (!clipboard || typeof clipboard.writeText !== "function") {
    window.dispatchEvent(new CustomEvent(readyEventName));
    return;
  }

  const originalWriteText = clipboard.writeText.bind(clipboard);
  if (!originalWriteText.__chatHistoryPatched) {
    const patchedWriteText = async (text) => {
      dispatchCopy(text);
      return originalWriteText(text);
    };

    patchedWriteText.__chatHistoryPatched = true;
    clipboard.writeText = patchedWriteText;
  }

  if (typeof clipboard.write === "function" && !clipboard.write.__chatHistoryPatched) {
    const originalWrite = clipboard.write.bind(clipboard);
    const patchedWrite = async (items) => {
      if (Array.isArray(items) || (items && typeof items[Symbol.iterator] === "function")) {
        for (const item of items) {
          if (!item || !item.types || !item.types.includes("text/plain")) {
            continue;
          }

          try {
            const blob = await item.getType("text/plain");
            const text = await blob.text();
            if (text) {
              dispatchCopy(text);
              break;
            }
          } catch (_error) {
            // ignore and allow original write to proceed
          }
        }
      }

      return originalWrite(items);
    };

    patchedWrite.__chatHistoryPatched = true;
    clipboard.write = patchedWrite;
  }

  window.dispatchEvent(new CustomEvent(readyEventName));
})();
