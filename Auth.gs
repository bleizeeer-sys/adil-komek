/**
 * Телефон нөмірі арқылы тіркелу және кіру / Регистрация и вход по номеру телефона.
 * Құпия сөздер тұзбен (salt) хэштеліп сақталады, ашық түрде сақталмайды.
 */

var AUTH = {
  USERS_SHEET: 'Пайдаланушылар',
  MIN_PASS: 6,
  MAX_PASS: 64,
  SESSION_SEC: 21600,
  HASH_ROUNDS: 300,
  PHONE_MAX_FAILS: 5,
  LOCK_SEC: 900,
  REG_PER_MIN: 10,
  VERIFY_SEC: 900,
  CODE_ATTEMPTS: 5
};

var USER_HEADERS = ['Телефон', 'Аты-жөні', 'Тұз', 'Хэш', 'Тіркелген', 'Соңғы кіру', 'Telegram ID'];

/* ===================== Таза функциялар ===================== */

/** Қазақстан нөмірін +7XXXXXXXXXX түріне келтіреді; қате болса ''. */
function normalizePhone(raw) {
  var d = String(raw || '').replace(/\D/g, '');
  if (d.length === 11 && d.charAt(0) === '8') d = '7' + d.slice(1);
  if (d.length === 10) d = '7' + d;
  return /^7\d{10}$/.test(d) ? '+' + d : '';
}

/** Нәтиже: {ok, errors[], value:{phone,name,password}} */
function validateRegistration(input) {
  var lang = lang_(input && input.lang);
  if (!input || typeof input !== 'object') return { ok: false, errors: [t_('noData', lang)], value: null };
  var errors = [];
  var phone = normalizePhone(input.phone);
  var name = String(input.name || '').trim();
  var password = String(input.password || '');
  if (!phone) errors.push(t_('phoneBad', lang));
  if (name.length < 2) errors.push(t_('name', lang));
  if (name.length > CONFIG.MAX_LEN.name) errors.push(t_('nameLong', lang));
  if (password.length < AUTH.MIN_PASS || password.length > AUTH.MAX_PASS) errors.push(t_('passLen', lang));
  if (errors.length) return { ok: false, errors: errors, value: null };
  return { ok: true, errors: [], value: { phone: phone, name: sanitizeCell(name, CONFIG.MAX_LEN.name), password: password } };
}

function bytesToHex_(bytes) {
  return bytes.map(function (b) { var v = (b < 0 ? b + 256 : b).toString(16); return v.length === 1 ? '0' + v : v; }).join('');
}

/* ===================== Сервер функциялары ===================== */

/**
 * 1-қадам / Шаг 1: деректерді тексеріп, Telegram арқылы растауға сілтеме береді.
 * Пайдаланушы тек нөмір расталғаннан кейін жасалады (Telegram.gs → checkRegistration).
 */
function userStartRegistration(input) {
  var lang = lang_(input && input.lang);
  try {
    var v = validateRegistration(input);
    if (!v.ok) return fail_(v.errors.join(' '));
    var bot = getBotUsername_();
    if (!bot) return fail_(t_('noBot', lang));
    if (!countLimit_('reg_rate_' + Math.floor(Date.now() / 60000), AUTH.REG_PER_MIN, 120)) return fail_(t_('rate', lang));
    if (findUserRow_(getUsersSheet_(), v.value.phone)) return fail_(t_('exists', lang));
    var salt = Utilities.getUuid();
    var nonce = Utilities.getUuid().replace(/-/g, '').slice(0, 24);
    var pending = { phone: v.value.phone, name: v.value.name, salt: salt,
      hash: hashPassword_(v.value.password, salt), lang: lang, status: 'pending' };
    CacheService.getScriptCache().put('preg_' + nonce, JSON.stringify(pending), AUTH.VERIFY_SEC);
    return ok_({ nonce: nonce, link: 'https://t.me/' + bot + '?start=' + nonce });
  } catch (err) {
    console.error('userStartRegistration failed: ' + (err && err.stack || err));
    return fail_(t_('server', lang));
  }
}

/** Расталған нөмірмен пайдаланушыны жасайды. Нәтиже: сессия немесе null (нөмір бос емес). */
function createUser_(pending) {
  var sheet = getUsersSheet_();
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (findUserRow_(sheet, pending.phone)) return null;
    var now = new Date();
    sheet.appendRow([sanitizeCell(pending.phone), pending.name, pending.salt, pending.hash, now, now,
      String(pending.tgId || '')]);
  } finally {
    lock.releaseLock();
  }
  return startUserSession_(pending.phone, pending.name);
}

function userLogin(input) {
  var lang = lang_(input && input.lang);
  try {
    var phone = normalizePhone(input && input.phone);
    if (!phone) return fail_(t_('phoneBad', lang));
    var cache = CacheService.getScriptCache();
    var failKey = 'ufail_' + phone;
    var fails = Number(cache.get(failKey) || 0);
    if (fails >= AUTH.PHONE_MAX_FAILS) return fail_(t_('locked', lang));
    var sheet = getUsersSheet_();
    var row = findUserRow_(sheet, phone);
    var r = row ? sheet.getRange(row, 1, 1, USER_HEADERS.length).getValues()[0] : null;
    if (!r || hashPassword_(String(input.password || ''), r[2]) !== r[3]) {
      cache.put(failKey, String(fails + 1), AUTH.LOCK_SEC);
      return fail_(t_('badLogin', lang));
    }
    cache.remove(failKey);
    sheet.getRange(row, 6).setValue(new Date());
    return ok_(startUserSession_(phone, r[1]));
  } catch (err) {
    console.error('userLogin failed: ' + (err && err.stack || err));
    return fail_(t_('server', lang));
  }
}

