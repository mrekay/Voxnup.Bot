const { SlashCommandBuilder } = require('@voxnup/bot/discord');

module.exports = {
    data: new SlashCommandBuilder().setName('ping').setDescription('Gecikmeyi ölçer'),
    async execute(interaction) {
        await interaction.reply('Ölçülüyor...');
        const sent = await interaction.fetchReply();
        await interaction.editReply(`🏓 Pong! ${sent.createdTimestamp - interaction.createdTimestamp} ms`);
    },
};
