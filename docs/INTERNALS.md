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
   └─ lib/voice/              ses sürücüsü (webrtc.js: werift + Opus; BotVoiceSession)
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
| `__h_upload(id, roomKey, files, mode)` (isteğe bağlı) | `lib/files.js` `loadFiles` + `/api/v1/uploadAttachment` (mode `''`) ya da `/api/v1/attachments` (mode `'v1'`, ek kimliği döner) → `dispatch('upload', {id, result})` | AttachmentUploader (aynı iki uç) |
| `__h_notify(kind, json)` (isteğe bağlı) | `'ready'`: bağlantı hazır, protokol belli (`{protocol, user, sessionId, intents, capabilities, limits}`) → `host.protocol`, `host.apiInfo`, `ready` olayı | yok (BM kendi `ActionPolicy`'siyle ready'yi okur) |

`dispatch` türleri: `connected`, `ws` (ham WS metni), `disconnected` (`{reason}`), `timer`, `fetch`, `avatar`,
`voice`, `upload`, `stop`.

Bot protokolü istekleri (`bot_channels_get`, `channel_members_get`, `room_messages_get`, `channel_member_kick` /
`_ban` / `_unban`, `channel_bans_get`) SDK'da `botRequest` ile `req_id` (`q<sıra>`) taşır; yanıt işlemleri
`bot_channels`, `channel_members`, `room_messages`, `channel_bans`, `channel_moderation_result`
(`{req_id, ok, ...}`), hata zarfı aynı işlemin en eski bekleyenini reddeder, 15 sn zaman aşımı. Bot Manager'ın
C# `AllowedActions` listesinde bu işlemler henüz yok: orada `__h_send` false döner ve SDK açık hatayla reddeder. Olay sırası Bot Manager'la aynıdır: `connected` → `ws` (hoş geldin, `user_data`).

### Bot API v1 (SDK içinde)

