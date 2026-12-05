// En basit bot: "!ping" → "pong". İşlevsel kullanım (sınıf yazmadan).
//   VOXNUP_API_KEY=... VOXNUP_TOKEN=... node examples/ping.js
// Beta için: VOXNUP_ENV=beta
const { VoxBot } = require('@voxnup/bot');

const bot = new VoxBot({ name: 'ping', prefix: '!' });

bot.command('ping', { description: 'Gecikmeyi ölçer' }, async (ctx) => {
    const t = Date.now();
    await ctx.reply('🏓 pong');
    console.log(`ping yanıtlandı (${Date.now() - t} ms), ${ctx.user.displayName} için`);
});

bot.on('ready', (info) => console.log(`Hazır: ${info.user.displayName} (${bot.userKey})`));

bot.login().catch((e) => {
    console.error('Giriş başarısız:', e.message);
    process.exit(1);
});
