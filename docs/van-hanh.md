# Vận hành Keyring

Dành cho người giữ app: đưa bản mới lên mạng, cài cho chủ trọ, giúp khi có trục trặc. Cách dùng app nằm ở [hướng dẫn sử dụng](huong-dan.md), cách sửa code nằm ở [kỹ thuật](ky-thuat.md).

## App chạy ở đâu

- Địa chỉ: https://giabao2610.github.io/keyring/
- GitHub Pages lấy thẳng nhánh `main`, thư mục gốc của repo `giabao2610/keyring`. Không có bước build, không có server.
- Repo công khai, ai cũng đọc được mã. Sổ của chủ trọ không nằm ở đây mà nằm trong trình duyệt trên máy của chủ trọ. Không ai xem hộ hay lấy lại hộ được, kể cả người giữ app.

## Đưa bản mới lên

```bash
npm test                      # phải đạt hết
python3 -m http.server 8000   # mở http://localhost:8000, xem lại chỗ vừa sửa
git add -A
git commit -m "Nói ngắn gọn đã đổi gì"
git push
```

- **Push lên `main` là chủ trọ nhận ngay.** Việc đang làm dở thì để ở nhánh khác.
- Sau khi push khoảng một phút, trang có bản mới. Theo dõi ở tab Actions của repo, mục “pages build and deployment”.
- Không phải đổi số phiên bản. App trên máy chủ trọ tự tải bản mới ở nền khi mở lên, rồi báo “Đã có bản mới của app” kèm nút **Tải lại**. Không bấm thì lần mở sau dùng bản mới. Chỉ sửa tài liệu thì app không báo gì.
- Thêm tệp mà trang cần (JS, CSS, font) thì phải ghi vào `FILES` trong `sw.js`. Quên thì `npm test` báo.

## Lùi lại bản trước

```bash
git log --oneline             # tìm bản gây lỗi
git revert <mã commit>        # tạo một commit đảo lại, không xóa lịch sử
git push
```

Sổ của chủ trọ không mất, vì sổ không nằm trong mã.

Có một ngoại lệ: bản vừa đưa lên đã tăng `DATA_VERSION`. Sổ trên máy chủ trọ khi đó đã sang cấu trúc mới, bản cũ sẽ không chịu mở và báo “Dữ liệu này do bản mới hơn của app tạo”. Lúc đó đừng lùi, hãy sửa tiếp rồi đưa bản mới hơn lên.

## Cài cho chủ trọ

Làm cùng chủ trọ, trên đúng cái máy sẽ giữ sổ:

- [ ] Mở link bằng Safari hoặc Chrome, không mở trong Zalo.
- [ ] iPhone, iPad, hoặc Safari trên máy Mac: thêm app vào máy **trước khi** nhập sổ.
- [ ] Nhập bảng của tháng mới nhất. So tổng còn phải thu và vài phòng với bảng cũ. Đọc kỹ các dòng nhắc ở bảng xem trước.
- [ ] Hỏi lại chủ trọ những phòng app nêu tên: nợ cũ, số cũ, tiền phòng, phòng trống.
- [ ] Điền tài khoản nhận tiền, quét thử mã QR bằng app ngân hàng.
- [ ] Gửi thử một phiếu cho chính mình qua Zalo.
- [ ] Tải bản sao lưu đầu tiên và cất ở nơi khác máy đó.
- [ ] Nối Google Trang tính, nếu chủ trọ muốn xem số trên đó.

## Nối Google Trang tính giúp chủ trọ

App hướng dẫn từng bước: Cài đặt → **Nối với Google Trang tính** → **Chưa có link? Bốn bước để lấy**. Làm trên máy tính, bằng tài khoản Google đang giữ bảng tính. Hai mục hay chọn sai:

- Thực thi bằng tên: **Tôi**.
- Người có quyền truy cập: **Bất kỳ ai**, không phải “Bất cứ ai có Tài khoản Google”.

Lấy được link thì gửi riêng cho chủ trọ để dán vào app trên máy của họ. Link này giống một chiếc chìa khóa: ai có cũng ghi đè được các trang có tên kết thúc bằng “(Keyring)”, dù không đọc được bảng tính.

- **Lộ link:** trong Apps Script chọn Triển khai → Quản lý các tùy chọn triển khai, gỡ bản cũ, triển khai bản mới rồi dán link mới vào app.
- **Đổi mã `SCRIPT` trong `google.js`:** bản đã dán vào bảng tính không tự cập nhật. Phải dán lại mã, rồi vào Quản lý các tùy chọn triển khai, sửa bản đang chạy và chọn phiên bản mới. Làm vậy thì link không đổi.

## Khi có trục trặc

Những lỗi chủ trọ tự xử lý được nằm ở [cuối hướng dẫn sử dụng](huong-dan.md#8-gặp-trục-trặc). Còn lại:

| Thấy gì | Vì sao | Làm gì |
|---|---|---|
| Push rồi mà vẫn là bản cũ | Trang chưa dựng xong, hoặc app đang chạy bản đã lưu sẵn | Xem tab Actions. Dựng xong thì đóng mở lại app, chờ thông báo rồi bấm **Tải lại** |
| “Dữ liệu trên máy bị hỏng, app đã cất riêng bản hỏng” | Sổ trong trình duyệt không đọc được | Khôi phục từ bản sao lưu. Bản hỏng còn trong `localStorage`, khóa `keyring:v1:hong-…`, mở công cụ nhà phát triển để lấy ra xem |
| “Dữ liệu này do bản mới hơn của app tạo” | App vừa bị lùi bản, hoặc máy đang chạy bản cũ đã lưu | Mở lại app khi có mạng. Nếu do lùi bản thì đưa bản mới hơn lên |
| “Không gửi được” ở mục Google Trang tính | Mất mạng, chưa mở cho “Bất kỳ ai”, hoặc bản triển khai đã bị gỡ | Kiểm hai mục ở trên, triển khai lại rồi dán link mới |
| “Link này không phải của app” | Link trỏ tới đoạn mã khác, hoặc mã dán thiếu | Dán lại toàn bộ mã, triển khai lại |
| Chủ trọ mất sổ, không có bản sao lưu | Mất máy, xóa dữ liệu trình duyệt | Đã nối Google thì tải bảng tính đó về dạng .xlsx rồi nhập lại, mỗi lần một tháng |

## Đổi địa chỉ app

Sổ gắn với địa chỉ `giabao2610.github.io`. Đổi tên repo hay dùng tên miền riêng thì biểu tượng đã thêm vào máy không mở được nữa, và sổ có thể không theo sang địa chỉ mới. Trước khi đổi, chủ trọ phải tải bản sao lưu; đổi xong thì khôi phục ở địa chỉ mới.

## Giữ kín

- Không đưa vào repo: bảng tính thật, bản sao lưu, link ứng dụng web của Google, ảnh chụp có số thật. Viết bài thử từ bảng thật thì thay hết các con số.
- Các trang khác của cùng tài khoản GitHub (`giabao2610.github.io/…`) chung tên miền với Keyring, nên mã chạy ở đó đọc được sổ nếu mở trong cùng trình duyệt. Đừng nhúng mã của bên thứ ba vào những trang ấy.

## Chưa thử trên máy thật

Tính tới ngày 27/12/2026, ba việc sau mới chỉ thử bằng máy tính giả lập. Thử xong thì xóa mục này.

- Dùng trên điện thoại thật, cả iPhone lẫn Android.
- Gửi phiếu qua Zalo thật.
- Quét mã QR bằng app ngân hàng và thấy đúng tên, đúng số tiền.
