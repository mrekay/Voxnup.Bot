'use strict';
/**
 * Botun gönderebileceği WS işlemleri (Bot Manager Core/Runtime/ActionPolicy.cs ile aynı kural).
 *  - v0: sabit liste (donmuş).
 *  - v1: sunucunun ready.capabilities.ops'ta ilan ettiği işlemler, yasak ad alanları (dev.*, admin.*,
 *    self.delete) ve ek yasak listesi dışında. ready gelmeden yalnız hello (oturum devamı da hello {resume}).
 */
const V0_ACTIONS = new Set([
    'msg_send', 'msg_delete', 'typing_start', 'typing_stop', 'usr_activity', 'update_presence',
    'get_room_users', 'get_online_friends', 'find_user_voice_room', 'join_room', 'leave_room',
    'move_user', 'deafen_user', 'undeafen_user', 'kick_from_room',
    'get_member_perms', 'timeout_user', 'remove_timeout',
    'app_commands_set', 'app_commands_get', 'interaction_respond',
    // bot protokolü (req_id'li istek/yanıt)
    'bot_channels_get', 'channel_members_get', 'room_messages_get', 'channel_bans_get',
    'channel_member_kick', 'channel_member_ban', 'channel_member_unban',
]);
const DENY_PREFIXES = ['dev.', 'admin.'];
const DENY_OPS = new Set(['self.delete']);
const COUNTED = new Set(['msg_send', 'interaction_respond', 'message.create', 'message.edit', 'interaction.respond', 'interaction.followup', 'interaction.edit_reply']);

const isV1Name = (action) => action === 'hello' || String(action).indexOf('.') > 0;

class ActionPolicy {
    /** @param {string[]} [extraDeny] kum havuzu için ek yasak işlemler */
    constructor(extraDeny) {
        this.extraDeny = new Set((extraDeny || []).map((x) => String(x).trim()).filter(Boolean));
        this.ops = null;
    }
    onConnected() { if (this.ops) this.lastOps = this.ops; this.ops = null; }
    /** ready olayı ya da hello sonucu: ilan edilen işlemleri al. */
    onServerFrame(evt) {
        if (!evt || typeof evt !== 'object') return;
        let d = null;
        if (evt.operation === 'event' && evt.t === 'ready') d = evt.d;
        else if (evt.operation === 'result' && evt.ok && evt.data && evt.data.bot_api === 1) d = evt.data;
        if (d && d.capabilities && Array.isArray(d.capabilities.ops)) { this.ops = new Set(d.capabilities.ops.map(String)); return; }
        // Oturum sürdürüldü (resume): önceki bağlantının yetenekleri geçerli.
        const resumed = (evt.operation === 'event' && evt.t === 'resumed')
            || (evt.operation === 'result' && evt.ok && evt.data && evt.data.resumed === true);
        if (resumed && !this.ops && this.lastOps) this.ops = this.lastOps;
    }
    isDenied(action) {
        return DENY_OPS.has(action) || this.extraDeny.has(action) || DENY_PREFIXES.some((p) => action.startsWith(p));
    }
    isAllowed(action) {
        if (action === 'hello') return true; // el sıkışma (resume da hello ile)
        if (V0_ACTIONS.has(action)) return true;
        return !!this.ops && this.ops.has(action) && !this.isDenied(action);
    }
    static isCounted(action) { return COUNTED.has(action); }
}

/**
 * "__act:" çerçevesi. v1 işleminde (hello ya da noktalı ad) veri nesnesindeki req_id zarfa taşınır:
 * __act:{"action":A,"req_id":R,"data":D}. v0 işlemleri bugünkü gibi gider.
 */
function buildFrame(action, dataJson) {
    if (isV1Name(action) && dataJson.indexOf('"req_id"') >= 0) {
        let d = null;
        try { d = JSON.parse(dataJson); } catch (_) { d = null; }
        if (d && typeof d === 'object' && !Array.isArray(d) && typeof d.req_id === 'string') {
            const reqId = d.req_id;
            delete d.req_id;
            return '__act:{"action":' + JSON.stringify(action) + ',"req_id":' + JSON.stringify(reqId) + ',"data":' + JSON.stringify(d) + '}';
        }
    }
    return '__act:{"action":' + JSON.stringify(action) + ',"data":' + dataJson + '}';
}

module.exports = { ActionPolicy, V0_ACTIONS, buildFrame, isV1Name };
