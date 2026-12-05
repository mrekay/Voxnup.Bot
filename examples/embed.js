// Embed'li mesajlar: sendMessage, metin komutu ve slash yanıtı.
// Kanal odasında botun "Bağlantı Yerleştir" (embed_links) izni olmalı; en çok 10 embed.
const { VoxBot, EmbedBuilder } = require('@voxnup/bot');

class Kart extends VoxBot {
    constructor() {
        super({ name: 'kart', prefix: '!' });

        this.command('profil', { description: 'Profil kartı', options: [{ name: 'kişi', type: 'user' }] }, (ctx) => {
            const u = (ctx.isInteraction && ctx.get('kişi')) || ctx.user;
            const embed = new EmbedBuilder()
                .setTitle(u.displayName)
                .setDescription(u.username ? '@' + u.username : 'Kullanıcı adı yok')
                .setColor('Voxnup')
                .addFields(
                    { name: 'Anahtar', value: u.userKey, inline: true },
                    { name: 'İsteyen', value: ctx.user.displayName, inline: true },
                )
                .setFooter({ text: 'Voxnup' })
                .setTimestamp();
            if (u.photo) embed.setThumbnail(u.photo);
            return ctx.reply({ embeds: [embed] });
        });

        // Gizli (ephemeral) embed yanıtı
        this.command('yardimkarti', { slash: true, description: 'Yardım kartı (yalnız sen görürsün)' }, (ctx) => ctx.reply({
            content: 'Komutlar:',
            embeds: [{ title: 'Kart', description: '/profil — profil kartı', color: 0x6c5ce7 }],
            ephemeral: true,
        }));
    }

    onAddedToChannel(channelKey, channelName, by) {
        console.log(`${channelName} kanalına eklendim${by ? ' (' + by.displayName + ')' : ''}.`);
    }

    // Yalnız embed'li mesaj da olur: metin boş bırakılır
    duyur(roomKey, text) {
        return this.sendMessage('', roomKey, { embeds: [new EmbedBuilder().setDescription(text).setColor('Gold')] });
    }
}

new Kart().login();
