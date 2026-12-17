# Tech2Do

Website là HTML tĩnh; trang quản trị dùng tài khoản riêng, Cloudflare Workers và GitHub. Độc giả không cần đăng nhập. Khi lưu bài, Worker cập nhật dữ liệu trong `index.html` bằng một commit GitHub. Website chỉ đổi sau khi Workers Builds triển khai commit đó.

## Thiết lập

1. Tạo kho GitHub và đưa các tệp của dự án lên một nhánh, ví dụ `main`. Dự án hiện chưa tự tạo kho hay triển khai. Máy phát triển cần Node.js 20.19 trở lên.
2. Chạy `npm install`, sau đó chạy `npm run setup:admin` trong terminal. Nhập hai lần mật khẩu tự chọn tối thiểu 20 ký tự; ký tự không hiện trên màn hình. Tên đăng nhập là `admin`. Nên dùng cụm từ ngẫu nhiên dài, duy nhất và lưu trong trình quản lý mật khẩu. Lệnh tạo `.env` chứa bản băm, không chứa mật khẩu thô; không chia sẻ hoặc commit tệp này. Nếu `.env` đã tồn tại, lệnh không ghi đè.
3. Trong Cloudflare Workers, tạo Worker kết nối với kho GitHub bằng **Workers Builds**. Tên Worker là `phineas-ai` và phải khớp với `name` trong `wrangler.jsonc`. Chọn nhánh cần triển khai; để thư mục gốc là thư mục chứa `wrangler.jsonc`, lệnh triển khai là `npm run deploy`. Wrangler tự chạy bước tạo thư mục `dist` từ các tệp nguồn. Không cần commit `dist`.
4. Địa chỉ `workers.dev` được bật; dùng URL mà Cloudflare hiển thị trong **Settings → Domains & Routes**. Nếu muốn dùng tên miền riêng, gắn tên miền đó cho Worker trong Cloudflare và bảo đảm lưu lượng đi qua Cloudflare.
5. Tạo GitHub fine-grained personal access token chỉ dành cho kho này, với quyền **Contents: read and write** và **Metadata: read**. Tài khoản sở hữu token phải được phép ghi trực tiếp vào nhánh được chọn. Đặt thời hạn phù hợp, không đưa token vào mã nguồn hoặc Git.
6. Trong **Workers → Settings → Variables and Secrets**, thêm các mục sau dưới dạng **Secret** và triển khai lại:

   | Tên | Giá trị |
   | --- | --- |
   | `ADMIN_USERNAME` | `admin` |
   | `ADMIN_PASSWORD_HASH` | Giá trị `ADMIN_PASSWORD_HASH` trong `.env` được tạo ở bước 2 |
   | `GITHUB_REPOSITORY` | Tên kho dạng `chu-so-huu/ten-kho` |
   | `GITHUB_BRANCH` | Nhánh Workers Builds triển khai, ví dụ `main` |
   | `GITHUB_TOKEN` | Token GitHub ở bước 5 |

7. Triển khai `wrangler.jsonc`, gồm binding và migration SQLite cho `DRAFTS` và `AUTH`. Kiểm tra giới hạn và chi phí Durable Objects của gói đang dùng. Mở `https://ten-mien-cua-ban/admin/`, đăng nhập với `admin` và mật khẩu đã đặt, rồi thử tạo hoặc sửa bài. Kiểm tra commit trên GitHub và trạng thái triển khai trước khi xem website.

Không còn yêu cầu Cloudflare Access. Nếu đã cấu hình ứng dụng Access cũ cho `/admin/*`, cần tắt chính sách đó sau khi triển khai và kiểm tra đăng nhập mới; nếu không, Access vẫn chặn từ bên ngoài. Mỗi phiên đăng nhập hết hạn sau 24 giờ; đăng xuất thu hồi phiên. Hệ thống giới hạn tối đa 5 lần thử trong mỗi 15 phút cho toàn bộ tài khoản, kể cả lần thành công; người khác cũng có thể làm tạm khóa đăng nhập bằng cách thử sai. Nên bổ sung quy tắc Cloudflare WAF phù hợp. Mật khẩu dùng PBKDF2-SHA-256 với 100.000 vòng do giới hạn gói Workers miễn phí, thấp hơn mức khuyến nghị OWASP hiện tại: mật khẩu dài, ngẫu nhiên là đặc biệt quan trọng. Kiểm tra đăng nhập thật trên tài khoản Cloudflare trước khi sử dụng; chưa có xác thực hai yếu tố hay chức năng quên mật khẩu.

## Sử dụng

