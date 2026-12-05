// Moderasyon: süreli susturma (zaman aşımı) ve kaldırma.
// perm: komutu kullanan kişinin o odada yetkisi olmalı (sahip ve bot sahipleri muaf).
// Botun da kanalda "Üyelere Zaman Aşımı Uygula" yetkisi olmalı; hata onServerError'a düşer.
const { VoxBot } = require('@voxnup/bot');

const sure = (s) => {
    const m = /^(\d+)\s*(sn|s|dk|m|sa|h|g|d)?$/i.exec(String(s || '').trim());
    if (!m) return 600;
    const n = Number(m[1]);
    const unit = (m[2] || 'dk').toLowerCase();
    return n * ({ sn: 1, s: 1, dk: 60, m: 60, sa: 3600, h: 3600, g: 86400, d: 86400 }[unit] || 60);
};

class Moderator extends VoxBot {
    constructor() {
        super({ name: 'moderator', prefix: '!' });

        this.command('sustur', {
            description: 'Üyeyi süreli susturur',
            usage: '<@kişi> [süre: 10dk, 1sa, 1g] [sebep]',
            perm: 'timeout_members',
            options: [
                { name: 'kişi', type: 'user', required: true, description: 'Susturulacak üye' },
                { name: 'süre', type: 'string', description: 'Örn. 10dk, 1sa, 1g' },
                { name: 'sebep', type: 'string', max_length: 200 },
            ],
            minArgs: 1,
        }, async (ctx) => {
            let target;
            let seconds;
            let reason;
            if (ctx.isInteraction) {
                target = ctx.get('kişi');
                seconds = sure(ctx.options['süre']);
                reason = ctx.options.sebep || '';
            } else {
                // Metin komutunda kullanıcı anahtarı ya da etiketlenen ilk kişi
                const key = (ctx.message.mentions[0]) || ctx.args[0];
                target = { userKey: key, displayName: ctx.args[0] };
                seconds = sure(ctx.args[1]);
                reason = ctx.args.slice(2).join(' ');
            }
            if (!target || !target.userKey) return ctx.reply('Kimi susturayım?', { ephemeral: true });
            this.timeoutUser(ctx.roomKey, target.userKey, seconds, reason);
            return ctx.reply(`🔇 ${target.displayName} ${Math.round(seconds / 60)} dk susturuldu.${reason ? ' Sebep: ' + reason : ''}`);
        });

        this.command('ac', {
            description: 'Susturmayı kaldırır',
            perm: 'timeout_members',
            options: [{ name: 'kişi', type: 'user', required: true }],
        }, (ctx) => {
            const key = ctx.isInteraction ? ctx.options['kişi'] : (ctx.message.mentions[0] || ctx.args[0]);
            this.removeTimeout(ctx.roomKey, key);
            return ctx.reply('🔊 Susturma kaldırıldı.');
        });
    }

    onMemberTimedOut(i) {
        console.log(`Zaman aşımı: ${i.userKey} ${i.seconds} sn (${i.reason || 'sebep yok'})`);
    }

    onServerError(e) {
        console.warn(`Sunucu reddetti (${e.action}): ${e.message}`);
    }
}

new Moderator().login();
