# ChatGPT Chat History Copier

Chrome extension Manifest V3 de quet lich su chat tren ChatGPT va gui tung cap `user + assistant` xuong local server Node.js de luu thanh Markdown.

## Kien truc

1. Content script tu dong cuon len dau conversation, quet xuong cuoi, va lay noi dung markdown cua tung message assistant.
2. Moi cap chat duoc gui xuong local server kem `sessionId` va `sequence` de giu dung thu tu.
3. Server ghi cac chunk tam cho session.
4. Khi quet xong, server merge cac chunk theo thu tu, tao file cuoi cung trong `storage/YYYY_MM_DD/<file>.md`, roi xoa cac chunk tam.

## Cai dat

1. Mo `chrome://extensions`.
2. Bat `Developer mode`.
3. Chon `Load unpacked`.
4. Tro den thu muc nay.
5. Cai dependencies bang `yarn install`.
6. Chay local server bang `yarn start`.

## Cach dung

1. Dam bao local server dang chay tai `http://localhost:3131`.
2. Mo mot conversation tren `chatgpt.com`.
3. Bam nut `Save full chat` o goc duoi ben phai.
4. Extension se tu dong cuon len dau, quet toan bo conversation, gui tung cap chat xuong server va luu file markdown da merge vao thu muc `storage/YYYY_MM_DD/`.
