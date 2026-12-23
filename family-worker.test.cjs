'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const source = fs.readFileSync(path.join(__dirname, 'src/index.js'), 'utf8');
const UID = 'U' + 'a'.repeat(32);
const MEMBER = { key: 'DEP-' + 'b'.repeat(32), name: '測試家屬甲' };
const SECOND = { key: 'DEP-' + 'c'.repeat(32), name: '測試家屬乙' };
const TOPICS = ['行程', '遊覽車車次', '高鐵車次', '福森號車次', '桌次'];
const ENV = {
  APPS_SCRIPT_URL: 'https://script.google.com/macros/s/family-fixture/exec',
  API_SECRET: 'fixture-api-secret',
  LINE_CHANNEL_SECRET: 'fixture-line-secret',
  LINE_CHANNEL_ACCESS_TOKEN: 'fixture-line-access'
};
const approved = fields => ({ success: true, status: 'approved', menuVariant: 'standard', ...fields });
const familyList = members => approved({ responseType: 'family_list', members: members || [MEMBER, SECOND] });
const familyTopics = (fields = {}) => approved({
  responseType: 'family_topics', member: { ...MEMBER }, familyTopics: [...TOPICS], ...fields
});

function fixture(result) {
  const apps = [], line = [], logs = [];
  let eventNumber = 0;
  const sandbox = {
    URL, Request, Response, AbortSignal, TextEncoder, TextDecoder, btoa, atob, crypto: webcrypto,
    console: { error: (...args) => logs.push(args) },
    fetch: async (url, init = {}) => {
      const address = String(url);
      if (address.startsWith('https://script.google.com/')) {
        assert.ok(init.body, 'family queries must not bypass the authenticated Apps Script POST');
        const body = JSON.parse(init.body);
        apps.push(body);
        assert.equal(body.token, ENV.API_SECRET);
        assert.equal(body.lineUserId, UID);
        assert.equal(init.redirect, 'follow');
        assert.ok(init.signal instanceof AbortSignal);
        return Response.json(typeof result === 'function' ? await result(body) : result);
      }
      assert.equal(init.headers.Authorization, 'Bearer ' + ENV.LINE_CHANNEL_ACCESS_TOKEN);
      line.push({ url: address, method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : undefined });
      return Response.json({});
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(source.replace('export default', 'globalThis.worker ='), sandbox);
  return {
    sandbox, apps, line, logs,
    reply: (message, menuContext = {}) => sandbox.buildReply(message, UID, ENV, Date.now() + 10000, menuContext),
    messages: value => JSON.parse(JSON.stringify(sandbox.lineReplyMessages(value))),
    async send(message, options = {}) {
      const index = ++eventNumber;
      const event = {
        type: options.postback ? 'postback' : 'message',
        webhookEventId: 'family-fixture-event-' + index,
        replyToken: 'family-fixture-reply-' + index,
        source: { type: options.group ? 'group' : 'user', userId: UID },
        ...(options.postback ? { postback: { data: message } } : { message: { type: 'text', text: message } })
      };
      const body = JSON.stringify({ events: [event] });
      const key = await webcrypto.subtle.importKey('raw', new TextEncoder().encode(ENV.LINE_CHANNEL_SECRET),
        { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
      const digest = await webcrypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
      const signature = btoa(String.fromCharCode(...new Uint8Array(digest)));
      return sandbox.worker.fetch(new Request('https://worker.example.test/', {
        method: 'POST', body, headers: { 'x-line-signature': options.invalidSignature ? 'invalid' : signature }
      }), ENV);
    }
  };
}

function integratedFamily() {
  const backendFile = fs.readFileSync(path.join(__dirname, 'apps-script-family.test.cjs'), 'utf8');
  const { harness, OWNER } = new Function('require', '__dirname', backendFile.slice(0, backendFile.indexOf("\ntest('")) + '\nreturn {harness, OWNER};')(require, __dirname);
  const backend = harness();
  backend.state.tables.LINE綁定.find(row => row[0] === OWNER)[0] = UID;
  assert.equal(backend.enable().enabled, true);
  const worker = fixture(body => {
    const { token, ...fields } = body;
    return backend.raw(fields);
  });
  return { backend, worker };
}

test('real backend and Worker keep family seats for one query, then return to the owner until the name is entered again', async () => {
  const { backend, worker } = integratedFamily();
  const originalBindings = structuredClone(backend.state.tables.LINE綁定);
  const selected = await worker.reply('家屬甲');
  assert.match(selected.text, /家屬甲/);
  const rail = selected.quickReply.items.find(item => item.action.text === '高鐵車次');
  assert.ok(rail);
  const first = await worker.reply(rail.action.text);
  assert.match(first, /家屬：家屬甲/);
  assert.match(first, /803班次 \/ 第4車廂 \/ 座位4D/);
  assert.match(first, /666班次 \/ 第3車廂 \/ 座位3E/);
  const own = await worker.reply('車次');
  assert.match(own, /主人車/);
  assert.doesNotMatch(own, /家屬：|家屬車A/);
  await worker.reply('家屬甲');
  const dining = worker.messages(await worker.reply('桌次'));
  assert.ok(dining.some(item => item.type === 'text' && /家屬：家屬甲/.test(item.text) && /8/.test(item.text)));
  assert.deepEqual(backend.state.tables.LINE綁定, originalBindings);
});

test('real family itinerary retains its image, and closing the switch invalidates an unused selection', async () => {
  const { backend, worker } = integratedFamily();
  await worker.reply('家屬甲');
  const itinerary = worker.messages(await worker.reply('行程'));
  assert.ok(itinerary.some(item => item.type === 'text' && /家屬：家屬甲/.test(item.text)));
  assert.ok(itinerary.some(item => item.type === 'image' && item.originalContentUrl === 'https://example.com/ac.png'));
  const own = worker.messages(await worker.reply('行程'));
  assert.ok(own.some(item => item.type === 'image' && item.originalContentUrl === 'https://example.com/r02.png'));
  assert.doesNotMatch(JSON.stringify(own), /家屬：/);
  await worker.reply('家屬甲');
  assert.equal(backend.family('disable', {}, 'U' + '1'.repeat(32)).enabled, false);
  assert.match(await worker.reply('車次'), /主人車/);
});

function texts(h, value) {
  return h.messages(value).filter(message => message.type === 'text').map(message => message.text).join('\n');
}

function quickReplies(h, value) {
  return h.messages(value).flatMap(message => message.quickReply?.items || []);
}

test('family admin commands use the dedicated authenticated action instead of binding a command as a name', async () => {
  for (const [command, operation, enabled] of [['開啟家屬關係', 'enable', true], ['關閉家屬關係', 'disable', false]]) {
    const h = fixture({ success: true, status: 'ok', enabled, reply: 'PRIVATE_BACKEND_REPLY', employee: { name: 'PRIVATE_EMPLOYEE' } });
    const reply = texts(h, await h.reply(command));
    assert.equal(h.apps.length, 1);
    assert.deepEqual(h.apps[0], { lineUserId: UID, operation, action: 'family', token: ENV.API_SECRET });
    assert.match(reply, /家屬/);
    assert.match(reply, enabled ? /開啟|啟用/ : /關閉|停用/);
    assert.doesNotMatch(reply, /PRIVATE_|DEP-|fixture/);
    assert.equal(h.line.length, 0);
  }
});

test('an administrator rejection never renders a forged success or any family metadata', async () => {
  for (const status of ['forbidden', 'unbound', 'disabled', 'pending', 'bind_rejected']) {
    const h = fixture({ ...familyList(), status, reply: 'PRIVATE_REPLY', enabled: true });
    const reply = texts(h, await h.reply('開啟家屬關係'));
    assert.match(reply, /管理員|綁定|無權|權限/);
    assert.doesNotMatch(reply, /測試家屬|PRIVATE_|DEP-/);
  }
});

test('a mismatched or malformed toggle confirmation is rejected rather than reporting the wrong setting', async () => {
  for (const result of [
    { success: true, status: 'ok', enabled: false },
    { success: true, status: 'ok', enabled: 'true' },
    { success: true, status: 'ok' },
    { success: true, status: 'approved', enabled: true }
  ]) {
    const h = fixture(result);
    await assert.rejects(h.reply('開啟家屬關係'), error => /^APPS_/.test(error.code));
  }
});

test('family list aliases show only the approved names and ordinary name buttons', async () => {
  for (const command of ['我的家屬', '家屬', '家屬關係']) {
    const h = fixture({ ...familyList(), employee: { id: 'PRIVATE_OWNER', name: 'PRIVATE_OWNER_NAME' }, private: 'PRIVATE_FIELD' });
    const context = {};
    const result = await h.reply(command, context);
    const reply = texts(h, result);
    assert.equal(h.apps.length, 1);
    assert.deepEqual(h.apps[0], { lineUserId: UID, operation: 'list', action: 'family', token: ENV.API_SECRET });
    assert.match(reply, new RegExp(MEMBER.name));
    assert.match(reply, new RegExp(SECOND.name));
    assert.doesNotMatch(reply, /PRIVATE_|DEP-/);
    const choices = quickReplies(h, result);
    assert.deepEqual(choices.map(item => item.action.text), [MEMBER.name, SECOND.name]);
    for (const choice of choices) assert.equal(choice.action.type, 'message');
    assert.equal(context.variant, 'standard');
  }
});

test('family lists remain usable beyond LINE quick-reply capacity without leaking internal keys', async () => {
  const members = Array.from({ length: 15 }, (_, i) => ({
    key: 'DEP-' + i.toString(16).padStart(32, '0'), name: '測試同行人' + (i + 1)
  }));
  const h = fixture(familyList(members));
  const result = await h.reply('我的家屬');
  assert.ok(quickReplies(h, result).length <= 13);
  assert.match(texts(h, result), /測試同行人15/);
  assert.doesNotMatch(JSON.stringify(h.messages(result)), /DEP-/);
  for (const item of quickReplies(h, result)) {
    assert.equal(item.action.type, 'message');
    assert.ok(members.some(member => member.name === item.action.text));
  }
});

test('an empty approved family list has no stale member selection buttons', async () => {
  const h = fixture(familyList([]));
  const result = await h.reply('我的家屬');
  assert.match(texts(h, result), /家屬|同行/);
  assert.equal(quickReplies(h, result).length, 0);
});

test('typing a family name returns one-query topic choices without a persistent target in any button', async () => {
  const h = fixture(familyTopics());
  const context = {};
  const result = await h.reply(MEMBER.name, context);
  assert.deepEqual(h.apps[0], { lineUserId: UID, name: MEMBER.name, action: 'portal', token: ENV.API_SECRET });
  const reply = texts(h, result);
  assert.match(reply, new RegExp(MEMBER.name));
  assert.match(reply, /下(?:一|次)|一次/);
  assert.match(reply, /再.*輸入|重新輸入/);
  const choices = quickReplies(h, result);
  assert.deepEqual(choices.map(item => item.action.text), TOPICS);
  for (const choice of choices) {
    assert.equal(choice.action.type, 'message');
    assert.equal(choice.action.data, undefined);
  }
  assert.doesNotMatch(JSON.stringify(h.messages(result)), /DEP-|family:query|PRIVATE_/);
  assert.equal(context.variant, 'standard');
});

test('route-specific family choices do not add unavailable transport buttons', async () => {
  const topics = ['行程', '車次', '桌次'];
  const h = fixture(familyTopics({ familyTopics: topics }));
  const result = await h.reply(MEMBER.name);
  assert.deepEqual(quickReplies(h, result).map(item => item.action.text), topics);
});

test('only the backend-selected next command displays family data; the next command returns to self until the name is entered again', async () => {
  let pending = false;
  const h = fixture(body => {
    if (body.name === MEMBER.name) { pending = true; return familyTopics(); }
    assert.equal(body.action, 'portal');
    assert.equal(body.name, undefined);
    const family = pending; pending = false;
    return approved({ reply: family ? '家屬高鐵車次：803 / 第4車廂 / 座位4D' : '本人高鐵車次：805 / 第2車廂 / 座位2A',
      ...(family ? { familyMemberName: MEMBER.name } : {}) });
  });
  await h.reply(MEMBER.name);
  const first = texts(h, await h.reply('高鐵車次'));
  assert.match(first, new RegExp('家屬[：:]\\s*' + MEMBER.name));
  assert.match(first, /803.*第4車廂.*座位4D/);
  assert.match(first, /自己|本人/);
  const second = texts(h, await h.reply('高鐵車次'));
  assert.equal(second, '本人高鐵車次：805 / 第2車廂 / 座位2A');
  assert.doesNotMatch(second, new RegExp(MEMBER.name));
  await h.reply(MEMBER.name);
  const third = texts(h, await h.reply('高鐵車次'));
  assert.match(third, new RegExp(MEMBER.name));
  assert.match(third, /座位4D/);
  for (const call of h.apps.filter(body => body.topic)) {
    assert.equal(call.topic, '高鐵車次');
    assert.equal(call.memberKey, undefined);
  }
});

test('family itinerary images retain their approved image and add an identifying one-query notice', async () => {
  const imageUrl = 'https://example.test/family-itinerary.png';
  const h = fixture(approved({ imageUrl, familyMemberName: MEMBER.name }));
  const messages = h.messages(await h.reply('行程'));
  assert.ok(messages.length <= 5);
  assert.deepEqual(messages.filter(message => message.type === 'image'), [
    { type: 'image', originalContentUrl: imageUrl, previewImageUrl: imageUrl }
  ]);
  assert.match(messages.filter(message => message.type === 'text').map(message => message.text).join('\n'), new RegExp(MEMBER.name));
});

test('family dining seats and route notices remain visible with the family name', async () => {
  const h = fixture(approved({ reply: '第3桌 / 座位7', diningReply: '第3桌 / 座位7', familyMemberName: MEMBER.name }));
  const reply = texts(h, await h.reply('桌次'));
  assert.match(reply, new RegExp(MEMBER.name));
  assert.match(reply, /第3桌 \/ 座位7/);
  assert.match(reply, /重新輸入|再.*輸入/);
});

test('disabled and unauthorized family operations use safe fixed replies without rendering forged member fields', async () => {
  for (const status of ['family_disabled', 'forbidden', 'family_unavailable', 'member_not_found', 'unbound', 'pending', 'disabled', 'bind_rejected']) {
    const h = fixture({ ...familyList(), status, reply: 'PRIVATE_REPLY', familyMemberName: 'PRIVATE_NAME' });
    const result = await h.reply('我的家屬');
    assert.doesNotMatch(JSON.stringify(h.messages(result)), /測試家屬|PRIVATE_|DEP-/);
    assert.equal(quickReplies(h, result).length, 0);
    if (status === 'family_disabled') assert.match(texts(h, result), /關閉|未開啟|未啟用/);
  }
});

test('malformed family lists, member names, keys and topic options fail closed', async () => {
  const invalidNames = ['', ' ', '甲\n乙', '甲\u0000乙', '甲'.repeat(101), null, ['測試家屬甲'], {}];
  const invalidKeys = ['', '349', 'DEP-X', 'DEP-' + 'G'.repeat(32), null, {}];
  const bad = [
    { ...familyList(), members: null },
    { ...familyList(), members: {} },
    { ...familyList(), members: [null] },
    ...invalidNames.map(name => familyTopics({ member: { ...MEMBER, name } })),
    ...invalidKeys.map(key => familyTopics({ member: { ...MEMBER, key } })),
    ...[null, {}, [], ['房間號碼'], ['行程', '行程'], ['行程', 'menu:rail'], ['行程', {}]].map(familyTopicsValue => familyTopics({ familyTopics: familyTopicsValue }))
  ];
  for (const result of bad) {
    const h = fixture(result);
    await assert.rejects(h.reply(result.responseType === 'family_list' ? '我的家屬' : MEMBER.name), error => /^APPS_/.test(error.code));
    assert.equal(h.line.length, 0);
  }
});

test('malformed family annotations cannot label arbitrary text or raw employee data as an approved family response', async () => {
  for (const familyMemberName of ['', ' ', '甲\n乙', '甲'.repeat(101), null, [], {}]) {
    const h = fixture(approved({ reply: 'PRIVATE_REPLY', familyMemberName }));
    await assert.rejects(h.reply('高鐵車次'), error => /^APPS_/.test(error.code));
  }
  for (const status of ['unbound', 'pending', 'disabled', 'bind_rejected', 'family_disabled']) {
    const h = fixture({ ...familyTopics(), status, familyMemberName: 'PRIVATE_NAME', reply: 'PRIVATE_REPLY' });
    const reply = await h.reply('高鐵車次');
    assert.doesNotMatch(JSON.stringify(h.messages(reply)), /測試家屬|PRIVATE_|DEP-/);
  }
});

test('retired family-target postbacks are rejected locally and never interpreted as names or an enduring selection', async () => {
  for (const command of [
    'family:query:' + MEMBER.key + ':行程', 'family:select:' + MEMBER.key, 'family:unexpected', 'family:query:invalid:table'
  ]) {
    const h = fixture(approved({ reply: 'PRIVATE_REPLY' }));
    const result = await h.reply(command);
    assert.equal(h.apps.length, 0);
    assert.doesNotMatch(JSON.stringify(h.messages(result)), /PRIVATE_|DEP-/);
    assert.match(texts(h, result), /無效|重新|家屬/);
  }
});

test('group requests do not call Apps Script or reveal family details and invalid LINE signatures remain rejected', async () => {
  for (const [command, postback] of [['開啟家屬關係', false], [MEMBER.name, false], ['menu:table', true]]) {
    const h = fixture(familyTopics());
    const response = await h.send(command, { group: true, postback });
    assert.equal(response.status, 200);
    assert.equal(h.apps.length, 0);
    const replies = h.line.filter(call => call.url.endsWith('/message/reply'));
    assert.equal(replies.length, 1);
    assert.match(replies[0].body.messages[0].text, /一對一/);
    assert.doesNotMatch(JSON.stringify(replies), /測試家屬|DEP-/);
  }
  const h = fixture(familyTopics());
  const response = await h.send('我的家屬', { invalidSignature: true });
  assert.equal(response.status, 401);
  assert.equal(h.apps.length, 0);
  assert.equal(h.line.length, 0);
});
