const { Events, MessageFlags } = require('@voxnup/bot/discord');

module.exports = {
    name: Events.InteractionCreate,
    async execute(interaction) {
        if (!interaction.isChatInputCommand()) return;
        const command = interaction.client.commands.get(interaction.commandName);
        if (!command) return console.error(`${interaction.commandName} komutu bulunamadı.`);
        try {
            await command.execute(interaction);
        } catch (error) {
            console.error(error);
            const msg = { content: 'Komut çalışırken bir hata oluştu!', flags: MessageFlags.Ephemeral };
            if (interaction.replied || interaction.deferred) await interaction.followUp(msg);
            else await interaction.reply(msg);
        }
    },
};