`connected`'dan sonra sunucunun karşılaması (`user_data`, kimlik doğrulandı) beklenir, ardından SDK `hello {bot_api:1, intents,
locale, library, req_id}` gönderir (`this.protocol = 'v0'` göndermez; karşılama 2 sn'de gelmezse yine gönderilir). Eski
sunucular kimlik doğrulanmadan gelen kareyi sessizce atıyordu: hello'yu hemen yollamak 5 sn bekleyip v0'a düşürüyordu.
Önceki oturumun ready'si `features`'ta `resume` ilan ettiyse hello'ya `resume {session_id, seq}` eklenir (ops.md §15):
sonuç `{resumed:true}` ise kaçan olaylar özgün seq'leriyle ve `resumed` olayı gelir, önbellek korunur; değilse sunucu
yeni oturum açar (`ready.invalid_session.reason`), önbellek baştan kurulur. Hata dönmez. Durum: `negotiating` →
`v1` (hello sonucu `bot_api:1`) ya da `v0` (hata zarfı `{status:'error', action:'hello'}`, `ok:false` ya da
`helloTimeoutMs`/5 sn yanıtsız). Bot bir kez v1 oturumu kurduysa (`proto.everV1`) v0'a hiç geçilmez: yanıtsız ya da
hatalı hello'da (devam hello'su dahil) önbellek bırakılır, `resume`'suz yeni hello gönderilir (`retryHello`: ilk deneme
hemen, sonra 1, 2, 4… en çok 30 sn bekleyerek). Hazır olmak artık `user_data` değil, protokolün belli olmasıdır (`connectionReady`;
v0'da bekletilen `user_data` ile, v1'de hello sonucuyla). Müzakere sürerken çağrılan yöntemler (`onProto`) bekler.

- İstek: `request(op, data)` → `__h_send(op, JSON{...data, req_id:'r<n>'})`; host'lar v1 adlarında (`hello`,
  noktalı ad) `req_id`'yi zarfa taşır: `__act:{"action","req_id","data"}`. Yanıt `{operation:'result', req_id, ok,
  data|error}`; hata `VoxApiError`. `rate_limited` (3), `slow_mode` (1), `unavailable` (1, `retry_after_ms` varsa)
  `retry_after_ms` kadar bekleyip yeniden gönderilir (en çok 30 sn). İstek zaman aşımı 15 sn.
- Olay: `{operation:'event', t, seq, d}`; sıra atlarsa uyarı. `createLegacy()` v1 olayını eski kare(ler)e çevirir
  (`message.created` → `new_message`, `voice_state.updated` → `user_joined/leaved_to_room`/`user_voice_state` ...);
  SDK'nın olay hattı ve discord katmanı (`host.on('raw')`) bu kareleri görür. Yalnız v1'de olanlar (`interaction.created`
  bileşen/modal/otomatik tamamlama, `member.updated`, `thread.*`, `pin.updated`) ayrıca işlenir.
- Eski yöntemler `onProto(v1, v0)` ile ikiye ayrılır; v1-yalnız yöntemler v0'da `VoxApiError('not_supported')`.
  Oda anahtarı verilen eski çağrılar (timeoutUser, moveUser...) kanalı ready/kanal önbelleğinden bulur.
- Ses: v1'de sunucu `features`'ta `voice.signalling` ilan ederse SDK sürücüye `join {signalling:'v1'}` der;
  sürücü (`lib/voice/webrtc.js`, Bot Manager `BotVoiceSession.cs`) `voice.join` sonucundaki `server
  {url, room, pin, display, bitrate}` ile VoxMan'a katılır, `voice.connected {publisher_id, private_id}`,
  `voice.activity`, `voice.leave` gönderir; `voice.disconnected` / `voice.move_requested` /
  `voice.speak_updated` olaylarını izler. Bot Manager bu istekleri `host:voice-` önekli req_id'yle kendisi
  yollar (SDK bu sonuçları yok sayar). İlan yoksa (ya da eski `voice.legacy_signaling` de yoksa) `voice.join`
  v1'de `not_supported` ile reddeder.
- İzin listesi (`lib/action-policy.js`, Bot Manager `ActionPolicy.cs`): v0 sabit liste; v1'de ready'nin
  `capabilities.ops`'u eksi `dev.*`, `admin.*`, `self.delete`, `denyOps`. Oturum sürdüyse (`resumed:true` sonucu ya da `resumed` olayı) önceki ops geri gelir.
- `VoxApiError` Node'da bütün çekirdeklerde aynı sınıftır (`loader.js` ilk çekirdeğin sınıfını `__voxnup_shared` ile verir).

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
host.on('raw', (evt, text) => {})       // her WS olayı (JSON), SDK'dan ÖNCE; v1'de eski kare biçimine çevrilmiş
host.on('v1', (evt) => {})              // ham v1 olayı ({operation:'event', t, seq, d})
host.protocol, host.apiInfo             // 1|0, ready bilgisi
host.request(op, data)                  // v1 isteği (SDK hattı: req_id, yeniden deneme, VoxApiError)
host.on('connected', ({ count }) => {})
host.on('disconnected', ({ reason }) => {})
host.on('ready', ({ reconnected, protocol }) => {})   // her bağlantıda, protokol belli olunca
host.on('stopped', () => {})
host.meta          // { botName, userKey, nickname, username, owners, connectCount, ... }
host.log(level, text)
host.options       // çözülmüş seçenekler (apiBaseUrl, wsUrl, stateDir, ...)
host.isConnected, host.status
host.creds         // { apiKey, token } (login'den sonra) — REST çağrıları için
host.cookieHeader  // oturum çerezi (REST için)
await host.uploadAttachments(roomKey, files) // → [{file_id, file_name_real, file_size, file_type}] (msg_send data.files)
```

## Ses sürücüsü (bot sesi, werift + Opus)

SDK'nın `this.voice` API'si (join/play/stop/pause/resume/setVolume/state) iki host'ta aynıdır; Node'daki
sürücü `lib/voice/webrtc.js` (Bot Manager `BotVoiceSession.cs` karşılığı). Dosyalar:

