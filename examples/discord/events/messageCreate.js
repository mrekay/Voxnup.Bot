const { Events, PermissionFlagsBits } = require('@voxnup/bot/discord');

const PREFIX = '!';

module.exports = {
    name: Events.MessageCreate,
    async execute(message) {
        if (message.author.bot || !message.content.startsWith(PREFIX)) return;
        const [cmd] = message.content.slice(PREFIX.length).trim().split(/\s+/);
        if (cmd === 'ping') {
            const sent = await message.reply('Ölçülüyor...');
            await sent.edit(`🏓 Pong! ${sent.createdTimestamp - message.createdTimestamp} ms`);
        } else if (cmd === 'yetki') {
            // Komut gibi görünen mesajlarda üye yetkileri önceden yüklenir.
            const ok = message.member?.permissions.has(PermissionFlagsBits.ManageMessages);
            await message.reply(ok ? '✅ Mesajları yönetebilirsin.' : '⛔ Mesaj yönetme yetkin yok.');
        }
    },
};
