const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');

// Code.gs is plain JS; load it into a sandbox with a CommonJS-like module object.
const sandbox = { module: { exports: {} }, console };
vm.createContext(sandbox);
for (const f of ['Code.gs', 'Auth.gs', 'Telegram.gs', 'Chat.gs']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), sandbox);
const C = sandbox.module.exports;

const valid = { name: 'Айдана', contact: '+7 (700) 123-45-67', type: 'legal', details: 'Маған құқықтық кеңес керек.', anonymous: false };

test('accepts a complete valid request', () => {
  const r = C.validateRequest(valid);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.value.typeLabel, C.HELP_TYPES.legal);
});

test('rejects missing name and contact when not anonymous', () => {
  const r = C.validateRequest({ ...valid, name: '', contact: '' });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.errors.length, 2);
});

test('anonymous request needs no name/contact and drops the name', () => {
  const r = C.validateRequest({ ...valid, name: 'Айдана', contact: '', anonymous: true });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.value.name, '');
});

test('rejects unknown help type, short and long details', () => {
  assert.strictEqual(C.validateRequest({ ...valid, type: 'hack' }).ok, false);
  assert.strictEqual(C.validateRequest({ ...valid, details: 'қысқа' }).ok, false);
  assert.strictEqual(C.validateRequest({ ...valid, details: 'а'.repeat(3001) }).ok, false);
});

test('rejects non-object input', () => {
  assert.strictEqual(C.validateRequest(null).ok, false);
  assert.strictEqual(C.validateRequest('x').ok, false);
});

test('contact accepts phones and telegram logins, rejects junk', () => {
  assert.ok(C.isValidContact('+77001234567'));
  assert.ok(C.isValidContact('8 700 123 45 67'));
  assert.ok(C.isValidContact('@aidana_kz'));
  assert.ok(!C.isValidContact('12345'));
  assert.ok(!C.isValidContact('<script>'));
  assert.ok(!C.isValidContact('@ab'));
});

test('sanitizeCell neutralises formulas, control chars and length', () => {
  assert.strictEqual(C.sanitizeCell('=HYPERLINK("x")'), '\'=HYPERLINK("x")');
  assert.strictEqual(C.sanitizeCell('+1+1'), "'+1+1");
  assert.strictEqual(C.sanitizeCell('a\u0000b'), 'ab');
  assert.strictEqual(C.sanitizeCell('abcdef', 3), 'abc');
  assert.strictEqual(C.sanitizeCell(null), '');
});

test('makeTicket produces valid tickets', () => {
  for (let i = 0; i < 200; i++) assert.ok(C.isValidTicket(C.makeTicket()));
  assert.strictEqual(C.makeTicket(() => 0), 'ADL-AAAAAA');
});

test('normalizeTicket tolerates case, spaces and missing prefix', () => {
  assert.strictEqual(C.normalizeTicket(' adl-7kq2mx '), 'ADL-7KQ2MX');
  assert.strictEqual(C.normalizeTicket('7KQ2MX'), 'ADL-7KQ2MX');
  assert.strictEqual(C.normalizeTicket('ADL7KQ2MX'), 'ADL-7KQ2MX');
  assert.ok(!C.isValidTicket(C.normalizeTicket('ADL-0O1I00')));
});

test('validateAdminUpdate checks status and reply length', () => {
  assert.strictEqual(C.validateAdminUpdate(C.STATUSES[1], 'ok'), null);
  assert.ok(C.validateAdminUpdate('Hacked', ''));
  assert.ok(C.validateAdminUpdate(C.STATUSES[0], 'x'.repeat(2001)));
});

test('errors are returned in Russian when lang is ru', () => {
  const r = C.validateRequest({ ...valid, type: 'x', lang: 'ru' });
  assert.strictEqual(r.errors.length, 1);
  assert.strictEqual(r.errors[0], C.t_('type', 'ru'));
  assert.strictEqual(C.t_('type', 'ru'), 'Выберите вид помощи.');
  assert.strictEqual(C.t_('type', 'de'), C.t_('type', 'kk'));
});

test('normalizePhone accepts Kazakh formats and rejects others', () => {
  assert.strictEqual(C.normalizePhone('8 (700) 123-45-67'), '+77001234567');
  assert.strictEqual(C.normalizePhone('+7 700 123 45 67'), '+77001234567');
  assert.strictEqual(C.normalizePhone('7001234567'), '+77001234567');
  assert.strictEqual(C.normalizePhone('12345'), '');
  assert.strictEqual(C.normalizePhone('+1 202 555 0100 99'), '');
});