function userLogout(token) {
  if (token && typeof token === 'string') CacheService.getScriptCache().remove('usr_' + token);
  return ok_(true);
}

/**
 * Аккаунтты жою / Удаление аккаунта (құпия сөзбен расталады).
 * Пайдаланушы жолы өшіріледі, өтініштер аккаунттан ажыратылады (психолог үшін өтініштің өзі сақталады).
 */
function userDeleteAccount(token, password, rawLang) {
  var lang = lang_(rawLang);
  try {
    var user = getUser_(token);
    if (!user) return fail_(t_('needLogin', lang));
    var cache = CacheService.getScriptCache();
    var failKey = 'ufail_' + user.phone;
    var fails = Number(cache.get(failKey) || 0);
    if (fails >= AUTH.PHONE_MAX_FAILS) return fail_(t_('locked', lang));
    var sheet = getUsersSheet_();
    var lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      var row = findUserRow_(sheet, user.phone);
      if (!row) return fail_(t_('needLogin', lang));
      var r = sheet.getRange(row, 1, 1, 4).getValues()[0];
      if (hashPassword_(String(password || ''), r[2]) !== r[3]) {
        cache.put(failKey, String(fails + 1), AUTH.LOCK_SEC);
        return fail_(t_('badPass', lang));
      }
      sheet.deleteRow(row);
      unlinkRequests_(user.phone);
    } finally {
      lock.releaseLock();
    }
    cache.remove('usr_' + token);
    cache.remove(failKey);
    return ok_(true);
  } catch (err) {
    console.error('userDeleteAccount failed: ' + (err && err.stack || err));
    return fail_(t_('server', lang));
  }
}

/** Өтініштер кестесінде осы нөмірдің «Аккаунт» ұяшықтарын тазалайды. */
function unlinkRequests_(phone) {
  var sheet = getSheet_();
  var last = sheet.getLastRow();
  if (last < 2) return;
  var range = sheet.getRange(2, COL.account, last - 1, 1);
  var values = range.getValues();
  var changed = false;
  var cleaned = values.map(function (v) {
    if (v[0] !== phone) return v;
    changed = true;
    return [''];
  });
  if (changed) range.setValues(cleaned);
}

/** Кабинет: пайдаланушының өз өтініштері. */
function myRequests(token, rawLang) {
  var lang = lang_(rawLang);
  try {
    var user = getUser_(token);
    if (!user) return fail_(t_('needLogin', lang));
    var sheet = getSheet_();
    var last = sheet.getLastRow();
    if (last < 2) return ok_({ user: user, items: [] });
    var items = sheet.getRange(2, 1, last - 1, HEADERS.length).getValues()
      .filter(function (r) { return r[COL.account - 1] === user.phone; })
      .map(function (r) {
        return { ticket: r[0], created: formatDate_(r[1]), type: r[4], details: r[5],
          status: r[7], reply: r[8], updated: formatDate_(r[9]) };
      }).reverse();
    return ok_({ user: user, items: items });
  } catch (err) {
    console.error('myRequests failed: ' + (err && err.stack || err));
    return fail_(t_('server', lang));
  }
}

/* ===================== Көмекші ===================== */

function hashPassword_(password, salt) {
  var v = salt + ':' + password;
  for (var i = 0; i < AUTH.HASH_ROUNDS; i++) {
    v = bytesToHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, v + salt, Utilities.Charset.UTF_8));
  }
  return v;
}

function startUserSession_(phone, name) {
  var token = Utilities.getUuid();
  CacheService.getScriptCache().put('usr_' + token, JSON.stringify({ phone: phone, name: name }), AUTH.SESSION_SEC);
  return { token: token, phone: phone, name: name };
}

function getUser_(token) {
  if (!token || typeof token !== 'string') return null;
  var raw = CacheService.getScriptCache().get('usr_' + token);
  try { return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
}

function countLimit_(key, max, ttl) {
  var cache = CacheService.getScriptCache();
  var count = Number(cache.get(key) || 0);
  if (count >= max) return false;
  cache.put(key, String(count + 1), ttl);
  return true;
}

function getUsersSheet_() {
  var ss = getSheet_().getParent();
  var sheet = ss.getSheetByName(AUTH.USERS_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(AUTH.USERS_SHEET);
    sheet.appendRow(USER_HEADERS);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, USER_HEADERS.length).setFontWeight('bold').setBackground('#dbeafe');
    sheet.hideColumns(3, 2); // тұз бен хэш көрінбейді
  }
  if (!sheet.getRange(1, USER_HEADERS.length).getValue()) {
    sheet.getRange(1, 1, 1, USER_HEADERS.length).setValues([USER_HEADERS]);
  }
  return sheet;
}

function findUserRow_(sheet, phone) {
  if (sheet.getLastRow() < 2) return 0;
  var cell = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1)
    .createTextFinder(phone).matchEntireCell(true).findNext();
  return cell ? cell.getRow() : 0;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports.normalizePhone = normalizePhone;
  module.exports.validateRegistration = validateRegistration;
  module.exports.bytesToHex_ = bytesToHex_;
}
