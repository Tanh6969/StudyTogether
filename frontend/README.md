# StudyTogether frontend

## Run locally

```sh
npm install
npm run dev
```

Unless all three real-service settings are configured, the frontend automatically uses local
demo data. Set `VITE_USE_MOCK=true` in `.env` to force demo mode.

Demo sign-in:

- Email: `minhanh@study.local`
- Password: `123456`

The demo includes sample study groups, members, channels, rooms, notifications, tasks, and
roadmaps. Changes are stored in browser `localStorage`; run `window.__resetMockDb()` in the
browser console to restore the seed data.

To use the real services instead, configure `VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, and
`VITE_SUPABASE_ANON_KEY` as documented in `.env.example`.

## Supabase registration without email confirmation

To let users register and enter the app without receiving a confirmation email, open the
Supabase Dashboard and go to **Authentication → Sign In / Providers → Email**. Turn off
**Confirm email** and save the provider settings. New signups will then receive a session
immediately; the app keeps using email as the account identifier, but users do not need to
prove they own that address. Incorrect email addresses cannot receive password-reset emails.

Accounts created earlier while confirmation was required may still need to be confirmed by
an administrator before those users can sign in.

## Checks

```sh
npm test
npm run build
```

## Production deployment

Build with the real-service settings in an untracked .env.production file. Publish the complete dist directory, including recording.html, _headers and _redirects. See the [Railway production runbook](../docs/operations/RAILWAY_PRODUCTION.md) for configuration, deployment order and recording verification.

### Nghiệm thu workspace và Phấn Trắng trên máy local

Trong frontend, chạy npm run dev:mock -- --host 127.0.0.1 --port 4190. Bản nghiệm thu có thể
dùng npm run build -- --mode mock --outDir dist-local-acceptance rồi npm exec -- vite preview
--mode mock --outDir dist-local-acceptance --host 127.0.0.1 --port 4190 --strictPort.

Mở hai tab cùng địa chỉ và đăng nhập hai tài khoản mẫu (Minh Anh và Hoàng Nam).
Hai tài khoản cùng vào phòng IELTS, rồi chọn Hoạt động > Phấn Trắng. Mỗi tab giữ
tài khoản riêng. Chủ game chọn Tự nhập, điền một từ hoặc cụm từ mỗi dòng và bấm
Dùng bộ từ. Chọn Bắt đầu khi cả hai đã tham gia. Ôn bài dùng từ mẫu trong chế
độ này; chỉ chế độ thật dùng dịch vụ AI. Video, mic và camera qua LiveKit không
được giả lập. Chế độ demo không dùng Supabase, Railway hay thông tin đăng nhập thật.