| Dosya | İş | C# karşılığı |
|---|---|---|
| `webrtc.js` | `createVoiceDriver`: komutlar, sunucu olayları, katılım/ayrılma durumu (nesil sayacıyla eski bağlantının geç olayları ayıklanır) | `BotVoiceSession` |
| `voxman.js` | `VoxManClient` (VoxMan WS sinyalleşmesi, 25 sn keepalive), `VoxManPublisher` (werift yayıncı, RTP, veri kanalı) | `JanusClient`, `VoxManPublisher` |
| `player.js` | `VoicePlayer` (çözücü döngüsü + 20 ms gönderici), `OpusFrameEncoder` | `VoicePlayer`, `OpusFrameEncoder` |
| `format.js` | `Resampler`, `PcmFramer`, `FramePacer`, sabitler (bağımlılıksız) | `AudioPipeline.cs` |
| `sources.js` | `openSource` (dosya/HTTP akışı → mono PCM), `WavDecoder`, kum havuzu, ffmpeg | `AudioSources.cs` |
| `deps.js` | ses paketlerinin tembel yüklenmesi, kurulum ipucu | — |
| `index.js` | sürücü seçimi (`voice.driver` > `webrtc.js` > boş sürücü) | — |

**Bağımlılık kararı:** `werift` (WebRTC, saf TS), `opusscript` (libopus WASM), `mpg123-decoder` ve
`@wasm-audio-decoders/ogg-vorbis` (WASM, yalnız ESM → dinamik `import()`). Hepsi `optionalDependencies`:
`npm install` varsayılan olarak kurar (~35 MB; çoğu werift + onun `mediabunny` bağımlılığı), derleme aracı
gerekmez, platform farkı yok. Yalnız `voice.join` (werift + opusscript) ve `play` (çözücüler) anında `require`
edilirler; `npm install --omit=optional` ile kurulmamışlarsa `join` kurulacak paketleri söyleyen
`{ok:false, error}` döner, kütüphanenin geri kalanı etkilenmez.

**Zamanlama:** Node tek iş parçacığı; gönderici `setTimeout` ile mutlak çizelgeye göre uyanır
(`FramePacer`: start + n·20 ms; geç uyanınca vadesi gelen çerçeveler hemen gider, 200 ms'den çok
geride kalınırsa çizelge sıfırlanır). Kuyruk boşalırsa (ağ takıldı) ya da duraklatılırsa, yeniden
başlarken çizelge sıfırlanır (patlama olmaz). Kuyruk ~1 sn (50 çerçeve); çözücü kuyruk doluyken
okumayı bekler, böylece dosya ve radyo gerçek zamanlı hızda okunur. RTP sıra/zaman damgası
yayıncıda tutulur (her pakette +1 / +960); werift SSRC ve yük türünü kendisi yazar.

**Yeniden örnekleme:** Lanczos (a=8), aşağı örneklemede kesim hedef Nyquist'e çekilir; ağırlıklar 512 alt
konum için önceden hesaplanır (örnek başına `sin` çağrılmaz). Konum çıkış sayacından hesaplanır, hata birikmez.

**VoxMan teklifi:** yalnız gönderen ses (Opus PT 111, `minptime=10;useinbandfec=1;stereo=0`) + `JanusDataChannel`,
`bundlePolicy: max-bundle`. werift `setLocalDescription`'da adayları toplayıp SDP'ye koyar; `publish`
bu SDP ile gider, ardından trickle `{completed:true}`. Janus adayları yanıtta verir.

**Bilinen sınırlar:** HLS ve çalma listesi (.m3u/.pls) yok; ffmpeg ağ akışını stdin'den alır (yerel ağ
kuralı aşılamasın diye), bu yüzden geri sarma isteyen biçimler (MP4/M4A) yalnız dosyadan çalar. TURN yok.
`driver.stats` (`{packetsSent, bytesSent, publishing}`) tanılama içindir, belgelenmez.

