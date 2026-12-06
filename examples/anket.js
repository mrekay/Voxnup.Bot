// Düğmeler, seçim menüsü, form (modal), alt komutlar ve otomatik tamamlama (Bot API v1).
// Eski (v0) sunucuda bu özellikler VoxApiError 'not_supported' ile reddeder; bot yine çalışır.
const { VoxBot, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, VoxApiError } = require('@voxnup/bot');

class Anket extends VoxBot {
    constructor() {
        super({ name: 'anket' });

        // /anket başlat soru:... | /anket sonuç
        this.command('anket', {
            description: 'Oylama',
            options: [
                { name: 'başlat', type: 'subcommand', description: 'Yeni oylama', options: [
                    { name: 'soru', type: 'string', description: 'Soru', required: true, max_length: 200 },
                ] },
                { name: 'sonuç', type: 'subcommand', description: 'Son oylamanın sonucu' },
            ],
        }, (ctx) => {
            if (ctx.subcommand === 'sonuç') return ctx.reply(this.ozet(), { ephemeral: true });
            this.setState('oylar', {}, true);
            const satir = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('oy:evet').setLabel('Evet').setStyle(ButtonStyle.Success),
                new ButtonBuilder().setCustomId('oy:hayir').setLabel('Hayır').setStyle(ButtonStyle.Danger),
                new ButtonBuilder().setCustomId('yorum').setLabel('Yorum yaz').setStyle(ButtonStyle.Secondary),
            );
            const menu = new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
                .setCustomId('onem').setPlaceholder('Ne kadar önemli?')
                .addOptions({ label: 'Çok', value: '3' }, { label: 'Orta', value: '2' }, { label: 'Az', value: '1' }));
            return ctx.reply({ content: '🗳️ ' + ctx.options['soru'], components: [satir, menu] });
        });

        // "oy:evet" ve "oy:hayir" buraya gelir; mesaj yerinde güncellenir.
        this.component('oy', (ctx) => {
            const oylar = this.getState('oylar') || {};
            oylar[ctx.user.userKey] = ctx.customId.split(':')[1];
            this.setState('oylar', oylar, true);
            return ctx.update({ content: (ctx.message ? ctx.message.text.split('\n')[0] : '🗳️') + '\n' + this.ozet() });
        });
        this.component('onem', (ctx) => ctx.reply('Seçimin: ' + ctx.values[0], { ephemeral: true }));

        // Form: düğmeden açılır, gönderimi modal() ile gelir.
        this.component('yorum', (ctx) => ctx.showModal(new ModalBuilder().setCustomId('yorum-form').setTitle('Yorumun')
            .addComponents(new TextInputBuilder().setCustomId('metin').setLabel('Ne düşünüyorsun?')
                .setStyle(TextInputStyle.Paragraph).setMaxLength(500))));
        this.modal('yorum-form', (ctx) => ctx.reply('💬 ' + ctx.user.displayName + ': ' + ctx.field('metin')));

        // Otomatik tamamlama: yazdıkça öneri
        const konular = ['Etkinlik saati', 'Yeni oda', 'Kurallar', 'Müzik botu'];
        this.command('öner', {
            description: 'Konu öner',
            options: [{ name: 'konu', type: 'string', description: 'Konu', required: true,
                autocomplete: (ctx) => konular.filter((k) => k.toLocaleLowerCase('tr').includes(String(ctx.focused.value).toLocaleLowerCase('tr'))) }],
        }, (ctx) => ctx.reply('Önerin alındı: ' + ctx.options['konu'], { ephemeral: true }));

        // Sağ tık → Uygulamalar
        this.contextMenu('message', 'Oylamaya çevir', (ctx) => ctx.reply('Bu mesaj için /anket başlat kullan: ' + ctx.targetMessage.text.slice(0, 80), { ephemeral: true }));
    }

    ozet() {
        const oylar = Object.values(this.getState('oylar') || {});
        return `Evet: ${oylar.filter((x) => x === 'evet').length} · Hayır: ${oylar.filter((x) => x === 'hayir').length}`;
    }

    onReady() {
        if (this.apiVersion !== 1) console.warn('Sunucu Bot API v1 konuşmuyor: düğmeler ve formlar çalışmaz.');
    }

    onError(e, where) {
        if (e instanceof VoxApiError) console.warn(where + ': ' + e.code + ' ' + e.message);
        else console.error(where, e);
    }
}

new Anket().login();
