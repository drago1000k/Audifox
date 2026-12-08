# Audifox

Audifox là trình đọc truyện chữ bằng giọng nói AI tiếng Việt được xây dựng trên nền tảng Next.js với giao diện **Cozy Dark + Amber** dịu mắt. Chỉ cần dán liên kết chương truyện, tải file `.txt` / `.epub`, hoặc gửi chương đã đăng nhập bằng nút **Bookmarklet 1-Click**, Audifox sẽ tự động làm sạch nội dung và đọc mượt mà bằng giọng nói neural của Microsoft Edge kèm đánh dấu đoạn và cụm từ đang phát theo thời gian thực.

## Tính năng nổi bật

- **Phát âm thanh mượt mà & tải trước thông minh (Lookahead Prefetch)**:
  - Tự động tách các đoạn văn dài theo ranh giới câu (`.`, `!`, `?`, `…`, xuống dòng) thành các đoạn cân bằng (~150–260 ký tự) giúp đọc liền mạch, không khựng giữa đoạn.
  - Bộ nhớ đệm âm thanh theo khóa `${voice}|${rate}|${numberMode}|${formattedSegmentText}` kết hợp tải trước 2–3 đoạn tiếp theo ở chế độ nền.
- **Đa dạng giọng đọc AI & điều chỉnh linh hoạt**:
  - Hỗ trợ nhiều giọng đọc tiếng Việt và tiếng Anh từ `msedge-tts` (bao gồm `Hoài My (Nữ)`, `Nam Minh (Nam)` và các giọng mở rộng), tùy chỉnh tốc độ và cao độ.
- **Chuẩn hóa văn bản & đọc tự nhiên cho TTS**:
  - **Đọc phần trăm**: Tự động chuyển các biểu thức như `50%`, `12.5%`, `12,5%` thành `50 phần trăm`, `12 phẩy 5 phần trăm`.
  - **Đọc nhiệt độ & độ**: Tự động chuyển `-15°C`, `20 °C`, `20ºC`, `90°` thành `âm 15 độ xê`, `20 độ xê`, `90 độ` (văn bản hiển thị trên màn hình vẫn giữ nguyên).
  - **Quy tắc đọc số (`Đọc số`)**: Chuyển đổi giữa **Từng số**, **Triệu - Tỷ**, và **Vạn - Ức** (hỗ trợ `BigInt` cho số lớn như `150.000`, `1,500,000`), giữ nguyên số chương (`Chương 1171`).
  - **Từ điển phát âm**: Thay thế cách đọc từ riêng biệt (ví dụ `bron -> braum`), tự động xóa cache và phát lại ngay khi cập nhật.
- **Chế độ ngắt nghỉ (`Có ngắt quãng` / `Không ngắt quãng`)**:
  - **Có ngắt quãng**: Tạo khoảng nghỉ tự nhiên giữa các câu và đoạn văn.
  - **Không ngắt quãng**: Chuyển tiếp liên tục (`0ms`) sang đoạn kế tiếp ngay khi âm thanh kết thúc.
- **Giao diện đọc Cozy Dark + Amber & Tùy chỉnh đọc**:
  - Bảng **`Tùy chỉnh đọc`** hợp nhất: cỡ chữ (`-` / `+`), font chữ (`Sans`, `Serif`, `Mono`), quy tắc đọc số, chế độ ngắt nghỉ, cuộn tự động, danh sách đen, từ điển phát âm và báo cáo/góp ý.
  - Hỗ trợ 3 giao diện (`Tối`, `Sepia`, `Sáng`) và **Chế độ ngủ OLED** tối giản.
  - Đánh dấu đoạn và cụm từ đang đọc đồng bộ theo `audio.currentTime / audio.duration`, nhấn vào đoạn bất kỳ để đọc từ vị trí đó.
  - Ước lượng thời gian còn lại được hiệu chỉnh theo tốc độ nói thực tế của `msedge-tts` và cập nhật động từ `audio.duration` của các đoạn đã tải.
  - Bấm vào logo **`Audifox`** ở thanh tiêu đề để dừng phát và quay về màn hình chính.
- **Thanh bên & Tủ truyện (`Tủ truyện`)**:
  - Mục lục con theo chương và lịch sử đọc trong phiên.
  - Lưới thẻ tủ truyện với trạng thái (`Đang đọc` / `Đã lưu`), thanh tiến độ, nút **`Đọc`**, menu tùy chọn và đồng bộ đám mây qua Firebase Auth + Firestore (kèm bộ nhớ đệm IndexedDB cục bộ).
