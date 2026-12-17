/**
 * ӘДІЛ КӨМЕК — «AI for Integrity» платформасы (Google Apps Script сервері).
 *
 * Бірінші рет: редакторда setup() функциясын іске қосыңыз (рұқсат беріңіз).
 * Ол өтініштер кестесін жасайды және админ құпия сөзін журналға (Журнал выполнения) жазады.
 *
 * Script Properties (Параметры проекта → Свойства скрипта):
 *   ADMIN_PASSWORD      — админ панелінің құпия сөзі (setup() автоматты жасайды)
 *   ADMIN_EMAIL         — хабарлама баратын пошта (бос болса — скрипт иесінің поштасы)
 *   SHEET_ID            — өтініштер кестесінің ID-і (setup() өзі жазады)
 *   TELEGRAM_BOT_TOKEN  — (міндетті емес) Telegram боттың токені
 *   TELEGRAM_CHAT_ID    — (міндетті емес) хабарлама баратын чат ID
 */

var CONFIG = {
  SHEET_NAME: 'Өтініштер',
  TICKET_PREFIX: 'ADL',
  TICKET_ALPHABET: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
  TICKET_LENGTH: 6,
  MAX_LEN: { name: 80, contact: 40, details: 3000, reply: 2000 },
  MIN_DETAILS_LEN: 10,
  RATE_LIMIT_PER_MIN: 20,
  ADMIN_SESSION_SEC: 21600,
  LOGIN_MAX_FAILS: 10,
  LOGIN_LOCK_SEC: 900,
  ADMIN_LIST_LIMIT: 500,
  PUBLIC_URL: 'https://bleizeeer-sys.github.io/adil-komek/' // QR-код осы мекенжайға апарады
};

var HELP_TYPES = {
  legal: 'Құқықтық кеңес / көмек',
  corruption: 'Сыбайлас жемқорлық фактісі туралы хабарлау',
  psych: 'Психологқа жүгіну / шағым',
  idea: 'Ұсыныс / идея',
  other: 'Басқа'
};