- Menu thu gọn tự ẩn khi cuộn xuống và hiện lại khi cuộn lên hoặc về đầu trang. Nút đổi giao diện sáng/tối xuất hiện trên các trang công khai; lựa chọn được dùng chung.
- Logo trong menu và chân trang dùng `images/tech2do-logo.svg` cho giao diện sáng và `images/tech2do-logo-dark.svg` cho giao diện tối.
- Biểu tượng tab dùng tệp `images/favicon.svg` trên website và trang quản trị.
- Chân trang hiển thị năm bản quyền hiện tại cùng liên kết đến phần giới thiệu và LinkedIn.
- Hình minh họa đầu trang dùng tệp `images/ai_technology_banner.svg` trên màn hình lớn, với nền banner được mở rộng bằng CSS; điện thoại dùng SVG nội tuyến có bố cục riêng. Banner đổi màu theo giao diện; hiệu ứng xuất hiện chạy một lần và được tắt nếu trình duyệt yêu cầu giảm chuyển động.
- Các nút trên banner dẫn tới các chủ đề kiến thức AI căn bản, Dữ liệu, Robot, Tự động hóa và Tác nhân AI.
- Trang chủ hiển thị tối đa 5 bài viết kiến thức: ưu tiên các bài được chọn trong quản trị, sau đó bổ sung theo thời điểm phát hành mới nhất. Bài chưa có thời điểm được chọn ngẫu nhiên sau các bài đã có thời điểm. Bài đang ẩn không xuất hiện. Dùng nút **Kiến thức** hoặc **Bài học** để mở danh sách đầy đủ.
- Trong quản trị, mở **Chọn bài viết cho trang chủ**, chọn tối đa 5 bài kiến thức rồi lưu. Có thể bỏ chọn để tự động bổ sung bài mới nhất. Thời điểm phát hành được ghi khi lưu bài mới và giữ nguyên khi chỉnh sửa; thời điểm của các bài cũ được tạo ngẫu nhiên trong 5 ngày trước lần cập nhật này nên chỉ mang tính ước lệ.
- Menu **Kiến thức** mở danh sách chủ đề; chọn **Tất cả** hoặc một chủ đề để đến trang Kiến thức với bộ lọc tương ứng. Menu **Bài Học** đưa đến danh sách khóa học hoặc mở trực tiếp một khóa học.
- Trang Bài học hiển thị các khóa học; chọn một khóa để xem các bài bên trong. Bộ lọc chọn chủ đề Agentic AI, Claude, Vibe Coding hoặc Xử Lý Dữ Liệu. Mỗi series tương ứng với một khóa học.
- Trong thư viện quản trị, mở **Giới thiệu khóa học**, chọn khóa và lưu phần giới thiệu ngắn (tối đa 250 ký tự) hiển thị trên thẻ. Khóa mới hoặc khóa để trống giới thiệu dùng nội dung mặc định.
- Trong trang Kiến thức và danh sách khóa học, chọn biểu tượng tìm kiếm, nhập từ khóa rồi nhấn Enter hoặc chọn lại biểu tượng tìm kiếm để lọc theo tiêu đề. Khi mở một khóa, tất cả bài học được hiển thị và không có bộ lọc hay tìm kiếm. Chọn biểu tượng × để xóa từ khóa và đóng ô tìm kiếm. Tìm kiếm không phân biệt chữ hoa hay dấu tiếng Việt; đây không phải tìm kiếm ngữ nghĩa.
- Có bốn khóa học khởi đầu: Claude Căn Bản, Agentic AI Căn Bản, Xử Lý Dữ Liệu Căn Bản và Vibe Coding Căn Bản; mỗi khóa có ba bài học.
- Để tạo bài học, chọn **Tạo bài viết**, đặt **Loại nội dung** là **Bài học**, chọn chủ đề, chọn hoặc nhập tên series và nhập thứ tự từ 1 đến 9999. Một series mới xuất hiện sau khi lưu bài học đầu tiên. Bài được sắp xếp theo thứ tự tăng dần; nếu trùng thứ tự, đường dẫn quyết định thứ tự hiển thị. Nhãn `1/3` là vị trí trong các bài hiện có, không nhất thiết bằng số thứ tự đã nhập.
- Các bài trong cùng series phải có cùng chủ đề bài học, kể cả bài đang ẩn. Để đổi chủ đề hoặc phân loại series cũ chưa có chủ đề, dùng **Đổi chủ đề của cả series** trong thư viện quản trị; thao tác cập nhật toàn bộ bài trong series. Series cũ chưa được phân loại vẫn xuất hiện ở **Tất cả chủ đề**, nhưng không thuộc bộ lọc chủ đề cụ thể cho đến khi được phân loại.
- Trong thư viện quản trị, dùng nút **Ẩn/Hiện** trên từng thẻ hoặc mở **Quản lý hiển thị chủ đề và series**. Nội dung bị ẩn không xuất hiện trong danh sách, menu, bài liên quan hay trang đọc trực tiếp. Ẩn chủ đề cũng ẩn các bài học thuộc chủ đề; ẩn series ẩn bài học thuộc series. Trạng thái ẩn riêng được giữ khi bật lại nhóm. Bản xem trước trong quản trị vẫn dùng được.
- Trong **Tất cả bài viết**, có thể kết hợp tìm kiếm với các bộ lọc chủ đề, series và trạng thái hiển thị. Trạng thái **Đang ẩn** bao gồm cả bài bị ẩn riêng hoặc do chủ đề, series; bộ lọc series chỉ chọn bài học thuộc series đó.
- Ẩn chỉ thay đổi giao diện công khai, không xóa hoặc bảo mật dữ liệu: nội dung vẫn nằm trong mã nguồn và lịch sử kho. Không dùng chức năng này để bảo vệ thông tin nhạy cảm. Thay đổi trạng thái được lưu vào `index.html`; trên Cloudflare cần chờ triển khai, còn local cần tải lại website. Vì tệp thay đổi, bản nháp được tạo trước đó có thể cần kiểm tra và sao chép nội dung trước khi lưu.
- Khi quay lại từ bài viết bằng nút mũi tên, danh sách trước đó khôi phục vị trí, bộ lọc và từ khóa tìm kiếm trong cùng thẻ trình duyệt. Nếu không có vị trí đã lưu, trang mở danh sách bài viết trên trang chủ.
- Cuối bài viết có tối đa sáu bài viết cùng chủ đề; cuối bài học có tối đa sáu bài học khác trong cùng series, theo thứ tự bài học. Nút **Xem thêm** mở trang danh sách tương ứng.
- Trang đọc tạo hai hình minh họa SVG theo chủ đề của bài từ các mục nội dung; hình được vẽ ngay trong trình duyệt, không cần dịch vụ ảnh bên ngoài.
- Chế độ tập trung chỉ cho cuộn đến cuối bài, tạm ẩn bài viết liên quan và chân trang; tắt chế độ để xem lại.
- Chọn một thẻ bài viết hoặc **Tạo bài viết** để mở màn hình soạn thảo riêng. Dùng **Quay lại thư viện** để trở về danh sách; bản nháp chưa lưu sẽ được hỏi xác nhận trước khi rời đi. Đường dẫn bài viết là duy nhất và không thể đổi sau khi tạo để tránh làm hỏng liên kết đã chia sẻ.
- Để thêm chủ đề, mở **+ Thêm chủ đề**, nhập tên và chọn **Thêm**. Chủ đề xuất hiện trong bộ lọc website khi bài viết được lưu và triển khai; bản nháp chưa xuất bản không làm thay đổi bộ lọc.
- Chọn **Lưu bản nháp** để lưu nội dung chưa hoàn chỉnh và trở về thư viện; bản nháp không xuất bản bài viết. Các bản nháp nằm trong **Bản nháp của bạn**, có thể mở lại hoặc xóa; xóa nháp không xóa bài viết đã lưu.
- Khi rời trình soạn thảo có thay đổi chưa lưu, chọn **Hủy thay đổi** hoặc **Ở lại**. Hủy thay đổi bỏ bản tự lưu của lượt chỉnh sửa hiện tại; nếu mở một bản nháp có sẵn, bản nháp được khôi phục về trạng thái khi mở. Nếu không thể hủy do mất mạng hoặc xung đột, hãy xử lý cảnh báo trước khi rời đi.
- Nội dung đang sửa được lưu tự động trên trình duyệt. Trên website đã triển khai, nháp còn được đồng bộ qua Cloudflare theo tài khoản quản trị; chờ trạng thái **Đã đồng bộ nháp** trước khi chuyển thiết bị. Nếu mất mạng hoặc có xung đột, làm theo cảnh báo và giữ bản sao trên máy. Không mở cùng một nháp trong nhiều tab, đặc biệt khi trình duyệt không hỗ trợ khóa tab.
- Khi đóng tab hoặc tắt máy, trình duyệt chỉ có thể hiện cảnh báo mặc định, không hiện hộp thoại trên. Thay đổi cuối có thể chưa đồng bộ nếu mạng hoặc nguồn bị ngắt ngay; dữ liệu trên máy cũng có thể mất nếu trình duyệt xóa dữ liệu website hoặc không cho phép lưu. Tệp ảnh mới chọn nhưng chưa bấm **Tải lên** không thể tự khôi phục.
- Ô nội dung tự giãn theo bài viết và dùng thanh cuộn của trang. Sau khi điền thông tin bắt buộc, **Xem trước** mở bản đọc ở tab mới mà không lưu bài hay tạo commit. Cho phép cửa sổ bật lên nếu trình duyệt chặn tab xem trước.
- Sau khi lưu thành công và tải lại danh sách, thông báo có dấu tích xanh xuất hiện ở góc màn hình; nhấn × để đóng.
- Phần nội dung nhận HTML cơ bản; các nút trên trình soạn thảo giúp chèn thẻ. Thẻ và thuộc tính không an toàn bị loại bỏ khi lưu.
- Nếu một người khác sửa `index.html` sau khi bạn mở trình soạn thảo, việc lưu sẽ bị từ chối để tránh ghi đè. Sao chép nội dung chưa lưu, quay lại thư viện và chọn **Tải lại**, rồi chỉnh sửa trên phiên bản mới.
- Nếu việc lưu báo lỗi hoặc kết nối bị gián đoạn, kiểm tra commit trên GitHub trước khi thử lại. Nếu commit đã có nhưng website chưa đổi, kiểm tra trạng thái triển khai Cloudflare.
- Khi sửa mã trong VS Code, hãy lấy commit mới nhất từ GitHub trước khi chỉnh sửa hoặc đẩy mã, ví dụ `git pull --ff-only`. Nếu có xung đột, giải quyết xung đột trước khi triển khai.

