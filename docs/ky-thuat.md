# Kỹ thuật

Dành cho người sửa code: app gồm những gì, sổ lưu ra sao, muốn đổi một thứ thì sửa ở đâu. Trước khi đụng tới cách tính tiền hoặc bảng trượt, đọc thêm mục “Rules that are easy to break” trong [CLAUDE.md](../CLAUDE.md): mỗi dòng ở đó đều kèm lý do.

## Nhìn nhanh

Keyring là trang tĩnh: HTML, CSS và JS (ES module), không build, không thư viện, không server. Mọi thứ chạy trong trình duyệt của chủ trọ.

```
              thao tác của chủ trọ
                       |
                    app.js  ........ trạng thái, vẽ màn hình, sự kiện
                       |
     +-----------------+------------------+------------------+
     |                 |                  |                  |
  ledger.js         sheet.js           slip.js           google.js
  tính tiền,        bảng tính          nội dung          chép sổ lên
  mở tháng,         <-> sổ             phiếu             Google (một chiều)
  khách ra vào         |                  |
     |              xlsx.js       slip-image.js, vietqr.js, qr.js
  data.js           đọc, ghi .xlsx     ảnh phiếu, mã QR
  kiểm và chuyển
  dữ liệu
     |
  localStorage
```

`app.js`, `ui.js` và `slip-image.js` đụng tới màn hình. Các tệp còn lại là hàm thuần, nên thử được bằng Node.

| Tệp | Việc |
|---|---|
| `index.html`, `style.css` | Toàn bộ khung trang và giao diện, kể cả màn hình rộng và nền tối |
| `app.js` | Trạng thái, vẽ, sự kiện, lưu, hoàn tác, sao lưu |
| `ui.js` | Tạo phần tử, thông báo, bảng trượt, chặn bấm đúp, chia sẻ và tải tệp |
| `data.js` | Cấu trúc sổ (ghi ở đầu tệp), `parseData()` kiểm mọi dữ liệu đi vào, nhắc sao lưu |
| `ledger.js` | Mọi quy tắc tính tiền, mở tháng, khách trả phòng và vào ở |
| `format.js` | Đọc và hiện số tiền, đơn giá, chỉ số, tháng |
| `sheet.js`, `xlsx.js` | Đổi giữa bảng tính và sổ; đọc, ghi tệp .xlsx |
| `slip.js`, `slip-image.js` | Nội dung phiếu; vẽ phiếu thành ảnh PNG |
| `vietqr.js`, `qr.js` | Chuỗi VietQR theo chuẩn NAPAS và danh sách ngân hàng; vẽ mã QR |
| `google.js` | Đoạn Apps Script để dán vào bảng tính, và phần gửi sổ lên |
| `sw.js` | Chạy khi không có mạng, tự cập nhật |
| `sample.js` | Dữ liệu mẫu, số bịa |

## Sổ lưu thế nào

Trong `localStorage` của trình duyệt có ba khóa:

| Khóa | Giữ gì | Có trong bản sao lưu |
|---|---|---|
| `keyring:v1` | Cả quyển sổ. Bản sao lưu `.json` chính là nội dung khóa này | Có |
| `keyring:sao-luu` | Lần sửa, lần sao lưu và lần nhắc gần nhất | Không |
| `keyring:google` | Link ứng dụng web, lần chép gần nhất, dấu của từng tháng đã chép | Không, vì ai có link cũng ghi đè được |

Sổ không đọc được thì app cất nguyên bản hỏng vào khóa `keyring:v1:hong-<thời điểm>` rồi mới bắt đầu sổ trống.

Một sổ nhỏ trông như sau. Mọi trường và ý nghĩa nằm ở đầu [data.js](../data.js).

```json
{
  "version": 1,
  "name": "Trọ Hoa Mai",
  "bank": { "bin": "970436", "account": "0123456789", "holder": "NGUYEN VAN A" },
  "rooms": [{ "id": "p1", "name": "5", "note": "" }],
  "months": {
    "2026-11": {
      "electric": 3000, "water": 15000,
      "bills": {
        "p1": {
          "rent": 900000, "vacant": false, "eOn": true, "wOn": true,
          "eOld": 100, "eNew": 130, "wOld": 10, "wNew": 12, "extras": [],
          "payments": [{ "amount": 1000000, "method": "ck", "date": "2026-11-05" }]
        }
      }
    },
    "2026-12": {
      "electric": 3000, "water": 15000,
      "bills": {
        "p1": {
          "rent": 900000, "vacant": false, "eOn": true, "wOn": true,
          "eNew": 165, "wNew": 15, "extras": [], "payments": []
        }
      }
    }
  }
}
```

