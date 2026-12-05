const { Events } = require('@voxnup/bot/discord');

module.exports = {
    name: Events.VoiceStateUpdate,
    execute(oldState, newState) {
        const who = newState.member?.displayName ?? newState.id;
        if (!oldState.channelId && newState.channelId) console.log(`${who} ses odasına girdi: ${newState.channel?.name ?? newState.channelId}`);
        else if (oldState.channelId && !newState.channelId) console.log(`${who} ses odasından çıktı`);
    },
};
