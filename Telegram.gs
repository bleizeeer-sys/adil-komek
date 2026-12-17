/**
 * Telegram арқылы нөмірді растау / Подтверждение номера через Telegram (бесплатно).
 *
 * 1. Сайт userStartRegistration() шақырады → t.me/<бот>?start=<nonce> сілтемесін алады.
 * 2. Пайдаланушы ботта «Нөмірді бөлісу» батырмасын басады. Telegram тек аккаунт иесінің
 *    өз нөмірін жібереді (contact.user_id === from.id), сондықтан бөтен нөмір өтпейді.
 * 3. Сайт әр 3 секунд сайын checkRegistration() шақырады; сервер сол кезде getUpdates арқылы
 *    бот хабарламаларын өңдейді (webhook қажет емес).
 *
 * Бот токені админ панелінде енгізіледі (Script Properties → TELEGRAM_BOT_TOKEN).
 */

var TG_TEXT = {
  ask: '👋 Сәлем! / Здравствуйте!\n\nТіркелуді аяқтау үшін төмендегі батырманы басып, нөміріңізбен бөлісіңіз.\n' +
    'Чтобы завершить регистрацию, нажмите кнопку ниже и поделитесь своим номером.',
  button: '📱 Нөмірді бөлісу / Поделиться номером',
  code: '🔐 Растау коды / Код подтверждения:\n\n{code}\n\nКодты сайтқа енгізіңіз. Ешкімге айтпаңыз!\nВведите код на сайте. Никому его не сообщайте!',
  mismatch: '❌ Бұл нөмір сайтта енгізілген нөмірге сәйкес емес.\n❌ Этот номер не совпадает с номером, указанным на сайте.',
  notOwn: '❌ Тек өз нөміріңізбен бөлісуге болады (батырма арқылы).\n❌ Можно отправить только свой номер (через кнопку).',
  expired: '⌛ Сілтеме ескірген. Сайтта қайта тіркеліңіз.\n⌛ Ссылка устарела. Зарегистрируйтесь на сайте заново.',
  hello: 'Бұл — «Әділ Көмек» платформасының боты. Тіркелу сайт арқылы басталады.\n' +
    'Это бот платформы «Әділ Көмек». Регистрация начинается на сайте.'
};

/* ===================== Таза функциялар ===================== */

/** Telegram-нан келген контактіні тексереді: 'verified' | 'notOwn' | 'mismatch'. */
function decideContact(expectedPhone, contact, fromId) {
  if (!contact || !fromId || contact.user_id !== fromId) return 'notOwn';
  return normalizePhone(contact.phone_number) === expectedPhone ? 'verified' : 'mismatch';
}

/** '/start abc123' → 'abc123' (тек әріп/сан, 8–64 таңба), әйтпесе ''. */
function parseStartNonce(text) {
  var m = /^\/start\s+([A-Za-z0-9]{8,64})\s*$/.exec(String(text || ''));
  return m ? m[1] : '';
}

/** 6 таңбалы код / 6-значный код. */
function makeCode_() {
  var hex = Utilities.getUuid().replace(/-/g, '');
  return String(parseInt(hex.slice(0, 12), 16) % 1000000 + 1000000).slice(1);
}

/** Кодты тексереді: 'ok' | 'bad' | 'locked'. */
function checkCode(pending, code, maxAttempts) {
  if (!pending || !pending.code) return 'bad';
  if ((pending.attempts || 0) >= maxAttempts) return 'locked';
  return String(code || '').replace(/\D/g, '') === pending.code ? 'ok' : 'bad';
}

/* ===================== Сайттан шақырылатын функциялар ===================== */

