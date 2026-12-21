#!/bin/bash
cd "$(dirname "$0")"
echo "Đang khởi động cầu nối tự động gửi Zalo cho VSTEP Class Manager..."
echo "Giữ cửa sổ này mở khi muốn dùng nút Gửi Zalo 1 chạm."
node zalo-bridge.js
