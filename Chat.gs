/**
 * Психолог ↔ оқушы чаты / Чат психолога с учеником.
 * Әр өтініш — жеке чат. Хабарламалар «Хабарламалар» парағында сақталады.
 */

var CHAT = {
  SHEET: 'Хабарламалар',
  HEADERS: ['Нөмір', 'Уақыты', 'Кімнен', 'Мәтін'],
  MAX_LEN: 2000,
  FROM_STUDENT: 'student',
  FROM_PSYCH: 'psych'
};

/* ===================== Таза функциялар ===================== */

/** Хабарлама мәтінін тексереді: тазаланған мәтін немесе '' (қате). */
function cleanChatText(text) {
  var s = String(text == null ? '' : text).replace(/\r\n?/g, '\n').trim();
  if (!s || s.length > CHAT.MAX_LEN) return '';
  return s;
}

/**
 * Чат тізбегін құрады: алдымен өтініш мәтіні (оқушыдан), содан кейін хабарламалар.
 * Ескі «жауап» бағаны бар, бірақ хабарлама жоқ болса — оны психолог хабарламасы ретінде көрсетеді.
 */
function buildThread(request, messages) {
  var thread = [{ from: CHAT.FROM_STUDENT, text: String(request.details || ''), at: request.created || '' }];
  if (!messages.length && request.reply) {
    thread.push({ from: CHAT.FROM_PSYCH, text: String(request.reply), at: request.updated || '' });
  }
  return thread.concat(messages.map(function (m) { return { from: m.from, text: m.text, at: m.at }; }));
}

/** Жауап күтіп тұр ма: соңғы хабарлама оқушыдан болса. */
function awaitingReply(thread) {
  return thread.length > 0 && thread[thread.length - 1].from === CHAT.FROM_STUDENT;
}

/* ===================== Оқушы / Ученик ===================== */

/** Оқушы өз өтінішінің чатын ашады. */
function myChat(token, rawTicket, rawLang) {
  var lang = lang_(rawLang);
  try {
    var user = getUser_(token);
    if (!user) return fail_(t_('needLogin', lang));
    var req = ownRequest_(user, rawTicket);
    if (!req) return fail_(t_('notFound', lang));
    return ok_(chatView_(req));
  } catch (err) {
    console.error('myChat failed: ' + (err && err.stack || err));
    return fail_(t_('server', lang));
  }
}

/** Оқушы хабарлама жібереді. */
function mySend(token, rawTicket, text, rawLang) {
  var lang = lang_(rawLang);
  try {
    var user = getUser_(token);
    if (!user) return fail_(t_('needLogin', lang));
    var clean = cleanChatText(text);
    if (!clean) return fail_(t_('chatBad', lang));
    if (!countLimit_('chat_' + user.phone + '_' + Math.floor(Date.now() / 60000), 20, 120)) return fail_(t_('rate', lang));
    var req = ownRequest_(user, rawTicket);
    if (!req) return fail_(t_('notFound', lang));
    if (req.status === STATUSES[3]) return fail_(t_('chatClosed', lang));
    appendMessage_(req.ticket, CHAT.FROM_STUDENT, clean);
    notifyChat_(req, clean);
    return ok_(chatView_(req));
  } catch (err) {
    console.error('mySend failed: ' + (err && err.stack || err));
    return fail_(t_('server', lang));
  }
}

/* ===================== Психолог / Админ ===================== */

/** Барлық чаттар тізімі (соңғы белсенділік бойынша). */
function adminInbox(token, rawLang) {
  var lang = lang_(rawLang);
  try {
    if (!isAdmin_(token)) return fail_(t_('session', lang));
    var byTicket = messagesByTicket_();
    var items = readRequests_().map(function (req) {
      var thread = buildThread(req, byTicket[req.ticket] || []);
      var last = thread[thread.length - 1];
      return {
        ticket: req.ticket, name: req.anonymous === 'Иә' ? '' : req.name, anonymous: req.anonymous,
        contact: req.contact, type: req.type, status: req.status, created: req.created,
        preview: last.text.slice(0, 120), lastAt: last.at, lastTs: last.ts || req.ts,
        count: thread.length, waiting: awaitingReply(thread) && req.status !== STATUSES[3]
      };
    }).sort(function (a, b) { return b.lastTs - a.lastTs; });
    return ok_({ items: items, statuses: STATUSES });
  } catch (err) {
    console.error('adminInbox failed: ' + (err && err.stack || err));
    return fail_(t_('server', lang));
  }
}

/** Бір чатты ашу. */
function adminChat(token, rawTicket, rawLang) {
  var lang = lang_(rawLang);
  try {
    if (!isAdmin_(token)) return fail_(t_('session', lang));
    var req = findRequest_(rawTicket);
    if (!req) return fail_(t_('notFound', lang));
    return ok_(chatView_(req, true));
  } catch (err) {
    console.error('adminChat failed: ' + (err && err.stack || err));
    return fail_(t_('server', lang));
  }
}