/** Сайт әр бірнеше секунд сайын шақырады. Нәтиже: {done:false} немесе {done:true, token, phone, name}. */
function checkRegistration(nonce, rawLang) {
  var lang = lang_(rawLang);
  try {
    if (!/^[a-f0-9]{24}$/.test(String(nonce || ''))) return fail_(t_('verifyExpired', lang));
    processTelegramUpdates_();
    var cache = CacheService.getScriptCache();
    var raw = cache.get('preg_' + nonce);
    if (!raw) return fail_(t_('verifyExpired', lang));
    var pending = JSON.parse(raw);
    if (pending.status === 'mismatch') return ok_({ done: false, mismatch: true, message: t_('phoneMismatch', lang) });
    return ok_({ done: false, codeSent: pending.status === 'codeSent' });
  } catch (err) {
    console.error('checkRegistration failed: ' + (err && err.stack || err));
    return fail_(t_('server', lang));
  }
}

/** Сайттағы кодты тексеріп, пайдаланушыны жасайды. */
function confirmRegistration(nonce, code, rawLang) {
  var lang = lang_(rawLang);
  try {
    if (!/^[a-f0-9]{24}$/.test(String(nonce || ''))) return fail_(t_('verifyExpired', lang));
    var cache = CacheService.getScriptCache();
    var lock = LockService.getScriptLock();
    lock.waitLock(10000);
    var pending;
    try {
      var raw = cache.get('preg_' + nonce);
      if (!raw) return fail_(t_('verifyExpired', lang));
      pending = JSON.parse(raw);
      var verdict = checkCode(pending, code, AUTH.CODE_ATTEMPTS);
      if (verdict === 'locked') { cache.remove('preg_' + nonce); return fail_(t_('codeLocked', lang)); }
      if (verdict === 'bad') {
        pending.attempts = (pending.attempts || 0) + 1;
        cache.put('preg_' + nonce, JSON.stringify(pending), AUTH.VERIFY_SEC);
        return fail_(t_('codeBad', lang));
      }
      cache.remove('preg_' + nonce);
    } finally {
      lock.releaseLock();
    }
    var session = createUser_(pending);
    if (!session) return fail_(t_('exists', lang));
    return ok_(session);
  } catch (err) {
    console.error('confirmRegistration failed: ' + (err && err.stack || err));
    return fail_(t_('server', lang));
  }
}

/** Админ: бот токенін сақтау (getMe арқылы тексеріледі). */
function adminSetBotToken(token, botToken, rawLang) {
  var lang = lang_(rawLang);
  try {
    if (!isAdmin_(token)) return fail_(t_('session', lang));
    var tgToken = String(botToken || '').trim();
    if (!/^\d{5,15}:[A-Za-z0-9_-]{30,50}$/.test(tgToken)) return fail_(t_('botTokenBad', lang));
    var username = installBotToken_(tgToken);
    return username ? ok_({ username: username }) : fail_(t_('botTokenBad', lang));
  } catch (err) {
    console.error('adminSetBotToken failed: ' + (err && err.stack || err));
    return fail_(t_('server', lang));
  }
}

/** Админ: бот бапталған ба? */
function adminBotStatus(token, rawLang) {
  var lang = lang_(rawLang);
  if (!isAdmin_(token)) return fail_(t_('session', lang));
  return ok_({ username: getBotUsername_() });
}

/* ===================== Ішкі функциялар ===================== */

/** Токенді тексеріп сақтайды. Нәтиже: бот username немесе ''. */
function installBotToken_(tgToken) {
  var me = tgApi_(tgToken, 'getMe', {});
  if (!me || !me.ok) return '';
  tgApi_(tgToken, 'deleteWebhook', {}); // getUpdates жұмыс істеуі үшін
  var props = PropertiesService.getScriptProperties();
  props.setProperty('TELEGRAM_BOT_TOKEN', tgToken);
  props.setProperty('TELEGRAM_BOT_USERNAME', me.result.username);
  props.deleteProperty('TG_OFFSET');
  return me.result.username;
}

