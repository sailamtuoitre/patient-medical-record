# Care Ledger

## MVP quản lý quyền tải hồ sơ

**Phạm vi** · Môi trường học tập với dữ liệu giả lập. Ganache cung cấp blockchain cục bộ, Kubo lưu bản mã và MetaMask xác nhận chữ ký cùng giao dịch.

### Ai thực hiện được gì

| Vai trò | Thao tác |
| --- | --- |
| Bệnh nhân | Tải file mẫu lên, đứng tên hồ sơ trên blockchain, cấp và thu hồi quyền theo từng hồ sơ. |
| Bác sĩ và bệnh viện | Dùng ID hồ sơ do bệnh nhân chia sẻ, gửi yêu cầu được ghi nhận và tải file khi còn quyền. |
| Quản trị viên | Đăng ký, bật hoặc tắt ví của nhà cung cấp. Quyền tải tuân theo cùng quy tắc chủ sở hữu hoặc cấp quyền theo hồ sơ. |

### Dữ liệu đi đâu

1. Trình duyệt gửi file mẫu tới dịch vụ trên loopback sau khi người dùng ký thông điệp đăng nhập.
2. Dịch vụ dùng khóa riêng cho mỗi file và AES-256-GCM. Kubo lưu gói bản mã gồm phiên bản, IV, tag và ciphertext. SQLite lưu khóa đã bọc cùng hash và CID.
3. Ví bệnh nhân đăng ký hash và CID trong `MedicalRecordRegistry`. Dịch vụ đối chiếu người gửi, sự kiện và biên nhận trên chuỗi chính trước khi liên kết khóa với ID hồ sơ.
4. Người yêu cầu gửi giao dịch riêng. Khi dịch vụ nhận biên nhận hợp lệ, dịch vụ kiểm tra lại quyền và gửi file dưới dạng attachment.

Địa chỉ ví, hash, CID và sự kiện truy cập có thể đọc từ blockchain. Khóa bọc và cơ sở dữ liệu do người vận hành giữ trên máy cục bộ.

<!-- pagebreak -->

## Trình tự xác thực và cấp file

### Đăng nhập theo phạm vi triển khai

Thông điệp đăng nhập có domain, URI, địa chỉ ví, chain ID, nonce, hạn và định danh triển khai. Dịch vụ tạo thông điệp theo ERC-4361 và xác minh chữ ký EOA trên đúng thông điệp đã phát. SQLite tiêu thụ thử thách một lần. Token ngẫu nhiên có hiệu lực 15 phút, trình duyệt giữ token trong bộ nhớ và dịch vụ lưu digest.

Khi khởi động và trước các thao tác file, dịch vụ đối chiếu chain ID, biên nhận triển khai, block chính và hash bytecode với manifest. Tạo manifest sau mỗi lần triển khai lại để các phiên cũ, liên kết và ID yêu cầu thuộc đúng phạm vi.

### Liên kết upload và xử lý ngắt quãng

Dịch vụ tính CID trước, ghi trạng thái đang ghim vào SQLite, rồi mới ghi và ghim bản mã trên Kubo. Upload được liên kết khi hash, CID và người đăng ký cùng trùng khớp với biên nhận. Thao tác liên kết giống hệt có thể lặp lại. Sau 24 giờ, việc dọn dẹp nhận quyền xử lý các upload chưa liên kết trước khi bỏ ghim.

### Quyết định và giao file

Biên nhận tải phải đến từ đúng ví và contract, chứa sự kiện cho phép đúng record ID và request ID, và còn hạn 120 giây. SQLite giữ chỗ duy nhất cho request ID theo deployment. Sau khi kiểm tra hash và xác thực AES-GCM, dịch vụ kiểm tra lại biên nhận và đọc `canAccess` từ trạng thái đã đào mới nhất trước khi ghi response.

**Phạm vi của thu hồi và nhật ký.** Lần kiểm tra cuối áp dụng thay đổi đã được đào vào lúc đó. Người đã nhận file vẫn có bản sao. Sự kiện blockchain ghi quyết định của contract, còn trạng thái vận chuyển ghi việc service gửi hoặc ngắt response. Cả hai cho biết các bước hệ thống quan sát được.

<!-- pagebreak -->

## Kiểm thử quy trình