- **Nút đọc 1-Click (Bookmarklet) & cầu nối đa tab**:
  - Trích xuất chương từ các trang yêu cầu đăng nhập (như `lanagarden.com/reader/*`) và đồng bộ sang Audifox qua `BroadcastChannel`, `window.postMessage` hoặc clipboard.
  - Thanh điều khiển nổi ngay trên trang nguồn với nút bật/tắt **Auto Next**, chuyển chương tiếp theo và tự động vượt qua các trang chờ trung gian.
- **Tiện ích khác**:
  - Xuất chương hiện tại thành file **MP3**.
  - Hẹn giờ tắt (`15p`, `30p`, `60p`, `Hết chương`), phím tắt (`Space`, `←`, `→`), điều khiển Media Session.
  - Gửi báo lỗi / góp ý trực tiếp qua **`Báo cáo / Góp ý`** (`POST /api/feedback`).

## Công nghệ sử dụng

- [Next.js](https://nextjs.org/) (App Router) + React + TypeScript
- Tailwind CSS v4
- [`msedge-tts`](https://www.npmjs.com/package/msedge-tts) cho tổng hợp giọng nói (`/api/tts`)
- [`cheerio`](https://cheerio.js.org/) cho trích xuất nội dung chương (`/api/scrape`)
- Firebase (Auth + Firestore), IndexedDB
- `jszip` (đọc file `.epub`), `lucide-react` (biểu tượng)

## Cấu trúc dự án

```text
app/
  page.tsx              Giao diện đọc chính và bộ điều khiển phát âm thanh
  layout.tsx            Layout gốc
  globals.css           Biến màu Cozy Dark + Amber và hiệu ứng sóng âm
  api/tts/route.ts      POST văn bản -> audio/mpeg (Edge TTS)
  api/scrape/route.ts   POST url -> nội dung chương đã làm sạch
  api/feedback/route.ts POST phản hồi -> gửi email qua Resend
components/             Các modal (Auth, Bookmarklet, Bookshelf, Feedback, Pronunciation) và ReaderSidebar
lib/
  textUtils.ts          Làm sạch văn bản, đọc số/phần trăm/nhiệt độ, chia đoạn TTS, ước lượng thời gian
  db.ts                 Lưu trữ cục bộ IndexedDB
  firebase.ts           Cấu hình Firebase Auth & Firestore
public/logo.png         Logo ứng dụng
.env.example            Mẫu biến môi trường cho email phản hồi
firestore.rules         Quy tắc bảo mật Firestore
vercel.json             Cấu hình thời gian chạy hàm trên Vercel
```

## Cài đặt & Chạy cục bộ

Yêu cầu: Node.js 20+ và npm.

```bash
npm install
npm run dev
```

Mở trình duyệt tại `http://localhost:3000`.

### Build cho môi trường production

```bash
npm run build
npm start
```

## API

### `POST /api/tts`

```json
{ "text": "Xin chào", "voice": "vi-VN-HoaiMyNeural", "rate": "+0%", "pitch": "+0Hz" }
```

Trả về `audio/mpeg`. `GET /api/tts` kiểm tra trạng thái hoạt động và danh sách giọng đọc hỗ trợ.

### `POST /api/scrape`

```json
{ "url": "https://tieuthuyetmang.com/..." }
```

Trả về `{ title, content, nextUrl, prevUrl, sourceDomain }`, hoặc cờ báo khóa nếu chương yêu cầu đăng nhập.

### `POST /api/feedback`

```json
{ "type": "bug", "message": "...", "contactEmail": "user@example.com", "context": { "title": "...", "url": "..." } }
```

Gửi báo lỗi hoặc góp ý tới `FEEDBACK_TO_EMAIL` thông qua `RESEND_API_KEY` (xem `.env.example`).

## Triển khai (Deployment)

Dự án đã được cấu hình sẵn cho [Vercel](https://vercel.com/). File `vercel.json` tăng thời gian thực thi cho `/api/tts` (25s) và `/api/scrape` (30s). Hãy triển khai `firestore.rules` lên dự án Firebase của bạn để bật đồng bộ tủ truyện.

## Lưu ý

- Edge TTS là endpoint không chính thức; độ ổn định và giới hạn tốc độ có thể thay đổi theo thời điểm.
- Chỉ trích xuất nội dung từ các nguồn bạn có quyền truy cập hợp pháp.