### Số cũ và nợ cũ được tính ra, không lưu

Tháng 12 ở trên không có số cũ hay nợ cũ. `history()` trong `ledger.js` đi từ tháng đầu tới tháng cuối, mang theo số đồng hồ và số tiền còn thiếu. Nhờ vậy sửa số của tháng cũ hoặc ghi thu muộn thì các tháng sau tự đúng theo.

`eOld`, `wOld`, `debt` chỉ có trong sổ khi chủ trọ sửa tay, như tháng 11 là tháng đầu dùng app. Xóa trường đó là quay về số tự lấy.

`billOf(sổ, tháng, phòng)` trả về mọi con số của một phòng. Với sổ ở trên, sau khi khách trả đủ 1.070.000đ vào tháng 12:

| Trường | Nghĩa | Tháng 11 | Tháng 12 |
|---|---|---|---|
| `charges` | tiền phát sinh trong tháng | 1.020.000 | 1.050.000 |
| `debt` | nợ cũ mang sang | 0 | 20.000 |
| `total` | `charges` + `debt` | 1.020.000 | 1.070.000 |
| `paid` | đã trả trong tháng đó | 1.000.000 | 1.070.000 |
| `later` | phần thiếu đã trả ở tháng sau | 20.000 | 0 |
| `left` | bây giờ còn phải thu ở tháng đó | 0 | 0 |

Số chuyển sang tháng sau luôn là `total - paid`, không phải `left`. Cột “Còn thiếu” trong Excel và trên Google dùng số này.

### Đổi cấu trúc sổ