test('validateRegistration checks phone, name and password length', () => {
  const okR = C.validateRegistration({ phone: '87001234567', name: 'Айдана', password: 'secret1' });
  assert.strictEqual(okR.ok, true);
  assert.strictEqual(okR.value.phone, '+77001234567');
  const bad = C.validateRegistration({ phone: '123', name: 'A', password: '123', lang: 'ru' });
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(bad.errors.length, 3);
  assert.strictEqual(bad.errors[2], C.t_('passLen', 'ru'));
});

test('bytesToHex_ handles signed bytes', () => {
  assert.strictEqual(C.bytesToHex_([0, 15, -1, 127]), '000fff7f');
});

test('decideContact accepts only the sender own matching number', () => {
  const c = { phone_number: '77001234567', user_id: 42 };
  assert.strictEqual(C.decideContact('+77001234567', c, 42), 'verified');
  assert.strictEqual(C.decideContact('+77001234567', { phone_number: '+7 700 123 45 67', user_id: 42 }, 42), 'verified');
  assert.strictEqual(C.decideContact('+77009999999', c, 42), 'mismatch');
  assert.strictEqual(C.decideContact('+77001234567', c, 43), 'notOwn');
  assert.strictEqual(C.decideContact('+77001234567', { phone_number: '77001234567' }, 42), 'notOwn');
  assert.strictEqual(C.decideContact('+77001234567', null, 42), 'notOwn');
});

test('parseStartNonce extracts only safe start payloads', () => {
  assert.strictEqual(C.parseStartNonce('/start abcdef0123456789abcdef01'), 'abcdef0123456789abcdef01');
  assert.strictEqual(C.parseStartNonce('/start'), '');
  assert.strictEqual(C.parseStartNonce('/start ../../x'), '');
  assert.strictEqual(C.parseStartNonce('hello'), '');
});

test('checkCode accepts only the right code within attempt limit', () => {
  const p = { code: '012345', attempts: 0 };
  assert.strictEqual(C.checkCode(p, '012345', 5), 'ok');
  assert.strictEqual(C.checkCode(p, ' 012-345 ', 5), 'ok');
  assert.strictEqual(C.checkCode(p, '12345', 5), 'bad');
  assert.strictEqual(C.checkCode({ code: '012345', attempts: 5 }, '012345', 5), 'locked');
  assert.strictEqual(C.checkCode({ status: 'pending' }, '', 5), 'bad');
});

test('validateRequest allows empty contact when the phone is hidden', () => {
  const base = { name: 'Айдана', contact: '', type: 'psych', details: 'Маған көмек керек, өтінемін.' };
  assert.strictEqual(C.validateRequest(base).ok, false);
  assert.strictEqual(C.validateRequest(Object.assign({ hidePhone: true }, base)).ok, true);
  const v = C.validateRequest(Object.assign({ hidePhone: true }, base)).value;
  assert.strictEqual(v.name, 'Айдана');
  assert.strictEqual(v.contact, '');
});

test('cleanChatText trims and rejects empty or oversized text', () => {
  assert.strictEqual(C.cleanChatText('  сәлем \r\n '), 'сәлем');
  assert.strictEqual(C.cleanChatText('   '), '');
  assert.strictEqual(C.cleanChatText(null), '');
  assert.strictEqual(C.cleanChatText('x'.repeat(2001)), '');
});

test('buildThread starts with the request and shows legacy reply only without messages', () => {
  const req = { details: 'Көмек керек', created: 'd1', reply: 'Ескі жауап', updated: 'd2' };
  const t1 = C.buildThread(req, []);
  assert.strictEqual(t1.length, 2);
  assert.strictEqual(t1[0].from, 'student');
  assert.strictEqual(t1[1].from, 'psych');
  assert.strictEqual(C.awaitingReply(t1), false);
  const t2 = C.buildThread(req, [{ from: 'psych', text: 'Сәлем', at: 'd3' }, { from: 'student', text: 'Рахмет', at: 'd4' }]);
  assert.strictEqual(t2.length, 3);
  assert.strictEqual(C.awaitingReply(t2), true);
});
