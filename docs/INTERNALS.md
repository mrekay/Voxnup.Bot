# @voxnup/bot iç yapısı

Bu belge kütüphaneyi geliştirenler içindir: SDK çekirdeğinin Bot Manager'la nasıl paylaşıldığı,
Node host'u ve iki genişleme noktası (bot sesi sürücüsü, `@voxnup/bot/discord`).

## Katmanlar

```
kullanıcı botu (class Zar extends VoxBot / new VoxBot())
        │  prototip ileticileri
lib/bot.js           Node VoxBot: login, stop, status + SDK metotlarına iletici
        │
lib/core/voxnup-sdk.js   ORTAK ÇEKİRDEK (Bot Manager Sdk/voxnup-sdk.js ile aynı dosya)
        │  __h_* fonksiyonları / __voxnup_dispatch
lib/host.js          NodeHost: BotRuntime.cs karşılığı
   ├─ lib/net/api.js          login / logout / setAvatar (ApiManager, AvatarUploader)
   ├─ lib/net/connection.js   WS + yeniden bağlanma (WebSocketManager)
   ├─ lib/rate-limiter.js     sıralı kuyruk + kayan pencere (RateLimiter)
   ├─ lib/state-store.js      JSON dosya hafızası (StateStore)
   ├─ lib/net/fetch.js, http.js  bot.fetch, yerel ağ engeli (HttpManager)
   ├─ lib/avatar.js           avatar kaynağı → bayt
   └─ lib/voice/              ses sürücüsü (şimdilik boş sürücü)
```

## Ortak çekirdek nasıl çalışır

Bot Manager `voxnup-sdk.js`'i Jint'te, `__h_*` fonksiyonları global alandayken çalıştırır. SDK bunları
kapalı bir değişkene alır, global alana `VoxBot`, `setTimeout`, `fetch`, `module`, `__voxnup_dispatch`,
`__voxnup_attach`, `__voxnup_commands` yazar.

Node'da (`lib/core/loader.js`) dosya **değiştirilmeden**, bot başına ayrı bir "global" nesnede çalıştırılır:

```js
const G = Object.create(null);
G.globalThis = G;
G.__h_log = ...; /* ...diğer __h_* */
new Function('G', 'with (G) {\n' + sdkKaynağı + '\n}')(G);
// G.VoxBot, G.__voxnup_dispatch hazır
```

