const { Events, ActivityType } = require('@voxnup/bot/discord');

module.exports = {
    name: Events.ClientReady,
    once: true,
    execute(client) {
        console.log(`Hazır: ${client.user.tag} (${client.guilds.cache.size} kanal biliniyor)`);
        client.user.setActivity('/zar', { type: ActivityType.Playing });
    },
};
