#!/bin/bash
cd "$(dirname "$0")"
echo "Đang khởi động web Quản lý lớp + cầu nối tự động gửi Zalo..."
echo "Mở tại: http://localhost:4891"
(sleep 1 && open "http://localhost:4891") &
node zalo-bridge.js