var MESSAGES = {
  kk: {
    noData: 'Форма деректері жоқ.', name: 'Аты-жөніңізді жазыңыз.', nameLong: 'Аты-жөні тым ұзын.',
    contact: 'Байланыс нөмірін жазыңыз.', contactBad: 'Байланыс нөмірі қате (мысалы: +7 700 000 00 00 немесе @telegram_login).',
    type: 'Көмек түрін таңдаңыз.', short: 'Жағдайды толығырақ сипаттаңыз (кемінде 10 таңба).',
    long: 'Сипаттама тым ұзын (ең көбі 3000 таңба).', rate: 'Қазір өтініш тым көп. Бір минуттан кейін қайталаңыз.',
    server: 'Сервер қатесі. Біраздан кейін қайталап көріңіз.', ticketBad: 'Өтініш нөмірі қате. Мысалы: ADL-7KQ2MX',
    notFound: 'Мұндай нөмірлі өтініш табылмады.', locked: 'Тым көп қате әрекет. 15 минуттан кейін қайталаңыз.',
    noPass: 'Админ құпия сөзі орнатылмаған. Редакторда setup() іске қосыңыз.', badPass: 'Құпия сөз қате.',
    phoneBad: 'Телефон нөмірі қате. Мысалы: +7 700 123 45 67', passLen: 'Құпия сөз 6–64 таңбадан тұруы керек.',
    exists: 'Бұл нөмір тіркелген. «Кіру» батырмасын басыңыз.', badLogin: 'Нөмір немесе құпия сөз қате.',
    needLogin: 'Алдымен телефон нөмірі арқылы кіріңіз немесе тіркеліңіз.',
    noBot: 'Тіркелу уақытша қолжетімсіз: Telegram-бот бапталмаған. Әкімшіге хабарласыңыз.',
    botTokenBad: 'Бот токені қате. @BotFather берген токенді толық көшіріңіз.',
    codeBad: 'Код қате. Telegram-дағы кодты тексеріңіз.',
    codeLocked: 'Қате код тым көп енгізілді. Қайта тіркеліңіз.',
    chatBad: 'Хабарлама бос немесе тым ұзын (2000 таңбаға дейін).',
    chatClosed: 'Өтініш жабылған. Жаңа өтініш жіберіңіз.',
    verifyExpired: 'Растау уақыты өтті. Қайта тіркеліп көріңіз.',
    phoneMismatch: 'Telegram-дағы нөміріңіз енгізілген нөмірмен сәйкес емес. Өз нөміріңізді енгізіңіз.',
    session: 'Сессия аяқталды. Қайта кіріңіз.', status: 'Мәртебе қате.', replyLong: 'Жауап тым ұзын (ең көбі 2000 таңба).'
  },
  ru: {
    noData: 'Нет данных формы.', name: 'Укажите имя.', nameLong: 'Имя слишком длинное.',
    contact: 'Укажите контактный номер.', contactBad: 'Неверный контакт (например: +7 700 000 00 00 или @telegram_login).',
    type: 'Выберите вид помощи.', short: 'Опишите ситуацию подробнее (не менее 10 символов).',
    long: 'Описание слишком длинное (максимум 3000 символов).', rate: 'Сейчас слишком много обращений. Повторите через минуту.',
    server: 'Ошибка сервера. Попробуйте немного позже.', ticketBad: 'Неверный номер обращения. Например: ADL-7KQ2MX',
    notFound: 'Обращение с таким номером не найдено.', locked: 'Слишком много неудачных попыток. Повторите через 15 минут.',
    noPass: 'Пароль администратора не задан. Запустите setup() в редакторе.', badPass: 'Неверный пароль.',
    phoneBad: 'Неверный номер телефона. Например: +7 700 123 45 67', passLen: 'Пароль должен содержать от 6 до 64 символов.',
    exists: 'Этот номер уже зарегистрирован. Нажмите «Войти».', badLogin: 'Неверный номер или пароль.',
    needLogin: 'Сначала войдите или зарегистрируйтесь по номеру телефона.',
    noBot: 'Регистрация временно недоступна: Telegram-бот не настроен. Обратитесь к администратору.',
    botTokenBad: 'Неверный токен бота. Скопируйте токен от @BotFather полностью.',
    codeBad: 'Неверный код. Проверьте код в Telegram.',
    codeLocked: 'Слишком много неверных попыток. Зарегистрируйтесь заново.',
    chatBad: 'Сообщение пустое или слишком длинное (до 2000 символов).',
    chatClosed: 'Обращение закрыто. Отправьте новое обращение.',
    verifyExpired: 'Время подтверждения истекло. Зарегистрируйтесь заново.',
    phoneMismatch: 'Номер в вашем Telegram не совпадает с введённым. Укажите свой номер.',
    session: 'Сессия истекла. Войдите снова.', status: 'Неверный статус.', replyLong: 'Ответ слишком длинный (максимум 2000 символов).'
  }
};

function t_(key, lang) { var d = MESSAGES[lang] || MESSAGES.kk; return d[key] || MESSAGES.kk[key] || key; }
function lang_(lang) { return lang === 'ru' ? 'ru' : 'kk'; }

var STATUSES = ['Жаңа', 'Қаралуда', 'Жауап берілді', 'Жабылды'];

var HEADERS = ['Нөмір', 'Уақыты', 'Аты-жөні', 'Байланыс', 'Көмек түрі',
  'Сипаттама', 'Анонимді', 'Мәртебе', 'Жауап', 'Жаңартылды', 'Аккаунт'];

var COL = { ticket: 1, created: 2, name: 3, contact: 4, type: 5, details: 6,
  anonymous: 7, status: 8, reply: 9, updated: 10, account: 11 };

/* ===================== Таза функциялар (тесттеледі) ===================== */

