// @voxnup/bot/discord/voice — @discordjs/voice uyumlu alt küme (bot sunucu başına bir ses bağlantısı).
import { EventEmitter } from 'events';

export type Snowflake = string;

export declare const VoiceConnectionStatus: {
    readonly Signalling: 'signalling'; readonly Connecting: 'connecting'; readonly Ready: 'ready';
    readonly Disconnected: 'disconnected'; readonly Destroyed: 'destroyed';
};
export type VoiceConnectionStatus = typeof VoiceConnectionStatus[keyof typeof VoiceConnectionStatus];
export declare const VoiceConnectionDisconnectReason: { readonly WebSocketClose: 0; readonly AdapterUnavailable: 1; readonly EndpointRemoved: 2; readonly Manual: 3 };
export declare const AudioPlayerStatus: {
    readonly Idle: 'idle'; readonly Buffering: 'buffering'; readonly Paused: 'paused'; readonly Playing: 'playing'; readonly AutoPaused: 'autopaused';
};
export type AudioPlayerStatus = typeof AudioPlayerStatus[keyof typeof AudioPlayerStatus];
export declare const NoSubscriberBehavior: { readonly Pause: 'pause'; readonly Play: 'play'; readonly Stop: 'stop' };
export declare const StreamType: { readonly Arbitrary: 'arbitrary'; readonly Raw: 'raw'; readonly OggOpus: 'ogg/opus'; readonly WebmOpus: 'webm/opus'; readonly Opus: 'opus' };
export declare const EndBehaviorType: { readonly Manual: 0; readonly AfterSilence: 1; readonly AfterInactivity: 2 };

export interface JoinConfig { channelId: Snowflake; guildId: Snowflake; group: string; selfDeaf: boolean; selfMute: boolean }
export interface CreateVoiceConnectionOptions {
    channelId: Snowflake; guildId: Snowflake;
    /** guild.voiceAdapterCreator (@voxnup/bot/discord) */
    adapterCreator: (...args: any[]) => any;
    group?: string; selfDeaf?: boolean; selfMute?: boolean; debug?: boolean;
}
export interface VoiceConnectionState { status: VoiceConnectionStatus; reason?: number; closeCode?: number; /** Voxnup ayrılma nedeni: kicked, afk, lost, disconnected */ voxnupReason?: string }

export declare class VoiceConnection extends EventEmitter {
    joinConfig: JoinConfig;
    rejoinAttempts: number;
    state: VoiceConnectionState;
    /** Voxnup oda / kanal anahtarı */
    readonly voxnupRoomKey: string | null;
    readonly voxnupChannelKey: string;
    /** Desteklenmez (Voxnup botları yalnız ses gönderir). */
    readonly receiver: never;
    rejoin(joinConfig?: Partial<JoinConfig>): boolean;
    disconnect(): boolean;
    destroy(adapterAvailable?: boolean): void;
    subscribe(player: AudioPlayer): PlayerSubscription | undefined;
    setSpeaking(enabled: boolean): false;
    on(event: 'stateChange', listener: (oldState: VoiceConnectionState, newState: VoiceConnectionState) => void): this;
    on(event: VoiceConnectionStatus, listener: (oldState: VoiceConnectionState, newState: VoiceConnectionState) => void): this;
    on(event: 'error', listener: (error: Error) => void): this;
    on(event: string, listener: (...args: any[]) => void): this;
}
export declare class PlayerSubscription { readonly connection: VoiceConnection; readonly player: AudioPlayer; unsubscribe(): void }

export declare class VolumeTransformer {
    volume: number; readonly volumeLogarithmic: number; readonly volumeDecibels: number;
    setVolume(volume: number): void; setVolumeLogarithmic(volume: number): void; setVolumeDecibels(db: number): void;
}
export declare class AudioResource<T = unknown> {
    readonly playStream: null; metadata: T; started: boolean; ended: boolean;
    readonly playbackDuration: number;
    /** inlineVolume: true ise (0..2'ye kırpılır) */
    readonly volume?: VolumeTransformer;
    /** Voxnup'ta çalınan kaynak (dosya yolu ya da adres) */
    readonly voxnupSource: string;
}
export interface AudioPlayerState { status: AudioPlayerStatus; resource?: AudioResource<any> }
export declare class AudioPlayer extends EventEmitter {
    readonly behaviors: { noSubscriber: string; maxMissedFrames: number };
    readonly subscribers: PlayerSubscription[];
    readonly playable: VoiceConnection[];
    state: AudioPlayerState;
    play<T>(resource: AudioResource<T>): void;
    stop(force?: boolean): boolean;
    pause(interpolateSilence?: boolean): boolean;
    unpause(): boolean;
    checkPlayable(): boolean;
    on(event: 'stateChange', listener: (oldState: AudioPlayerState, newState: AudioPlayerState) => void): this;
    on(event: AudioPlayerStatus, listener: (oldState: AudioPlayerState, newState: AudioPlayerState) => void): this;
    on(event: 'error', listener: (error: Error & { resource: AudioResource<any> }) => void): this;
    on(event: string, listener: (...args: any[]) => void): this;
}

/** Aynı sunucuda (guildId) bağlantı varsa yeni odaya geçer; başka sunuculardaki bağlantılar sürer. */
export declare function joinVoiceChannel(options: CreateVoiceConnectionOptions): VoiceConnection;
export declare function getVoiceConnection(guildId: Snowflake, group?: string): VoiceConnection | undefined;
export declare function getVoiceConnections(group?: string): Map<Snowflake, VoiceConnection> | undefined;
export declare function getGroups(): Map<string, Map<Snowflake, VoiceConnection>>;
export declare function createAudioPlayer(options?: { behaviors?: { noSubscriber?: string; maxMissedFrames?: number }; debug?: boolean }): AudioPlayer;
/** input: dosya yolu (assetsDir altında) ya da http(s) adresi. Akış (Readable) desteklenmez. */
export declare function createAudioResource<T = null>(input: string, options?: { inputType?: string; metadata?: T; inlineVolume?: boolean; silencePaddingFrames?: number }): AudioResource<T>;
export declare function entersState<T extends VoiceConnection | AudioPlayer>(target: T, status: string, timeoutOrSignal: number | AbortSignal): Promise<T>;
export declare function generateDependencyReport(): string;
export declare const version: string;