- `globalThis.X = ...` yazımları G'ye gider; gerçek Node global'i kirlenmez.
- SDK'daki çıplak `setTimeout`/`setInterval` adları önce G'de bulunur (SDK'nın kendi zamanlayıcıları).
- G'de olmayan adlar (`JSON`, `Promise`, `Error`, `Map`...) gerçek global'den gelir. vm bağlamı kullanılmadığı
  için hatalar ve Promise'ler aynı realm'dedir (`err instanceof Error` çalışır).
- Kaynak bir kez derlenir, her bot için yeniden çağrılır: her bot kendi kapanışlarına (bekleyen istekler,
  meta önbelleği, ses durumu) sahip olur. Aynı süreçte birden çok bot çalışır.

**Node VoxBot** (`lib/bot.js`): kurucu bir `NodeHost` (ve onunla bir çekirdek) oluşturur, `G.bot_instance`'ı
örneğin kendisi yapar. Sınıfın prototipine, çekirdekteki `VoxBot.prototype`'un her metodu/erişimcisi için
bir iletici eklenir: `bot.sendMessage(...)` → `kendiÇekirdeğim.VoxBot.prototype.sendMessage.apply(bot, ...)`.
SDK'ya yeni metot eklendiğinde Node tarafında kod değişmez (yalnız `types/index.d.ts`).
`__voxnup_attach` (v1 botları için) Node'da kullanılmaz; `void this.commands` SDK iç durumunu (`__vx`) kurar.

### `__h_*` karşılıkları

| SDK çağrısı | Node | Bot Manager |
|---|---|---|
| `__h_log(level, text)` | `logger` seçeneği | BotLogger |
| `__h_send(action, json)` → bool | izin listesi + `RateLimiter` + WS (`host.sendAction`) | `IBotHost.Send` |
| `__h_stateGet/Set/Keys/Delete/Save` | `StateStore` (`<stateDir>/<bot>/*.json`, dakikada bir kayıt) | StateStore |
| `__h_fetch(id, url, opts)` | `botFetch` → `dispatch('fetch', {id, result})`, en çok 8 eşzamanlı | HttpManager |
| `__h_setTimer(ms, repeat)` → id / `__h_clearTimer` | Node `setTimeout`/`setInterval` → `dispatch('timer', id)`, en çok 500 | BotEventLoop |
| `__h_meta()` | `{botName, userKey, nickname, username, owners, connectCount, runtime:'node', libraryVersion}` | MetaJson |
| `__h_setAvatar(id, source)` | `loadAvatarSource` + `/api/v1/setAvatar` → `dispatch('avatar', ...)` | AvatarUploader |
| `__h_voice(cmd, argsJson)` → JSON | ses sürücüsü (`driver.command`) | BotVoiceSession |

`dispatch` türleri: `connected`, `ws` (ham WS metni), `disconnected` (`{reason}`), `timer`, `fetch`, `avatar`,
`voice`, `stop`. Olay sırası Bot Manager'la aynıdır: `connected` → `ws` (hoş geldin, `user_data` = hazır).

Bilinçli farklar:
- `meta.username` Node'da `user_data.username`'dan doldurulur (Bot Manager boş verir); `/kullaniciadi:komut` da çalışır.
- `fetch` ve avatar indirmesi Node `http/https` ile yapılır, global `fetch` ile değil: Set-Cookie dizisi ve
  bağlantı anındaki DNS sonucuna yerel ağ engeli (lookup kancası) için. IP ile verilen adresler ayrıca denetlenir.
- Avatar dosya yolu kum havuzuna kısıtlanmaz (Node botu tam yetkili); `assetsDir`'e göre çözülür.
- `rateLimit.windowSeconds` kesirli olabilir (testler için); Bot Manager tam saniye.

### SDK'yı eşitleme

Asıl dosya Bot Manager deposundadır: `Voxnup.BotManager/Sdk/voxnup-sdk.js`. Bu depodaki kopya
`lib/core/voxnup-sdk.js`. Kural: **iki dosya her zaman aynı** (satır sonları hariç).

```bash
npm run check-sdk                  # farklıysa çıkış kodu 1
node scripts/sync-sdk.js           # Bot Manager → buraya
node scripts/sync-sdk.js --push    # buradan → Bot Manager (CRLF korunur)
node scripts/sync-sdk.js --bm <Voxnup.BotManager klasörü>
```

SDK değişikliği iki host'ta da çalışmalı: Jint ES2020'nin çoğunu destekler ama bot kodu kum havuzundadır
(süre/bellek sınırı). Node'a özgü bir şey (require, Buffer, process) SDK'ya girmez; gerekiyorsa `__h_*`
üzerinden host'a sorulur. Yeni bir `__h_*` eklenirse `lib/core/loader.js` `HOST_FUNCTIONS` listesine ve
`NodeHost._hostFunctions()`'a da eklenmeli.

## Host iç API'si

Aynı paketteki modüller (ses sürücüsü, discord) için. Dışarıya belgelenmez, sürümler arasında değişebilir.

```js
const { getHost } = require('../host');
const host = getHost(bot);              // NodeHost

host.sendAction(action, data, { counts, bypassAllowlist }) // → boolean (sıraya alındı mı)
//   SDK izin listesi dışındaki işlemler için bypassAllowlist: true. counts: hız sınırına sayılsın mı
//   (varsayılan: msg_send ve interaction_respond).
host.on('raw', (evt, text) => {})       // her WS olayı (JSON), SDK'dan ÖNCE
host.on('connected', ({ count }) => {})
host.on('disconnected', ({ reason }) => {})
host.on('ready', ({ reconnected }) => {})   // her user_data'da
host.on('stopped', () => {})
host.meta          // { botName, userKey, nickname, username, owners, connectCount, ... }
host.log(level, text)
host.options       // çözülmüş seçenekler (apiBaseUrl, wsUrl, stateDir, ...)
host.isConnected, host.status
host.creds         // { apiKey, token } (login'den sonra) — REST çağrıları için
host.cookieHeader  // oturum çerezi (REST için)
```

## Ses sürücüsü (bot sesi, werift + Opus)

SDK'nın `this.voice` API'si (join/play/stop/pause/resume/setVolume/state) değişmez; yalnız host tarafındaki
sürücü yazılacak. Şimdilik `lib/voice/index.js` boş bir sürücü verir (`state` çalışır, `join`/`play`
"yakında" hatası döner).

**Takma:** `lib/voice/webrtc.js` dosyası `createVoiceDriver` dışa aktarırsa kendiliğinden kullanılır.
Kullanıcı kendi sürücüsünü `new VoxBot({ voice: { driver: fabrika, ...ayarlar } })` ile de verebilir.
Ağır bağımlılıklar (`werift`, Opus kodlayıcı) `optionalDependencies` olmalı ve sürücü içinde tembel
`require` edilmeli; yoksa anlaşılır bir hata dönmeli (ses olmadan kütüphane çalışmaya devam eder).

```js
createVoiceDriver(ctx) → driver

ctx.log(level, text)          // 'trace' | 'info' | 'warn' | 'error' ("[ses]" öneki host'ta)
ctx.sendWs(action, data)      // → boolean; hız sınırına sayılmaz, izin listesinden geçmez
ctx.emit(event)               // SDK'ya "voice" olayı (aşağıda)
ctx.mediaRoot                 // göreli dosya yollarının kökü (assetsDir)
ctx.options                   // kullanıcının `voice` seçenekleri (stunServers, ffmpegPath...)
ctx.host                      // NodeHost (gerekirse)

driver.command(cmd, args) → { ok: true, ... } | { ok: false, error }   // EŞZAMANLI
driver.onServerMessage(evt, text)   // her WS olayı (SDK'dan önce)
driver.onDisconnected()             // Voxnup WS koptu: sunucu botu sesten zaten çıkardı
driver.dispose()                    // bot durdu
```

Komutlar (`args` SDK'nın gönderdiği nesne, dönüşler C# `BotVoiceSession.Command` ile aynı):

| cmd | args | dönüş |
|---|---|---|
| `join` | `{ roomKey }` | `{ok:true}`; aynı odaya zaten bağlıysa `{ok:true, already:true}`; WS yoksa `{ok:false}` |
| `leave` | | `{ok:true}` ya da `{ok:true, wasConnected:false}` |
| `play` | `{ id, source, volume?, loop }` | `{ok:true}`; bağlı değil/konuşma izni yoksa `{ok:false,error}` |
| `stop`, `pause`, `resume` | | `{ok:true}` |
| `volume` | `{ value }` (0..2) | `{ok:true, volume}` |
| `state` | | `{ok:true, roomKey, connected, joining, canSpeak, playing, paused, source, volume}` |

`ctx.emit` ile verilecek olaylar (SDK bunları Promise'lere ve `onVoiceXxx` olaylarına çevirir):

| type | alanlar | ne zaman |
|---|---|---|
| `ready` | `roomKey, canSpeak` | VoxMan'a katılım (ve izin varsa yayın) tamam → `join` Promise'i çözülür |
| `failed` | `roomKey, reason ('denied'\|'room_full'\|'voxman'...), error` | katılım reddedildi / kurulamadı |
| `start` | `id, source, roomKey` | `play` ile başlayan çalma gerçekten başladı (`id` play'deki id) |
| `end` | `id, source, roomKey, reason ('finished'\|'stopped'\|'error'), error` | çalma bitti |
| `left` | `roomKey, reason ('leave'\|'kicked'\|'lost'\|'disconnected')` | odadan çıkıldı |
| `speak` | `roomKey, canSpeak` | konuşma izni değişti (sahne) |
| `moving` | `roomKey, reason ('moved'\|'afk')` | taşındı; sürücü hedef odaya kendisi katılır |

Sunucu protokolü (C# referansı: Bot Manager `Core/Voice/BotVoiceSession.cs`, `VoxManPublisher.cs`,
`JanusClient.cs`; sunucu: Voxnup `_websocket-node/src/services/BotVoice.js`):

- Gönder: `bot_voice_join {room_id}` → yanıt `bot_voice_ready {room_id, can_speak, bitrate, url, janus_room, pin, display}`
  ya da `bot_voice_failed {room_id, reason}` ya da hata zarfı `{status:'error', action:'bot_voice_join', message}`.
- VoxMan (Janus videoroom) WebSocket'ine `url` ile bağlan, `janus_room`/`pin`/`display` ile yayıncı olarak katıl;
  katılınca `joined_janus_room {room_key, janus_data}` gönder (sunucu yayıncı kimliğini öğrenir).
  `can_speak` ise Opus yayını başlat (STUN `stun:stun.l.google.com:19302`, TURN yok).
- Konuşurken periyodik `voice_activity {room_id}`; çıkışta `leave_room {room_id}`.
- Dinle: `kicked_from_janus`, `afk_kicked` (bekleyen katılım yoksa → `left/kicked`), `voice_speak_denied`,
  `stage_demoted`, `stage_promoted` (→ `speak`), `voice_moved`, `afk_moved` (→ `moving` + yeni odaya `join`).
- Ses biçimi (C# `VoiceFormat`): 48 kHz mono Opus, 20 ms çerçeve, bit hızı `bitrate` (varsayılan 96 kbps).
  `bot_voice_ready` ayrıca `stage` alanı taşır. Kaynaklar:
  dosya (`mediaRoot`'a göre), http(s) (internet radyosu dahil); MP3/Ogg/WAV yerleşik, diğerleri ffmpeg ile.

Testler: sürücü olmadan da `test/` geçmeli; sürücü testleri sahte bir Janus ile ayrı dosyada.

## `@voxnup/bot/discord` (discord.js uyum modülü)

Şimdilik `lib/discord/index.js` içe aktarılınca `VOXNUP_NOT_IMPLEMENTED` hatası fırlatır. Yerine konacak modül:

- Giriş noktaları hazır: `package.json` `exports["./discord"]` → `lib/discord/index.js` (CJS) ve
  `lib/discord/index.mjs` (ESM, CJS'yi yeniden dışa aktarır); tipler `types/discord.d.ts`.
- Önerilen yapı: `Client` içeride bir `VoxBot` örneği tutar (`slashSync: false`, komutları
  `REST.put(Routes.applicationCommands...)` taklidinde `bot.registerCommands` ile kaydeder).
  `client.login(token)` verilen token'ı yok sayıp `VOXNUP_API_KEY`/`VOXNUP_TOKEN` (Bot Manager verir) ile
  `bot.login()` çağırır.
- Olaylar: `bot.on('message' | 'interaction' | 'ready' | 'messageEdited' | 'messageDeleted' | 'addedToChannel' | ...)`
  ya da daha düşük seviye için `getHost(bot).on('raw', ...)`. Slash için `onInteraction` yerine her komut
  `bot.command(ad, { slash: true, options }, ...)` ile de kaydedilebilir.
- Gönderim: `bot.sendMessage(text, roomKey, { embeds })`, etkileşim yanıtı `ctx.reply/defer/followUp`;
  ham işlem gerekirse `getHost(bot).sendAction(...)`.
- Eşleme kuralları (nesne biçimleri, ID eşleme, slash dönüşümü, izin eşlemesi) Voxnup `d940b2e1`'de
  kaldırılan sunucu katmanında ve Bot Manager `feat/discord-compat` (952ac6c) Jint kılıfında.
- Desteklenmeyen API: `throw new Error("Voxnup'ta henüz desteklenmiyor: X")`.