**Takma:** `lib/voice/webrtc.js` dosyası `createVoiceDriver` dışa aktardığı için kendiliğinden kullanılır.
Kullanıcı kendi sürücüsünü `new VoxBot({ voice: { driver: fabrika, ...ayarlar } })` ile de verebilir.
Sürücü seçenekleri (`ctx.options` = kullanıcının `voice` nesnesi): `stunServers`, `ffmpegPath`,
`blockPrivateNetworks` (varsayılan `fetch.blockPrivateNetworks`), `sandbox` (varsayılan `true`: dosyalar `mediaRoot` dışına çıkamaz).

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

Testler: `test/voice.test.js` (ses paketleri yoksa ilgili testler atlanır). Uçtan uca testte sahte VoxMan
(Janus WS protokolü + werift yanıtlayıcı) yerel makinede çalışır: teklif SDP'si, `joined_janus_room`, 46–52 RTP paketi/sn,
ardışık sıra numarası, +960 zaman damgası, ~20 ms aralık, Opus çözülünce 440 Hz, `updateSpeaking` 1→0, çıkışta VoxMan `leave`.
Canlı deneme (beta): bot hesabıyla odaya katıl, radyo çal, `getHost(bot).voiceDriver.stats` ile giden paketleri
ve `trace` günlüğünde VoxMan `webrtcup` / `media audio alıyor` olaylarını izle.

## `@voxnup/bot/discord` (discord.js uyum modülü)

Giriş: `package.json` `exports["./discord"]` → `lib/discord/index.js` (CJS), `lib/discord/index.mjs` (ESM, aynı
CJS nesnesini yeniden dışa aktarır; yeni dışa aktarım eklenince index.mjs'deki ad listesine de eklenmeli,
`test/discord.test.js` ESM testi eksiği yakalar), tipler `types/discord.d.ts`.

Dosyalar:

- `client.js` — `Client` (EventEmitter). İçeride `new VoxBot({ slashSync: false, autoDefer })` ve onun host'u.
  Voxnup olaylarını SDK'dan önce gelen `host.on('raw')` ile okur (`new_message`, `message_edited`,
  `delete_message`, `update_message`, `reaction_added`, `typing_start`, `user_joined_to_room` /
  `user_leaved_to_room`, `bot_added_to_channel`, `channel_member_joined`, `user_activity`, hata zarfları).
  Slash etkileşimleri SDK'nın `bot.on('interaction', ctx)` kancasından gelir (tanımsız komutu SDK reddetmesin
  diye); yanıtlar `ctx.reply/defer/followUp` ile. Olaylar `_dispatch` zinciriyle sırayla yayınlanır (izin ön
  yüklemesi beklenirken sonraki olay öne geçmez). Dinleyici hataları süreci düşürmez ('error' ya da konsol).
- Gönderim SDK'nın `sendMessage`'ı yerine kendi hattından: `msg_send` + `data.temp_id`; kendi
  `new_message`/`message_edited` olayındaki temp_id ile çözülür, `msg_send_failed` ve `action: 'msg_send'` hata
  zarfı sıradaki bekleyeni (FIFO) reddeder. Yanıt alıntısı `data.quotation_message_key`, `tts` → `/tts ` öneki.
  Discord işaretleri `_convertMarkup` ile çevrilir (kod blokları korunur).
- Diğer istekler `_request(action, data, { op, match })`: beklenen olay gelince çözülür; aynı işlemin hata zarfı
  reddeder; op yoksa kısa süre sonra null ile çözülür. `get_member_perms`/`timeout_user`/`remove_timeout`
  kanal anahtarıyla (`channel_key`) gönderilir.
- `structures.js` / `managers.js` — discord.js yapıları ve yöneticileri; tüm sunucu işi `client._xxx`
  yardımcılarına gider. Desteklenmeyenler `util/errors.js` `unsupportedMethods/Getters` ile tanımlanır.
- `builders.js` — `EmbedBuilder` (çekirdek `lib/embed.js` üstüne), `SlashCommandBuilder`, `toVoxnupCommand` /
  `fromVoxnupCommand`, desteklenmeyen kurucular.