/** Психолог жауап жазады. Мәртебе «Жаңа» болса → «Жауап берілді». */
function adminSend(token, rawTicket, text, rawLang) {
  var lang = lang_(rawLang);
  try {
    if (!isAdmin_(token)) return fail_(t_('session', lang));
    var clean = cleanChatText(text);
    if (!clean) return fail_(t_('chatBad', lang));
    var req = findRequest_(rawTicket);
    if (!req) return fail_(t_('notFound', lang));
    appendMessage_(req.ticket, CHAT.FROM_PSYCH, clean);
    var status = (req.status === STATUSES[0] || req.status === STATUSES[1]) ? STATUSES[2] : req.status;
    getSheet_().getRange(req.row, COL.status, 1, 3)
      .setValues([[status, sanitizeCell(clean, CONFIG.MAX_LEN.reply), new Date()]]);
    req.status = status;
    return ok_(chatView_(req, true));
  } catch (err) {
    console.error('adminSend failed: ' + (err && err.stack || err));
    return fail_(t_('server', lang));
  }
}

/** Тек мәртебені өзгерту / Только смена статуса. */
function adminSetStatus(token, rawTicket, status, rawLang) {
  var lang = lang_(rawLang);
  try {
    if (!isAdmin_(token)) return fail_(t_('session', lang));
    if (STATUSES.indexOf(status) === -1) return fail_(t_('status', lang));
    var req = findRequest_(rawTicket);
    if (!req) return fail_(t_('notFound', lang));
    getSheet_().getRange(req.row, COL.status).setValue(status);
    getSheet_().getRange(req.row, COL.updated).setValue(new Date());
    return ok_({ ticket: req.ticket, status: status });
  } catch (err) {
    console.error('adminSetStatus failed: ' + (err && err.stack || err));
    return fail_(t_('server', lang));
  }
}

/* ===================== Ішкі функциялар ===================== */

function chatView_(req, forAdmin) {
  var view = {
    ticket: req.ticket, status: req.status, type: req.type, created: req.created,
    messages: buildThread(req, messagesByTicket_(req.ticket)[req.ticket] || [])
  };
  if (forAdmin) {
    view.name = req.anonymous === 'Иә' ? '' : req.name;
    view.anonymous = req.anonymous;
    view.contact = req.contact;
  }
  return view;
}

function rowToRequest_(r, rowIndex) {
  return {
    row: rowIndex, ticket: r[0], created: formatDate_(r[1]), ts: r[1] instanceof Date ? r[1].getTime() : 0,
    name: r[2], contact: r[3], type: r[4], details: r[5], anonymous: r[6], status: r[7],
    reply: r[8], updated: formatDate_(r[9]), account: r[COL.account - 1]
  };
}

function readRequests_() {
  var sheet = getSheet_();
  var last = sheet.getLastRow();
  if (last < 2) return [];
  return sheet.getRange(2, 1, last - 1, HEADERS.length).getValues()
    .map(function (r, i) { return rowToRequest_(r, i + 2); })
    .filter(function (req) { return req.ticket; });
}

function findRequest_(rawTicket) {
  var ticket = normalizeTicket(rawTicket);
  if (!isValidTicket(ticket)) return null;
  var sheet = getSheet_();
  var row = findRow_(sheet, ticket);
  if (!row) return null;
  return rowToRequest_(sheet.getRange(row, 1, 1, HEADERS.length).getValues()[0], row);
}

/** Тек өз өтінішіне қол жеткізу / Доступ только к своему обращению. */
function ownRequest_(user, rawTicket) {
  var req = findRequest_(rawTicket);
  return req && req.account === user.phone ? req : null;
}

function getChatSheet_() {
  var ss = getSheet_().getParent();
  var sheet = ss.getSheetByName(CHAT.SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(CHAT.SHEET);
    sheet.getRange(1, 1, 1, CHAT.HEADERS.length).setValues([CHAT.HEADERS]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    sheet.setColumnWidth(4, 500);
  }
  return sheet;
}

function appendMessage_(ticket, from, text) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    getChatSheet_().appendRow([ticket, new Date(), from, sanitizeCell(text, CHAT.MAX_LEN)]);
  } finally {
    lock.releaseLock();
  }
}

/** Хабарламалар өтініш нөмірі бойынша топталған. onlyTicket берілсе — тек соныкі. */
function messagesByTicket_(onlyTicket) {
  var sheet = getChatSheet_();
  var last = sheet.getLastRow();
  var out = {};
  if (last < 2) return out;
  sheet.getRange(2, 1, last - 1, CHAT.HEADERS.length).getValues().forEach(function (r) {
    if (!r[0] || (onlyTicket && r[0] !== onlyTicket)) return;
    (out[r[0]] = out[r[0]] || []).push({
      from: r[2] === CHAT.FROM_PSYCH ? CHAT.FROM_PSYCH : CHAT.FROM_STUDENT,
      text: String(r[3]).replace(/^'/, ''), at: formatDate_(r[1]), ts: r[1] instanceof Date ? r[1].getTime() : 0
    });
  });
  return out;
}

/** Оқушы жазғанда психологқа хат (бар хабарландыру арнасы арқылы). */
function notifyChat_(req, text) {
  try {
    notifyAdmin_(req.ticket, {
      typeLabel: req.type + ' — 💬', name: req.anonymous === 'Иә' ? '' : req.name,
      contact: req.contact, details: text, anonymous: req.anonymous === 'Иә'
    });
  } catch (err) {
    console.error('notifyChat_ failed: ' + err);
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports.cleanChatText = cleanChatText;
  module.exports.buildThread = buildThread;
  module.exports.awaitingReply = awaitingReply;
}
