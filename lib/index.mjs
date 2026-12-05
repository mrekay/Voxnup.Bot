// ESM girişi: aynı CommonJS modülünü yeniden dışa aktarır (tek örnek, çift paket sorunu yok).
import cjs from './index.js';

export const { VoxBot, EmbedBuilder, Colors, RateLimiter, LoginError, Environments, version, bots } = cjs;
export default cjs;
