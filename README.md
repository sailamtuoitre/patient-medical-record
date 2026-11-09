# Patient Medical Record — môi trường Hardhat

Môi trường phát triển dùng Hardhat 2, JavaScript CommonJS và ethers 6.
Solidity được cấu hình ở phiên bản 0.8.28 trong `hardhat.config.js`.
Hợp đồng `Counter` là ví dụ kiểm tra môi trường, chưa triển khai nghiệp vụ hồ sơ bệnh án.

## Chạy nhanh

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

RPC server Ganache hiện tại là `http://172.22.173.141:28282`, chain ID `1337`.
Giữ Ganache chạy và đảm bảo URL trong `hardhat.config.js` khớp với RPC server hiển thị trong Ganache.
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