| Kiểm tra | Bằng chứng |
| --- | --- |
| Hardhat và lưu trữ IPFS giả lập | 19 bài test đạt, gồm 2 Counter, 8 registry và 9 ca dịch vụ qua HTTP. |
| Ganache 7.9.2 và Kubo 0.34.1 | 19 bài test đạt trên chain 1337. Ca bác sĩ và bệnh viện so sánh từng byte của file tải xuống với fixture. |
| Biên nhận và quyền | Kiểm tra ví hoặc hồ sơ sai, sự kiện từ chối, hết hạn, hai kết nối SQLite cùng dùng một yêu cầu, và tắt nhà cung cấp trong lúc đọc bản mã. |
| Khởi động lại và dữ liệu | Request đã sử dụng vẫn bị từ chối sau khi mở lại SQLite. Thử manifest sai và phạm vi triển khai mới, thay đổi bản mã, giới hạn file và thu gom upload chưa liên kết. |
| Giao diện | Chromium với ví EIP-1193 nối trực tiếp Ganache kiểm tra từ chối giao dịch, tiếp tục upload sau reload, cấp quyền, tải file, thu hồi và đọc audit trong 26,8 giây. |
| Cài lại từ thư mục mới | Cài hai lockfile từ cache npm, biên dịch ba hợp đồng, build frontend và chạy lại 19 bài test. |

### Kịch bản trình diễn

Bắt đầu với ba tài khoản cục bộ cho quản trị viên, bệnh nhân và bác sĩ. Đăng ký bác sĩ, tải fixture, liên kết file rồi xác nhận ba yêu cầu liên tiếp quanh hai thao tác cấp và thu hồi. Ba kết quả dự kiến là **DENIED**, **ALLOWED**, **DENIED**. Bước giữa phải tải đúng bytes từ fixture.

Bộ kiểm thử trình duyệt tự động dùng tài khoản Ganache qua lớp EIP-1193. Thao tác với cửa sổ xác nhận của tiện ích MetaMask thật và buổi trình diễn có người thao tác còn cần xác nhận.

<!-- pagebreak -->

## Đo gas và giới hạn vận hành

Benchmark triển khai hai biến thể registry trên cùng mạng và chạy cùng chuỗi thao tác, với cùng cấu hình Solidity 0.8.28, optimizer 200 runs và EVM Paris. Biến thể so sánh phát cùng sự kiện và ghi thêm từng quyết định vào mapping trạng thái. Script xác nhận từng sự kiện và giá trị lưu bổ sung trước khi so sánh.

| Giao dịch | Sự kiện + lưu trạng thái | Chỉ sự kiện | Giảm gas |
| --- | ---: | ---: | ---: |
| Triển khai | 1.112.274 | 1.033.098 | 7,12% |
| Yêu cầu được phép | 81.280 | 36.390 | 55,23% |
| Yêu cầu bị từ chối | 81.291 | 36.401 | 55,22% |

Số đo, giá gas hiệu lực, chi phí wei và hash của từng giao dịch nằm trong `results/gas-ganache.json`. Chạy lại với `npm run measure:gas -- ganache results/gas-ganache.json`. Gas dùng để so sánh các cách ghi audit trong bài tập; chi phí wei trong kết quả là của mạng thử nghiệm.

### Khi khởi động lại

- **Dịch vụ:** Giữ cùng manifest, SQLite, khóa bọc và volume Kubo. Các file đã liên kết tiếp tục mở được khi quyền và biên nhận mới hợp lệ.
- **Ganache:** Nếu mất trạng thái, triển khai lại registry và khởi động lại dịch vụ lẫn frontend. Dùng upload mới để tạo hồ sơ trong lần triển khai mới.
- **MetaMask:** Mạng cục bộ dùng RPC `http://127.0.0.1:7545`, chain ID 1337. Chuyển tài khoản hoặc mạng sẽ xóa phiên trình duyệt và hủy kết quả đang chờ.

Ứng dụng dành cho file giả lập. Dịch vụ giữ khóa và xử lý plaintext trước khi gửi. Cất khóa bọc cùng bản sao SQLite ở nơi kiểm soát được quyền đọc, và sử dụng một hồ sơ trình duyệt dành riêng cho các ví Ganache.