- `rest.js` — `REST` + `Routes`; yalnız `/applications/:id[/guilds/:gid]/commands[/:cid]` yolları. Sırayla kendi
  Client'ı (`client.rest`), süreçteki hazır Client, yoksa geçici Client (login → işlem → destroy).
- `util/snowflake.js` — kimlik eşlemesi: `BASE + sha1("tür:anahtar")[ilk 52 bit] * 16 + etiket`
  (`BASE` = 2026-01-01'in Discord epoch'u; etiketler: user 1, guild 2, channel 3, role 4, message 5,
  command 7, interaction 8, emoji 9, application 10). `IdRegistry` kimlik → anahtar tablosu; user/guild/
  channel/role/emoji/command türleri `<stateDir>/discord-ids/<botAnahtarı>.json`'a 2 sn gecikmeli, atomik
  yazılır. Sayı olmayan girdi ham Voxnup anahtarı sayılır.
- `util/bitfield.js` — `PermissionFlagsBits` ↔ Voxnup izinleri (`PERM_TO_VOXNUP`), `fromVoxnup` (sahip/yönetici:
  tümü, üye değil: hiçbiri), `toVoxnupPerm` (slash `required_perm` tek izin; karşılıksız → `administrator` + uyarı).

Sunucu kısıtları (tasarımı belirleyen):

- Kanallar `ready` öncesi `bot_channels_get` ile yüklenir (`_loadGuilds`, en çok 8 sn;
  sunucu desteklemiyorsa önbellekler eskisi gibi olaylardan ve kalıcı kimlik tablosundan dolar). `_applyGuild`
  rolleri, kategorileri (`GuildCategory`), odaları (`_info`), konu başlıklarını ve botun kendi üye kaydını kurar;
  yeniden bağlanınca ve `bot_added_to_channel`'da tekrar çağrılır.
- Üye listesi `channel_members_get` (sayfa 1000, `after` imleci), geçmiş `room_messages_get` (en çok 100),
  atma/yasaklama `channel_member_kick/ban/unban` + `channel_bans_get`. Sunucu tarafı Discord'a özgü hiçbir şey
  bilmez; çeviri burada.
- `user_joined_to_room` yalnız kanalı izleyenlere gider: `GuildVoiceStates` intent'i verilirse bilinen
  kanallar için `watch_channel` gönderilir. Kanaldan çıkış `channel_member_left` (`kind`: leave/kick/ban,
  denetim kaydı izni yoksa null) → `guildMemberRemove` (+ ban'da `guildBanAdd`; bot kendisiyse `guildDelete`).
- Tepkiler `message_reaction` (görebildiği odalardaki her mesaj; kim, hangi emoji, eklendi mi) ile gelir.
  Eski sunucularda `reaction_added` (yalnız mesaj sahibine) ve `update_message` farkı yedektir: 300 ms beklenir,
  bu arada `message_reaction` görüldüyse yedek susar (çift olay yok). `addEmoji` emoji tablosu anahtarı ister;
  unicode → anahtar eşlemesi `message_reaction` / `update_message` satırlarından öğrenilir (kalıcı tabloda
  `emoji` türü, `u:<anahtar>`).
- Dosya ekleri: `files` önce `host.uploadAttachments` ile yüklenir, sonra `msg_send` `data.files`. Sunucu
  uzantıyı istemci dosya adından alır (engelli uzantı listesiyle), MIME'dan değil: uzantısız ada türden uzantı eklenir.
- Aynı bot için ikinci WS bağlantısı diğerini düşürmez, ama `interaction_create` tüm bağlantılara gider:
  canlı denemede `autoDefer: false` + boş `interactionCreate` dinleyicisi kullanın.

Testler: `test/discord.test.js`, sahte sunucu `test/helpers/discord-fake.js` (FakeVoxnup + düzenleme →
`message_edited`, kanal anahtarlı `member_perms`, zaman aşımı, silme, tepki, komut kaydı/okuma).
