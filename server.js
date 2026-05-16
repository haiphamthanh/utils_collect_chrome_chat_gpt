const express = require("express");
const fs = require("fs/promises");
const path = require("path");

const app = express();
const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number(process.env.PORT || 3131);
const STORAGE_ROOT = path.join(__dirname, "storage");
const TMP_ROOT = path.join(STORAGE_ROOT, ".tmp");

app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }

  next();
});

app.use(express.json({ limit: "5mb" }));

function pad(value) {
  return String(value).padStart(2, "0");
}

function getDateFolderName(date = new Date()) {
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
  ].join("_");
}

function slugify(value) {
  return String(value || "conversation")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "conversation";
}

function normalizeText(text) {
  return String(text || "")
    .replace(/\u00a0/g, " ")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function getFence(text) {
  const matches = String(text || "").match(/`+/g) || [];
  const maxRun = matches.reduce((max, run) => Math.max(max, run.length), 0);
  return "`".repeat(Math.max(4, maxRun + 1));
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

function getSessionId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function getSessionDir(sessionId) {
  return path.join(TMP_ROOT, sessionId);
}

function getSessionMetaPath(sessionId) {
  return path.join(getSessionDir(sessionId), "session.json");
}

function getChunkPath(sessionId, sequence) {
  const name = `${String(sequence).padStart(6, "0")}.json`;
  return path.join(getSessionDir(sessionId), name);
}

async function readJson(filePath) {
  const raw = await fs.readFile(filePath, "utf8");
  return JSON.parse(raw);
}

async function writeJson(filePath, value) {
  await fs.writeFile(filePath, JSON.stringify(value, null, 2), "utf8");
}

async function ensureDir(dirPath) {
  await fs.mkdir(dirPath, { recursive: true });
}

async function removeDir(dirPath) {
  await fs.rm(dirPath, { recursive: true, force: true });
}

async function getAvailableOutputPath(dirPath, baseName) {
  let attempt = 1;

  while (true) {
    const suffix = attempt === 1 ? "" : `-${attempt}`;
    const filePath = path.join(dirPath, `${baseName}${suffix}.md`);

    try {
      await fs.access(filePath);
      attempt += 1;
    } catch (_error) {
      return filePath;
    }
  }
}

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.post("/api/conversations/start", async (req, res) => {
  try {
    const sessionId = getSessionId();
    const dateFolder = getDateFolderName();
    const title = normalizeText(req.body?.title) || "conversation";
    const conversationPath = normalizeText(req.body?.conversationPath);
    const sessionDir = getSessionDir(sessionId);

    await ensureDir(sessionDir);
    await writeJson(getSessionMetaPath(sessionId), {
      sessionId,
      title,
      conversationPath,
      dateFolder,
      createdAt: new Date().toISOString(),
    });

    res.json({ sessionId, dateFolder });
  } catch (error) {
    console.error("Failed to start conversation session", error);
    res.status(500).json({ error: "Failed to start session" });
  }
});

app.post("/api/conversations/:sessionId/messages", async (req, res) => {
  try {
    const { sessionId } = req.params;
    const sessionDir = getSessionDir(sessionId);
    const sequence = Number(req.body?.sequence);
    const user = normalizeText(req.body?.user);
    const assistant = normalizeText(req.body?.assistant);

    if (!Number.isInteger(sequence) || sequence < 1) {
      return res.status(400).json({ error: "Invalid sequence" });
    }

    if (!user || !assistant) {
      return res.status(400).json({ error: "User and assistant are required" });
    }

    await fs.access(sessionDir);
    const chunkPath = getChunkPath(sessionId, sequence);
    await writeJson(chunkPath, {
      sessionId,
      sequence,
      user,
      assistant,
      savedAt: new Date().toISOString(),
    });

    res.json({ ok: true });
  } catch (error) {
    console.error("Failed to save conversation message", error);
    res.status(500).json({ error: "Failed to save message" });
  }
});

app.post("/api/conversations/:sessionId/finalize", async (req, res) => {
  const { sessionId } = req.params;
  const sessionDir = getSessionDir(sessionId);

  try {
    const meta = await readJson(getSessionMetaPath(sessionId));
    const entries = await fs.readdir(sessionDir);
    const chunkFiles = entries
      .filter((name) => /^\d{6}\.json$/.test(name))
      .sort((a, b) => a.localeCompare(b));

    const chats = [];
    for (const fileName of chunkFiles) {
      const chunk = await readJson(path.join(sessionDir, fileName));
      chats.push({
        user: chunk.user,
        assistant: chunk.assistant,
      });
    }

    const markdown = chats.map(formatChat).join("\n\n");
    const dateDir = path.join(STORAGE_ROOT, meta.dateFolder);
    await ensureDir(dateDir);

    const baseName = slugify(
      req.body?.fileName || meta.title || meta.conversationPath || sessionId,
    );
    const outputPath = await getAvailableOutputPath(dateDir, baseName);
    await fs.writeFile(outputPath, markdown, "utf8");

    for (const fileName of chunkFiles) {
      await fs.unlink(path.join(sessionDir, fileName));
    }
    await fs.unlink(getSessionMetaPath(sessionId));
    await removeDir(sessionDir);

    res.json({
      ok: true,
      count: chats.length,
      outputPath,
    });
  } catch (error) {
    console.error("Failed to finalize conversation", error);
    await removeDir(sessionDir);
    res.status(500).json({ error: "Failed to finalize conversation" });
  }
});

app.listen(PORT, HOST, async () => {
  await ensureDir(TMP_ROOT);
  console.log(`Chat history server listening on http://${HOST}:${PORT}`);
});
