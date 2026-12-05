const { SlashCommandBuilder, PermissionFlagsBits } = require('@voxnup/bot/discord');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('sustur')
        .setDescription('Bir üyeye zaman aşımı uygular')
        .addUserOption((o) => o.setName('kisi').setDescription('Üye').setRequired(true))
        .addIntegerOption((o) => o.setName('dakika').setDescription('Süre (dakika)').setMinValue(1).setMaxValue(10080))
        .addStringOption((o) => o.setName('sebep').setDescription('Sebep').setMaxLength(200))
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
    async execute(interaction) {
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ModerateMembers)) {
            return interaction.reply({ content: '⛔ Bu komut için yetkin yok.', ephemeral: true });
        }
        const member = interaction.options.getMember('kisi');
        const minutes = interaction.options.getInteger('dakika') ?? 5;
        const reason = interaction.options.getString('sebep') ?? 'Sebep belirtilmedi';
        await interaction.deferReply({ ephemeral: true });
        await member.timeout(minutes * 60 * 1000, reason);
        await interaction.editReply(`🔇 ${member.user} ${minutes} dakika susturuldu.`);
    },
};
