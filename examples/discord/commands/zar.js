const { SlashCommandBuilder } = require('@voxnup/bot/discord');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('zar')
        .setDescription('Zar atar')
        .addIntegerOption((o) => o.setName('yuz').setDescription('Yüz sayısı').setMinValue(2).setMaxValue(1000)),
    async execute(interaction) {
        const faces = interaction.options.getInteger('yuz') ?? 6;
        await interaction.reply(`🎲 ${Math.floor(Math.random() * faces) + 1} (1-${faces})`);
    },
};