## Kiểm tra tại máy

Để tạo hoặc sửa bài trên máy, mở terminal tại thư mục dự án và chạy:

```powershell
npm install
npm run setup:admin
npm run dev:local
```

Mở **http://127.0.0.1:8787/admin/**, chọn **Tạo bài viết**, điền thông tin và lưu. Mở **http://127.0.0.1:8787/** và tải lại trang để xem. Nhấn `Ctrl+C` trong terminal để dừng.

Chế độ này không cần Cloudflare hay GitHub, yêu cầu đăng nhập bằng tài khoản trong `.env` và ghi trực tiếp vào `index.html` trên máy; bài thử cũng là thay đổi thật trong tệp. Hãy sao lưu trước nếu chỉ muốn thử, và chỉ commit bài muốn xuất bản. Máy chủ chỉ lắng nghe `127.0.0.1` và dành cho máy cá nhân đáng tin cậy; không công khai hoặc chuyển tiếp cổng của nó. Phiên local hết hiệu lực khi khởi động lại máy chủ. Nếu tệp thay đổi sau khi mở trình soạn thảo, sao chép nội dung chưa lưu và chọn **Tải lại** trước khi tiếp tục.

Bản nháp local chỉ lưu trong trình duyệt trên máy này, không được commit và không đồng bộ với bản nháp Cloudflare. Bài đã lưu vào `index.html` vẫn đi theo commit như bình thường.

