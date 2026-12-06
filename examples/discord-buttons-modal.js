// discord.js düğme + seçim menüsü + form (modal) + alt komut örneği — Voxnup Bot API v1'de çalışır.
// Discord'daki botunuzdan tek farkı require satırı:
//     require('discord.js')  →  require('@voxnup/bot/discord')
//
// Çalıştırma:  VOXNUP_API_KEY=... VOXNUP_TOKEN=... node examples/discord-buttons-modal.js
// (anahtarlar developer.voxnup.com'dan). Komutlar açılışta kaydedilir:
//   /anket soru:<metin>     → Evet/Hayır düğmeleri, 60 sn oy toplar
//   /destek ac              → form açar, gönderilince gizli destek odası kurar
//   /destek renk            → seçim menüsü
//   Sağ tık → "Profili Gör" → kullanıcının takma adı ve rolleri
const {
    Client, GatewayIntentBits, Events, SlashCommandBuilder, ContextMenuCommandBuilder, ApplicationCommandType,
    ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, StringSelectMenuOptionBuilder,
    ModalBuilder, TextInputBuilder, TextInputStyle, ComponentType, ChannelType, PermissionFlagsBits, MessageFlags,
} = require('@voxnup/bot/discord');

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages] });

const commands = [
    new SlashCommandBuilder().setName('anket').setDescription('Evet/Hayır anketi aç')
        .addStringOption((o) => o.setName('soru').setDescription('Soru').setRequired(true)),
    new SlashCommandBuilder().setName('destek').setDescription('Destek işlemleri')
        .addSubcommand((s) => s.setName('ac').setDescription('Destek talebi aç (form)'))
        .addSubcommand((s) => s.setName('renk').setDescription('Rol rengi seç (menü)')),
    new ContextMenuCommandBuilder().setName('Profili Gör').setType(ApplicationCommandType.User),
];

client.once(Events.ClientReady, async (c) => {
    await c.application.commands.set(commands);
    console.log(`${c.user.tag} hazır; komutlar kaydedildi.`);
});

client.on(Events.InteractionCreate, async (interaction) => {
    try {
        if (interaction.isChatInputCommand() && interaction.commandName === 'anket') return await anket(interaction);
        if (interaction.isChatInputCommand() && interaction.commandName === 'destek') {
            if (interaction.options.getSubcommand() === 'ac') return await destekFormu(interaction);
            return await renkMenusu(interaction);
        }
        if (interaction.isUserContextMenuCommand()) {
            const m = interaction.targetMember;
            const roller = m ? m.roles.cache.filter((r) => r.id !== interaction.guildId).map((r) => r.name).join(', ') || 'yok' : '?';
            return await interaction.reply({ content: `**${interaction.targetUser.username}** — takma ad: ${m && m.nickname || 'yok'}, roller: ${roller}`, flags: MessageFlags.Ephemeral });
        }
    } catch (e) {
        console.error(e);
        if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) await interaction.reply({ content: 'Bir hata oldu.', flags: MessageFlags.Ephemeral }).catch(() => { });
    }
});

async function anket(interaction) {
    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('oy:evet').setLabel('Evet').setStyle(ButtonStyle.Success).setEmoji('👍'),
        new ButtonBuilder().setCustomId('oy:hayir').setLabel('Hayır').setStyle(ButtonStyle.Danger).setEmoji('👎'));
    const response = await interaction.reply({ content: `📊 ${interaction.options.getString('soru')}`, components: [row], withResponse: true });
    const message = response.resource ? response.resource.message : await interaction.fetchReply();
    const oylar = new Map();
    const collector = message.createMessageComponentCollector({ componentType: ComponentType.Button, time: 60_000 });
    collector.on('collect', async (i) => {
        oylar.set(i.user.id, i.customId === 'oy:evet');
        await i.reply({ content: 'Oyun kaydedildi.', flags: MessageFlags.Ephemeral });
    });
    collector.on('end', async () => {
        const evet = [...oylar.values()].filter(Boolean).length;
        await interaction.editReply({ content: `📊 ${interaction.options.getString('soru')}\nSonuç: ${evet} evet, ${oylar.size - evet} hayır`, components: [] });
    });
}

async function destekFormu(interaction) {
    await interaction.showModal(new ModalBuilder().setCustomId('destek').setTitle('Destek talebi').addComponents(
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('konu').setLabel('Konu').setStyle(TextInputStyle.Short).setMaxLength(60).setRequired(true)),
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('detay').setLabel('Ayrıntı').setStyle(TextInputStyle.Paragraph).setRequired(false))));
    const form = await interaction.awaitModalSubmit({ time: 5 * 60_000, filter: (m) => m.customId === 'destek' }).catch(() => null);
    if (!form) return;
    // Yalnız talep sahibinin (ve yöneticilerin) gördüğü oda: @everyone için görme kapalı.
    const oda = await form.guild.channels.create({
        name: 'destek-' + form.user.username, type: ChannelType.GuildText, topic: form.fields.getTextInputValue('konu'),
        permissionOverwrites: [
            { id: form.guild.id, deny: [PermissionFlagsBits.ViewChannel] },
            { id: form.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] },
        ],
        reason: 'Destek talebi',
    });
    await oda.send(`${form.user} talebin açıldı: **${form.fields.getTextInputValue('konu')}**\n${form.fields.getTextInputValue('detay') || ''}`);
    await form.reply({ content: `Talebin açıldı: ${oda}`, flags: MessageFlags.Ephemeral });
}

async function renkMenusu(interaction) {
    const menu = new StringSelectMenuBuilder().setCustomId('renk').setPlaceholder('Bir renk seç').addOptions(
        new StringSelectMenuOptionBuilder().setLabel('Kırmızı').setValue('Kırmızı').setEmoji('🟥'),
        new StringSelectMenuOptionBuilder().setLabel('Mavi').setValue('Mavi').setEmoji('🟦'),
        new StringSelectMenuOptionBuilder().setLabel('Yeşil').setValue('Yeşil').setEmoji('🟩'));
    const response = await interaction.reply({ content: 'Rol rengini seç:', components: [new ActionRowBuilder().addComponents(menu)], flags: MessageFlags.Ephemeral, withResponse: true });
    const message = response.resource ? response.resource.message : await interaction.fetchReply();
    const secim = await message.awaitMessageComponent({ componentType: ComponentType.StringSelect, time: 30_000 }).catch(() => null);
    if (!secim) return interaction.editReply({ content: 'Süre doldu.', components: [] });
    const rol = secim.guild.roles.cache.find((r) => r.name === secim.values[0]);
    if (!rol) return secim.update({ content: `"${secim.values[0]}" adında rol yok.`, components: [] });
    await secim.member.roles.add(rol, 'Renk menüsü');
    await secim.update({ content: `${rol.name} rolü verildi.`, components: [] });
}

client.login();