Tăng `DATA_VERSION` trong `data.js`, thêm bước chuyển vào `MIGRATIONS`, và viết bài thử với một sổ kiểu cũ. Tệp sao lưu cũ cũng đi qua bước chuyển nên vẫn khôi phục được. Sau khi đưa lên thì không lùi về bản cũ được nữa (xem [vận hành](van-hanh.md#lùi-lại-bản-trước)). Thêm một trường không bắt buộc thì chỉ cần sửa phần kiểm trong `parseData()`, không phải tăng phiên bản.

## Một thao tác đi qua đâu

Ví dụ chủ trọ bấm **Tiền mặt**:

1. `app.js` gọi `act(câu thông báo, việc cần đổi)`.
2. `act()` chụp lại cả sổ, chạy việc cần đổi, rồi gọi `save()`.
3. `save()` lần lượt:
   - không lưu nếu cửa sổ khác vừa ghi sổ, mà lấy số mới nhất và báo làm lại;
   - bỏ nút Hoàn tác của việc trước, vì nút đó trả cả sổ về lúc cũ;
   - không lưu nếu `parseData()` không nhận, kẻo lần sau mở lên không đọc được;
   - ghi xuống `localStorage`, rồi hẹn chép lên Google sau 4 giây.
4. `render()` vẽ lại trang đang xem, và thông báo hiện ra kèm nút Hoàn tác.

Việc xóa nhiều hoặc phải chọn thì gọi `ask()` để hỏi trước.

## Bảng tính Excel

- **Nhập:** `readXlsx()` đọc tệp, `readTable()` nhận ra cột và suy ra giá, `mergeTable()` thêm hoặc thay đúng một tháng, `mismatches()` nêu những phòng lệch với tháng trước.
- **Xuất:** `monthTable()` tạo bảng của một tháng, cùng thứ tự cột với bảng cũ của chủ trọ. Bản chép lên Google cũng dùng hàm này.
- Bảng ngoài đời rất lộn xộn: cột không tên, chữ “trống” nằm trong ô chỉ số, chỉ số bị xóa cho khỏi ra số âm. Mỗi kiểu có một bài thử trong `test/sheet.test.js`. Gặp kiểu mới thì viết bài thử trước, thay hết số thật bằng số bịa.

## Chép lên Google

Chủ trọ dán đoạn `SCRIPT` trong `google.js` vào Apps Script của bảng tính và triển khai thành ứng dụng web. App gửi các tháng có thay đổi tới link đó.

- Một chiều: `SCRIPT` không có `doGet`, và ghi mọi ô chữ thành chữ, không thành công thức. Vì vậy ai có link cũng không đọc được gì trong bảng tính.
- `SCRIPT` chỉ ghi vào trang có tên kết thúc bằng “ (Keyring)” và không xóa trang nào.
- Bản đã dán không tự cập nhật, nên mọi việc trình bày để ở phía app. Đổi `SCRIPT` là chủ trọ phải dán lại.
- Gửi hỏng thì app thử lại sau 5 giây, 10 giây… tới 10 phút một lần, và gửi ngay khi có mạng lại.

## Chạy khi không có mạng và cập nhật

`sw.js` lưu sẵn mọi tệp trong `FILES`. Mở app là hiện ngay bản đã lưu, còn bản mới tải ở nền. Tải đủ cả bộ rồi mới chuyển sang dùng, nên không bao giờ trộn tệp cũ với tệp mới. Vì vậy sau khi sửa code, tải lại trang lần đầu vẫn thấy bản cũ.

## Bảo mật và riêng tư

- Trang chỉ chạy mã của chính nó: CSP trong `index.html` chặn mã và kiểu viết thẳng trong HTML, và chỉ cho gọi mạng tới hai địa chỉ của Apps Script. Thêm tính năng cần gọi nơi khác thì phải mở thêm ở đó.
- Tên phòng, ghi chú có thể tới từ tệp lạ, nên luôn hiện bằng `el()` hoặc `textContent`, không dùng `innerHTML`.
- Repo công khai. Những thứ không được đưa vào nằm ở [vận hành](van-hanh.md#giữ-kín).

## Kiểm thử

```bash
npm test                                                  # tất cả, Node 20.12 trở lên
node --test --test-name-pattern="nợ mấy tháng" test/      # chỉ những bài có tên khớp
```

`test/google-gia.js` là một Google Trang tính giả, chạy đúng đoạn `SCRIPT` thật. `test/pwa.test.js` báo khi quên ghi tệp mới vào `FILES`, và chạy `sw.js` với mạng giả để thử việc cập nhật.

Phần giao diện chưa có bài thử tự động trong repo, nên sửa xong phải xem bằng mắt: khổ 375px và từ 1000px trở lên, nền sáng và nền tối, và khổ 320px với cỡ chữ 160%. Không con số nào được bị cắt, trang không được cuộn ngang.

## Muốn đổi gì thì sửa ở đâu

| Muốn đổi | Sửa |
|---|---|
| Câu chữ và các dòng trên phiếu | `slip.js` |
| Màu và kiểu chữ của app | Các biến ở đầu `style.css`; màu thanh trạng thái ở `index.html` và `manifest.webmanifest` |
| Màu và bố cục của ảnh phiếu | `PAPER` và `layout()` trong `slip-image.js` |
| Danh sách ngân hàng | `BANKS` trong `vietqr.js` |
| Tên cột nhận ra khi nhập Excel | `HEADERS` trong `sheet.js` |
| Cột trong tệp xuất ra và trên Google | `HEAD`, `MONEY_COLUMNS` và `monthTable()` trong `sheet.js` |
| Mức báo dùng điện nước bất thường | `SPIKE` trong `ledger.js` |
| Bao lâu thì nhắc sao lưu | `backupReminder()` trong `data.js` |
| Giá điện nước ban đầu | `DEFAULT_PRICES` trong `data.js` |

Đổi chữ trên nút hay một mức nào đó thì xem lại [hướng dẫn sử dụng](huong-dan.md) cho khớp.

## Vì sao làm như vậy

| Quyết định | Vì sao | Đổi lại |
|---|---|---|
| Sổ nằm trong trình duyệt, không có server | Một người dùng trên một máy. Không tốn phí, không giữ hộ dữ liệu của ai | Mất máy là mất sổ, nên app phải nhắc sao lưu. Hai máy không tự khớp |
| Tính lại từ tháng đầu mỗi lần hiện | Sửa tháng cũ thì tháng sau tự đúng | Phải đi qua mọi tháng, nhưng 30 phòng trong 5 năm vẫn chỉ mất vài phần nghìn giây |
| Chép lên Google một chiều, bằng Apps Script | Không cần đăng nhập trong app, không cần dự án Google Cloud | Phải dán mã một lần. Sửa trên Google không về app |
| PWA thay vì app trên kho | Không cần tài khoản nhà phát triển, muốn cập nhật chỉ cần push | iPhone phải tự thêm vào màn hình chính |
| Tự đọc .xlsx và tự tạo mã QR | Không nạp mã của người khác vào trang có sổ, không có gì phải cập nhật | Chỉ hỗ trợ phần Excel cần dùng |

## Giới hạn đã biết

- Bàn phím số của iPhone không có dấu trừ, nên không gõ được số cũ âm hay nợ âm trên máy đó. Sổ thì vẫn cho phép: số cũ âm là cộng thêm phần đã dùng ở đồng hồ vừa thay.
- Mỗi lần chỉ nhập được một trang Excel, vào một tháng.
- Trình duyệt phải từ Safari 16.4 hoặc Chrome 103 mới nhập được Excel.
