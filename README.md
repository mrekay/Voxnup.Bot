# @voxnup/bot

Voxnup botlarını **Node.js ile** yazmak için resmi kütüphane. Bot Manager'daki SDK'nın aynısı (aynı
çekirdek dosya), ama gerçek Node'da: npm paketleri, çok dosyalı projeler, TypeScript, kendi
sunucun ve araçların.

> Durum: `1.0.0-beta.1`, npm'de yayında ([@voxnup/bot](https://www.npmjs.com/package/@voxnup/bot)).

[English](#english) aşağıda.

## Kurulum

```bash
npm install @voxnup/bot
```

Node 18 ya da üstü gerekir. Zorunlu tek bağımlılık `ws`; bot sesi paketleri isteğe bağlı (aşağıda "Bot sesi").

## Hızlı başlangıç

Bot Manager'daki sınıf biçimi aynen geçerli:

```js
const { VoxBot } = require('@voxnup/bot');

class Zar extends VoxBot {
    constructor() {
        super();
        this.name = 'zar';
        this.prefix = '!';
        this.command('zar', {
            description: 'Zar atar',
            options: [{ name: 'yüz', type: 'integer', min: 2, max: 100 }], // "/" menüsüne de kaydedilir
        }, (ctx) => {
            const n = Number(ctx.isInteraction ? ctx.options['yüz'] : ctx.args[0]) || 6;
            return ctx.reply(`🎲 ${Math.floor(Math.random() * n) + 1}`);
        });
    }
    onReady(info) { console.log('Hazırım:', info.user.displayName); }
}

new Zar().login(); // VOXNUP_API_KEY ve VOXNUP_TOKEN ortam değişkenlerinden
```

Sınıf yazmadan da olur:

```js
const { VoxBot } = require('@voxnup/bot');

const bot = new VoxBot({ name: 'ping', prefix: '!' });
bot.command('ping', (ctx) => ctx.reply('pong'));
bot.on('message', (text, user, roomKey, channelKey, msg) => {
    if (msg.mentionsMe) msg.reply(`Efendim ${user.displayName}?`);
});
bot.login({ apiKey: process.env.VOXNUP_API_KEY, token: process.env.VOXNUP_TOKEN });
```

ESM de çalışır: `import { VoxBot, EmbedBuilder } from '@voxnup/bot';`. TypeScript tipleri pakette.

## Kimlik ve ortam

Token ile API anahtarını koda yazma. Öncelik sırası:

1. `bot.login({ apiKey, token })`
2. `new VoxBot({ apiKey, token })`
3. Ortam değişkenleri `VOXNUP_API_KEY` ve `VOXNUP_TOKEN`. Bot Manager Node botlarına bunları kendisi verir.

| Ortam değişkeni | Anlamı |
|---|---|
| `VOXNUP_API_KEY`, `VOXNUP_TOKEN` | Kimlik (`VOXNUP_BOT_TOKEN` da olur) |
| `VOXNUP_ENV` | `prod` (varsayılan) ya da `beta` |
| `VOXNUP_API_BASE_URL`, `VOXNUP_WS_URL` | Adresleri elle ver (`VOXNUP_ENV`'den önce gelir) |
| `VOXNUP_OWNERS` | `ownerOnly` komutlarını kullanabilecek kullanıcı anahtarları (virgülle) |
| `VOXNUP_STATE_DIR` | Kalıcı hafıza klasörü (varsayılan `./states`) |
| `VOXNUP_LOG_LEVEL` | `trace`, `info` (varsayılan), `warn`, `error`, `silent` |

Adresler: prod `https://voxnup.com` + `wss://ws.voxnup.com`, beta `https://beta.voxnup.com` + `wss://beta-ws.voxnup.com`.

## Seçenekler

Kurucuya ya da `login()`'e verilir. Hepsi isteğe bağlı.

| Seçenek | Varsayılan | Anlamı |
|---|---|---|
| `name`, `version`, `description`, `prefix` | | Bot alanları. Alt sınıfta `this.name = ...` ile de verilir |
| `apiKey`, `token` | ortam | Kimlik |
| `env` | `prod` | `beta` ise beta adresleri |
| `apiBaseUrl`, `wsUrl` | prod | Adresler |
| `owners` | `[]` | Bot sahipleri (kullanıcı anahtarları) |
| `stateDir` | `./states` | Hafıza: `<stateDir>/<bot>/<dosya>.json` |
| `assetsDir` | çalışma klasörü | `setAvatar('avatar.png')` gibi göreli yolların kökü |
| `logger` | konsol | `(level, message, botName) => {}`, console/pino benzeri nesne ya da `false` |
| `logLevel` | `info` | `trace` gelen/giden WS çerçevelerini de yazar |
| `rateLimit` | 5 sn'de 5 mesaj, sıra 50 | `{ messagesPerWindow, windowSeconds, maxQueuedMessages }` |
| `reconnect` | 1 sn → 30 sn | `{ initialDelayMs, maxDelayMs }` |
| `fetch` | 15 sn, 2048 KB, yerel ağ kapalı | `{ timeoutSeconds, maxResponseKb, blockPrivateNetworks }` |
| `voice` | | Bot sesi: `{ stunServers, ffmpegPath, blockPrivateNetworks, sandbox, driver }` (aşağıda) |
| `handleSignals` | `true` | Ctrl+C / SIGTERM'de botları düzgün kapatır |
| `slashSync`, `autoDefer` | | SDK'daki anlamıyla |
| `protocol` | `auto` | `auto`: Bot API v1 (sunucu desteklemiyorsa 5 sn sonra eski protokol; bir kez v1 konuşan bot eski protokole hiç inmez, kopunca yine v1'le bağlanır); `v0`: hep eski protokol |
| `intents`, `locale` | sunucu varsayılanı + `typing`, `tr` | Bot API v1: gelecek olay grupları, hata metinlerinin dili |
| `helloTimeoutMs`, `denyOps` | 5000, `[]` | v1 el sıkışma bekleme süresi; sunucu ilan etse de yasak v1 işlemleri |

## API

API, Bot Manager SDK'sıyla aynıdır. Tam liste `types/index.d.ts`'te, ayrıntılı anlatım Bot Manager'ın
`docs/BOT-GELISTIRME.md` belgesinde. Kısaca:

- **Komutlar:** `this.command(ad, { description, usage, aliases, cooldown, ownerOnly, perm, minArgs, allow, hidden }, ctx => ...)`.
  Sohbette `/botadi:komut` ya da `prefix` + komut. Yardım listesi kendiliğinden: `/botadi:yardim`.
- **Slash komutları:** `options` ya da `slash: true` verilen komut bağlanınca "/" menüsüne kaydedilir.
  `ctx.isInteraction`, `ctx.options`, `ctx.get(ad)`, `ctx.reply(metin, { ephemeral })`, `ctx.defer()`, `ctx.followUp()`.
  2 sn'de yanıt vermeyen işleyici kendiliğinden ertelenir (`autoDefer: false` ile kapanır).
- **Embed'ler:** `sendMessage(metin, roomKey, { embeds })`, `ctx.reply({ content, embeds, ephemeral })`,
  `msg.reply(metin, { embeds })`. En çok 10 embed; yalnız embed'li mesajda metin `''` olabilir. Kanal
  odasında botun "Bağlantı Yerleştir" izni gerekir. `EmbedBuilder` yardımcıdır:
  ```js
  const { EmbedBuilder } = require('@voxnup/bot');
  ctx.reply({ embeds: [new EmbedBuilder().setTitle('Skor').setColor('Voxnup').addFields({ name: 'Ayşe', value: '12', inline: true })] });
  ```
- **Mesajlaşma:** `sendMessage`, `sendDirectMessage`, `editMessage`, `deleteMessage`, `startTyping`/`stopTyping`.
- **Dosya ekleri:** `sendMessage(metin, roomKey, { files: ['rapor.pdf', 'https://.../a.png', buffer, { name: 'not.txt', data: 'metin' }] })`.
  En çok 10 dosya, her biri 50 MB; önce REST ile yüklenir (`/api/v1/uploadAttachment`), kanal odasında
  "Dosya Ekle" izni gerekir. Göreli yollar `assetsDir`'e göredir. Gelen mesajın ekleri `msg.files`
  (`{ name, size, contentType, url }`). Bot Manager 3.0 botları da dosya gönderir; orada yollar `bots/`
  klasörüne göredir.
- **Kanallar, üyeler, geçmiş:** `getChannels()` / `getChannel(kanal)` (görebildiği odalar, kategoriler, konu
  başlıkları, roller, botun izinleri, üye sayısı), `getMembers(kanal, { limit, after })` (sayfalı; "Kanal
  Bilgilerini Görüntüle" izni), `getMember`, `getAllMembers`, `getMessages(oda, { limit, before | after | around })`
  (en yeniden eskiye; "Mesaj Geçmişini Oku" izni), `getMessage(oda, mesaj)`.
- **Olaylar:** `onReady`, `onMessage`, `onInteraction`, `onAddedToChannel`, `onMemberJoined`, `onMemberLeft`
  (ayrılma/atılma/yasaklanma), `onRemovedFromChannel`, `onReactionAdd` / `onReactionRemove` (görebildiği odalardaki
  her mesaj), `onMemberTimedOut`, `onServerError`, `onDisconnected`, `onReconnected`, `onStop`, `onError`...
  Ya da `bot.on('message', fn)`.
- **Moderasyon:** `timeoutUser(roomKey, userKey, saniye, sebep)`, `removeTimeout`, `moveUser`, `kickFromRoom`, `deafenUser`,
  `kickMember(kanal, kullanıcı)`, `banMember(kanal, kullanıcı, sebep)`, `unbanMember`, `getBans(kanal)`. Atma ve
  yasaklama arayüzdeki kurallarla aynıdır: "Üyeleri At" / "Üyeleri Engelle" izni ve kişiden yüksek rol; denetim
  kaydına yazılır. Yetki yoksa Promise hata metniyle reddeder.
- **Yetkiler:** `getMemberPerms(roomKey, userKey)`, `hasPerm(ctx, 'manage_messages')` (10 sn önbellek).
- **Kalıcı hafıza:** `getState`, `setState(anahtar, değer, hemenYaz)`, `deleteState`, `stateKeys`, `saveState`.
  Dosya biçimi Bot Manager'la aynı: `states/<bot>/` klasörü olduğu gibi taşınabilir.
- **HTTP:** `this.fetch(url, { method, headers, body, auth })` → `{ ok, status, text, json, error }`; hiç reddetmez,
  yerel ağa (localhost, 10.x, 192.168.x...) gitmez. Node'un kendi `fetch`'i de serbest.
- **Avatar:** `setAvatar('avatar.png' | 'https://...' | 'data:image/png;base64,...')`, `removeAvatar()`. 10 dakikada 2 değişiklik.
- **Zamanlayıcılar:** `every(ms, fn)`, `after(ms, fn)`, `cancel(id)`; bot durunca temizlenir.
- **Node'a özgü:** `login()`, `stop()` (= `destroy()`), `status`, `connected`.
- **Bot API v1:** bağlanınca `hello` gönderilir; sunucu v1 konuşursa (`bot.apiVersion === 1`) şunlar açılır,
  eski sunucuda `VoxApiError` (`code: 'not_supported'`) ile reddeder, geri kalan her şey eskisi gibi çalışır:
  - Düğme ve seçim menüsü: `sendMessage({ content, components: [new ActionRowBuilder().addComponents(new ButtonBuilder()...)] })`,
    `bot.component('oy', ctx => ctx.update(...))` (tam ad, `önek:` ya da RegExp), `ctx.values`, `deferUpdate()`.
  - Kullanıcı / rol / oda / "kullanıcı ya da rol" menüleri: `UserSelectMenuBuilder`, `RoleSelectMenuBuilder`, `RoomSelectMenuBuilder`,
    `MentionableSelectMenuBuilder` (listeyi Voxnup doldurur); seçimde `ctx.selectedUsers` / `selectedMembers` / `selectedRoles` / `selectedRooms`.
    Slash seçeneklerinde `mentionable` ve `attachment` tipleri (`ctx.get()` üye/rol ya da `{ id, filename, size, content_type, url }`).
  - Formlar: `ctx.showModal(new ModalBuilder().setCustomId('f').setTitle('...').addComponents(new TextInputBuilder()...))`,
    `bot.modal('f', ctx => ctx.field('alan'))`.
  - Alt komutlar ve gruplar (`type: 'subcommand' | 'subcommand_group'`, `ctx.subcommand`, `ctx.subcommandGroup`),
    `nameLocalizations`, `requiredPerms`, otomatik tamamlama (seçenekte `autocomplete: ctx => [...]`),
    bağlam menüsü (`bot.contextMenu('user' | 'message', 'Ad', ctx => ctx.targetUser ...)`).
  - Üye/kanal yönetimi: `addRole` / `removeRole`, `setNickname`, `timeoutMember`, `createDM`, `react` (`msg.react`),
    konu başlıkları, `createRoom` / `editRoom` (izin kayıtlarıyla), `setPermissionOverwrite`, `createRole` / `reorderRoles`,
    `pinMessage` / `getPins`, `createInvite`, `createWebhook`, `getAuditLog`, `deleteMessages` (toplu), `clearReactions`,
    `getReactionUsers`, `searchMembers`, `getEmojis`. Ham işlem: `bot.request('op', data)`.
  - Yerleşik anketler: `sendMessage({ poll: { question, answers: ['A', { text: 'B', emoji: '🍕' }], multiple, durationHours } })`
    ya da `new PollBuilder().setQuestion('?').addAnswers('A', 'B').setDuration(24)`. Soru 300, 2-10 şık (55 karakter),
    süre 1/4/8/24/72/168 saat; anket tek başına gider (metin, embed, dosya, bileşen olmaz). `msg.poll`
    (`answers[{ id, text, count }]`, `closed`, `totalVoters`), `endPoll(mesaj)` / `msg.endPoll()` (kendi anketi ya da
    Mesajları Yönet), `getPollVoters(mesaj, şıkId)`. Olaylar (`polls` intent'i, varsayılan açık): `pollVote`,
    `pollVoteRemove` (şık başına; oy değişince önce kaldırılan), `pollEnd` (erken bitirme). Bot oy veremez.
  - Olaylar: `messagesDeleted` (toplu silme), `reactionsCleared`, `stageUpdate`; `intents`'e `'presence'` eklenirse
    `presenceUpdate`, `'moderation'` eklenirse `automodTrigger` ve `auditLogEntry`. `bot.apiInfo.application`: geliştirici kaydı.
  - Hatalar `VoxApiError { code, message, details, retryAfterMs }`; hız sınırında SDK bekleyip en çok 3 kez dener.
    Kopan bağlantıda oturum sürdürülür (`hello` + `resume`), kaçan olaylar gelir. Dosyalar `/api/v1/attachments` ile yüklenir.
  - Bot sesi v1'de de çalışır (sunucu `voice.signalling` ilan eder); `protocol: 'v0'` gerekmez.

Örnekler `examples/` klasöründe: `ping.js`, `zar-slash.js`, `embed.js`, `moderasyon.js`, `anket.js` (düğme, form, alt komut).

### Hız sınırı

İstemci, döngüye giren bir botun hesabını yakmaması için mesajları sınırlar (varsayılan 5 sn'de 5).
Fazlası atılmaz, sıraya girer; sıra 50'yi aşarsa yeni mesaj reddedilir. Bütün giden işlemler tek sıradan
gider, yani bir mesajdan sonra gönderilen işlem onu geçmez. Sunucu ayrıca bağlantı başına 15 anlık,
saniyede ~2,5 mesaja izin verir.

### Bağlantı

Kopunca 1 sn'den 30 sn'ye artan beklemeyle yeniden bağlanır. Sunucu oturumu reddederse önce yeniden
login olur; art arda 3 başarısız login'de bot durur (token yenilenmiş ya da bot silinmiş olabilir).
Ctrl+C ya da SIGTERM gelince `onStop` çalışır, bekleyen mesajlar gönderilir (en çok 2 sn), oturum kapanır
ve hafıza diske yazılır.

## Bot Manager botunu Node'da çalıştırmak

Bot Manager biçimindeki tek dosyalı bot **değiştirmeden** çalışır:

```bash
npx voxnup-bot bots/zar.js --config bots/zar.json          # prod
npx voxnup-bot bots/zar.js --config bots/zar.json --env beta
```

`voxnup-bot` global `VoxBot`'u tanımlar, dosyayı yükler, `globalThis.bot_instance`'ı (ya da `module.exports`
sınıfını/örneğini) bulur ve `bots/<ad>.json`'daki `bot_token`, `api_key`, `owners` ile bağlanır.

Bot dosyasını gerçek bir Node modülüne çevirmek için iki satır değişir:

```diff
+const { VoxBot } = require('@voxnup/bot');
 class Zar extends VoxBot { ... }
-globalThis.bot_instance = new Zar();
+new Zar().login();
```

Farklar:

| | Bot Manager (Jint) | @voxnup/bot (Node) |
|---|---|---|
| Kum havuzu | Var (süre, bellek, komut sınırı; .NET yok) | Yok, tam yetki: `require`, npm, dosya sistemi |
| Global `fetch` | SDK'nın `fetch`'i (`{ ok, text, json }`) | Node'un gerçek `fetch`'i (`Response`). Aynı davranış için `this.fetch` kullanın |
| `setTimeout` / `setInterval` | SDK zamanlayıcıları | Node'unkiler. `this.every/after/cancel` iki yerde aynı |
| `console` | Bot Manager günlüğüne | Node konsoluna (SDK'nın kendi günlüğü `logger` seçeneğine) |
| Kimlik | `bots/<ad>.json` ya da `VOXNUP_<AD>_BOT_TOKEN` | `login()`, `VOXNUP_API_KEY` / `VOXNUP_TOKEN` ya da `--config` |
| `setAvatar('x.png')`, dosya eki yolları | Yalnız `bots/` klasörü | `assetsDir`'e göre (varsayılan çalışma klasörü; `voxnup-bot`'ta bot dosyasının klasörü) |
| Hafıza | `states/<bot>/` | `<stateDir>/<bot>/`, aynı biçim |
| Bot sesi (`this.voice`) | Var | Var, aynı API (werift + Opus; ses paketleri isteğe bağlı) |
| v1 botları (`class voxbot`, VoxBot'u kalıtmayan) | Çalışır | Desteklenmez; `extends VoxBot` gerekir |

## Bot sesi

Bot bir ses odasına katılıp dosya ya da internet radyosu çalabilir. API Bot Manager'la aynı:

```js
const { roomKey, canSpeak } = await bot.voice.join(odaAnahtari); // yetki yoksa / oda doluysa reddeder
await bot.voice.play('https://ornek-radyo.com/canli.mp3', { volume: 0.8 }); // çalma başlayınca çözülür
bot.voice.pause(); bot.voice.resume(); bot.voice.setVolume(1.5); bot.voice.stop();
bot.voice.state;  // { roomKey, channelKey, connected, joining, canSpeak, playing, paused, source, volume }
bot.voice.leave();
bot.on('voiceEnd', ({ reason, channelKey }) => {}); // ayrıca voiceReady, voiceFailed, voiceStart, voiceLeave, voiceSpeakChanged
```

**Birçok kanalda aynı anda.** Kullanıcı tek odadadır; bot ise kanal başına bir ses odasında bulunabilir
(sunucu `voice.multi_channel` ilan eder): tek bir radyo botu birçok kanalda aynı anda çalar. Her kanalın kendi
oturumu (çalıcısı, ses düzeyi, durumu) vardır:

```js
const ses = bot.voice.for(kanalAnahtari);        // o kanalın oturumu
await ses.join(odaAnahtari);                     // aynı kanalda başka odadaysa oraya taşınır; öteki kanallar sürer
await ses.play('https://ornek-radyo.com/canli.mp3');
ses.setVolume(0.5); ses.stop(); ses.leave();     // yalnız bu kanal
bot.voice.sessions;  // [{ roomKey, channelKey, connected, playing, ... }] — botun bütün odaları
bot.voice.leave();   // hepsinden çık
```

`bot.voice` son katılınan odaya gider; tek odalı botlar değişmeden çalışır. `voiceReady`, `voiceEnd`, `voiceLeave`…
olayları `channelKey` taşır. Sunucu `voice.multi_channel` ilan etmiyorsa bot tek odadadır (yeni katılım öncekini
bırakır). Bağlantı kısa süre koparsa (Bot API v1, oturum sürdürülürse) odalar korunur.

- **Kaynaklar:** http(s) adresi (bitmeyen radyo akışları ve yönlendirmeler dahil) ya da dosya.
  MP3, Ogg Vorbis ve WAV yerleşik; diğer biçimler (AAC, M4A, FLAC, Opus...) `ffmpeg` PATH'teyse
  (ya da `VOXNUP_FFMPEG` / `voice.ffmpegPath`). HLS (`.m3u8`) ve çalma listesi dosyaları (`.m3u`, `.pls`) desteklenmez.
- **Dosyalar** `assetsDir`'e göre çözülür ve dışına çıkamaz (`..`, başka yere giden mutlak yol, dışarı bakan
  bağlantı reddedilir). Kapatmak için `voice: { sandbox: false }`.
- **Adresler** `this.fetch` ile aynı kurala uyar: yerel ağ (localhost, 10.x, 192.168.x...) kapalı
  (`fetch.blockPrivateNetworks` ya da `voice.blockPrivateNetworks`).
- Ses 48 kHz mono Opus, 20 ms çerçeve, sunucunun verdiği bit hızında (varsayılan 96 kbps). Çalarken
  web/mobilde "konuşuyor" göstergesi yanar ve bot AFK sayılmaz. Sahne odasında konuşma izni yoksa yalnız dinleyici
  olarak katılır (`canSpeak: false`); sahneye alınınca yayın kendiliğinden başlar. Taşınırsa hedef odaya kendisi geçer.
- Bağlantı: VoxMan'a sıradan bir WebRTC yayıncısı gibi (STUN `stun:stun.l.google.com:19302`, değiştirmek için
  `voice.stunServers`). Dışarıya UDP gerekir; TURN yok.

**Paketler.** Ses saf JS/WASM paketleriyle çalışır, derleme aracı gerekmez: `werift` (WebRTC), `opusscript`
(Opus), `mpg123-decoder` (MP3), `@wasm-audio-decoders/ogg-vorbis` (Ogg). `optionalDependencies` olarak
gelirler: `npm install @voxnup/bot` kurar, ama yalnız `voice.join`/`play` çağrılınca yüklenirler (sesi kullanmayan
botun açılışı yavaşlamaz). Disk alanı (~35 MB) istemiyorsanız `npm install @voxnup/bot --omit=optional`;
o zaman `voice.join` hangi paketlerin kurulacağını söyleyen bir hatayla reddeder.

Örnek: `examples/radyo.js` (`!radyo <adres>`, `!dur`, `!ses 0.5`, `!çık`).

## Discord botunu taşıma

`@voxnup/bot/discord`, discord.js v14 API'sini Voxnup bot protokolünün üstünde taklit eder. Discord için
yazılmış bir bot (çok dosyalı, npm bağımlılıklı, CommonJS ya da ESM) genelde **tek satır** değiştirilerek
Voxnup'ta çalışır:

```js
const { Client, GatewayIntentBits, Events } = require('@voxnup/bot/discord'); // require('discord.js') yerine
// import { Client, GatewayIntentBits } from '@voxnup/bot/discord';           // ESM
```

Voxnup sunucusunda Discord API'si yoktur; tüm çeviri bu modülde yapılır. Discord'da olup Voxnup'ta
karşılığı olmayan her API **`Voxnup'ta henüz desteklenmiyor: …`** hatası verir (sessizce yanlış çalışmaz).
Örnek: `examples/discord/` (rehberdeki gibi `commands/`, `events/`, `deploy-commands.js`).

**Kimlik.** `client.login(token)` Discord token'ını kullanmaz (uyarı verir). Kimlik sırası:
`'voxnup.<apiKey>.<token>'` biçiminde verilen token > `new Client({ voxnup: { apiKey, token } })` >
`VOXNUP_API_KEY` / `VOXNUP_TOKEN`. `voxnup` seçeneğine `VoxBot` seçenekleri de verilir (`env`, `apiBaseUrl`,
`wsUrl`, `stateDir`, `logLevel`...) ve şunlar: `prefetchPermissions` (`auto` | `all` | `interactions` |
`none`), `autoDefer` (varsayılan `true`), `persistIds` (varsayılan `true`). `client.voxnup`, içerideki
`VoxBot`'tur (ses, kalıcı hafıza gibi Voxnup API'leri için).

**Kavramlar.** Discord sunucusu (guild) = Voxnup **kanalı**; Discord kanalı = Voxnup **odası** (metin,
ses, DM, konu başlığı). `deploy-commands.js` kalıbındaki `REST` + `Routes`, Voxnup slash kaydına çevrilir;
aynı süreçte giriş yapmış bir `Client` yoksa geçici bir bağlantı açıp kapatır.

**Kimlik eşlemesi (ID).** Voxnup anahtarları UUID'dir; discord.js kodu ise sayısal snowflake bekler
(`BigInt(id)`, `/^\d{17,20}$/`). Her anahtar, türüyle birlikte (`user:`, `guild:`, `channel:`, `role:`,
`message:`...) SHA-1'den türetilen **belirlenimci, 19 haneli** bir snowflake'e çevrilir: aynı anahtar her
zaman aynı kimliği verir, türler karışmaz. Geri çeviri için görülen kullanıcı/kanal/oda/rol/emoji kimlikleri
`<stateDir>/discord-ids/<botAnahtarı>.json`'a yazılır; bot yeniden başlayınca kanal ve odalar önbelleğe
geri gelir. Her nesnenin `voxnupKey` alanı Voxnup anahtarını verir; kimlik isteyen her yere ham Voxnup
anahtarı da verilebilir. `@everyone` rolünün kimliği kanalın kimliğiyle aynıdır (Discord'daki gibi).
Discord'daki gerçek kimlikler (config.json'daki `guildId` gibi) Voxnup'ta geçersizdir: bilinmeyen kanal
kimliğiyle komut kaydı uyarı verip komutları genel kaydeder.

| Alan | Durum |
|---|---|
| `Client`, intents, partials, `login`/`destroy`, `ready`/`clientReady`, `shard*` olayları | ✅ |
| `messageCreate` / `messageUpdate` / `messageDelete`, `typingStart` | ✅ |
| `interactionCreate`: slash komutları | ✅ |
| `interactionCreate`: düğme, seçim menüsü, form, sağ tık komutları, otomatik tamamlama | ✅ v1 |
| `guildCreate` (bot kanala eklenince), `guildMemberAdd`, `guildMemberRemove`, `guildBanAdd`, `guildDelete` (bot çıkarılınca) | ✅ |
| `ready` öncesi `guilds` / `channels` / `roles` önbellekleri (odalar, kategoriler, konu başlıkları) | ✅ yalnız botun görebildiği odalar |
| `voiceStateUpdate` | ✅ `GuildVoiceStates` intent'iyle; çıkışlar her zaman, girişler kanal izlenince |
| `messageReactionAdd` / `Remove` | ✅ görebildiği odalardaki her mesaj (önbellekte yoksa kısmi mesaj) |
| `presenceUpdate` | ✅ v1'de `GuildPresences` intent'iyle kanal üyeleri; v0'da arkadaş etkinlikleri ölçüsünde |
| `messageDeleteBulk`, `messageReactionRemoveAll` / `RemoveEmoji` | ✅ v1 |
| `autoModerationActionExecution`, `guildAuditLogEntryCreate` | ✅ v1 (`AutoModerationExecution` ya da `GuildModeration` intent'i) |
| `channelCreate`, `roleCreate`, `guildUpdate` ... | ❌ olay yok |
| `channel.send`, `message.reply` (alıntılı), `edit`, `delete`, `bulkDelete`, `sendTyping` | ✅ (`bulkDelete` v1'de tek istek) |
| `EmbedBuilder` (gerçek Voxnup embed'i, mesaj başına 10) | ✅ |
| `files` (yol, adres, Buffer, `AttachmentBuilder`; 10 × 50 MB), `message.attachments` | ✅ akış (stream) ❌ |
| `ActionRowBuilder`, `ButtonBuilder` (Premium hariç), `StringSelectMenuBuilder`, `ModalBuilder` + `TextInputBuilder`, `message.components` | ✅ v1 |
| `UserSelectMenuBuilder`, `RoleSelectMenuBuilder`, `ChannelSelectMenuBuilder` (metin/ses/sahne tipleri), `MentionableSelectMenuBuilder`; `users` / `members` / `roles` / `channels` | ✅ v1 |
| `ButtonInteraction`, `StringSelectMenuInteraction` (`values`), `update` / `deferUpdate`, `showModal`, `awaitModalSubmit`, `ModalSubmitInteraction.fields.getTextInputValue` | ✅ v1 |
| `createMessageComponentCollector` / `awaitMessageComponent` (mesaj ve oda), `InteractionCollector` | ✅ v1 |
| Anketler: `poll` (PollData / `PollBuilder`), `message.poll` (`answers`, `voteCount`, `end()`, `answers.get(id).fetchVoters()`), `messagePollVoteAdd` / `Remove` (`GuildMessagePolls` / `DirectMessagePolls` intent'i), bitiş `messageUpdate` ile | ✅ v1 (şık emojisi yalnız Unicode) |
| Çıkartmalar | ❌ |
| `reactions.removeAll`, `reaction.remove`, `reaction.users.fetch` | ✅ v1 |
| `guild.emojis` (`fetch()` ile dolar), `client.emojis.cache` | ✅ v1 (ekleme/düzenleme ❌) |
| `members.search({ query, limit })` | ✅ v1 |
| `message.react` | ✅ v1 her emoji (`<:ad:id>` dahil); v0'da ⚠️ emoji biri onunla tepki verdikten sonra |
| `messages.fetch({ limit, before, after, around })`, `messages.fetch(id)`, `message.fetch()`, `fetchReference` | ✅ en çok 100 |
| `message.pin` / `unpin`, `messages.fetchPinned` / `fetchPins` | ✅ v1 |
| `startThread` | ❌ (konu başlığı `edit` / `setArchived` / `setLocked` / `join` / `leave` / `delete` ✅ v1) |
| `SlashCommandBuilder`: string/integer/number/boolean/user/role/channel, choices, min/max, uzunluk | ✅ |
| Alt komutlar ve gruplar, `setAutocomplete` + `respond`, mentionable/attachment seçenekleri, `ContextMenuCommandBuilder`, ad/açıklama çevirileri | ✅ v1 |
| `setDefaultMemberPermissions` | ✅ Voxnup'ta tek izne çevrilir |
| `REST` + `Routes.applicationCommands` / `applicationGuildCommands` | ✅ diğer REST yolları ❌ |
| `reply`, `deferReply`, `editReply`, `followUp`, `fetchReply`, `deleteReply`, `ephemeral` / `MessageFlags.Ephemeral` | ✅ |
| `options.getString/Integer/Number/Boolean/User/Member/Role/Channel` | ✅ |
| `PermissionFlagsBits`, `PermissionsBitField`, `member.permissions`, `memberPermissions` | ✅ Voxnup kanal izinlerinden |
| `member.timeout` (60 sn–7 gün), `isCommunicationDisabled`, `voice.setChannel` / `disconnect` / `setMute` / `setDeaf` | ✅ |
| `user.send` / `member.send` (özel mesaj) | ✅ v1 |
| `member.kick` / `ban`, `members.kick/ban/unban`, `guild.bans` (`fetch`, `create`, `remove`), `kickable` / `bannable` | ✅ |
| `members.fetch()` (liste, sayfalar sırayla), `member.roles.cache` / `highest`, `joinedAt`, takma ad, `guild.memberCount` / `ownerId` | ✅ |
| `member.roles.add` / `remove` / `set`, `members.addRole` / `removeRole`, `setNickname`, `member.edit` | ✅ v1 |
| `roles.cache` (`position`, `permissions`, `hoist`), `channel.parent` / `position` / `topic` | ✅ |
| `guild.channels.create` (metin, ses, sahne, kategori; `permissionOverwrites` ile), `channel.edit` / `set*` / `delete` | ✅ v1 (yavaş mod ve bit hızı izinli en yakın değere yuvarlanır) |
| `channel.permissionOverwrites.create` / `edit` / `delete` / `set` | ✅ v1 (`cache` yalnız bu oturumda yazılanlar) |
| `guild.roles.create` / `edit` / `delete` / `setPositions`, `role.setName` / `setColor` / `setPermissions` ... | ✅ v1 |
| `channel.createInvite`, `guild.invites.create` / `fetch` / `delete` | ✅ v1 (`maxAge` 3600 / 86400 / 604800 / 0, `maxUses` 0 / 1 / 5 / 10 / 25 / 50 / 100: en yakına yuvarlanır, uyarı) |
| `channel.createWebhook`, `fetchWebhooks`, `webhook.edit` / `delete` | ✅ v1 (`webhook.send` ❌: adrese HTTP POST) |
| `guild.fetchAuditLogs` (`entries` Collection; `type` Voxnup kayıt türü adı) | ✅ v1 |
| `user.setPresence` / `setActivity` / `setStatus` / `setAvatar` | ✅ |
| `Collection`, biçimlendiriciler (`bold`, `time`...), `Colors`, enum'lar, `SnowflakeUtil` | ✅ |
| `@discordjs/voice`: `joinVoiceChannel`, `getVoiceConnection`, `createAudioPlayer`, `createAudioResource` (dosya/adres; `inlineVolume`), `entersState`, durum olayları | ✅ `require('@voxnup/bot/discord/voice')`; sunucu başına bir bağlantı, birçok sunucuda aynı anda. Akış kaynağı ve ses alma ❌ |
| `WebhookClient`, `ShardingManager` | ❌ |

**v1** işaretli satırlar Bot API v1 sunucusu ister; eski protokolü konuşan bağlantıda
`Voxnup'ta henüz desteklenmiyor: … (Bot API v1 sunucusu gerekir …)` hatası verir. Örnek:
`examples/discord-buttons-modal.js`.

**İzinler.** `member.permissions` eşzamanlıdır, sunucudan yüklenir: etkileşimlerde ve komut gibi görünen
(harf/rakamla başlamayan ya da botu etiketleyen) mesajlarda önceden yüklenir. Yüklenmemişse açık hata
(`VOXNUP_PERMS_NOT_LOADED`) verir; `await message.member.fetch()` yükler. Kanal sahibi ve yöneticiler tüm
izinlere sahiptir; karşılığı olmayan Discord izinleri yalnız onlarda `true` döner. Eşleme:
`require('@voxnup/bot/discord').PERM_TO_VOXNUP`.

**Biçim.** Gönderilen metinde `<@id>` → `@kullanıcıadı`, `<#id>` → `#oda`, `<@&id>` → `@rol`,
`<t:…>` → tarih, `[metin](adres)` → `metin (adres)`, `# Başlık` → kalın; kod blokları olduğu gibi kalır.

## Geliştirme

```bash
npm test             # sahte sunucuyla (süreç içi) testler
npm run check-sdk    # SDK çekirdeği Bot Manager'daki kopyayla aynı mı
node scripts/smoke.js --config <kimlik.json> --env beta   # gerçek sunucuya login + hazır + çıkış
```

SDK çekirdeği (`lib/core/voxnup-sdk.js`) Bot Manager'la ortaktır; nasıl eşitlendiği ve iç arayüzler
(ses sürücüsü, discord modülü) `docs/INTERNALS.md`'de.

## Lisans

MIT

---

## English

`@voxnup/bot` is the official Node.js library for writing [Voxnup](https://voxnup.com) bots. It runs the very
same SDK core as Bot Manager, on real Node: npm packages, multi-file projects, TypeScript.
Published on npm (`1.0.0-beta.1`; `1.0.0-beta.2` adds Bot API v1): `npm install @voxnup/bot`.

```js
const { VoxBot, EmbedBuilder } = require('@voxnup/bot'); // or: import { VoxBot } from '@voxnup/bot'

const bot = new VoxBot({ name: 'dice', prefix: '!' });
bot.command('roll', { description: 'Rolls a die', options: [{ name: 'sides', type: 'integer' }] }, (ctx) =>
    ctx.reply({ content: `🎲 ${1 + Math.floor(Math.random() * (ctx.options?.sides || 6))}`,
                embeds: [new EmbedBuilder().setTitle('Dice').setColor('Voxnup')] }));
bot.login(); // reads VOXNUP_API_KEY / VOXNUP_TOKEN
```

- Credentials: `login({ apiKey, token })`, constructor options, or `VOXNUP_API_KEY` / `VOXNUP_TOKEN`.
- Environment: `env: 'beta'` / `VOXNUP_ENV=beta`, or `apiBaseUrl` / `wsUrl`. Defaults to production.
- Commands work as text (`/botname:cmd`, or `prefix` + cmd) and, with `options` or `slash: true`, as slash commands.
- Messages and slash replies can carry up to 10 embeds (`{ content, embeds, ephemeral }`).
- File attachments: `sendMessage(text, roomKey, { files })` with paths, URLs, Buffers or `{ name, data }`
  (up to 10 files, 50 MB each). Bot Manager 3.0 bots can send files too (paths relative to `bots/`).
- Built in: reconnect with backoff and re-login, client-side rate limit (5 msgs / 5 s, queued),
  JSON-file state (`stateDir`), `this.fetch` that blocks private networks, graceful SIGINT/SIGTERM shutdown.
- Bot API v1 (negotiated with `hello`, falls back to the old protocol on older servers): buttons and select menus
  (`components`, `bot.component()`), modals (`ctx.showModal`, `bot.modal()`), subcommands, autocomplete, context-menu
  commands, role/nickname/timeout/DM/reactions, rooms/categories/overwrites/roles/pins/invites/webhooks/audit log,
  native polls (`sendMessage({ poll })`, `PollBuilder`, `msg.poll`, `endPoll`, `getPollVoters`, `pollVote` / `pollVoteRemove` / `pollEnd`),
  `bot.request(op, data)`, typed `VoxApiError`, session resume.
- Run an unmodified Bot Manager bot file: `npx voxnup-bot bots/x.js --config bots/x.json [--env beta]`.
- Bot voice: `await bot.voice.join(roomKey)`, `bot.voice.play(urlOrFile, { volume, loop })`, pause/resume/stop/setVolume/leave.
  One voice room per channel at the same time (`voice.multi_channel`): `bot.voice.for(channelKey)` is that channel's
  session, `bot.voice.sessions` lists them; `bot.voice` targets the last joined room. Discord ports can use
  `@voxnup/bot/discord/voice` (`joinVoiceChannel` / `getVoiceConnection` / `createAudioPlayer` / `createAudioResource`).
  MP3, Ogg Vorbis and WAV built in (pure JS/WASM optional dependencies: werift, opusscript, mpg123-decoder,
  ogg-vorbis; skip them with `--omit=optional`), other formats through ffmpeg if installed. Files are confined to
  `assetsDir`; URLs follow the same private-network rule as `this.fetch`.
- Porting a Discord bot: replace `require('discord.js')` with `require('@voxnup/bot/discord')` (or the ESM import).
  It emulates the discord.js v14 API on top of the Voxnup bot protocol (the server has no Discord API).
  Guild = Voxnup channel, channel = Voxnup room. Supported: Client and its core events, caches, Message, embeds,
  SlashCommandBuilder + REST/Routes deploy scripts, ChatInputCommandInteraction (reply/defer/edit/followUp,
  ephemeral), PermissionsBitField mapped from Voxnup permissions, timeout, voice move/disconnect, presence,
  Collection and formatters, guild/channel/role caches filled before `ready`, `members.fetch()`, `messages.fetch()`,
  kick/ban/bans, `guildMemberRemove`, file attachments (`files`, `AttachmentBuilder`); on a Bot API v1 server also
  components, modals, collectors, subcommands, autocomplete, context menus, role/nickname editing, channel/role
  management, pins, invites, webhooks, audit logs and polls (`poll`, `message.poll`, `messagePollVoteAdd/Remove`).
  Unsupported APIs (stickers, webhook clients...) throw
  `Voxnup'ta henüz desteklenmiyor: …`. The Discord token is ignored; credentials come from
  `'voxnup.<apiKey>.<token>'`, `new Client({ voxnup: { apiKey, token } })` or `VOXNUP_API_KEY` / `VOXNUP_TOKEN`.
  IDs are deterministic 19-digit snowflakes derived from Voxnup keys (type-tagged SHA-1), persisted under
  `<stateDir>/discord-ids/`; `voxnupKey` gives the raw key. Example: `examples/discord/`.

Typings are bundled (`types/index.d.ts`, `types/discord.d.ts`). License: MIT.