Khi tạo hoặc sửa bài trong admin local, dùng **Thư viện hình ảnh** để tải ảnh PNG, JPG/JPEG, GIF hoặc WebP (tối đa 5 MB mỗi ảnh). Chọn ảnh, nhập mô tả, rồi chọn **Dùng làm ảnh bìa** hoặc đặt con trỏ trong nội dung và chọn **Chèn vào nội dung**; sau đó lưu bài. Ảnh bìa hiển thị trong trang đọc, không hiển thị trên thẻ bài viết. Có thể chọn lại ảnh đã tải hoặc bỏ ảnh bìa. Hai minh họa SVG tự động vẫn xuất hiện cùng ảnh bạn thêm.

Ảnh được lưu ngay trong `images`, kể cả khi chưa lưu bài; việc bỏ ảnh bìa không xóa tệp. Nếu cần xóa ảnh, kiểm tra nó không còn được bài nào sử dụng rồi xóa tệp trong VS Code. Commit cả `index.html` và các tệp ảnh mới để Cloudflare triển khai đầy đủ. Trang admin trên Cloudflare chưa hỗ trợ tải ảnh lên: việc tải và chọn ảnh thực hiện trong admin local.

Chạy `npm test` để kiểm tra xử lý bài viết, xác thực và xung đột. `npm run build` tạo các tài nguyên tĩnh. `npm run dev` là chế độ Worker riêng và cần cấu hình bí mật, Durable Objects và GitHub; chế độ local không thay đổi cấu hình Cloudflare khi triển khai.

Tài liệu tham khảo: [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/), [GitHub Contents API](https://docs.github.com/en/rest/repos/contents).