function ok_(data) { return { success: true, data: data, error: null }; }
function fail_(message) { return { success: false, data: null, error: message }; }

/** Басқару таңбаларын алып тастайды, қысқартады, формула инъекциясынан қорғайды. */
function sanitizeCell(value, maxLen) {
  var s = String(value === undefined || value === null ? '' : value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
  if (maxLen && s.length > maxLen) s = s.slice(0, maxLen);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return s;
}

function isValidContact(contact) {
  var c = String(contact || '').trim();
  if (/^@[A-Za-z0-9_]{4,32}$/.test(c)) return true;
  if (!/^[0-9+()\-\s]+$/.test(c)) return false;
  var digits = c.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15;
}

/** Өтініш формасын тексереді. Нәтиже: {ok, errors[], value}. */
function validateRequest(input) {
  var errors = [];
  if (!input || typeof input !== 'object') {
    return { ok: false, errors: [t_('noData', 'kk')], value: null };
  }
  var lang = lang_(input.lang);
  var anonymous = input.anonymous === true || input.anonymous === 'true';
  var hidePhone = anonymous || input.hidePhone === true || input.hidePhone === 'true';
  var name = String(input.name || '').trim();
  var contact = String(input.contact || '').trim();
  var type = String(input.type || '');
  var details = String(input.details || '').trim();

  if (!anonymous && name.length < 2) errors.push(t_('name', lang));
  if (name.length > CONFIG.MAX_LEN.name) errors.push(t_('nameLong', lang));
  if (!hidePhone && !contact) errors.push(t_('contact', lang));
  if (contact && !isValidContact(contact)) {
    errors.push(t_('contactBad', lang));
  }
  if (!Object.prototype.hasOwnProperty.call(HELP_TYPES, type)) errors.push(t_('type', lang));
  if (details.length < CONFIG.MIN_DETAILS_LEN) errors.push(t_('short', lang));
  if (details.length > CONFIG.MAX_LEN.details) errors.push(t_('long', lang));

  if (errors.length) return { ok: false, errors: errors, value: null };
  return {
    ok: true,
    errors: [],
    value: {
      name: anonymous ? '' : sanitizeCell(name, CONFIG.MAX_LEN.name),
      contact: sanitizeCell(contact, CONFIG.MAX_LEN.contact),
      type: type,
      typeLabel: HELP_TYPES[type],
      details: sanitizeCell(details, CONFIG.MAX_LEN.details),
      anonymous: anonymous
    }
  };
}

/** randomInt(n) → 0..n-1 */
function makeTicket(randomInt) {
  var rnd = randomInt || function (n) { return Math.floor(Math.random() * n); };
  var a = CONFIG.TICKET_ALPHABET;
  var code = '';
  for (var i = 0; i < CONFIG.TICKET_LENGTH; i++) code += a.charAt(rnd(a.length));
  return CONFIG.TICKET_PREFIX + '-' + code;
}

function normalizeTicket(value) {
  var s = String(value || '').toUpperCase().replace(/\s+/g, '');
  if (s && s.indexOf(CONFIG.TICKET_PREFIX + '-') !== 0) s = CONFIG.TICKET_PREFIX + '-' + s.replace(/^ADL/, '');
  return s;
}

function isValidTicket(ticket) {
  var re = new RegExp('^' + CONFIG.TICKET_PREFIX + '-[' + CONFIG.TICKET_ALPHABET + ']{' + CONFIG.TICKET_LENGTH + '}$');
  return re.test(String(ticket || ''));
}

function validateAdminUpdate(status, reply, lang) {
  if (STATUSES.indexOf(status) === -1) return t_('status', lang);
  if (String(reply || '').length > CONFIG.MAX_LEN.reply) return t_('replyLong', lang);
  return null;
}

function formatDate_(d) {
  if (!(d instanceof Date)) return d ? String(d) : '';
  var p = function (n) { return (n < 10 ? '0' : '') + n; };
  return p(d.getDate()) + '.' + p(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

/* ===================== Веб-қосымша ===================== */

function doGet(e) {
  try { bootstrapBot_(); } catch (err) { console.error('bootstrapBot_ failed: ' + err); }
  var page = e && e.parameter && e.parameter.page;
  var tpl = HtmlService.createTemplateFromFile('Index');
  tpl.appUrl = CONFIG.PUBLIC_URL || ScriptApp.getService().getUrl();
  tpl.startPage = /^[a-z]{2,12}$/.test(page || '') ? page : '';
  return tpl.evaluate()
    .setTitle('Әділ Көмек — AI for Integrity')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

/* ===================== Өтініштер ===================== */

function submitRequest(input) {
  var lang = lang_(input && input.lang);
  try {
    if (input && input.website) return ok_({ ticket: makeTicket() }); // бот-тұзақ: сақталмайды
    var user = getUser_(input && input.token);
    if (!user) return fail_(t_('needLogin', lang));
    input.name = user.name;
    var hidePhone = input.anonymous === true || input.anonymous === 'true' ||
      input.hidePhone === true || input.hidePhone === 'true';
    input.contact = String(input.contact || '').trim() || (hidePhone ? '' : user.phone); // нөмір жасырылса көрсетілмейді
    var v = validateRequest(input);
    if (!v.ok) return fail_(v.errors.join(' '));
    if (!checkRateLimit_()) return fail_(t_('rate', lang));

    var sheet = getSheet_();
    var lock = LockService.getScriptLock();
    lock.waitLock(10000);
    var ticket;
    try {
      ticket = uniqueTicket_(sheet);
      var now = new Date();
      sheet.appendRow([ticket, now, v.value.name, v.value.contact, v.value.typeLabel,
        v.value.details, v.value.anonymous ? 'Иә' : 'Жоқ', STATUSES[0], '', now, sanitizeCell(user.phone)]);
    } finally {
      lock.releaseLock();
    }
    notifyAdmin_(ticket, v.value);
    return ok_({ ticket: ticket });
  } catch (err) {
    console.error('submitRequest failed: ' + (err && err.stack || err));
    return fail_(t_('server', lang));
  }
}

function checkStatus(rawTicket, rawLang) {
  var lang = lang_(rawLang);
  try {
    var ticket = normalizeTicket(rawTicket);
    if (!isValidTicket(ticket)) return fail_(t_('ticketBad', lang));
    var row = findRow_(getSheet_(), ticket);
    if (!row) return fail_(t_('notFound', lang));
    var r = getSheet_().getRange(row, 1, 1, HEADERS.length).getValues()[0];
    return ok_({
      ticket: ticket,
      type: r[COL.type - 1],
      created: formatDate_(r[COL.created - 1]),
      status: r[COL.status - 1],
      reply: r[COL.reply - 1],
      updated: formatDate_(r[COL.updated - 1])
    });
  } catch (err) {
    console.error('checkStatus failed: ' + (err && err.stack || err));
    return fail_(t_('server', lang));
  }
}

/* ===================== Админ ===================== */

function adminLogin(password, rawLang) {
  var lang = lang_(rawLang);
  try {
    var cache = CacheService.getScriptCache();
    var fails = Number(cache.get('login_fails') || 0);
    if (fails >= CONFIG.LOGIN_MAX_FAILS) return fail_(t_('locked', lang));
    var expected = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD');
    if (!expected) return fail_(t_('noPass', lang));
    if (String(password || '') !== expected) {
      cache.put('login_fails', String(fails + 1), CONFIG.LOGIN_LOCK_SEC);
      return fail_(t_('badPass', lang));
    }
    var token = Utilities.getUuid();
    cache.put('adm_' + token, '1', CONFIG.ADMIN_SESSION_SEC);
    return ok_({ token: token });
  } catch (err) {
    console.error('adminLogin failed: ' + (err && err.stack || err));
    return fail_(t_('server', lang));
  }
}

function adminLogout(token) {
  if (token) CacheService.getScriptCache().remove('adm_' + token);
  return ok_(true);
}

function adminList(token, rawLang) {
  var lang = lang_(rawLang);
  try {
    if (!isAdmin_(token)) return fail_(t_('session', lang));
    var sheet = getSheet_();
    var last = sheet.getLastRow();
    if (last < 2) return ok_({ items: [], statuses: STATUSES, sheetUrl: getSpreadsheetUrl_() });
    var values = sheet.getRange(2, 1, last - 1, HEADERS.length).getValues();
    var items = values.filter(function (r) { return r[0]; }).map(function (r) {
      return {
        ticket: r[0], created: formatDate_(r[1]), name: r[2], contact: r[3], type: r[4],
        details: r[5], anonymous: r[6], status: r[7], reply: r[8], updated: formatDate_(r[9])
      };
    }).reverse().slice(0, CONFIG.ADMIN_LIST_LIMIT);
    return ok_({ items: items, statuses: STATUSES, sheetUrl: getSpreadsheetUrl_() });
  } catch (err) {
    console.error('adminList failed: ' + (err && err.stack || err));
    return fail_(t_('server', lang));
  }
}

function adminUpdate(token, rawTicket, status, reply, rawLang) {
  var lang = lang_(rawLang);
  try {
    if (!isAdmin_(token)) return fail_(t_('session', lang));
    var ticket = normalizeTicket(rawTicket);
    if (!isValidTicket(ticket)) return fail_(t_('ticketBad', lang));
    var problem = validateAdminUpdate(status, reply, lang);
    if (problem) return fail_(problem);
    var sheet = getSheet_();
    var row = findRow_(sheet, ticket);
    if (!row) return fail_(t_('notFound', lang));
    var now = new Date();
    sheet.getRange(row, COL.status, 1, 3)
      .setValues([[status, sanitizeCell(reply, CONFIG.MAX_LEN.reply), now]]);
    return ok_({ ticket: ticket, status: status, updated: formatDate_(now) });
  } catch (err) {
    console.error('adminUpdate failed: ' + (err && err.stack || err));
    return fail_(t_('server', lang));
  }
}

/* ===================== Көмекші функциялар ===================== */

function isAdmin_(token) {
  if (!token || typeof token !== 'string') return false;
  return CacheService.getScriptCache().get('adm_' + token) === '1';
}

function checkRateLimit_() {
  var cache = CacheService.getScriptCache();
  var key = 'rate_' + Math.floor(Date.now() / 60000);
  var count = Number(cache.get(key) || 0);
  if (count >= CONFIG.RATE_LIMIT_PER_MIN) return false;
  cache.put(key, String(count + 1), 120);
  return true;
}

function getSheet_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('SHEET_ID');
  var ss = id ? SpreadsheetApp.openById(id) : null;
  if (!ss) {
    ss = SpreadsheetApp.create('Әділ Көмек — өтініштер');
    props.setProperty('SHEET_ID', ss.getId());
  }
  var sheet = ss.getSheetByName(CONFIG.SHEET_NAME);
  if (!sheet) {
    sheet = ss.getSheets().length === 1 && ss.getSheets()[0].getLastRow() === 0
      ? ss.getSheets()[0].setName(CONFIG.SHEET_NAME)
      : ss.insertSheet(CONFIG.SHEET_NAME);
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold').setBackground('#dbeafe');
    sheet.setColumnWidth(COL.details, 420);
    sheet.setColumnWidth(COL.reply, 300);
  }
  return sheet;
}

function getSpreadsheetUrl_() {
  var id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  return id ? 'https://docs.google.com/spreadsheets/d/' + id + '/edit' : '';
}

function findRow_(sheet, ticket) {
  if (sheet.getLastRow() < 2) return 0;
  var cell = sheet.getRange(2, COL.ticket, sheet.getLastRow() - 1, 1)
    .createTextFinder(ticket).matchEntireCell(true).findNext();
  return cell ? cell.getRow() : 0;
}

function uniqueTicket_(sheet) {
  for (var i = 0; i < 10; i++) {
    var t = makeTicket();
    if (!findRow_(sheet, t)) return t;
  }
  throw new Error('Could not generate unique ticket');
}

function notifyAdmin_(ticket, v) {
  var props = PropertiesService.getScriptProperties();
  var text = 'Жаңа өтініш: ' + ticket + '\n' +
    'Түрі: ' + v.typeLabel + '\n' +
    'Аты-жөні: ' + (v.anonymous ? 'анонимді' : v.name) + '\n' +
    'Байланыс: ' + (v.contact || '—') + '\n\n' +
    v.details + '\n\n' +
    'Кесте: ' + getSpreadsheetUrl_();

  try {
    var to = props.getProperty('ADMIN_EMAIL') || Session.getEffectiveUser().getEmail();
    if (to) MailApp.sendEmail({ to: to, subject: 'Әділ Көмек: жаңа өтініш ' + ticket, body: text });
  } catch (err) {
    console.error('Email notification failed: ' + err);
  }

  var tgToken = props.getProperty('TELEGRAM_BOT_TOKEN');
  var tgChat = props.getProperty('TELEGRAM_CHAT_ID');
  if (tgToken && tgChat) {
    try {
      var resp = UrlFetchApp.fetch('https://api.telegram.org/bot' + tgToken + '/sendMessage', {
        method: 'post',
        payload: { chat_id: tgChat, text: text.slice(0, 4000), disable_web_page_preview: 'true' },
        muteHttpExceptions: true
      });
      if (resp.getResponseCode() !== 200) console.error('Telegram error: ' + resp.getContentText());
    } catch (err) {
      console.error('Telegram notification failed: ' + err);
    }
  }
}

/* ===================== Бір реттік баптау ===================== */

/** Редактордан бір рет іске қосыңыз: кесте жасайды, құпия сөзді орнатады, рұқсаттарды сұрайды. */
function setup() {
  var props = PropertiesService.getScriptProperties();
  var sheet = getSheet_();
  getUsersSheet_();
  if (!props.getProperty('ADMIN_PASSWORD')) {
    props.setProperty('ADMIN_PASSWORD', Utilities.getUuid().replace(/-/g, '').slice(0, 12));
  }
  MailApp.getRemainingDailyQuota(); // пошта жіберуге рұқсат сұрау
  console.log('Кесте: ' + getSpreadsheetUrl_());
  console.log('Сайт сілтемесі (QR үшін): ' + ScriptApp.getService().getUrl());
  console.log('Админ құпия сөзі: ' + props.getProperty('ADMIN_PASSWORD') +
    '  (өзгерту: Параметры проекта → Свойства скрипта → ADMIN_PASSWORD)');
  console.log('Хабарламалар поштасы: ' + (props.getProperty('ADMIN_EMAIL') || Session.getEffectiveUser().getEmail()));
  return sheet.getName();
}

/** Хабарламаны тексеру үшін: редактордан іске қосыңыз. */
function testNotification() {
  notifyAdmin_('ADL-TEST00', { typeLabel: 'Тест', anonymous: false, name: 'Тест', contact: '+77000000000',
    details: 'Бұл — тексеру хабарламасы.' });
}

/* Node.js тесттері үшін (Apps Script-те `module` жоқ, сондықтан ештеңе істемейді). */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { sanitizeCell: sanitizeCell, isValidContact: isValidContact, validateRequest: validateRequest,
    makeTicket: makeTicket, normalizeTicket: normalizeTicket, isValidTicket: isValidTicket,
    validateAdminUpdate: validateAdminUpdate, t_: t_, HELP_TYPES: HELP_TYPES, STATUSES: STATUSES, CONFIG: CONFIG };
}
