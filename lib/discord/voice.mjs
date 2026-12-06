// @voxnup/bot/discord/voice — ESM girişi: aynı CommonJS modülünü yeniden dışa aktarır (tek kayıt).
// import { joinVoiceChannel, createAudioPlayer } from '@voxnup/bot/discord/voice';
import cjs from './voice.js';

export const {
    joinVoiceChannel, getVoiceConnection, getVoiceConnections, getGroups, entersState,
    createAudioPlayer, createAudioResource, generateDependencyReport,
    AudioPlayer, AudioResource, VoiceConnection, PlayerSubscription, VolumeTransformer,
    VoiceConnectionStatus, VoiceConnectionDisconnectReason, AudioPlayerStatus, NoSubscriberBehavior, StreamType,
    demuxProbe, createDefaultAudioReceiveStreamOptions, EndBehaviorType, version,
} = cjs;
export default cjs;
