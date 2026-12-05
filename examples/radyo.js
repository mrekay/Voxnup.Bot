// Radyo botu: komutu yazan kişinin bulunduğu ses odasına katılır ve internet radyosu (ya da dosya) çalar.
//   VOXNUP_API_KEY=... VOXNUP_TOKEN=... node examples/radyo.js
// Beta için: VOXNUP_ENV=beta
//
// Komutlar: !radyo [adres]   !dur   !duraklat   !devam   !ses 0.5   !çık
// Bot, kanalda "Bağlan" ve "Konuş" yetkisi olan bir üye olmalı. Ses paketleri (werift, opusscript...)
// @voxnup/bot ile birlikte kurulur; MP3/Ogg/WAV dışındaki biçimler için ffmpeg gerekir.
const { VoxBot } = require('@voxnup/bot');

const VARSAYILAN = 'https://playerservices.streamtheworld.com/api/livestream-redirect/JOY_TURK.mp3';

class Radyo extends VoxBot {
    constructor() {
        super({ name: 'radyo', prefix: '!' });

        this.command('radyo', { description: 'Bulunduğun ses odasında radyo çalar', usage: '[adres]' }, async (ctx) => {
            let oda;
            try {
                oda = await this.findUserVoiceRoom(ctx.user.userKey);
            } catch (e) {
                return ctx.reply('Önce bir ses odasına gir, sonra yaz.');
            }
            try {
                const { canSpeak } = await this.voice.join(oda);
                if (!canSpeak) return ctx.reply('Bu odada konuşma iznim yok (sahne odasıysa beni konuşmacı yap).');
                const kaynak = ctx.args[0] || VARSAYILAN;
                await this.voice.play(kaynak, { volume: 0.8 });
                return ctx.reply('Çalıyor: ' + kaynak);
            } catch (e) {
                return ctx.reply('Çalınamadı: ' + e.message);
            }
        });

        this.command('dur', { description: 'Çalmayı durdurur' }, (ctx) => {
            this.voice.stop();
            return ctx.reply('Durdu.');
        });
        this.command('duraklat', { description: 'Duraklatır' }, () => { this.voice.pause(); });
        this.command('devam', { description: 'Kaldığı yerden sürdürür' }, () => { this.voice.resume(); });

        this.command('ses', { description: 'Ses düzeyi (0 ile 2 arası, 1 = olduğu gibi)', usage: '<düzey>', minArgs: 1 }, (ctx) => {
            const v = this.voice.setVolume(Number(String(ctx.args[0]).replace(',', '.')));
            return ctx.reply('Ses düzeyi: ' + v);
        });

        this.command('çık', { description: 'Ses odasından çıkar', aliases: ['cik'] }, () => { this.voice.leave(); });
    }

    onVoiceEnd({ reason, error }) {
        if (reason === 'error') console.log('Çalma hatayla bitti:', error);
    }

    onVoiceLeave({ roomKey, reason }) {
        console.log(`Ses odasından çıkıldı (${roomKey}): ${reason}`);
    }
}

new Radyo().login().catch((e) => {
    console.error('Giriş başarısız:', e.message);
    process.exit(1);
});
