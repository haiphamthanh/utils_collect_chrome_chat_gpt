const fs = require("fs/promises");
const path = require("path");

const PID_PATH = path.join(__dirname, "..", ".runtime", "server.pid");

function isProcessAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (_error) {
    return false;
  }
}

async function removePidFile() {
  await fs.rm(PID_PATH, { force: true });
}

async function main() {
  let raw;

  try {
    raw = await fs.readFile(PID_PATH, "utf8");
  } catch (_error) {
    console.log("Server is not running");
    return;
  }

  const pid = Number(raw.trim());
  if (!Number.isInteger(pid)) {
    await removePidFile();
    console.log("Removed invalid PID file");
    return;
  }

  if (!isProcessAlive(pid)) {
    await removePidFile();
    console.log(`Removed stale PID file for ${pid}`);
    return;
  }

  process.kill(pid, "SIGTERM");
  console.log(`Sent SIGTERM to server PID ${pid}`);
}

void main().catch(async (error) => {
  console.error("Failed to stop server", error);
  process.exitCode = 1;
});
