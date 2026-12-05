// Sınıf biçimi (Bot Manager botlarıyla aynı) + slash komutu.
// options verilen komut bağlanınca "/" menüsüne kaydedilir; "/zar:zar 20" ya da "!zar 20" metin komutu olarak da çalışır.
const { VoxBot } = require('@voxnup/bot');

class Zar extends VoxBot {
    constructor() {
        super();
        this.name = 'zar';
        this.version = '1.0.0';
        this.prefix = '!';

        this.command('zar', {
            description: 'Zar atar',
            usage: '[yüz sayısı]',
            cooldown: 3,
            options: [{ name: 'yüz', type: 'integer', description: 'Yüz sayısı', min: 2, max: 1000 }],
        }, (ctx) => {
            // Slash'ta değer ctx.options'ta, metin komutunda ctx.args'ta
            const raw = ctx.isInteraction ? ctx.options['yüz'] : ctx.args[0];
            const faces = Math.min(Math.max(parseInt(raw, 10) || 6, 2), 1000);
            return ctx.reply(`🎲 ${Math.floor(Math.random() * faces) + 1} (1-${faces})`);
        });

        // Yalnız çağıran görür; uzun iş için defer
        this.command('istatistik', { slash: true, ephemeral: true, description: 'Kaç zar atıldı' }, async (ctx) => {
            await ctx.defer();
            const n = this.getState('atis') || 0;
            await ctx.reply(`Bugüne kadar ${n} zar atıldı.`);
        });
    }

    onCommandsRegistered(r) {
        console.log('Slash komutları:', r.commands.map((c) => '/' + c.name).join(' '));
    }

    onError(err, where) {
        console.error(`[${where}]`, err);
    }
}

new Zar().login(); // VOXNUP_API_KEY / VOXNUP_TOKEN ortam değişkenleri
