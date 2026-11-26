# Patient Medical Record

Môi trường phát triển dùng Hardhat 2, JavaScript CommonJS và ethers 6.
Solidity được cấu hình ở phiên bản 0.8.28 trong `hardhat.config.js`.
Ứng dụng Care Ledger dùng `MedicalRecordRegistry` để quản lý quyền theo từng hồ sơ. Dịch vụ cục bộ xác thực chữ ký ví, mã hoá file, ghim bản mã vào IPFS và kiểm tra lại quyền trước khi gửi file. Dùng dữ liệu giả lập trong `fixtures/synthetic/`.

## Chạy MVP

Cần Node.js 24, Docker Compose và MetaMask. Chạy các lệnh PowerShell từ thư mục dự án.

**Terminal 1** · Cài đặt, khởi động Ganache và Kubo, triển khai contract, chạy dịch vụ

```powershell
npm ci
npm --prefix frontend ci
docker compose up -d
$env:MEDICAL_GANACHE_URL = 'http://127.0.0.1:7545'
npm run deploy:medical:ganache
$env:MEDICAL_RPC_URL = $env:MEDICAL_GANACHE_URL
npm run service
```

**Terminal 2** · Chạy giao diện

```powershell
npm run frontend
```

Mở [Care Ledger](http://127.0.0.1:5173/) và thêm mạng MetaMask với RPC `http://127.0.0.1:7545`, chain ID `1337`, ký hiệu `ETH`. Xem các tài khoản ví demo bằng `docker compose logs ganache` và dùng chúng trong một hồ sơ trình duyệt dành riêng cho demo. Theo `fixtures/synthetic/roles.json`, tài khoản #0 là quản trị viên, #1 là bệnh nhân, #3 là bác sĩ và #4 là bệnh viện.

1. Kết nối ví quản trị viên và đăng ký ví bác sĩ hoặc bệnh viện ở **Providers**.
2. Kết nối ví bệnh nhân. Tại **My records**, tải `fixtures/synthetic/record.txt` lên, ký đăng nhập và xác nhận giao dịch. Ghi lại ID ở dòng **File ready**.
3. Kết nối ví bác sĩ, nhập ID ở **Request access** và gửi yêu cầu trước khi được cấp quyền. Kết quả là **DENIED**.
4. Chuyển lại ví bệnh nhân và cấp quyền theo ID hồ sơ và địa chỉ ví bác sĩ. Với ví bác sĩ, yêu cầu lại, ký đăng nhập dịch vụ và kiểm tra file `record-<ID>.bin` tải xuống.
5. Thu hồi quyền bằng ví bệnh nhân và yêu cầu lại bằng ví bác sĩ. Xem ba quyết định trong **Audit trail**. Có thể lặp lại với ví bệnh viện.

Nếu đã tải file lên nhưng chưa liên kết được giao dịch, dùng **Refresh file status** rồi **Resume registration**. Giao diện tìm giao dịch đăng ký của ví trước khi đề nghị gửi giao dịch mới. Upload chưa liên kết hết hạn sau 24 giờ. Biên nhận tải dùng một lần và có hiệu lực trong 120 giây.

### Dữ liệu cục bộ và khởi động lại

- Ganache dùng cổng `7545`. Kubo chạy ngoại tuyến và mở API ở `5001` trên loopback. Frontend và dịch vụ dùng `5173` và `3001`.
- Dịch vụ lưu SQLite và khóa bọc file ở `%LOCALAPPDATA%\CareLedger\service`. Có thể đổi bằng `MEDICAL_SERVICE_DATA`. Giữ cả hai file cùng nhau để khôi phục. Các biến khác gồm `MEDICAL_IPFS_URL`, `MEDICAL_MANIFEST`, `MEDICAL_SERVICE_PORT` và `MEDICAL_FRONTEND_ORIGIN`. Nếu đổi cổng hoặc origin, đặt `VITE_MEDICAL_SERVICE_URL` trước khi chạy frontend và cập nhật origin cho phù hợp.
- Khởi động lại riêng dịch vụ giữ phiên, liên kết file và trạng thái đã dùng của yêu cầu. Nếu Ganache mất trạng thái, triển khai lại để tạo manifest mới rồi chạy lại dịch vụ và frontend. Hồ sơ cũ thuộc lần triển khai cũ nên phải đăng ký lại. Có thể dùng Hardhat node qua `node scripts/run-deploy-medical-record.js localhost`, đặt `MEDICAL_RPC_URL` thành `http://127.0.0.1:8545` và dùng MetaMask chain ID `31337`.
- Hash, CID, địa chỉ ví và sự kiện quyền nằm trên blockchain công khai. Dịch vụ giữ khóa và giải mã file trong bộ nhớ. Thu hồi quyền có hiệu lực tại lần kiểm tra cuối trước khi gửi, và bản sao đã tải vẫn tồn tại.

### Kiểm thử và đo gas

```powershell
npm test
npm run build:frontend
$env:MEDICAL_GANACHE_URL = 'http://127.0.0.1:7545'
$env:MEDICAL_TEST_IPFS_URL = 'http://127.0.0.1:5001'
npx --no-install hardhat test --network ganache
npm run measure:gas -- ganache results/gas-ganache.json
```

`npm test` dùng Hardhat và bộ lưu trữ IPFS giả lập. Lệnh Ganache ở trên dùng Kubo thật khi đặt `MEDICAL_TEST_IPFS_URL`. Để kiểm tra giao diện với ví EIP-1193 thử nghiệm, cài Python Playwright và Chromium rồi chạy `python scripts/integration/browser-smoke.py` khi ứng dụng đang chạy.

Xem [kịch bản demo](docs/demo-script.md), [báo cáo triển khai](docs/report.pdf) và [bằng chứng kiểm thử](results/mvp-verification.txt). Có thể dựng lại PDF từ `docs/report.md` bằng `python scripts/render-report.py` với Playwright, Chromium và `markdown-it-py`.

## Lệnh cho các hợp đồng học tập

```powershell
npm ci
npm run compile
npm test
npm run deploy
```

Lần biên dịch đầu cần kết nối Internet để tải trình biên dịch Solidity.
`npm run deploy` sử dụng mạng Hardhat tạm thời; trạng thái mất khi lệnh kết thúc.

## Mạng cục bộ

Mở terminal thứ nhất:

```powershell
npm run node
```

Giữ terminal đó chạy và mở terminal thứ hai trong thư mục dự án:

```powershell
npm run deploy:local
```

RPC: `http://127.0.0.1:8545`, chain ID: `31337`.
Trạng thái được giữ trong phiên node đang chạy và mất khi khởi động lại node.
Tài khoản do Hardhat in ra chỉ dùng cho phát triển cục bộ.

## Ganache

Nếu dùng Ganache riêng, đặt `MEDICAL_GANACHE_URL` theo địa chỉ RPC của node. Giá trị mặc định trong `hardhat.config.js` cho môi trường lớp học là `http://172.22.173.141:28282` với chain ID `1337`.
Chain ID phải khớp với `eth_chainId` của Ganache; network ID có thể là giá trị khác.
Sau đó triển khai hợp đồng bằng:

```powershell
npm run deploy:ganache
```

Hardhat dùng các tài khoản được Ganache mở khóa sẵn qua RPC, không cần chép private key vào cấu hình.
Các lệnh `deploy`, `deploy:local`, `deploy:ganache` dùng `scripts/run-deploy.js` để biên dịch và triển khai qua Hardhat API.
Runner để Node kết thúc tự nhiên thay vì gọi `process.exit()` qua Hardhat CLI, nhằm tránh lỗi `UV_HANDLE_CLOSING` khi thoát trên Windows. Lỗi biên dịch hoặc triển khai vẫn trả exit code khác 0.
Compiler giữ phiên bản `0.8.28` theo hợp đồng hiện tại và dùng EVM target `paris` để tương thích với Ganache.
Dự án nạp `@nomicfoundation/hardhat-ethers`; bản `@nomicfoundation/hardhat-toolbox@7.0.0` đang cài chỉ in cảnh báo rồi thoát khi được nạp, nên không thêm `require` cho bản này.

## Phụ thuộc

Đã chạy `npm audit fix` nhưng npm chưa tự sửa được các cảnh báo với cấu hình Hardhat 2 hiện tại.
Sau khi cài plugin ethers, kết quả audit ghi nhận 22 cảnh báo
(11 thấp, 4 trung bình, 7 cao), bao gồm các gói phụ thuộc gián tiếp và gói bị ảnh hưởng theo chuỗi phụ thuộc.
Đây không phải số lượng lỗ hổng độc lập.

Một số đề xuất sửa của npm yêu cầu nâng lên Hardhat 3, thay đổi phiên bản chính.
Không chạy `npm audit fix --force` nếu chưa chuẩn bị chuyển cấu hình và plugin sang Hardhat 3.
Chạy `npm audit` để xem kết quả hiện tại; số lượng có thể thay đổi theo dữ liệu tư vấn bảo mật.

Tài liệu tham khảo: https://v2.hardhat.org/hardhat-runner/docs/config
và https://v2.hardhat.org/hardhat-runner/plugins/nomicfoundation-hardhat-ethers.
