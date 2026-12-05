// Slash komutlarını kaydeder (discord.js rehberindeki deploy-commands.js'in aynısı).
// Voxnup'ta REST, Voxnup slash kaydına çevrilir; GUILD_ID verilirse komutlar yalnız o kanalda görünür.
const fs = require('node:fs');
const path = require('node:path');
const { REST, Routes } = require('@voxnup/bot/discord');

const commands = [];
for (const file of fs.readdirSync(path.join(__dirname, 'commands')).filter((f) => f.endsWith('.js'))) {
    commands.push(require(path.join(__dirname, 'commands', file)).data.toJSON());
}

const rest = new REST().setToken(process.env.DISCORD_TOKEN || '');
const route = process.env.GUILD_ID
    ? Routes.applicationGuildCommands(process.env.CLIENT_ID || 'app', process.env.GUILD_ID)
    : Routes.applicationCommands(process.env.CLIENT_ID || 'app');

(async () => {
    try {
        console.log(`${commands.length} komut kaydediliyor...`);
        const data = await rest.put(route, { body: commands });
        console.log(`${data.length} komut kaydedildi: ${data.map((c) => '/' + c.name).join(' ')}`);
    } catch (error) {
        console.error(error);
        process.exitCode = 1;
    }
})();
