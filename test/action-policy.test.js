'use strict';
/** İzin listesi (Bot Manager ActionPolicy.cs ile aynı kural) ve v1 çerçevesi. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { ActionPolicy, buildFrame } = require('../lib/action-policy');

const ready = { operation: 'event', t: 'ready', seq: 1, d: { capabilities: { ops: ['message.create', 'dev.eval', 'admin.x', 'self.delete', 'role.create'] } } };

test('v0 listesi her zaman; v1 yalnız ilan edilen ve yasak olmayan', () => {
    const p = new ActionPolicy(['role.create']);
    assert.ok(p.isAllowed('msg_send'));
    assert.ok(p.isAllowed('hello'));
    assert.ok(!p.isAllowed('resume'));
    assert.ok(!p.isAllowed('message.create'));
    p.onServerFrame(ready);
    assert.ok(p.isAllowed('message.create'));
    for (const op of ['dev.eval', 'admin.x', 'self.delete', 'role.create', 'member.kick']) assert.ok(!p.isAllowed(op), op);
    assert.ok(!p.isAllowed('watch_channel'));
});

test('hello sonucu da yetenek verir; yeni bağlantı unutur, resume geri getirir', () => {
    const p = new ActionPolicy();
    p.onServerFrame({ operation: 'result', req_id: 'h1', ok: true, data: { bot_api: 1, capabilities: { ops: ['message.create'] } } });
    assert.ok(p.isAllowed('message.create'));
    p.onConnected();
    assert.ok(!p.isAllowed('message.create'));
    p.onServerFrame({ operation: 'result', req_id: 'h2', ok: true, data: { resumed: true } });
    assert.ok(p.isAllowed('message.create'));
});

test('sayılan işlemler ve çerçeve: v1 adında req_id zarfa taşınır', () => {
    assert.ok(ActionPolicy.isCounted('message.create'));
    assert.ok(ActionPolicy.isCounted('interaction.followup'));
    assert.ok(!ActionPolicy.isCounted('member.kick'));
    assert.equal(buildFrame('message.create', '{"room_id":"r1","req_id":"r5"}'), '__act:{"action":"message.create","req_id":"r5","data":{"room_id":"r1"}}');
    assert.equal(buildFrame('hello', '{"bot_api":1,"req_id":"h1"}'), '__act:{"action":"hello","req_id":"h1","data":{"bot_api":1}}');
    assert.equal(buildFrame('bot_channels_get', '{"req_id":"q1"}'), '__act:{"action":"bot_channels_get","data":{"req_id":"q1"}}');
});
