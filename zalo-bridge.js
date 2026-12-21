#!/usr/bin/env node
// Cầu nối nội bộ macOS: nhận thông báo từ web Quản lý lớp và tự động gửi vào nhóm trên Zalo Desktop
const http = require("http");
const { execFileSync } = require("child_process");

const HOST = "127.0.0.1";
const PORT = Number(process.env.ZALO_BRIDGE_PORT || 4891);

const ALLOWED_ORIGIN_RE = /^(https:\/\/english-nana\.github\.io|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/;

function setCorsHeaders(req, res) {
  const origin = String(req.headers.origin || "");
  if (ALLOWED_ORIGIN_RE.test(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Allow-Private-Network", "true");
  res.setHeader("Vary", "Origin");
}

function sendJson(res, status, obj) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(obj));
}

function copyUtf8ToClipboard(text) {
  execFileSync("pbcopy", [], {
    input: String(text || ""),
    encoding: "utf8",
    env: { ...process.env, LANG: "en_US.UTF-8", LC_ALL: "en_US.UTF-8" }
  });
}

function runAppleScript(lines) {
  const args = [];
  lines.forEach(line => {
    args.push("-e", line);
  });
  execFileSync("osascript", args, { encoding: "utf8", timeout: 20000 });
}

function sendToZaloDesktop(groupName, message, autoSend) {
  const cleanGroup = String(groupName || "").trim();
  const cleanMsg = String(message || "").trim();
  if (!cleanGroup) throw new Error("Thiếu tên nhóm Zalo.");
  if (!cleanMsg) throw new Error("Thiếu nội dung thông báo.");

  // Bước 1: Mở Zalo, bấm Cmd+F, dán tên nhóm và nhấn Enter mở nhóm đầu tiên khớp tên
  copyUtf8ToClipboard(cleanGroup);
  runAppleScript([
    'tell application "Zalo" to activate',
    'delay 0.5',
    'tell application "System Events"',
    '  key code 53', // Esc để đóng khung tìm kiếm / popup cũ nếu có
    '  delay 0.15',
    '  keystroke "f" using command down',
    '  delay 0.3',
    '  keystroke "a" using command down',
    '  delay 0.1',
    '  keystroke "v" using command down',
    '  delay 0.9',
    '  key code 36', // Enter mở cuộc trò chuyện khớp đầu tiên
    'end tell'
  ]);

  // Bước 2: Copy nội dung thông báo tiếng Việt có dấu, dán vào khung chat và bấm Enter gửi
  copyUtf8ToClipboard(cleanMsg);
  const pasteLines = [
    'delay 0.5',
    'tell application "System Events"',
    '  keystroke "v" using command down',
    '  delay 0.3'
  ];
  if (autoSend !== false) {
    pasteLines.push('  key code 36');
  }
  pasteLines.push('end tell');
  runAppleScript(pasteLines);
}

let busy = false;

const server = http.createServer((req, res) => {
  setCorsHeaders(req, res);

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === "GET" && req.url === "/health") {
    sendJson(res, 200, { ok: true, app: "vstep-zalo-bridge", port: PORT });
    return;
  }

  if (req.method === "POST" && req.url === "/send") {
    if (busy) {
      sendJson(res, 429, { ok: false, error: "Đang gửi tin nhắn trước đó, vui lòng chờ 2 giây." });
      return;
    }

    let body = "";
    req.on("data", chunk => {
      body += chunk;
      if (body.length > 64 * 1024) req.destroy();
    });
    req.on("end", () => {
      busy = true;
      try {
        const payload = JSON.parse(body || "{}");
        sendToZaloDesktop(payload.groupName, payload.message, payload.autoSend !== false);
        sendJson(res, 200, { ok: true, groupName: payload.groupName });
      } catch (err) {
        const msg = String((err && (err.stderr || err.message)) || err || "Lỗi không xác định");
        const hint = /not allowed assistive access|1002|assistive/i.test(msg)
          ? "Chưa cấp quyền Trợ năng (Accessibility): vào System Settings -> Privacy & Security -> Accessibility và bật cho Terminal / ứng dụng đang chạy cầu nối."
          : msg;
        sendJson(res, 500, { ok: false, error: hint });
      } finally {
        busy = false;
      }
    });
    return;
  }

  sendJson(res, 404, { ok: false, error: "Not found" });
});

server.listen(PORT, HOST, () => {
  console.log(`[Zalo Bridge] Đang chạy tại http://${HOST}:${PORT} (dùng cho VSTEP Class Manager)`);
});
