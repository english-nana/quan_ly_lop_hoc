#!/usr/bin/env node
// Cầu nối nội bộ macOS: vừa chạy web Quản lý lớp tại http://localhost:4891 vừa tự động gửi thông báo vào Zalo Desktop
const http = require("http");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const PORT = Number(process.env.ZALO_BRIDGE_PORT || 4891);
const BASE_DIR = __dirname;
const ALLOWED_ORIGIN_RE = /^(https:\/\/english-nana\.github\.io|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".sql": "text/plain; charset=utf-8"
};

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

  // Bước 1: Mở Zalo, nhấn Cmd+F, dán tên nhóm và nhấn Enter mở nhóm khớp đầu tiên
  copyUtf8ToClipboard(cleanGroup);
  runAppleScript([
    'tell application "Zalo" to activate',
    'delay 0.5',
    'tell application "System Events"',
    '  key code 53',
    '  delay 0.15',
    '  keystroke "f" using command down',
    '  delay 0.3',
    '  keystroke "a" using command down',
    '  delay 0.1',
    '  keystroke "v" using command down',
    '  delay 0.9',
    '  key code 36',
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

function handleRequest(req, res) {
  setCorsHeaders(req, res);
  const urlPath = (req.url || "/").split("?")[0];

  if (req.method === "OPTIONS") {
    console.log(`[Zalo Bridge] OPTIONS ${urlPath} origin="${req.headers.origin || ""}" pna="${req.headers["access-control-request-private-network"] || ""}"`);
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === "GET" && urlPath === "/health") {
    console.log(`[Zalo Bridge] GET /health origin="${req.headers.origin || "same-origin"}"`);
    sendJson(res, 200, { ok: true, app: "vstep-zalo-bridge", port: PORT });
    return;
  }

  if (req.method === "POST" && urlPath === "/send") {
    console.log(`[Zalo Bridge] POST /send from origin="${req.headers.origin || "same-origin"}"`);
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
        console.log(`[Zalo Bridge] Đã gửi thành công tới nhóm "${payload.groupName}"`);
        sendJson(res, 200, { ok: true, groupName: payload.groupName });
      } catch (err) {
        const msg = String((err && (err.stderr || err.message)) || err || "Lỗi không xác định");
        console.error("[Zalo Bridge] Lỗi:", msg);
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

  // Phục vụ trực tiếp web app tại http://localhost:4891 để tránh lỗi chặn Mixed Content trên Safari/HTTPS
  if (req.method === "GET") {
    const rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
    const safePath = path.resolve(BASE_DIR, rel);
    if (!safePath.startsWith(BASE_DIR + path.sep) && safePath !== BASE_DIR) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }
    if (fs.existsSync(safePath) && fs.statSync(safePath).isFile()) {
      const ext = path.extname(safePath).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME[ext] || "application/octet-stream",
        "Cache-Control": "no-cache"
      });
      fs.createReadStream(safePath).pipe(res);
      return;
    }
  }

  sendJson(res, 404, { ok: false, error: "Not found" });
}

const serverV4 = http.createServer(handleRequest);
serverV4.listen(PORT, "127.0.0.1", () => {
  console.log(`[Zalo Bridge] Đang chạy tại http://localhost:${PORT} (và http://127.0.0.1:${PORT})`);
});

// Lắng nghe thêm IPv6 ::1 vì macOS thường phân giải "localhost" sang ::1 trước
const serverV6 = http.createServer(handleRequest);
serverV6.on("error", () => {});
serverV6.listen({ port: PORT, host: "::1", ipv6Only: true });