/** Бір реттік орнату: егер жобада BOOTSTRAP_TG_TOKEN болса (репозиторийде жоқ), оны сақтайды. */
function bootstrapBot_() {
  if (typeof BOOTSTRAP_TG_TOKEN === 'undefined') return;
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('TELEGRAM_BOT_TOKEN') === BOOTSTRAP_TG_TOKEN) return;
  installBotToken_(BOOTSTRAP_TG_TOKEN);
}

function getBotUsername_() {
  var props = PropertiesService.getScriptProperties();
  return props.getProperty('TELEGRAM_BOT_TOKEN') ? (props.getProperty('TELEGRAM_BOT_USERNAME') || '') : '';
}

function tgApi_(tgToken, method, payload) {
  var resp = UrlFetchApp.fetch('https://api.telegram.org/bot' + tgToken + '/' + method, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(payload || {}), muteHttpExceptions: true
  });
  try { return JSON.parse(resp.getContentText()); } catch (e) { return null; }
}

/** Бот хабарламаларын өңдейді. Бір уақытта бір ғана өңдеуші жұмыс істейді. */
function processTelegramUpdates_() {
  var props = PropertiesService.getScriptProperties();
  var tgToken = props.getProperty('TELEGRAM_BOT_TOKEN');
  if (!tgToken) return;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(4000)) return;
  try {
    var offset = Number(props.getProperty('TG_OFFSET') || 0);
    var res = tgApi_(tgToken, 'getUpdates', { offset: offset, timeout: 0, limit: 50, allowed_updates: ['message'] });
    if (!res || !res.ok) { console.error('getUpdates failed: ' + JSON.stringify(res)); return; }
    res.result.forEach(function (u) {
      offset = Math.max(offset, u.update_id + 1);
      try { handleTelegramMessage_(tgToken, u.message); } catch (e) { console.error('TG message failed: ' + e); }
    });
    props.setProperty('TG_OFFSET', String(offset));
  } finally {
    lock.releaseLock();
  }
}

function handleTelegramMessage_(tgToken, msg) {
  if (!msg || !msg.chat || msg.chat.type !== 'private') return;
  var cache = CacheService.getScriptCache();
  var chatId = msg.chat.id;
  var reply = function (text, markup) {
    tgApi_(tgToken, 'sendMessage', { chat_id: chatId, text: text, reply_markup: markup || { remove_keyboard: true } });
  };

  var nonce = parseStartNonce(msg.text);
  if (nonce) {
    if (!cache.get('preg_' + nonce)) return reply(TG_TEXT.expired);
    cache.put('tgchat_' + chatId, nonce, AUTH.VERIFY_SEC);
    return reply(TG_TEXT.ask, {
      keyboard: [[{ text: TG_TEXT.button, request_contact: true }]], resize_keyboard: true, one_time_keyboard: true
    });
  }

  if (msg.contact) {
    var n = cache.get('tgchat_' + chatId);
    var raw = n ? cache.get('preg_' + n) : null;
    if (!raw) return reply(TG_TEXT.expired);
    var pending = JSON.parse(raw);
    var verdict = decideContact(pending.phone, msg.contact, msg.from && msg.from.id);
    if (verdict === 'notOwn') return reply(TG_TEXT.notOwn);
    pending.tgId = msg.from.id;
    if (verdict !== 'verified') {
      pending.status = 'mismatch';
      cache.put('preg_' + n, JSON.stringify(pending), AUTH.VERIFY_SEC);
      return reply(TG_TEXT.mismatch);
    }
    pending.status = 'codeSent';
    pending.code = makeCode_();
    pending.attempts = 0;
    cache.put('preg_' + n, JSON.stringify(pending), AUTH.VERIFY_SEC);
    cache.remove('tgchat_' + chatId);
    return reply(TG_TEXT.code.replace('{code}', pending.code));
  }

  reply(TG_TEXT.hello);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports.decideContact = decideContact;
  module.exports.parseStartNonce = parseStartNonce;
  module.exports.checkCode = checkCode;
}
