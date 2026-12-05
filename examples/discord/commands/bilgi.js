const { SlashCommandBuilder, EmbedBuilder, MessageFlags, Colors, time } = require('@voxnup/bot/discord');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('bilgi')
        .setDescription('Bir kullanıcı hakkında kart gösterir')
        .addUserOption((o) => o.setName('kisi').setDescription('Kullanıcı')),
    async execute(interaction) {
        const user = interaction.options.getUser('kisi') ?? interaction.user;
        const embed = new EmbedBuilder()
            .setColor(Colors.Blurple)
            .setTitle(user.displayName)
            .setThumbnail(user.displayAvatarURL())
            .addFields(
                { name: 'Kullanıcı adı', value: user.username, inline: true },
                { name: 'Bot mu?', value: user.bot ? 'Evet' : 'Hayır', inline: true },
                { name: 'Soran', value: `${interaction.user}` },
            )
            .setFooter({ text: 'bilgi' })
            .setTimestamp();
        await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    },
};
