# Keyring

Sổ tiền trọ cho chủ một dãy trọ nhỏ, thay cho bảng tính Excel hay Google Trang tính. Sang tháng mới không phải chép lại số cũ và nợ cũ, ghi số xong là có phiếu kèm mã QR để gửi khách.

**Mở app: https://giabao2610.github.io/keyring/**

![Trang Thu tiền trên máy tính: còn phải thu, dãy cửa phòng và bảng từng phòng](docs/anh/may-tinh.jpg)

- **Mở tháng mới không phải chép gì:** số cũ, nợ cũ, tiền phòng tự lấy từ tháng trước.
- **Ghi số điện nước cả dãy trên một trang:** báo khi số mới nhỏ hơn số cũ hoặc dùng nhiều bất thường.
- **Phiếu từng phòng dạng ảnh hoặc chữ,** kèm mã VietQR điền sẵn số tiền.
- **Biết ngay ai còn thiếu,** nợ mấy tháng, trả chuyển khoản hay tiền mặt.
- **Nhập bảng Excel đang dùng,** xuất lại ra Excel, tự chép số mới nhất lên Google Trang tính.
- **Mở được khi không có mạng.** Sổ nằm trên máy của chủ trọ, không có server.

Số trong ảnh là số bịa.

## Tài liệu

| Tài liệu | Dành cho | Có gì |
|---|---|---|
| [Hướng dẫn sử dụng](docs/huong-dan.md) | Chủ trọ | Lần đầu, việc mỗi tháng, khách ra vào, đổi giá, sao lưu, gặp trục trặc |
| [Vận hành](docs/van-hanh.md) | Người giữ app | Đưa bản mới lên, lùi bản, cài cho chủ trọ, nối Google, xử lý sự cố |
| [Kỹ thuật](docs/ky-thuat.md) | Người sửa code | App gồm những gì, sổ lưu ra sao, muốn đổi gì thì sửa ở đâu, vì sao làm như vậy |
| [CLAUDE.md](CLAUDE.md) | Claude Code | Các quy tắc dễ làm hỏng, bằng tiếng Anh |

## Chạy trên máy

```bash
python3 -m http.server 8000   # mở http://localhost:8000
npm test                      # Node 20.12 trở lên, không phải cài gì thêm
```

HTML, CSS, JS thuần, không cần build. Mở thẳng `index.html` sẽ không chạy vì app dùng ES module.

Push lên nhánh `main` là app trên mạng đổi theo, xem [cách đưa bản mới lên](docs/van-hanh.md#đưa-bản-mới-lên).

## Phông chữ

Cormorant Garamond và Be Vietnam Pro, chứa sẵn trong `fonts/`, theo giấy phép SIL Open Font License (`fonts/OFL-*.txt`).
