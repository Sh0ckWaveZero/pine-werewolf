# Werewolf · คืนหอนหลอนหมาป่า

Prototype เว็บภาษาไทยสำหรับผู้คุมเกมหนึ่งคนและแปดที่นั่ง ใช้ Bun, React, Three.js และ LiveKit SFU

## เริ่มเล่น

ใช้ Bun 1.5.0 ตาม `packageManager` ใน `package.json` ตัวอย่างนี้ใช้ Homebrew ติดตั้ง LiveKit Server บน macOS

```sh
brew install livekit
bun install --frozen-lockfile
bun run sfu
# เปิด terminal อีกหน้าต่างในโฟลเดอร์เดียวกัน
bun run dev
```

เปิด [เกมในเครื่อง](http://127.0.0.1:3210) เลือกสร้างห้อง ใส่ชื่อผู้คุม แล้วกดเติมบอตและเริ่มเกมได้ทันที หากอยากเล่นเป็นผู้เล่นด้วย ให้เปิดอีกหน้าต่างแบบไม่ระบุตัวตน เข้าร่วมด้วยรหัสห้องและกดพร้อมก่อนเติมบอต ผู้คุมจะเห็นทุกบท จึงควรใช้หน้าจอส่วนตัว

- ปุ่มรหัสห้องใช้คัดลอกลิงก์เชิญ ที่อยู่ 127.0.0.1 ใช้ได้เฉพาะเครื่องที่รันเกม
- บอตเลือกเป้าหมายแบบสุ่ม ไม่มีบทสนทนา กดกากบาทในห้องรอเพื่อคืนที่นั่ง
- ผู้คุมสั่งจบช่วงก่อนเวลาได้ หรือรอให้ระบบเปลี่ยนช่วงอัตโนมัติ เมื่อต้องการทดสอบเกมเร็วให้กดปุ่มสีทองในแผงผู้คุม
- ผู้เล่นเลือกที่นั่งเป้าหมายและกดยืนยัน สามารถเปลี่ยนใจก่อนหมดเวลาได้ ตอนกลางคืนกล้องและไมค์ผู้เล่นจะปิด ยกเว้นหมาป่าที่เปิดคุยกันเองได้ โดยภาพและเสียงส่งถึงหมาป่าด้วยกันและ GM เท่านั้น ต้องกดเปิดใหม่ตอนกลางวัน
- รีโหลดแท็บเดิมเพื่อกลับห้อง ผู้คุมหลุดแล้วเกมจะพัก ให้กดเล่นต่อเมื่อกลับมา การออกจากห้องโดยผู้คุมจะปิดห้องทั้งหมด
- ห้องและสถานะเกมเก็บใน SQLite ที่ `./data/rooms.sqlite` โดยค่าเริ่มต้น รีสตาร์ทแล้วกลับเข้าด้วยลิงก์เดิมได้ เกมที่กำลังเล่นจะพักไว้จนผู้คุมกลับมา ส่วนสื่อ LiveKit จะเชื่อมต่อใหม่

## Build ด้วย Bun 1.5.0

ถ้าต้องการสร้างไฟล์เว็บอย่างเดียว ให้รันจากโฟลเดอร์โปรเจกต์ได้โดยไม่ต้องเปิด LiveKit

```sh
bun install --frozen-lockfile
bun run check
bun run build
```

- `bun run check` ตรวจชนิดข้อมูลด้วย TypeScript แยกจากขั้นตอน build
- `bun run build` เรียก [build.ts](build.ts) เพื่อสร้าง `dist/index.html` และ `dist/assets/` ใหม่ทุกครั้ง อย่าเก็บไฟล์ที่แก้เองใน `dist/`
- `bun run dev` สร้างไฟล์เว็บหนึ่งครั้งแล้วเปิดเซิร์ฟเวอร์เกม หากแก้เฉพาะ frontend ให้รัน `bun run build` ในอีก terminal แล้วรีโหลดหน้าเว็บเพื่อรักษาห้องเดิมไว้

## เล่นผ่านอินเทอร์เน็ตด้วย LiveKit Cloud

1. ใช้โปรเจกต์ LiveKit Cloud แผน Build สำหรับทดสอบ นำ URL, API key และ secret มาใส่ในไฟล์ .env.cloud ที่ฝั่งเซิร์ฟเวอร์เท่านั้น ตามตัวอย่าง livekit.env.example อย่าใส่ใน public, VITE_ หรือแชต
2. ติดตั้ง cloudflared แล้วรันคำสั่งด้านล่างเพื่อสร้างลิงก์ HTTPS ชั่วคราวสำหรับกลุ่มทดสอบ เครื่องแม่ข่ายต้องเปิดอยู่ตลอดเกม
3. เปิดลิงก์ที่ได้จาก terminal สร้างห้องและส่งลิงก์เชิญจากปุ่มรหัสห้อง ผู้เล่นใช้เบราว์เซอร์เปิดผ่าน HTTPS และกดอนุญาตไมค์กับกล้องด้วยตัวเอง
4. เมื่อจบการทดสอบ กด Ctrl+C เพื่อปิดเซิร์ฟเวอร์และลิงก์ชั่วคราว ลิงก์ใหม่จะเปลี่ยนทุกครั้งที่เปิด

```sh
brew install cloudflared
bun run internet
```

หากใช้ reverse proxy ที่มีอยู่แล้ว ให้รัน bun run build ตามด้วย bun --env-file=.env.cloud src/server/server.ts แล้วส่ง HTTPS และ WSS เข้า loopback พอร์ต 3210 ห้ามใส่ path ต่อท้าย PUBLIC_ORIGIN สามารถใช้ /werewolf/ เป็น path ของหน้าเกมได้

เซิร์ฟเวอร์จำกัดการสร้างห้องไว้ 5 ห้องต่อนาทีต่อ IP ที่เชื่อมต่อโดยตรง หากมี reverse proxy ให้ตั้ง `TRUSTED_PROXY_IPS` เป็นรายการ IP ของ proxy ที่ต่อเข้า Bun โดยตรง คั่นด้วยจุลภาค เช่น `127.0.0.1,::1` เซิร์ฟเวอร์จะอ่าน `X-Forwarded-For` เฉพาะเมื่อ peer ตรงกับรายการนี้ และเดิน chain จาก proxy ที่ใกล้เซิร์ฟเวอร์ออกไปหา client หากไม่ตั้งค่า จะใช้ IP จาก TCP connection และไม่เชื่อ header จากผู้ใช้ Proxy ต้องเขียนทับหรือ append IP ของ client จริงลงใน `X-Forwarded-For`; ทุกคนที่ใช้ IP เดียวกันยังแชร์โควตาเดียวกัน

ห้องละ 9 ที่นั่งรวมผู้คุม บอตไม่เชื่อมต่อ SFU เซิร์ฟเวอร์ออกตั๋วอายุ 90 วินาทีให้แต่ละคนหลังรับเข้าห้องเท่านั้น จากนั้นเปิดสิทธิ์รับสื่อและส่งกล้องกับไมค์ตามช่วงเกม ไม่เปิดสิทธิ์แชร์หน้าจอหรือส่งข้อมูลผ่าน LiveKit ติดตามโควตานาทีและข้อมูลส่งออกในหน้า Usage ของโปรเจกต์

## Docker Compose

Dockerfile ใช้ Bun 1.5.0 สร้างเว็บและคอมไพล์เซิร์ฟเวอร์ด้วย `--compile --trim` เป็นไฟล์ `/app/werewolf` ที่รันได้ในตัวเอง โดยคัดลอกเฉพาะไฟล์นี้กับ `dist/` ไปยัง Distroless CC Debian 12 และรันด้วย UID 1000 ไม่ต้อง build บนเครื่องก่อน

ตรวจสุขภาพด้วย `docker compose exec werewolf /app/werewolf --health` คำสั่งนี้จะคืนรหัส 0 เมื่อหน้าเว็บตอบสำเร็จ ตัวเลือก `--trim` ยังเป็น experimental จึงควรทดสอบ WebSocket และ LiveKit ใน container เมื่ออัปเดต Bun หรือ SDK

```sh
cp docker.env.example .env   # ใส่ LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET
docker compose up --build -d
```

เปิด `http://127.0.0.1:3210` เซิร์ฟเวอร์ต้องมีค่า LiveKit ในไฟล์ `.env` ก่อนเริ่ม ไม่เช่นนั้น container จะหยุดพร้อมข้อความบอกสาเหตุ

- LiveKit Cloud: ใช้ URL แบบ `wss://` ตามตัวอย่างในไฟล์ `docker.env.example` (ตัวเลือก A)
- SFU ในเครื่อง: ตั้งค่าตัวเลือก B ใน `.env` แล้วรัน `docker compose --profile local up --build -d` ถ้าให้เครื่องอื่นในวง LAN เข้าร่วม ให้ตั้ง `LIVEKIT_NODE_IP` เป็น IP ของเครื่องแม่ข่าย
- ใช้ reverse proxy แบบ HTTPS: ให้ proxy คง Host เดิมและเขียนทับ `X-Forwarded-Proto` เป็น `https` หาก proxy เปลี่ยน Host หรือต้องการจำกัดโดเมน ให้ตั้ง `PUBLIC_ORIGIN=https://ชื่อโฮสต์` ใน `.env` โดยไม่ใส่ path หรือ / ท้ายชื่อ
- โควตาสร้างห้องใช้ client IP และจำกัด 5 ครั้งต่อนาที; ตั้ง `TRUSTED_PROXY_IPS` ตามหัวข้อ reverse proxy เพื่อแยกผู้เล่นหลัง proxy เดียวกัน ค่าที่ตั้งผิดหรือขาดหายจะทำให้ทุกคนหลัง proxy ใช้โควตาร่วมกัน
- `LIVEKIT_INTERNAL_URL` ใช้เมื่อเซิร์ฟเวอร์เกมเรียก SFU ผ่านชื่อ service ใน Docker network ส่วนเบราว์เซอร์ใช้ `LIVEKIT_URL`
- SQLite เก็บใน named volume `werewolf-data` ที่ `/app/data/rooms.sqlite`; volume จะคงอยู่เมื่อ container ถูกสร้างใหม่ ห้องเก็บ token สำหรับ resume, บทบาท, ตัวเลือก, ประวัติ และแชตส่วนตัว จึงควรจำกัดสิทธิ์เข้าถึงและปกป้องไฟล์สำรอง
- รองรับเซิร์ฟเวอร์เกมหนึ่ง instance ต่อไฟล์ SQLite เท่านั้น อย่า mount volume เดียวกันให้หลาย replica ห้องว่างจะหมดอายุหลังไม่มีผู้เชื่อมต่อ 30 นาทีหรือเมื่อผู้คุมออกจากห้อง
- หลังรีสตาร์ท เกมที่กำลังเล่นและช่วงแจกบทบาท/แนะนำจะหยุดเวลาไว้จนผู้คุมกลับมา; การเชื่อมต่อ WebSocket และ LiveKit จะสร้างใหม่เมื่อผู้เล่นกลับเข้าห้อง
- เมื่อรับ `SIGTERM` หรือ `SIGINT` เซิร์ฟเวอร์หยุดรับ connection ใหม่ ส่ง close code สำหรับการ restart ให้ WebSocket และขอปิดห้อง LiveKit ทั้งหมด รอได้สูงสุด 8 วินาทีก่อนบังคับปิด บันทึก lifecycle เป็น JSON โดยไม่ใส่ IP, room code, ชื่อผู้เล่น หรือตั๋ว
- ไฟล์ JS/CSS ที่มี hash ในชื่อ cache แบบ immutable; HTML และไฟล์ public ที่ชื่อคงที่ต้อง revalidate เพื่อรับไฟล์ใหม่หลัง deploy

### Windows (Docker Desktop)

ใช้ Docker Desktop โหมด Linux containers (WSL 2) ซึ่งเป็นค่าเริ่มต้น

1. เปิด Docker Desktop ให้ขึ้นสถานะ Running
2. ดับเบิลคลิก `docker-start.cmd` หรือรันใน PowerShell: `Copy-Item docker.env.example .env` แก้ไฟล์ `.env` แล้ว `docker compose up --build -d`
3. เปิด `http://127.0.0.1:3210`

ข้อควรระวัง

- บันทึก `.env` เป็น UTF-8 ด้วย Notepad หรือ VS Code อย่าสร้างด้วย `echo >` หรือ `Out-File` ของ PowerShell 5 เพราะจะได้ UTF-16 ที่ Compose อ่านไม่ได้
- ถ้าพอร์ต 3210 ถูกจองโดย Windows (Hyper-V) ให้ตั้ง `PORT=` เป็นเลขอื่นใน `.env` หรือดูช่วงที่ถูกจองด้วย `netsh int ipv4 show excludedportrange protocol=tcp`
- เล่นผ่าน LAN ด้วย SFU ในเครื่อง: ตั้ง `LIVEKIT_NODE_IP` และ `LIVEKIT_URL` เป็น IP ของเครื่อง Windows แล้วอนุญาต TCP 3210, 7880, 7881 และ UDP 7882 ใน Windows Defender Firewall ผู้เล่นเปิดเกมจาก `http://IP:3210` ไม่ได้รับไมค์/กล้องบน HTTP ที่ไม่ใช่ localhost จึงควรใช้ HTTPS (reverse proxy หรือ LiveKit Cloud พร้อม tunnel)
- clone ด้วย git บน Windows ได้ไฟล์ LF ตาม `.gitattributes` ไม่ต้องแปลงเอง

## Cloudflare Tunnel

ถ้าใช้โดเมนย่อยสำหรับเกม ให้ส่งทุก path รวมถึง `/ws` ไปที่ `http://127.0.0.1:3210` เมื่อ cloudflared รันบนเครื่องเดียวกับเกม คง Host เดิมและส่ง `X-Forwarded-Proto: https` ให้ Bun หากใช้โดเมนร่วมกับบริการอื่น ให้ตั้ง Path เป็น `^/werewolf(/.*)?$` ก่อนกฎที่รับทุก path และส่ง path เต็มรวมถึง `/werewolf/ws`

ทดสอบในเครื่องที่ `http://127.0.0.1:3210/werewolf` ระบบจะเติม / ท้าย URL และเก็บรหัสห้องใน query ไว้

## ทดสอบ

```sh
bun run check
bun test
bun run build
bun tests/smoke/shutdown-smoke.mjs
bun tests/smoke/persistence-smoke.mjs
```

ทดสอบโควตาสร้างห้องได้ด้วย TEST_CREATION_QUOTA=1 bun tests/smoke/room-smoke.mjs คำสั่งนี้ต้องใช้เซิร์ฟเวอร์ loopback ที่ยังไม่มีการสร้างห้องใน 60 วินาทีล่าสุด เพราะจะใช้โควตาของ IP นั้นจนเต็ม

เปิดเกมตามขั้นตอน [เริ่มเล่น](#เริ่มเล่น) แล้วรันในอีก terminal ตัวอย่างนี้ใช้พอร์ต 3210 และไวยากรณ์ของ Bash หรือ Zsh

```sh
bun tests/smoke/room-smoke.mjs
ORIGIN=http://127.0.0.1:3210/werewolf bun tests/smoke/room-smoke.mjs
ORIGIN=http://127.0.0.1:3210 node tests/smoke/intro-smoke.mjs
ORIGIN=http://127.0.0.1:3210/werewolf/ node tests/smoke/reveal-smoke.mjs

# ชุดทดสอบต่อไปนี้ต้องเชื่อมต่อ LiveKit ได้
bun run test:livekit
node tests/smoke/smoke.mjs
ORIGIN=http://127.0.0.1:3210 bun run test:nine
```

room-smoke จำลองเก้าเซสชันผ่าน WebSocket และตรวจการจำกัดที่นั่ง การแยกข้อมูล การโหวต และผลแพ้ชนะ ชุดทดสอบเบราว์เซอร์ใช้ Google Chrome และ Node.js ส่วน `smoke.mjs` ทดสอบสื่อ โดยจำลองอุปกรณ์ภาพและเสียงในสองบริบทเบราว์เซอร์

## ข้อจำกัดสำหรับการเล่นข้ามเครื่อง

การเปิด Tunnel สำหรับเว็บอย่างเดียวใช้ทดสอบเกมและแชตได้ ส่วนสื่อจากนอกเครื่องต้องใช้ LiveKit ที่เข้าถึงได้ผ่าน WSS และ WebRTC การรัน bun run sfu จะสร้าง .env.local ที่ใช้เฉพาะในเครื่องและไม่เผยแพร่พอร์ต SFU สู่สาธารณะ แยก .env.cloud สำหรับโปรเจกต์ออนไลน์ อย่าใช้คีย์ทดสอบภายในเครื่องบนอินเทอร์เน็ต

สถานะห้องเก็บใน SQLite ตาม `ROOM_DB_PATH` (ค่าเริ่มต้น `./data/rooms.sqlite`; ตั้งเป็น `:memory:` สำหรับการทดสอบ) และออกแบบให้มีเซิร์ฟเวอร์เกมหนึ่ง instance ผู้ที่มีลิงก์เว็บไซต์สามารถสร้างห้องได้ ใช้ลิงก์ชั่วคราวกับกลุ่มที่ไว้ใจกันเท่านั้น ก่อนเปิดบริการสาธารณะถาวรควรเพิ่มการยืนยันตัวตนผู้สร้างห้องและโควตาต่อบัญชี

ดูรายละเอียดเพิ่มเติมใน [แผนโครงการ](docs/GAME_PLAN.md)
