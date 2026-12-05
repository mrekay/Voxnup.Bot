// discord.js (v14) rehberi biçiminde çok dosyalı bot — Voxnup'ta çalışır.
// Discord'daki botunuzdan tek farkı require satırı:
//     require('discord.js')  →  require('@voxnup/bot/discord')
//
// Çalıştırma:  VOXNUP_API_KEY=... VOXNUP_TOKEN=... node deploy-commands.js && node index.js
// (anahtarlar developer.voxnup.com'dan; Discord token'ı gerekmez, verilirse yok sayılır)
const fs = require('node:fs');
const path = require('node:path');
const { Client, Collection, GatewayIntentBits } = require('@voxnup/bot/discord');

const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.GuildVoiceStates],
});

client.commands = new Collection();
for (const file of fs.readdirSync(path.join(__dirname, 'commands')).filter((f) => f.endsWith('.js'))) {
    const command = require(path.join(__dirname, 'commands', file));
    if ('data' in command && 'execute' in command) client.commands.set(command.data.name, command);
    else console.warn(`[uyarı] ${file}: "data" ya da "execute" eksik.`);
}

for (const file of fs.readdirSync(path.join(__dirname, 'events')).filter((f) => f.endsWith('.js'))) {
    const event = require(path.join(__dirname, 'events', file));
    if (event.once) client.once(event.name, (...args) => event.execute(...args));
    else client.on(event.name, (...args) => event.execute(...args));
}

client.login(process.env.DISCORD_TOKEN);
