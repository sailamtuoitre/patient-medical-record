# Demo Care Ledger trong 10 phút

Chuẩn bị theo [README](../README.md#chạy-mvp). Giữ Ganache, Kubo, access service và Vite đang chạy. Thêm mạng Ganache chain 1337 vào MetaMask và chuẩn bị ba ví cục bộ với địa chỉ khác nhau.

| Thời gian | Người thao tác | Kết quả cần thấy |
| --- | --- | --- |
| 0–1 phút | Quản trị viên chọn ví #0, kết nối mạng và đăng ký ví bác sĩ #3 tại **Providers**. | Giao dịch xác nhận và tra cứu hiển thị **Doctor · Active**. |
| 1–3 phút | Bệnh nhân chọn ví #1, mở **My records** và tải `fixtures/synthetic/record.txt`. Ký đăng nhập, xác nhận giao dịch và ghi lại ID. | Hồ sơ hiển thị **File ready**, hash bản mã và CID. |
| 3–4 phút | Bác sĩ gửi **Request & download** theo ID hồ sơ trước khi nhận quyền. | Giao dịch ghi **DENIED**, trình duyệt không bắt đầu tải file. |
| 4–6 phút | Bệnh nhân nhập ID và địa chỉ bác sĩ rồi chọn **Grant access**. Bác sĩ gửi yêu cầu mới và ký đăng nhập. | Giao dịch ghi **ALLOWED** và bắt đầu tải file. So sánh nội dung file với fixture. |
| 6–8 phút | Bệnh nhân chọn **Revoke access**. Bác sĩ gửi yêu cầu mới cho cùng ID. | Giao dịch ghi **DENIED**. Bản sao đã tải ở bước trước còn trên máy. |
| 8–10 phút | Lọc theo ID ở **Audit trail** và mở [kết quả đo gas](../results/gas-ganache.json). | Thấy ba quyết định với thứ tự theo block và so sánh chi phí request trên hai biến thể registry. |

Nếu từ chối giao dịch đăng ký hoặc tải lại trang giữa quy trình, ký lại khi cần, chọn **Refresh file status** và **Resume registration**. Nếu hết hạn biên nhận tải, gửi yêu cầu mới.

Phần có người xác nhận bằng tiện ích MetaMask là kịch bản trình diễn thủ công. Có thể chạy phiên bản tự động với `python scripts/integration/browser-smoke.py`. Kiểm tra vai trò bệnh viện nằm trong bộ test Ganache/Kubo.
