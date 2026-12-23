// LINE signatures and replies stay in the Cloudflare Worker.
// API_SECRET remains in Apps Script Script Properties, never in source control.
const TRIP_DATABASE_ID = '1G8WiHGhHtCXHHdpuIJYJ0kt97RmokG831ETA1bTs7ss';
const TRIP_APPROVED_STATUS = '已核准';
const TRIP_PENDING_STATUS = '待審核';
const TRIP_DEPENDENT_KEY_PREFIX = 'DEP-';
const TRIP_FAMILY_ENABLED_PROPERTY = 'TRIP_FAMILY_RELATION_ENABLED';
const TRIP_FAMILY_PENDING_PREFIX = 'TRIP_FAMILY_PENDING_';
const TRIP_FAMILY_PENDING_MS = 5 * 60 * 1000;
const TRIP_R02_MORNING_HEADER = '第二天上午選擇';
const TRIP_R02_MORNING_CHOICES = ['飯店設施', '水蛙頭步道'];
const TRIP_FUSEN_ROUTES = ['R01-AC', 'R01-BD'];
const TRIP_FUSEN_PENDING = '福森號梯次尚未設定，請聯絡旅遊承辦人。';

function doGet(e) {
  const parameter = e && e.parameter || {};
  if (parameter.action === 'itinerary') {
    let result;
    try {
      result = TRIP_FUSEN_ROUTES.concat(['R02']).includes(parameter.routeId)
        ? tripPublicItinerary_(SpreadsheetApp.openById(TRIP_DATABASE_ID), parameter.routeId)
        : { success: false, status: 'invalid_route' };
    } catch (ignored) { result = { success: false, status: 'api_error' }; }
    if (parameter.callback !== undefined) {
      if (parameter.callback !== 'jinbinItineraryCallback') return tripJson_({ success: false, status: 'invalid_request' });
      const json = JSON.stringify(result).replace(/</g, '\\u003c').replace(/&/g, '\\u0026')
        .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
      return ContentService.createTextOutput('jinbinItineraryCallback(' + json + ');').setMimeType(ContentService.MimeType.JAVASCRIPT);
    }
    return tripJson_(result);
  }
  return tripJson_({ success: true, status: 'ok', service: 'employee-trip', build: 'fusen-seat-20261222', railFormat: 'car-seat-v1', syncImport: 'itinerary-reminders-v1', familyRelations: 'one-shot-v1' });
}

function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents;
    let body;
    try { body = JSON.parse(raw || ''); }
    catch (ignored) { return tripJson_({ success: false, status: 'invalid_request' }); }
    const secret = PropertiesService.getScriptProperties().getProperty('API_SECRET');
    if (!secret || !body || typeof body !== 'object' || Array.isArray(body) || body.token !== secret) {
      return tripJson_({ success: false, status: 'unauthorized' });
    }
    const userAction = ['lookup', 'bind', 'trip', 'portal', 'roomAdmin', 'family'].includes(body.action);
    if ((!userAction && !['claimReminders', 'ackReminder', 'adminReminders', 'menuAssignments', 'ackMenuAssignments'].includes(body.action)) ||
        (userAction && (typeof body.lineUserId !== 'string' || !/^U[0-9a-f]{32}$/.test(body.lineUserId)))) {
      return tripJson_({ success: false, status: 'invalid_request' });
    }
    if ((body.action === 'bind' || (body.action === 'trip' && body.name !== undefined)) &&
        (typeof body.name !== 'string' || !body.name.trim() || body.name.length > 100 || /[\u0000-\u001f\u007f]/.test(body.name))) {
      return tripJson_({ success: false, status: 'invalid_request' });
    }
    if (body.action === 'family' && !tripFamilyRequestValid_(body)) return tripJson_(tripStatus_('invalid_request'));
    if (body.action === 'ackReminder' &&
        (!tripSafeKey_(body.reminderId) || !tripSafeKey_(body.batchId) ||
         typeof body.retryKey !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(body.retryKey))) {
      return tripJson_({ success: false, status: 'invalid_request' });
    }
    if (body.action === 'ackMenuAssignments') return tripJson_(tripAckMenuAssignments_(body));
    const ss = SpreadsheetApp.openById(TRIP_DATABASE_ID);
    let result;
    if (body.action === 'portal') result = tripPortal_(ss, body);
    else if (body.action === 'family') result = tripFamily_(ss, body);
    else if (body.action === 'lookup') result = tripLookup_(ss, body.lineUserId);
    else if (body.action === 'bind') result = tripBind_(ss, body.lineUserId, body.name.trim());
    else if (body.action === 'trip') result = tripItinerary_(ss, body.lineUserId, body.name);
    else if (body.action === 'claimReminders') result = tripClaimReminders_(ss);
    else if (body.action === 'adminReminders') result = tripAdminReminders_(ss, body);
    else if (body.action === 'roomAdmin') result = tripRoomAdmin_(ss, body);
    else if (body.action === 'menuAssignments') result = tripMenuAssignments_(ss);
    else result = tripAckReminder_(ss, body);
    return tripJson_(result);
  } catch (ignored) {
    // Do not log bodies, names, IDs, employee rows, tokens or exception text.
    return tripJson_({ success: false, status: 'api_error' });
  }
}

function tripJson_(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}

function tripText_(value) {
  return value == null ? '' : String(value).trim();
}

function tripTable_(ss, name, expectedHeaders) {
  const sheet = ss.getSheetByName(name);
  if (!sheet) throw new Error('Missing table');
  const range = sheet.getDataRange();
  const rows = range.getDisplayValues();
  const headers = rows[0] || [];
  expectedHeaders.forEach(function (expected, index) {
    if (expected !== null && tripText_(headers[index]) !== expected) throw new Error('Invalid schema');
  });
  // Native date cells may display only M/D on phones. Preserve displayed IDs
  // and other columns, but read the full stored year for schedule dates.
  const dateColumn = name === '集合提醒' ? headers.indexOf('集合日期') :
    name === '每日行程' ? headers.indexOf('日期') : name === '旅遊路線' ? headers.indexOf('結束日期') : -1;
  if (dateColumn >= 0) {
    const values = range.getValues();
    rows.forEach(function (row, index) {
      if (!index) return;
      const value = values[index] && values[index][dateColumn];
      if (Object.prototype.toString.call(value) === '[object Date]' && Number.isFinite(value.getTime())) {
        if (name === '旅遊路線') {
          const local = Utilities.formatDate(value, 'Asia/Taipei', 'yyyy-MM-dd HH:mm:ss');
          row[dateColumn] = / 00:00:00$/.test(local) ? local.slice(0, 10) : local;
        } else row[dateColumn] = Utilities.formatDate(value, 'Asia/Taipei', 'yyyy-MM-dd');
      }
    });
  }
  return { sheet: sheet, rows: rows.slice(1), headers: headers };
}

function tripEmployees_(ss) {
  return tripTable_(ss, '員工名單', ['員工ID', '姓名', '路線ID', null, '狀態']);
}

function tripEmployeeRouteIds_(value) {
  const text = tripText_(value).normalize('NFKC');
  if (!text) return [];
  const parts = text.split(/[,、+／\/|;；]+/).map(tripText_);
  if (!parts.length || parts.some(function (part) { return !/^[A-Za-z0-9_.-]{1,40}$/.test(part); }) ||
      parts.length > 2 || new Set(parts).size !== parts.length) return null;
  if (parts.some(function (part) { return /^R01-/i.test(part) && !TRIP_FUSEN_ROUTES.includes(part); })) return null;
  if (parts.filter(function (part) { return part === 'R01' || TRIP_FUSEN_ROUTES.includes(part); }).length > 1) return null;
  return parts;
}

function tripFusenPending_(routeIds) {
  return routeIds.includes('R01') ? TRIP_FUSEN_PENDING : '';
}

function tripTransportSwitchTime_(value, exactOnly) {
  const text = tripText_(value);
  const date = text.match(/^(\d{4}[-/]\d{1,2}[-/]\d{1,2})$/);
  if (date && !exactOnly) {
    const end = tripTaiwanTime_(date[1], '00:00');
    return end ? end.ms + 24 * 60 * 60 * 1000 : null;
  }
  const exact = text.match(/^(\d{4}[-/]\d{1,2}[-/]\d{1,2})[ T](\d{1,2}:\d{2}(?::\d{2})?)(?:\+08:00)?$/);
  const end = exact && tripTaiwanTime_(exact[1], exact[2]);
  return end ? end.ms : null;
}

function tripTransportSettings_(ss) {
  const sheet = ss.getSheetByName('交通切換設定');
  if (!sheet) return { valid: true, rows: [] };
  const range = sheet.getDataRange(), rows = range.getDisplayValues(), headers = rows[0] || [];
  if (tripText_(headers[0]) !== '路線ID' || tripText_(headers[1]) !== '行程名稱' || tripText_(headers[2]) !== '切換時間') {
    return { valid: false, rows: [] };
  }
  const values = range.getValues();
  rows.forEach(function (row, index) {
    const value = values[index] && values[index][2];
    if (index && Object.prototype.toString.call(value) === '[object Date]' && Number.isFinite(value.getTime())) {
      row[2] = Utilities.formatDate(value, 'Asia/Taipei', 'yyyy-MM-dd HH:mm:ss');
    }
  });
  return { valid: true, rows: rows.slice(1) };
}

function tripActiveTransportRouteIdsFromRows_(routeIds, routeRows, now, settings) {
  if (!Array.isArray(routeIds) || !routeIds.includes('R02') ||
      !routeIds.some(function (id) { return id === 'R01' || TRIP_FUSEN_ROUTES.includes(id); })) return routeIds;
  const fusen = routeIds.filter(function (id) { return id === 'R01' || TRIP_FUSEN_ROUTES.includes(id); });
  const clock = now === undefined ? Date.now() : now;
  if (!Number.isFinite(clock)) return fusen;
  const activeFusen = fusen.filter(function (id) {
    if (settings && !settings.valid) return true;
    const overrides = settings ? settings.rows.filter(function (row) { return tripText_(row[0]) === id; }) : [];
    if (overrides.length > 1) return true;
    if (overrides.length === 1 && tripText_(overrides[0][2])) {
      const override = tripTransportSwitchTime_(overrides[0][2], true);
      return override === null || clock < override;
    }
    const matches = routeRows.filter(function (row) { return tripText_(row[0]) === id; });
    if (matches.length !== 1) return true;
    const switchAt = tripTransportSwitchTime_(matches[0][4]);
    // Keep Fusen available for its entire final day in Taiwan. Invalid/missing
    // dates preserve the registered route, and Fusen-only people keep history.
    return switchAt === null || clock < switchAt;
  });
  return activeFusen.length ? activeFusen : ['R02'];
}

function tripActiveTransportRouteIds_(ss, routeIds, now) {
  if (!Array.isArray(routeIds) || !routeIds.includes('R02') ||
      !routeIds.some(function (id) { return id === 'R01' || TRIP_FUSEN_ROUTES.includes(id); })) return routeIds;
  const table = tripTable_(ss, '旅遊路線', ['路線ID', '路線名稱', '交通方式', '開始日期', '結束日期']);
  return tripActiveTransportRouteIdsFromRows_(routeIds, table.rows, now, tripTransportSettings_(ss));
}

function tripRouteImage_(table, route, header) {
  const column = table.headers.indexOf(header);
  const url = column >= 0 ? tripText_(route[column]) : '';
  return url && /^https:\/\/[^\s]+$/i.test(url) && url.length <= 2000 ? url : '';
}

function tripReminderApplies_(reminderRoute, participantRoute) {
  const route = tripText_(reminderRoute);
  return route === participantRoute || (route === 'R01' && TRIP_FUSEN_ROUTES.includes(participantRoute));
}

function tripEmployeeRouteValue_(value) {
  const routeIds = tripEmployeeRouteIds_(value);
  return routeIds && routeIds.length ? routeIds.join(',') : '';
}

function tripRouteLabel_(value) {
  const names = { R01: '福森號（梯次待安排）', 'R01-AC': '福森號第1梯次',
    'R01-BD': '福森號第2梯次', R02: '台中南投' };
  const routes = tripEmployeeRouteIds_(value);
  return routes && routes.length ? routes.map(function (id) { return names[id] || '行程'; }).join('、') : '行程';
}

function tripEmployeeId_(value) {
  const id = tripText_(value).normalize('NFKC');
  return /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(id) ? id : '';
}

function tripDependentKey_(name) {
  const normalized = tripRoomNormalizeName_(name);
  return normalized ? TRIP_DEPENDENT_KEY_PREFIX + tripDigest_('dependent|' + normalized) : '';
}

function tripParticipantKey_(row) {
  const employeeId = tripEmployeeId_(row && row[0]);
  if (employeeId) return employeeId;
  const dependentKey = tripText_(row && row[3]);
  return new RegExp('^' + TRIP_DEPENDENT_KEY_PREFIX + '[0-9a-f]{32}$').test(dependentKey) ? dependentKey : '';
}

function tripR02MorningChoice_(value) {
  const choice = tripText_(value).normalize('NFKC').replace(/\s+/g, '');
  if (!choice) return '';
  return TRIP_R02_MORNING_CHOICES.includes(choice) ? choice : null;
}

function tripAttachR02Morning_(result, access, routeIds) {
  if (!routeIds.includes('R02')) return result;
  const choice = tripR02MorningChoice_(access.employee.morningChoice);
  result.r02MorningChoiceStatus = choice ? 'set' : 'missing';
  if (choice) result.r02MorningChoice = choice;
  return result;
}

function tripBindings_(ss) {
  return tripTable_(ss, 'LINE綁定', ['LINE使用者ID', '員工ID', '綁定時間', '狀態']);
}

function tripStatus_(status) {
  return { success: true, status: status };
}

function tripPortal_(ss, body) {
  const topics = ['行程', '桌次', '旅遊攻略', '車次', '遊覽車車次', '高鐵車次', '遊覽車次', '高鐵班次', '福森號車次', '福森號車號'];
  if (body.topic !== undefined && !topics.includes(body.topic)) return tripStatus_('invalid_request');
  if (body.topic === undefined) {
    if (typeof body.name !== 'string' || !body.name.trim() || body.name.length > 5000) return tripStatus_('name_not_found');
    const access = tripLookup_(ss, body.lineUserId);
    if (access.status === 'approved') {
      const selected = tripFamilySelectName_(ss, body.lineUserId, body.name.trim());
      if (selected) return selected;
      return { success: true, status: 'approved', responseType: 'usage_help', menuVariant: access.menuVariant,
        reply: '此為機器人的使用方法，如若還有問題可以留言，或是撥打電話:0928955328，稍後會有專員回復您。' };
    }
    if (['disabled', 'bind_rejected'].includes(access.status)) return access;
    const valid = function (v) { return typeof v === 'string' && v.trim().length > 0 && v.length <= 50 && !/[\u0000-\u001f\u007f]/.test(v); };
    if (!valid(body.name)) return tripStatus_('name_not_found');
    const result = tripBind_(ss, body.lineUserId, body.name.trim());
    if (result.status !== 'approved') return result;
    const details = tripBindingDetails_(ss, body.name.trim());
    if (!details) return tripStatus_('meeting_point_unavailable');
    const meetingPointCode = details.meetingPointCode;
    const meeting = meetingPointCode === 'REN_AI_PARK'
      ? '本次您的集合地點在「圳前仁愛公園」\nhttps://maps.app.goo.gl/gcE4gj3ieCw8eLFo7'
      : '本次兩方案集合地點都在「金賓汽車頂湖廠」\nhttps://share.google/D0maFrCaCc2iNcHVA';
    const services = details.menuVariant === 'fusen' ? '行程、遊覽車車次、高鐵車次、桌次或旅遊攻略' : '行程、車次、桌次或旅遊攻略';
    return { success: true, status: 'approved', meetingPointCode: meetingPointCode, menuVariant: details.menuVariant,
      reply: '綁定成功！\n\n' + meeting + '\n\n請點選下方選單查詢' + services + '。' };
  }
  const pending = tripFamilyTake_(body.lineUserId);
  if (pending) return pending.error || tripFamilyRender_(ss, body.lineUserId, body.topic, pending.selection);
  const access = tripLookup_(ss, body.lineUserId, true);
  if (access.status !== 'approved') return access;
  return tripPortalTopic_(ss, access, body.topic);
}

// Only trusted access produced by lookup or the checked family resolver enters here.
function tripPortalTopic_(ss, access, topic) {
  const routeIds = access.employee.routeIds || tripEmployeeRouteIds_(access.employee.routeId);
  const dualTransport = routeIds.includes('R02') && routeIds.some(function (id) { return id === 'R01' || TRIP_FUSEN_ROUTES.includes(id); });
  const transportRoutes = dualTransport ? (access.menuVariant === 'standard' ? ['R02'] :
    routeIds.filter(function (id) { return id === 'R01' || TRIP_FUSEN_ROUTES.includes(id); })) : routeIds;
  const finish = function (result) {
    if (result && result.status === 'approved') result.menuVariant = access.menuVariant;
    return result;
  };
  if (topic === '行程') return finish(tripItinerary_(ss, undefined, undefined, access));
  let reply;
  if (['車次', '遊覽車車次', '遊覽車次'].includes(topic)) return finish({ success: true, status: 'approved', reply: tripVehicleReply_(ss, access, transportRoutes) });
  if (['高鐵車次', '高鐵班次'].includes(topic)) return finish({ success: true, status: 'approved', reply: tripRailReply_(ss, access, transportRoutes) });
  if (['福森號車次', '福森號車號'].includes(topic)) return finish({ success: true, status: 'approved', reply: tripFusenReply_(ss, access, transportRoutes) });
  if (topic === '桌次') {
    if (!routeIds || !routeIds.length) return tripStatus_('route_missing');
    const table = tripTable_(ss, '旅遊路線', ['路線ID', '路線名稱', '交通方式', '開始日期', '結束日期']);
    const index = table.headers.indexOf('桌次圖片網址');
    const urls = [];
    for (let routeIndex = 0; routeIndex < routeIds.length; routeIndex++) {
      if (routeIds[routeIndex] === 'R01') continue;
      const routes = table.rows.filter(function (row) { return tripText_(row[0]) === routeIds[routeIndex]; });
      if (routes.length !== 1) return tripStatus_('route_missing');
      const url = index >= 0 ? tripText_(routes[0][index]) : '';
      if (url && /^https:\/\/[^\s]+$/i.test(url) && url.length <= 2000) urls.push(url);
    }
    const diningReply = tripDiningReply_(ss, access, routeIds);
    if (urls.length === 1) {
      const result = { success: true, status: 'approved', imageUrl: urls[0] };
      if (diningReply) result.diningReply = diningReply;
      return finish(result);
    }
    if (urls.length > 1) {
      const result = { success: true, status: 'approved', imageUrls: urls };
      if (diningReply) result.diningReply = diningReply;
      return finish(result);
    }
    reply = diningReply || tripFusenPending_(routeIds) || '桌次圖片尚未公布。';
    if (diningReply) return finish({ success: true, status: 'approved', reply: reply, diningReply: diningReply });
  }
  if (topic === '旅遊攻略') {
    if (!routeIds || !routeIds.length) return tripStatus_('route_missing');
    const rows = tripTable_(ss, '旅遊攻略', ['路線ID', '標題', '內容或連結', '公開狀態']).rows.filter(function (row) {
      return tripText_(row[0]) !== 'R01' && routeIds.includes(tripText_(row[0])) && ['', '公開'].includes(tripText_(row[3]));
    });
    reply = rows.length ? '旅遊攻略\n' + rows.map(function (row) {
      const routeLabel = routeIds.length > 1 ? '【' + tripRouteLabel_(tripText_(row[0])) + '】' : '';
      return routeLabel + tripMessageText_(row[1], 150) + '\n' + tripText_(row[2]).slice(0, 2000);
    }).join('\n\n') : '旅遊攻略尚未公布。';
    if (tripFusenPending_(routeIds)) reply = tripFusenPending_(routeIds) + (rows.length ? '\n\n' + reply : '');
  }
  return finish({ success: true, status: 'approved', reply: reply.slice(0, 4500) });
}

function tripFamilyEnabled_() {
  try { return PropertiesService.getScriptProperties().getProperty(TRIP_FAMILY_ENABLED_PROPERTY) === 'true'; }
  catch (ignored) { return false; }
}

function tripFamilyRequestValid_(body) {
  const fields = { enable: [], disable: [], list: [], select: ['memberKey'], query: ['memberKey', 'topic'] };
  if (!Object.prototype.hasOwnProperty.call(fields, body.operation)) return false;
  const allowed = ['token', 'action', 'lineUserId', 'operation'].concat(fields[body.operation]);
  if (Object.keys(body).some(function (key) { return !allowed.includes(key); })) return false;
  if (['select', 'query'].includes(body.operation) &&
      (typeof body.memberKey !== 'string' || !/^DEP-[0-9a-f]{32}$/.test(body.memberKey))) return false;
  return body.operation !== 'query' || ['行程', '車次', '遊覽車車次', '高鐵車次', '福森號車次', '桌次'].includes(body.topic);
}

function tripFamilyContext_(ss, lineUserId) {
  if (!tripFamilyEnabled_()) return { error: tripStatus_('family_disabled') };
  const access = tripLookup_(ss, lineUserId);
  if (access.status !== 'approved') return { error: access };
  if (!access.employee || !access.employee.id) return { error: tripStatus_('forbidden') };
  const table = tripEmployees_(ss), rows = table.rows, ownerId = access.employee.id;
  const keys = Object.create(null), names = Object.create(null), owners = [];
  rows.forEach(function (row, index) {
    const key = tripParticipantKey_(row), name = tripRoomNormalizeName_(row[1]);
    if (key) (keys[key] || (keys[key] = [])).push(index);
    if (name) (names[name] || (names[name] = [])).push(index);
    if (tripEmployeeId_(row[0]) === ownerId) owners.push(index);
  });
  if (owners.length !== 1 || (keys[ownerId] || []).length !== 1 ||
      (names[tripRoomNormalizeName_(rows[owners[0]][1])] || []).length !== 1) {
    return { error: tripStatus_('family_unavailable') };
  }
  const parentColumn = table.headers.indexOf('同行員工ID');
  if (parentColumn >= 0 && (parentColumn < 11 || table.headers.lastIndexOf('同行員工ID') !== parentColumn)) {
    return { error: tripStatus_('family_unavailable') };
  }
  const candidates = [];
  if (parentColumn >= 0) {
    rows.forEach(function (row) {
      // With an explicit relationship column, blank values never fall back to row order.
      if (!tripText_(row[0]) && tripEmployeeId_(row[parentColumn]) === ownerId) candidates.push(row);
    });
  } else {
    for (let index = owners[0] + 1; index < rows.length; index++) {
      const row = rows[index];
      // A blank separator or a bad unnamed row ends the provisional family block.
      if (tripText_(row[0]) || !tripText_(row[1])) break;
      candidates.push(row);
    }
  }
  const members = [];
  for (let index = 0; index < candidates.length; index++) {
    const row = candidates[index], key = tripParticipantKey_(row), name = tripText_(row[1]);
    const routes = tripEmployeeRouteIds_(row[2]);
    if (!/^DEP-[0-9a-f]{32}$/.test(key) || !name || (keys[key] || []).length !== 1 ||
        (names[tripRoomNormalizeName_(name)] || []).length !== 1 || !routes || !routes.length ||
        routes.some(function (id) { return !['R01', 'R02'].concat(TRIP_FUSEN_ROUTES).includes(id); })) {
      return { error: tripStatus_('family_unavailable') };
    }
    if (tripText_(row[4]) === '停用') continue;
    if (tripText_(row[4]) !== '啟用') return { error: tripStatus_('family_unavailable') };
    members.push({ key: key, name: name, row: row, routeIds: routes });
  }
  const bindings = tripBindings_(ss).rows.filter(function (row) { return tripText_(row[0]) === lineUserId; });
  if (bindings.length !== 1) return { error: tripStatus_('family_unavailable') };
  return { access: access, table: table, members: members, ownerId: ownerId,
    bindingRevision: tripDigest_(JSON.stringify(bindings[0].slice(0, 4).map(tripText_))) };
}

function tripFamilyTopics_(member) {
  const topics = ['行程', '遊覽車車次'];
  if (member.routeIds.some(function (id) { return id === 'R01' || TRIP_FUSEN_ROUTES.includes(id); })) {
    topics.push('高鐵車次', '福森號車次');
  }
  topics.push('桌次');
  return topics;
}

function tripFamilyPendingKey_(lineUserId) {
  return TRIP_FAMILY_PENDING_PREFIX + tripDigest_(lineUserId);
}

function tripFamilySaveSelection_(lineUserId, context, member) {
  const store = PropertiesService.getScriptProperties(), now = Date.now();
  // Expired one-use selections are small and removed while holding the same script lock.
  const properties = store.getProperties();
  Object.keys(properties).forEach(function (key) {
    if (!key.startsWith(TRIP_FAMILY_PENDING_PREFIX)) return;
    let saved;
    try { saved = JSON.parse(properties[key]); } catch (ignored) { saved = null; }
    if (!saved || !Number.isFinite(saved.expiresAt) || saved.expiresAt <= now) store.deleteProperty(key);
  });
  store.setProperty(tripFamilyPendingKey_(lineUserId), JSON.stringify({ version: 1, ownerId: context.ownerId,
    bindingRevision: context.bindingRevision, memberKey: member.key, expiresAt: now + TRIP_FAMILY_PENDING_MS }));
  return { success: true, status: 'approved', responseType: 'family_topics', menuVariant: context.access.menuVariant,
    member: { key: member.key, name: member.name }, familyTopics: tripFamilyTopics_(member) };
}

function tripFamilyTake_(lineUserId) {
  if (!tripFamilyEnabled_()) return null;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(4000)) return { error: tripStatus_('busy') };
  try {
    const store = PropertiesService.getScriptProperties(), key = tripFamilyPendingKey_(lineUserId), raw = store.getProperty(key);
    if (!raw) return null;
    // Delete before validation or rendering. Failures must never retain a family target.
    store.deleteProperty(key);
    let selection;
    try { selection = JSON.parse(raw); } catch (ignored) { return { error: tripStatus_('member_not_found') }; }
    if (!selection || selection.version !== 1 || !Number.isFinite(selection.expiresAt) || selection.expiresAt <= Date.now()) {
      return { error: tripStatus_('member_not_found') };
    }
    return { selection: selection };
  } finally { lock.releaseLock(); }
}

function tripFamilySelectName_(ss, lineUserId, name) {
  if (!tripFamilyEnabled_()) return null;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(4000)) return tripStatus_('busy');
  try {
    // A new name or ordinary free-form question replaces the previous choice.
    // An unmatched name must not leave an earlier family target waiting.
    const store = PropertiesService.getScriptProperties(), pendingKey = tripFamilyPendingKey_(lineUserId);
    if (store.getProperty(pendingKey)) store.deleteProperty(pendingKey);
    if (!name || name.length > 100 || /[\u0000-\u001f\u007f]/.test(name)) return null;
    const context = tripFamilyContext_(ss, lineUserId);
    if (context.error) return null;
    const matches = context.members.filter(function (member) { return member.name === name; });
    return matches.length === 1 ? tripFamilySaveSelection_(lineUserId, context, matches[0]) : null;
  } finally { lock.releaseLock(); }
}

function tripFamilyRender_(ss, lineUserId, topic, selection) {
  const context = tripFamilyContext_(ss, lineUserId);
  if (context.error) return context.error;
  if (selection.ownerId !== context.ownerId || selection.bindingRevision !== context.bindingRevision) return tripStatus_('member_not_found');
  const members = context.members.filter(function (member) { return member.key === selection.memberKey; });
  if (members.length !== 1) return tripStatus_('member_not_found');
  const member = members[0], canonicalTopic = topic === '車次' || topic === '遊覽車次' ? '遊覽車車次' :
    topic === '高鐵班次' ? '高鐵車次' : topic === '福森號車號' ? '福森號車次' : topic;
  if (!tripFamilyTopics_(member).includes(canonicalTopic)) return tripStatus_('invalid_request');
  const row = member.row, employee = { id: '', name: member.name, routeId: member.routeIds.join(',') };
  if (member.routeIds.length > 1) employee.routeIds = member.routeIds.slice();
  employee.vehicleNumber = tripText_(context.table.headers[6]) === '車次' ? tripText_(row[6]) : '';
  employee.diningSeat = tripText_(context.table.headers[7]) === '用餐座位' ? tripText_(row[7]) : '';
  const morningIndex = context.table.headers.indexOf(TRIP_R02_MORNING_HEADER);
  employee.morningChoice = morningIndex >= 0 ? (tripR02MorningChoice_(row[morningIndex]) || '') : '';
  const memberAccess = { success: true, status: 'approved', employee: employee,
    menuVariant: tripTransportMenuVariant_(tripActiveTransportRouteIds_(ss, member.routeIds)) };
  const result = tripPortalTopic_(ss, memberAccess, canonicalTopic);
  // Recheck the switch after potentially slow sheet rendering, before returning personal details.
  if (!tripFamilyEnabled_()) return tripStatus_('family_disabled');
  if (result.status === 'approved') {
    result.menuVariant = context.access.menuVariant;
    result.familyMemberName = member.name;
  }
  delete result.employee;
  return result;
}

function tripFamily_(ss, body) {
  if (body.operation === 'enable' || body.operation === 'disable') {
    if (!tripRoomAdminAccess_(ss, body.lineUserId)) return tripStatus_('forbidden');
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(4000)) return tripStatus_('busy');
    try {
      if (!tripRoomAdminAccess_(ss, body.lineUserId)) return tripStatus_('forbidden');
      const store = PropertiesService.getScriptProperties(), enabled = body.operation === 'enable';
      store.setProperty(TRIP_FAMILY_ENABLED_PROPERTY, enabled ? 'true' : 'false');
      if (!enabled) {
        const properties = store.getProperties();
        Object.keys(properties).forEach(function (key) { if (key.startsWith(TRIP_FAMILY_PENDING_PREFIX)) store.deleteProperty(key); });
      }
      return { success: true, status: 'ok', enabled: enabled };
    } finally { lock.releaseLock(); }
  }
  if (body.operation === 'query') {
    if (!tripFamilyEnabled_()) return tripStatus_('family_disabled');
    const pending = tripFamilyTake_(body.lineUserId);
    if (!pending) return tripStatus_('member_not_found');
    if (pending.error) return pending.error;
    if (pending.selection.memberKey !== body.memberKey) return tripStatus_('member_not_found');
    return tripFamilyRender_(ss, body.lineUserId, body.topic, pending.selection);
  }
  if (body.operation === 'select') {
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(4000)) return tripStatus_('busy');
    try {
      const context = tripFamilyContext_(ss, body.lineUserId);
      if (context.error) return context.error;
      const matches = context.members.filter(function (member) { return member.key === body.memberKey; });
      if (matches.length !== 1) return tripStatus_('member_not_found');
      return tripFamilySaveSelection_(body.lineUserId, context, matches[0]);
    } finally { lock.releaseLock(); }
  }
  const context = tripFamilyContext_(ss, body.lineUserId);
  if (context.error) return context.error;
  return { success: true, status: 'approved', responseType: 'family_list', menuVariant: context.access.menuVariant,
    members: context.members.map(function (member) { return { key: member.key, name: member.name }; }) };
}

function tripTransportMenuVariant_(routeIds) {
  return Array.isArray(routeIds) && routeIds.some(function (id) { return id === 'R01' || TRIP_FUSEN_ROUTES.includes(id); }) ? 'fusen' : 'standard';
}

function tripBindingDetails_(ss, name) {
  const employees = tripEmployees_(ss).rows;
  const matches = employees.filter(function (row) { return tripText_(row[1]) === name; });
  if (matches.length !== 1 || tripText_(matches[0][4]) !== '啟用') return null;
  const key = tripParticipantKey_(matches[0]);
  if (!key || employees.filter(function (row) { return tripParticipantKey_(row) === key; }).length !== 1) return null;
  const registeredRoutes = tripEmployeeRouteIds_(matches[0][2]);
  if (!registeredRoutes) return null;
  const routeIds = tripActiveTransportRouteIds_(ss, registeredRoutes);
  const result = function (code) { return { meetingPointCode: code, menuVariant: tripTransportMenuVariant_(routeIds) }; };
  const sheet = ss.getSheetByName('集合地點設定');
  if (!sheet) return result('TINGHU');
  const rows = sheet.getDataRange().getDisplayValues();
  if (tripText_((rows[0] || [])[0]) !== '人員識別碼' || tripText_((rows[0] || [])[1]) !== '集合地點代碼') return null;
  const configured = rows.slice(1).filter(function (row) { return tripText_(row[0]) === key; });
  if (!configured.length) return result('TINGHU');
  if (configured.length !== 1) return null;
  const code = tripText_(configured[0][1]);
  return ['TINGHU', 'REN_AI_PARK'].includes(code) ? result(code) : null;
}

function tripBindingMeetingPoint_(ss, name) {
  const details = tripBindingDetails_(ss, name);
  return details ? details.meetingPointCode : null;
}

function tripLookup_(ss, lineUserId, includeDetails) {
  const bindings = tripBindings_(ss).rows;
  const own = bindings.filter(function (row) { return tripText_(row[0]) === lineUserId; });
  if (own.length === 0) return tripStatus_('unbound');
  if (own.length !== 1) return tripStatus_('bind_rejected');
  const binding = own[0];
  const status = tripText_(binding[3]);
  if (status === TRIP_PENDING_STATUS) return tripStatus_('pending');
  if (status !== TRIP_APPROVED_STATUS) return tripStatus_('disabled');
  const participantKey = tripText_(binding[1]);
  if (!participantKey || bindings.some(function (row) {
    return tripText_(row[1]) === participantKey && tripText_(row[0]) !== lineUserId;
  })) return tripStatus_('bind_rejected');
  const employeeTable = tripEmployees_(ss);
  const matches = employeeTable.rows.filter(function (row) { return tripParticipantKey_(row) === participantKey; });
  if (matches.length !== 1) return tripStatus_('bind_rejected');
  const employee = matches[0];
  if (tripText_(employee[4]) !== '啟用') return tripStatus_('disabled');
  const registeredRoutes = tripEmployeeRouteIds_(employee[2]);
  if (registeredRoutes === null) return tripStatus_('bind_rejected');
  const routeIds = registeredRoutes;
  const menuVariant = tripTransportMenuVariant_(tripActiveTransportRouteIds_(ss, routeIds));
  const approvedEmployee = { id: tripEmployeeId_(employee[0]), name: tripText_(employee[1]), routeId: routeIds.join(',') };
  if (routeIds.length > 1) approvedEmployee.routeIds = routeIds;
  if (includeDetails) {
    approvedEmployee.vehicleNumber = tripText_(employeeTable.headers[6]) === '車次' ? tripText_(employee[6]) : '';
    approvedEmployee.diningSeat = tripText_(employeeTable.headers[7]) === '用餐座位' ? tripText_(employee[7]) : '';
    const morningIndex = employeeTable.headers.indexOf(TRIP_R02_MORNING_HEADER);
    approvedEmployee.morningChoice = morningIndex >= 0 ? (tripR02MorningChoice_(employee[morningIndex]) || '') : '';
  }
  return {
    success: true,
    status: 'approved',
    menuVariant: menuVariant,
    employee: approvedEmployee
  };
}

function tripMenuAssignments_(ss) {
  const employees = tripEmployees_(ss).rows, bindings = tripBindings_(ss).rows;
  const users = Object.create(null), participants = Object.create(null), linkedUsers = Object.create(null);
  employees.forEach(function (row) {
    const key = tripParticipantKey_(row);
    if (key) (participants[key] || (participants[key] = [])).push(row);
  });
  bindings.forEach(function (row) {
    const uid = tripText_(row[0]), key = tripText_(row[1]);
    if (uid) (users[uid] || (users[uid] = [])).push(row);
    if (key && uid) (linkedUsers[key] || (linkedUsers[key] = new Set())).add(uid);
  });
  const eligible = [];
  Object.keys(users).forEach(function (uid) {
    const links = users[uid];
    if (!/^U[0-9a-f]{32}$/.test(uid) || links.length !== 1 || tripText_(links[0][3]) !== TRIP_APPROVED_STATUS) return;
    const key = tripText_(links[0][1]), rows = participants[key];
    if (!key || !rows || rows.length !== 1 || linkedUsers[key].size !== 1 || tripText_(rows[0][4]) !== '啟用') return;
    const routeIds = tripEmployeeRouteIds_(rows[0][2]);
    if (!routeIds || !routeIds.length) return;
    eligible.push({ lineUserId: uid, participantKey: key, routeIds: routeIds });
  });
  const needsRoutes = eligible.some(function (entry) {
    return entry.routeIds.includes('R02') && entry.routeIds.some(function (id) { return id === 'R01' || TRIP_FUSEN_ROUTES.includes(id); });
  });
  const routes = needsRoutes ? tripTable_(ss, '旅遊路線', ['路線ID', '路線名稱', '交通方式', '開始日期', '結束日期']).rows : [];
  const settings = needsRoutes ? tripTransportSettings_(ss) : null;
  const now = Date.now(), synced = PropertiesService.getScriptProperties().getProperties();
  const pending = eligible.map(function (entry) {
    const active = tripActiveTransportRouteIdsFromRows_(entry.routeIds, routes, now, settings);
    return { lineUserId: entry.lineUserId, menuVariant: tripTransportMenuVariant_(active),
      revision: tripDigest_('fusen-seat-20261222\n' + tripTransportMenuVariant_(active) + '\n' + entry.lineUserId + '\n' + entry.participantKey + '\n' + active.join(',')) };
  }).filter(function (entry) { return synced['TRIP_MENU_SYNC_' + tripDigest_(entry.lineUserId)] !== entry.revision; });
  return { success: true, status: 'ok', assignments: pending.slice(0, 50) };
}

function tripAckMenuAssignments_(body) {
  if (!Array.isArray(body.assignments) || !body.assignments.length || body.assignments.length > 50) return tripStatus_('invalid_request');
  const seen = Object.create(null), updates = Object.create(null);
  for (let i = 0; i < body.assignments.length; i++) {
    const entry = body.assignments[i];
    if (!entry || typeof entry !== 'object' || typeof entry.lineUserId !== 'string' ||
        !/^U[0-9a-f]{32}$/.test(entry.lineUserId) || seen[entry.lineUserId] ||
        typeof entry.revision !== 'string' || !/^[0-9a-f]{32}$/.test(entry.revision)) return tripStatus_('invalid_request');
    seen[entry.lineUserId] = true;
    updates['TRIP_MENU_SYNC_' + tripDigest_(entry.lineUserId)] = entry.revision;
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return tripStatus_('busy');
  try {
    PropertiesService.getScriptProperties().setProperties(updates, false);
    return { success: true, status: 'ok', acknowledgedCount: body.assignments.length };
  } finally { lock.releaseLock(); }
}

function tripBind_(ss, lineUserId, name) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(4000)) return tripStatus_('busy');
  try {
    // Read BOTH sides under the same lock: checking only before locking races.
    const employeeTable = tripEmployees_(ss);
    const employees = employeeTable.rows;
    const table = tripBindings_(ss);
    const rows = table.rows;
    const matches = employees.filter(function (row) { return tripText_(row[1]) === name; });
    if (matches.length === 0) return tripStatus_('name_not_found');
    if (matches.length !== 1) return tripStatus_('name_ambiguous');
    const employee = matches[0];
    const participantKey = tripParticipantKey_(employee);
    if (tripText_(employee[4]) !== '啟用') return tripStatus_('disabled');
    // Employee IDs and generated dependent keys are both stable text keys.
    if (!participantKey || employees.filter(function (row) { return tripParticipantKey_(row) === participantKey; }).length !== 1) {
      return tripStatus_('bind_rejected');
    }
    const ownIndices = [];
    rows.forEach(function (row, index) {
      if (tripText_(row[0]) === lineUserId) ownIndices.push(index);
    });
    if (ownIndices.length > 1) return tripStatus_('bind_rejected');
    if (rows.some(function (row) {
      return tripText_(row[1]) === participantKey && tripText_(row[0]) !== lineUserId;
    })) return tripStatus_('employee_already_bound');
    if (ownIndices.length === 1) {
      const index = ownIndices[0];
      const existing = rows[index];
      if (tripText_(existing[1]) !== participantKey) return tripStatus_('bind_rejected');
      const state = tripText_(existing[3]);
      if (state === TRIP_APPROVED_STATUS) return tripStatus_('approved');
      // Never automatically reactivate a revoked/rejected/unknown binding.
      if (state !== TRIP_PENDING_STATUS) return tripStatus_('disabled');
      table.sheet.getRange(index + 2, 4).setValue(TRIP_APPROVED_STATUS);
    } else {
      table.sheet.appendRow([lineUserId, participantKey, new Date(), TRIP_APPROVED_STATUS]);
    }
    SpreadsheetApp.flush();
    // Personal fields are returned only by approved lookup, not by enrollment.
    return tripStatus_('approved');
  } finally {
    lock.releaseLock();
  }
}

// Dates and clock times are interpreted explicitly in Taiwan (UTC+08),
// independently of the Apps Script project's timezone.
function tripTaiwanTime_(dateValue, timeValue) {
  const date = tripText_(dateValue).match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  const time = tripText_(timeValue).match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!date || !time) return null;
  const year = Number(date[1]), month = Number(date[2]), day = Number(date[3]);
  const hour = Number(time[1]), minute = Number(time[2]), second = Number(time[3] || 0);
  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31 ||
      hour > 23 || minute > 59 || second > 59) return null;
  const local = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (local.getUTCFullYear() !== year || local.getUTCMonth() !== month - 1 || local.getUTCDate() !== day) return null;
  const pad = function (value) { return String(value).padStart(2, '0'); };
  return {
    ms: local.getTime() - 8 * 60 * 60 * 1000,
    date: year + '-' + pad(month) + '-' + pad(day),
    time: pad(hour) + ':' + pad(minute)
  };
}

function tripReminders_(ss) {
  return tripTable_(ss, '集合提醒', ['提醒ID', '路線ID', '集合日期', '集合時間', '集合地點', '提前分鐘', '發送狀態', '公告ID']);
}

function tripMessageText_(value, limit) {
  return tripText_(value).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, limit);
}

function tripRouteDynamic_(table, row) {
  const index = table.headers.indexOf('動態行程');
  return index >= 0 && table.headers.lastIndexOf('動態行程') === index && tripText_(row[index]) === '啟用';
}

function tripPublicItinerary_(ss, routeId) {
  const table = tripTable_(ss, '旅遊路線', ['路線ID', '路線名稱', '交通方式', '開始日期', '結束日期']);
  const routes = table.rows.filter(function (row) { return tripText_(row[0]) === routeId; });
  if (routes.length !== 1) return { success: false, status: 'invalid_route' };
  const events = tripTable_(ss, '每日行程', ['行程ID', '路線ID', '日期', '開始時間', '活動名稱', '集合地點', '公開狀態', '備註']).rows
    .filter(function (row) { return tripText_(row[1]) === routeId && ['', '公開'].includes(tripText_(row[6])); })
    .map(function (row) { return { row: row, when: tripTaiwanTime_(row[2], row[3]) }; })
    .filter(function (item) { return item.when && tripText_(item.row[4]); })
    .sort(function (a, b) { return a.when.ms - b.when.ms; })
    .map(function (item) { return { date: item.when.date, time: item.when.time, title: tripMessageText_(item.row[4], 200),
      place: tripMessageText_(item.row[5], 200), note: tripText_(item.row[7]).slice(0, 600) }; });
  const name = tripMessageText_(routes[0][1], 150) || routeId;
  return { success: true, status: 'ok', routeId: routeId, routeName: name, events: events,
    dynamic: tripRouteDynamic_(table, routes[0]) && events.length > 0,
    itineraryRevision: 'v1-' + tripDigest_(JSON.stringify([routeId, name, events])) };
}

function tripItinerary_(ss, lineUserId, name, approvedAccess) {
  if (name !== undefined) {
    const enrollment = tripBind_(ss, lineUserId, name.trim());
    if (enrollment.status !== 'approved') return enrollment;
  }
  const access = approvedAccess || tripLookup_(ss, lineUserId, true);
  if (access.status !== 'approved') return access;
  const routeIds = access.employee.routeIds || tripEmployeeRouteIds_(access.employee.routeId);
  if (!routeIds || !routeIds.length) return tripStatus_('route_missing');
  if (routeIds.length === 1 && routeIds[0] === 'R01') {
    return { success: true, status: 'approved', routeAssignmentPending: true, reply: TRIP_FUSEN_PENDING };
  }
  if (routeIds.length > 1) return tripItineraryMultiple_(ss, access, routeIds);
  const routeId = routeIds[0];
  const routeTable = tripTable_(ss, '旅遊路線', ['路線ID', '路線名稱', '交通方式', '開始日期', '結束日期']);
  const routes = routeTable.rows
    .filter(function (row) { return tripText_(row[0]) === routeId; });
  if (routes.length !== 1) return tripStatus_('route_missing');
  const events = tripTable_(ss, '每日行程', ['行程ID', '路線ID', '日期', '開始時間', '活動名稱', '集合地點', '公開狀態', '備註']).rows
    .filter(function (row) { return tripText_(row[1]) === routeId && ['', '公開'].includes(tripText_(row[6])); })
    .map(function (row) { return { row: row, when: tripTaiwanTime_(row[2], row[3]) }; });
  events.sort(function (a, b) {
    return (a.when ? a.when.ms : Number.MAX_SAFE_INTEGER) - (b.when ? b.when.ms : Number.MAX_SAFE_INTEGER);
  });
  let reply = '您的旅遊行程\n路線：' + (tripMessageText_(routes[0][1], 150) || '路線名稱待填') +
    '\n車次：' + (tripMessageText_(access.employee.vehicleNumber, 100) || '尚未安排') +
    '\n用餐座位：' + (tripMessageText_(access.employee.diningSeat, 100) || '尚未安排');
  if (!events.length) reply += '\n\n行程尚未填入。';
  else events.forEach(function (item) {
    const row = item.row;
    const when = item.when ? item.when.date + ' ' + item.when.time : '日期／時間待確認';
    reply += '\n\n' + when + '｜' + (tripMessageText_(row[4], 200) || '活動名稱待填');
    if (tripText_(row[5])) reply += '\n集合地點：' + tripMessageText_(row[5], 200);
    if (tripText_(row[7])) reply += '\n備註：' + tripMessageText_(row[7], 300);
  });
  const now = Date.now();
  const next = tripReminders_(ss).rows
    .filter(function (row) { return tripReminderApplies_(row[1], routeId) && !['取消', '停用'].includes(tripText_(row[6])); })
    .map(function (row) { return { row: row, when: tripTaiwanTime_(row[2], row[3]) }; })
    .filter(function (item) { return item.when && item.when.ms > now && tripText_(item.row[4]); })
    .sort(function (a, b) { return a.when.ms - b.when.ms; })[0];
  if (next) reply += '\n\n下一次集合：' + next.when.date + ' ' + next.when.time +
    '\n集合地點：' + tripMessageText_(next.row[4], 200);
  if (reply.length > 4500) reply = reply.slice(0, 4400) + '\n其餘行程請洽旅遊承辦人。';
  const result = { success: true, status: 'approved', reply: reply };
  const image = tripRouteImage_(routeTable, routes[0], '行程圖片網址');
  if (image) result.imageUrl = image;
  if (tripRouteDynamic_(routeTable, routes[0])) {
    result.itineraryDynamic = true;
    if (!image) result.itineraryText = reply;
  }
  return tripAttachR02Morning_(result, access, routeIds);
}

function tripItineraryMultiple_(ss, access, routeIds) {
  const routeTable = tripTable_(ss, '旅遊路線', ['路線ID', '路線名稱', '交通方式', '開始日期', '結束日期']);
  const eventRows = tripTable_(ss, '每日行程', ['行程ID', '路線ID', '日期', '開始時間', '活動名稱', '集合地點', '公開狀態', '備註']).rows;
  const reminderRows = tripReminders_(ss).rows;
  const imageUrls = [], now = Date.now(), sections = [], dynamicSections = [];
  for (let routeIndex = 0; routeIndex < routeIds.length; routeIndex++) {
    const routeId = routeIds[routeIndex];
    if (routeId === 'R01') { sections.push(TRIP_FUSEN_PENDING); continue; }
    const routes = routeTable.rows.filter(function (row) { return tripText_(row[0]) === routeId; });
    if (routes.length !== 1) return tripStatus_('route_missing');
    const routeImage = tripRouteImage_(routeTable, routes[0], '行程圖片網址');
    const dynamic = tripRouteDynamic_(routeTable, routes[0]);
    if (routeImage && !imageUrls.includes(routeImage)) imageUrls.push(routeImage);
    const events = eventRows.filter(function (row) {
      return tripText_(row[1]) === routeId && ['', '公開'].includes(tripText_(row[6]));
    }).map(function (row) { return { row: row, when: tripTaiwanTime_(row[2], row[3]) }; });
    events.sort(function (a, b) {
      return (a.when ? a.when.ms : Number.MAX_SAFE_INTEGER) - (b.when ? b.when.ms : Number.MAX_SAFE_INTEGER);
    });
    let section = '路線：' + (tripMessageText_(routes[0][1], 150) || routeId);
    if (!events.length) section += '\n行程尚未填入。';
    else events.forEach(function (item) {
      const row = item.row;
      const when = item.when ? item.when.date + ' ' + item.when.time : '日期／時間待確認';
      section += '\n\n' + when + '｜' + (tripMessageText_(row[4], 200) || '活動名稱待填');
      if (tripText_(row[5])) section += '\n集合地點：' + tripMessageText_(row[5], 200);
      if (tripText_(row[7])) section += '\n備註：' + tripMessageText_(row[7], 300);
      const match = tripText_(row[7]).match(/完整行程圖片[：:][ \t]*(https:\/\/[^\s]+)/iu);
      const url = match && match[1];
      if (!dynamic && !routeImage && url && url.length <= 2000 && !imageUrls.includes(url)) imageUrls.push(url);
    });
    const next = reminderRows.filter(function (row) {
      return tripReminderApplies_(row[1], routeId) && !['取消', '停用'].includes(tripText_(row[6]));
    }).map(function (row) { return { row: row, when: tripTaiwanTime_(row[2], row[3]) }; })
      .filter(function (item) { return item.when && item.when.ms > now && tripText_(item.row[4]); })
      .sort(function (a, b) { return a.when.ms - b.when.ms; })[0];
    if (next) section += '\n\n下一次集合：' + next.when.date + ' ' + next.when.time +
      '\n集合地點：' + tripMessageText_(next.row[4], 200);
    sections.push(section);
    if (dynamic && !routeImage) dynamicSections.push(section);
  }
  let reply = '您的旅遊行程' +
    '\n車次：' + (tripMessageText_(access.employee.vehicleNumber, 200) || '尚未安排') +
    '\n用餐座位：' + (tripMessageText_(access.employee.diningSeat, 200) || '尚未安排') +
    '\n\n' + sections.join('\n\n');
  if (reply.length > 4500) reply = reply.slice(0, 4400) + '\n其餘行程請洽旅遊承辦人。';
  const result = { success: true, status: 'approved', reply: reply };
  if (imageUrls.length) result.imageUrls = imageUrls.slice(0, 5);
  if (dynamicSections.length) {
    result.itineraryDynamic = true;
    result.itineraryText = ('您的最新旅遊行程\n\n' + dynamicSections.join('\n\n')).slice(0, 4500);
  }
  if (tripFusenPending_(routeIds)) {
    result.routeAssignmentPending = true;
    result.pendingRouteReply = TRIP_FUSEN_PENDING;
  }
  return tripAttachR02Morning_(result, access, routeIds);
}

const TRIP_REMINDER_PREFIX = 'TRIP_REMINDER_V1_';
const TRIP_REMINDER_LEASE_MS = 2 * 60 * 1000;
const TRIP_REMINDER_RETENTION_MS = 24 * 60 * 60 * 1000;
const TRIP_REMINDER_MAX_BYTES = 300000;
const TRIP_REMINDER_MAX_PROPERTIES = 120;
const TRIP_REMINDER_MAX_CLAIM_BATCHES = 12;

function tripSafeKey_(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 200 && !/[\u0000-\u001f\u007f]/.test(value);
}

function tripDigest_(value) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value, Utilities.Charset.UTF_8)
    .map(function (byte) { return (byte & 255).toString(16).padStart(2, '0'); }).join('').slice(0, 32);
}

function tripReminderSpec_(row, index) {
  const when = tripTaiwanTime_(row[2], row[3]);
  const routeId = tripText_(row[1]), place = tripText_(row[4]), id = tripText_(row[0]);
  if (!when || !routeId || !place || (id && !tripSafeKey_(id))) return null;
  const rowNumber = index + 2;
  const hash = id ? tripDigest_(JSON.stringify([id, routeId, when.ms, place])) : null;
  return { rowNumber: rowNumber, hash: hash, reminderId: id,
    routeId: routeId, place: place, when: when, status: tripText_(row[6]) };
}

function tripReminderParse_(cache, key) {
  if (!Object.prototype.hasOwnProperty.call(cache, key)) return null;
  const value = JSON.parse(cache[key]);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid reminder state');
  return value;
}

function tripReminderBytes_(value) {
  return Utilities.newBlob(value, 'application/json').getBytes().length;
}

function tripReminderStoreFits_(cache, updates) {
  const merged = Object.assign({}, cache, updates);
  const keys = Object.keys(merged).filter(function (key) { return key.indexOf(TRIP_REMINDER_PREFIX) === 0; });
  const workKeys = keys.filter(function (key) { return key.indexOf(TRIP_REMINDER_PREFIX + 'R_') !== 0; });
  return workKeys.length <= TRIP_REMINDER_MAX_PROPERTIES && keys.every(function (key) {
    return tripReminderBytes_(merged[key]) <= 8000;
  }) && keys.reduce(function (total, key) {
    return total + tripReminderBytes_(key) + tripReminderBytes_(merged[key]);
  }, 0) <= TRIP_REMINDER_MAX_BYTES;
}

function tripReminderQueue_(cache, updates, key, value) {
  const text = JSON.stringify(value);
  cache[key] = text;
  updates[key] = text;
}

function tripReminderCleanup_(store, cache, now, activeIds) {
  Object.keys(cache).forEach(function (key) {
    if (key.indexOf(TRIP_REMINDER_PREFIX) !== 0) return;
    let value;
    try { value = JSON.parse(cache[key]); } catch (ignored) { return; }
    const isMarker = key.indexOf(TRIP_REMINDER_PREFIX + 'R_') === 0;
    const removeMarker = isMarker && (!value || !value.reminderId || !activeIds[value.reminderId]);
    if (removeMarker || (!isMarker && value && Number.isFinite(value.expiresAt) && value.expiresAt <= now)) {
      store.deleteProperty(key);
      delete cache[key];
    }
  });
}

function tripReminderRecipients_(ss) {
  const employees = tripEmployees_(ss).rows, bindings = tripBindings_(ss).rows;
  const employeeMap = Object.create(null), employeeCounts = Object.create(null);
  const lineCounts = Object.create(null), associationCounts = Object.create(null), result = Object.create(null);
  employees.forEach(function (row) {
    const key = tripParticipantKey_(row);
    if (!key) return;
    employeeCounts[key] = (employeeCounts[key] || 0) + 1;
    employeeMap[key] = row;
  });
  bindings.forEach(function (row) {
    const line = tripText_(row[0]), key = tripText_(row[1]);
    lineCounts[line] = (lineCounts[line] || 0) + 1;
    associationCounts[key] = (associationCounts[key] || 0) + 1;
  });
  bindings.forEach(function (row) {
    const line = tripText_(row[0]), key = tripText_(row[1]), employee = employeeMap[key];
    if (!/^U[0-9a-f]{32}$/.test(line) || tripText_(row[3]) !== TRIP_APPROVED_STATUS ||
        lineCounts[line] !== 1 || associationCounts[key] !== 1 || employeeCounts[key] !== 1 ||
        !employee || tripText_(employee[4]) !== '啟用') return;
    const routes = tripEmployeeRouteIds_(employee[2]);
    if (!routes || !routes.length) return;
    routes.forEach(function (route) {
      if (!result[route]) result[route] = [];
      if (!result[route].includes(line)) result[route].push(line);
      if (TRIP_FUSEN_ROUTES.includes(route)) {
        if (!result.R01) result.R01 = [];
        if (!result.R01.includes(line)) result.R01.push(line);
      }
    });
  });
  Object.keys(result).forEach(function (route) { result[route].sort(); });
  return result;
}

function tripReminderText_(spec, routeNames) {
  return '時間快到囉～僅剩十分鐘，集合地點在' + tripMessageText_(spec.place, 200) + '\n路線：' +
    tripMessageText_(routeNames[spec.routeId] || spec.routeId, 150) +
    '\n集合時間：' + spec.when.date + ' ' + spec.when.time +
    '\n集合地點：' + tripMessageText_(spec.place, 200);
}

function tripReminderComplete_(table, job, cache, updates) {
  const indices = [];
  table.rows.forEach(function (row, index) { if (tripText_(row[0]) === job.reminderId) indices.push(index); });
  const index = indices.length === 1 ? indices[0] : -1;
  const row = index >= 0 && table.rows[index];
  const current = row && tripReminderSpec_(row, index);
  if (current && current.hash === job.hash && tripText_(row[6]) !== '已發送') {
    table.sheet.getRange(index + 2, 7).setValue('已發送');
    SpreadsheetApp.flush();
  }
  job.complete = true;
  tripReminderQueue_(cache, updates, TRIP_REMINDER_PREFIX + 'M_' + job.hash, job);
}

function tripClaimReminders_(ss) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(4000)) return tripStatus_('busy');
  try {
    const now = Date.now(), store = PropertiesService.getScriptProperties(), cache = store.getProperties(), updates = {};
    const table = tripReminders_(ss), batches = [];
    const idCounts = Object.create(null);
    table.rows.forEach(function (row) {
      const id = tripText_(row[0]);
      if (id) idCounts[id] = (idCounts[id] || 0) + 1;
    });
    tripReminderCleanup_(store, cache, now, idCounts);
    let recipients = null, routeNames = null;
    for (let index = 0; index < table.rows.length; index++) {
      if (batches.length >= TRIP_REMINDER_MAX_CLAIM_BATCHES) break;
      let spec = tripReminderSpec_(table.rows[index], index);
      if (!spec || ['取消', '停用'].includes(spec.status) || now < spec.when.ms - 10 * 60 * 1000 || now >= spec.when.ms) continue;
      if (!spec.reminderId) {
        if (spec.status === '已發送') continue;
        const id = 'M-' + Utilities.getUuid();
        if (idCounts[id]) throw new Error('Duplicate generated reminder ID');
        table.sheet.getRange(index + 2, 1).setValue(id);
        SpreadsheetApp.flush();
        table.rows[index][0] = id;
        idCounts[id] = 1;
        spec = tripReminderSpec_(table.rows[index], index);
      }
      if (idCounts[spec.reminderId] !== 1) continue;
      const manifestKey = TRIP_REMINDER_PREFIX + 'M_' + spec.hash;
      const rowKey = TRIP_REMINDER_PREFIX + 'R_' + tripDigest_(spec.reminderId);
      let job = tripReminderParse_(cache, manifestKey);
      const marker = tripReminderParse_(cache, rowKey);
      // Honor explicitly sent rows; editing an already tracked meeting creates
      // a new generation even when its old sent marker is still visible.
      if (spec.status === '已發送' && (!marker || marker.hash === spec.hash)) {
        if (job && !job.complete) { job.complete = true; tripReminderQueue_(cache, updates, manifestKey, job); }
        continue;
      }
      if (job && job.complete) continue;
      if (!job) {
        if (!recipients) recipients = tripReminderRecipients_(ss);
        const to = recipients[spec.routeId] || [];
        if (!to.length) continue; // New bindings may become eligible next minute.
        if (!routeNames) {
          routeNames = Object.create(null);
          const routeCounts = Object.create(null);
          tripTable_(ss, '旅遊路線', ['路線ID', '路線名稱', '交通方式', '開始日期', '結束日期']).rows.forEach(function (row) {
            const id = tripText_(row[0]);
            if (id) { routeCounts[id] = (routeCounts[id] || 0) + 1; routeNames[id] = tripText_(row[1]); }
          });
          Object.keys(routeNames).forEach(function (id) { if (routeCounts[id] !== 1) delete routeNames[id]; });
        }
        if (!Object.prototype.hasOwnProperty.call(routeNames, spec.routeId)) continue;
        const expiresAt = spec.when.ms + TRIP_REMINDER_RETENTION_MS;
        job = { hash: spec.hash, reminderId: spec.reminderId,
          meetingMs: spec.when.ms, expiresAt: expiresAt, batchIds: [], complete: false };
        const fresh = {};
        for (let offset = 0; offset < to.length; offset += 100) {
          const batchId = spec.hash + '-' + (offset / 100);
          job.batchIds.push(batchId);
          fresh[TRIP_REMINDER_PREFIX + 'B_' + batchId] = JSON.stringify({ reminderId: spec.reminderId,
            batchId: batchId, retryKey: Utilities.getUuid(), to: to.slice(offset, offset + 100),
            text: tripReminderText_(spec, routeNames), leaseUntil: 0, acked: false, expiresAt: expiresAt });
        }
        fresh[manifestKey] = JSON.stringify(job);
        fresh[rowKey] = JSON.stringify({ hash: spec.hash, reminderId: spec.reminderId });
        if (!tripReminderStoreFits_(cache, fresh)) continue;
        Object.keys(fresh).forEach(function (key) { cache[key] = fresh[key]; updates[key] = fresh[key]; });
      }
      let allAcked = true;
      for (let batchIndex = 0; batchIndex < job.batchIds.length; batchIndex++) {
        const batchKey = TRIP_REMINDER_PREFIX + 'B_' + job.batchIds[batchIndex];
        const batch = tripReminderParse_(cache, batchKey);
        if (!batch) throw new Error('Missing reminder batch');
        if (batch.acked) continue;
        allAcked = false;
        if (batch.leaseUntil > now || batches.length >= TRIP_REMINDER_MAX_CLAIM_BATCHES) continue;
        batch.leaseUntil = now + TRIP_REMINDER_LEASE_MS;
        tripReminderQueue_(cache, updates, batchKey, batch);
        batches.push({ reminderId: batch.reminderId, batchId: batch.batchId, retryKey: batch.retryKey,
          to: batch.to, text: batch.text });
      }
      if (allAcked) tripReminderComplete_(table, job, cache, updates);
    }
    if (Object.keys(updates).length) store.setProperties(updates, false);
    return { success: true, status: 'ok', batches: batches };
  } finally {
    lock.releaseLock();
  }
}

function tripAckReminder_(ss, request) {
  const match = request.batchId.match(/^([0-9a-f]{32})-\d{1,4}$/);
  if (!match) return tripStatus_('invalid_request');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(4000)) return tripStatus_('busy');
  try {
    const store = PropertiesService.getScriptProperties(), cache = store.getProperties(), updates = {};
    const manifestKey = TRIP_REMINDER_PREFIX + 'M_' + match[1], batchKey = TRIP_REMINDER_PREFIX + 'B_' + request.batchId;
    const job = tripReminderParse_(cache, manifestKey), batch = tripReminderParse_(cache, batchKey);
    if (!job || !batch || job.expiresAt <= Date.now() || job.reminderId !== request.reminderId ||
        batch.reminderId !== request.reminderId || batch.retryKey !== request.retryKey ||
        !job.batchIds.includes(request.batchId)) return tripStatus_('invalid_request');
    if (!batch.acked) {
      batch.acked = true;
      batch.leaseUntil = 0;
      tripReminderQueue_(cache, updates, batchKey, batch);
    }
    const allAcked = job.batchIds.every(function (id) {
      const saved = tripReminderParse_(cache, TRIP_REMINDER_PREFIX + 'B_' + id);
      return saved && saved.acked;
    });
    if (allAcked && !job.complete) tripReminderComplete_(tripReminders_(ss), job, cache, updates);
    if (Object.keys(updates).length) store.setProperties(updates, false);
    return tripStatus_('ok');
  } finally {
    lock.releaseLock();
  }
}

// Only the authenticated Worker admin endpoint calls this API action.
function tripAdminRevision_(row) {
  return tripDigest_(JSON.stringify(row.slice(0, 8).map(tripText_)));
}

function tripAdminRoutes_(ss) {
  const table = tripTable_(ss, '旅遊路線', ['路線ID', '路線名稱', '交通方式', '開始日期', '結束日期']);
  const recipients = tripReminderRecipients_(ss), counts = Object.create(null);
  table.rows.forEach(function (r) { const id = tripText_(r[0]); if (id) counts[id] = (counts[id] || 0) + 1; });
  return table.rows.filter(function (r) {
    const id = tripText_(r[0]);
    return id && counts[id] === 1 && (!/^R01-/i.test(id) || TRIP_FUSEN_ROUTES.includes(id));
  }).map(function (r) {
    const id = tripText_(r[0]);
    return { id: id, name: tripText_(r[1]) || id, recipientCount: (recipients[id] || []).length };
  });
}

function tripAdminSnapshot_(ss) {
  const routes = tripAdminRoutes_(ss), names = Object.create(null), now = Date.now();
  routes.forEach(function (r) { names[r.id] = r.name; });
  const table = tripReminders_(ss), ids = Object.create(null);
  table.rows.forEach(function (r) { const id = tripText_(r[0]); if (id) ids[id] = (ids[id] || 0) + 1; });
  const reminders = [];
  table.rows.forEach(function (r, index) {
    if (!r.slice(0, 8).some(function (v) { return tripText_(v) !== ''; })) return;
    const when = tripTaiwanTime_(r[2], r[3]), id = tripText_(r[0]), state = tripText_(r[6]);
    const place = tripText_(r[4]), lines = place.split(/\r?\n/), last = lines[lines.length - 1];
    const map = /^https:\/\/[^\s]+$/i.test(last) ? lines.pop() : '';
    const editable = Boolean(when && when.ms > now + 10 * 60000 && ['', '待發送'].includes(state) && (!id || ids[id] === 1));
    reminders.push({ id: id, rowNumber: index + 2, version: tripAdminRevision_(r), routeId: tripText_(r[1]),
      routeName: names[tripText_(r[1])] || tripText_(r[1]), date: when ? when.date : tripText_(r[2]),
      time: when ? when.time : tripText_(r[3]), meetingMs: when ? when.ms : null,
      sendMs: when ? when.ms - 10 * 60000 : null, placeName: lines.join(' '), mapUrl: map,
      status: state, canEdit: editable, canCancel: editable });
  });
  reminders.sort(function (a, b) {
    const aFuture = a.meetingMs && a.meetingMs > now && !['取消', '停用', '已發送'].includes(a.status);
    const bFuture = b.meetingMs && b.meetingMs > now && !['取消', '停用', '已發送'].includes(b.status);
    if (Boolean(aFuture) !== Boolean(bFuture)) return aFuture ? -1 : 1;
    return aFuture ? a.meetingMs - b.meetingMs : (b.meetingMs || 0) - (a.meetingMs || 0);
  });
  return { success: true, status: 'ok', timezone: 'Asia/Taipei', serverNow: now,
    routes: routes, reminders: reminders.slice(0, 100) };
}

function tripAdminPayload_(request) {
  if (!Array.isArray(request.routeIds) || request.routeIds.length < 1 || request.routeIds.length > 4 ||
      request.routeIds.some(function (id) { return typeof id !== 'string' || !/^[A-Za-z0-9_.-]{1,40}$/.test(id); }) ||
      new Set(request.routeIds).size !== request.routeIds.length) return { error: 'invalid_route' };
  if (request.routeIds.includes('R01') && request.routeIds.some(function (id) { return TRIP_FUSEN_ROUTES.includes(id); })) {
    return { error: 'invalid_route' };
  }
  if (typeof request.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(request.date) ||
      typeof request.time !== 'string' || !/^\d{2}:\d{2}$/.test(request.time)) return { error: 'invalid_time' };
  const when = tripTaiwanTime_(request.date, request.time);
  if (!when) return { error: 'invalid_time' };
  if ((request.placeName !== undefined && typeof request.placeName !== 'string') ||
      (request.mapUrl !== undefined && typeof request.mapUrl !== 'string')) return { error: 'invalid_place' };
  const name = (request.placeName || '').trim().replace(/\s+/g, ' '), map = (request.mapUrl || '').trim();
  if (name.length > 80 || /^[=+\-@]/.test(name) || (map && !/^https:\/\/[^\s/@]+(?:[/?#][^\s]*)?$/i.test(map))) {
    return { error: 'invalid_place' };
  }
  const place = [name, map].filter(Boolean).join('\n');
  if (!place || place.length > 200 || /[\u0000-\u0009\u000b-\u001f\u007f]/.test(place)) return { error: 'invalid_place' };
  return { when: when, place: place, routes: request.routeIds };
}

function tripAdminReminders_(ss, request) {
  const operation = request.operation;
  if (operation === 'list') return tripAdminSnapshot_(ss);
  if (!['create', 'update', 'cancel'].includes(operation)) return tripStatus_('invalid_request');
  let payload;
  if (operation !== 'cancel') {
    payload = tripAdminPayload_(request);
    if (payload.error) return tripStatus_(payload.error);
  }
  if (operation === 'create' && (typeof request.submissionId !== 'string' ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(request.submissionId))) return tripStatus_('invalid_request');
  if (operation !== 'create' && (!Number.isInteger(request.rowNumber) || request.rowNumber < 2 ||
      typeof request.id !== 'string' || (request.id && !tripSafeKey_(request.id)) ||
      typeof request.version !== 'string' || !/^[0-9a-f]{32}$/.test(request.version))) return tripStatus_('invalid_request');
  if (operation === 'update' && payload.routes.length !== 1) return tripStatus_('invalid_route');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(4000)) return tripStatus_('busy');
  try {
    const table = tripReminders_(ss), now = Date.now();
    if (payload) {
      const routes = tripAdminRoutes_(ss).map(function (r) { return r.id; });
      if (!payload.routes.every(function (id) { return routes.includes(id); })) return tripStatus_('invalid_route');
    }
    if (operation === 'create') {
      const pending = [], saved = [];
      for (let i = 0; i < payload.routes.length; i++) {
        const route = payload.routes[i], id = 'ADMIN-' + request.submissionId + '-' + route;
        const matches = table.rows.filter(function (r) { return tripText_(r[0]) === id; });
        if (matches.length > 1) return tripStatus_('conflict');
        if (matches.length === 1) {
          const r = matches[0], when = tripTaiwanTime_(r[2], r[3]);
          if (tripText_(r[1]) !== route || !when || when.ms !== payload.when.ms || tripText_(r[4]) !== payload.place ||
              ['取消', '停用'].includes(tripText_(r[6]))) return tripStatus_('conflict');
          saved.push(id); continue;
        }
        const duplicate = table.rows.some(function (r) {
          const when = tripTaiwanTime_(r[2], r[3]);
          return tripText_(r[1]) === route && when && when.ms === payload.when.ms && !['取消', '停用'].includes(tripText_(r[6]));
        });
        if (duplicate) return tripStatus_('duplicate');
        pending.push([id, route, payload.when.date, payload.when.time, payload.place, '10', '待發送', '']);
        saved.push(id);
      }
      if (!pending.length) return { success: true, status: 'ok', saved: saved };
      if (payload.when.ms < now + 11 * 60000) return tripStatus_('too_soon');
      table.sheet.getRange(table.sheet.getLastRow() + 1, 1, pending.length, 8).setValues(pending);
      SpreadsheetApp.flush();
      return { success: true, status: 'ok', saved: saved };
    }
    let index;
    if (request.id) {
      const indices = [];
      table.rows.forEach(function (r, i) { if (tripText_(r[0]) === request.id) indices.push(i); });
      if (indices.length !== 1) return tripStatus_(indices.length ? 'conflict' : 'not_found');
      index = indices[0];
    } else index = request.rowNumber - 2;
    const row = table.rows[index];
    if (!row) return tripStatus_('not_found');
    if (tripAdminRevision_(row) !== request.version) return tripStatus_('conflict');
    const state = tripText_(row[6]), when = tripTaiwanTime_(row[2], row[3]);
    if (!when || when.ms <= now + 10 * 60000 || !['', '待發送'].includes(state)) return tripStatus_('locked');
    if (operation === 'cancel') {
      table.sheet.getRange(index + 2, 7).setValue('取消');
      SpreadsheetApp.flush();
      return tripStatus_('ok');
    }
    if (payload.when.ms < now + 11 * 60000) return tripStatus_('too_soon');
    if (table.rows.some(function (r, i) {
      const other = tripTaiwanTime_(r[2], r[3]);
      return i !== index && tripText_(r[1]) === payload.routes[0] && other && other.ms === payload.when.ms &&
        !['取消', '停用'].includes(tripText_(r[6]));
    })) return tripStatus_('duplicate');
    const updated = [request.id || 'ADMIN-' + Utilities.getUuid(), payload.routes[0], payload.when.date,
      payload.when.time, payload.place, '10', '待發送', tripText_(row[7])];
    table.sheet.getRange(index + 2, 1, 1, 8).setValues([updated]);
    SpreadsheetApp.flush();
    return tripStatus_('ok');
  } finally { lock.releaseLock(); }
}

// Room assignments can be entered by a designated, already-bound LINE user.
// Uploaded workbooks are parsed in memory and never stored in Drive.
const TRIP_ROOM_IMPORT_PREFIX = 'TRIP_ROOM_IMPORT_V1_';
const TRIP_ROOM_IMPORT_TTL_SECONDS = 10 * 60;
const TRIP_ROOM_IMPORT_MAX_FILE_BYTES = 3 * 1024 * 1024;
const TRIP_ROOM_IMPORT_MAX_UNZIPPED_BYTES = 12 * 1024 * 1024;
const TRIP_ROOM_IMPORT_MAX_CACHE_BYTES = 90000;
const TRIP_ROOM_IMPORT_MAX_ENTRIES = 200;
const TRIP_ROOM_IMPORT_MAX_SHEETS = 20;
const TRIP_ROOM_IMPORT_MAX_ROWS = 2000;
const TRIP_ROOM_IMPORT_MAX_COLUMNS = 50;
const TRIP_ROOM_IMPORT_MAX_CELLS = 20000;
const TRIP_ROOM_IMPORT_MAX_ASSIGNMENTS = 1000;

function tripRoomNormalizeName_(value) {
  const text = tripText_(value);
  return text ? text.normalize('NFKC').replace(/\s+/g, '') : '';
}

function tripRoomNormalizeId_(value) {
  const text = tripText_(value);
  return text ? text.normalize('NFKC') : '';
}

function tripRoomValue_(value) {
  const text = tripText_(value).normalize('NFKC').replace(/\s+/g, ' ');
  if (!text || text.length > 40 || /^[=+\-@]/.test(text) || /[\u0000-\u001f\u007f]/.test(text)) return '';
  return text;
}

function tripRoomAdminAccess_(ss, lineUserId) {
  const access = tripLookup_(ss, lineUserId);
  if (access.status !== 'approved' || !access.employee || !access.employee.id) return null;
  const table = tripEmployees_(ss);
  if (tripText_(table.headers[9]) !== '管理權限') return null;
  const rows = [];
  table.rows.forEach(function (row, index) {
    if (tripText_(row[0]) === access.employee.id) rows.push({ row: row, rowNumber: index + 2 });
  });
  if (rows.length !== 1 || tripText_(rows[0].row[9]) !== '管理員') return null;
  return { employeeId: access.employee.id, ownerHash: tripDigest_(lineUserId), rowNumber: rows[0].rowNumber };
}

function tripRoomImportKey_(importId) {
  return TRIP_ROOM_IMPORT_PREFIX + importId;
}

function tripRoomImportId_(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
}

function tripRoomCacheRead_(importId, ownerHash) {
  if (!tripRoomImportId_(importId)) return null;
  const text = CacheService.getScriptCache().get(tripRoomImportKey_(importId));
  if (!text) return null;
  let saved;
  try { saved = JSON.parse(text); } catch (ignored) { return null; }
  if (!saved || ![1, 2].includes(saved.version) || saved.ownerHash !== ownerHash || !Array.isArray(saved.assignments) ||
      !Number.isFinite(saved.expiresAt) || saved.expiresAt <= Date.now()) return null;
  if (saved.version === 1 && !saved.kind) saved.kind = 'room';
  if (!['room', 'roster', 'dining', 'vehicle', 'workbook'].includes(saved.kind)) return null;
  return saved;
}

function tripRoomCacheSave_(ownerHash, assignments, kind, metadata) {
  const importId = Utilities.getUuid();
  const saved = { version: 2, kind: kind || 'room', ownerHash: ownerHash,
    expiresAt: Date.now() + TRIP_ROOM_IMPORT_TTL_SECONDS * 1000, assignments: assignments };
  if (metadata && typeof metadata === 'object') saved.metadata = metadata;
  const text = JSON.stringify(saved);
  if (Utilities.newBlob(text, 'application/json').getBytes().length > TRIP_ROOM_IMPORT_MAX_CACHE_BYTES) return null;
  CacheService.getScriptCache().put(tripRoomImportKey_(importId), text, TRIP_ROOM_IMPORT_TTL_SECONDS);
  return importId;
}

function tripRoomXmlDecode_(value) {
  return String(value || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(
    /&(?:#(\d+)|#x([0-9a-f]+)|amp|lt|gt|quot|apos);/gi,
    function (entity, decimal, hex) {
      if (decimal) return String.fromCodePoint(Number(decimal));
      if (hex) return String.fromCodePoint(parseInt(hex, 16));
      return { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" }[entity.toLowerCase()] || entity;
    });
}

function tripRoomXmlRuns_(xml) {
  const values = [], expression = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi;
  let match;
  while ((match = expression.exec(xml)) !== null) values.push(tripRoomXmlDecode_(match[1].replace(/<[^>]*>/g, '')));
  return values.join('');
}

function tripRoomColumnIndex_(reference) {
  const match = String(reference || '').replace(/\$/g, '').match(/^([A-Z]{1,3})\d+$/i);
  if (!match) return -1;
  let value = 0;
  for (let i = 0; i < match[1].length; i++) value = value * 26 + match[1].toUpperCase().charCodeAt(i) - 64;
  return value - 1;
}

function tripRoomCellPoint_(reference) {
  const match = String(reference || '').replace(/\$/g, '').match(/^([A-Z]{1,3})(\d+)$/i);
  if (!match) return null;
  const column = tripRoomColumnIndex_(match[1] + match[2]), row = Number(match[2]) - 1;
  if (column < 0 || column >= TRIP_ROOM_IMPORT_MAX_COLUMNS || row < 0 || row >= TRIP_ROOM_IMPORT_MAX_ROWS) return null;
  return { row: row, column: column };
}

function tripRoomSharedStrings_(xml) {
  if (!xml) return [];
  const strings = [], expression = /<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/gi;
  let match;
  while ((match = expression.exec(xml)) !== null) {
    if (strings.length >= TRIP_ROOM_IMPORT_MAX_CELLS) throw new Error('Workbook too large');
    strings.push(tripRoomXmlRuns_(match[1]).slice(0, 500));
  }
  return strings;
}

function tripRoomXmlAttribute_(attributes, name) {
  const match = String(attributes || '').match(new RegExp('(?:^|\\s)' + name + '\\s*=\\s*(["\\\'])(.*?)\\1', 'i'));
  return match ? tripRoomXmlDecode_(match[2]) : '';
}

function tripRoomXmlElements_(xml, tag) {
  const prefix = '(?:[A-Za-z_][\\w.-]*:)?';
  const expression = new RegExp('<' + prefix + tag + '\\b([^>]*?)(?:\\/\\s*>|>([\\s\\S]*?)<\\/' + prefix + tag + '\\s*>)', 'gi');
  const result = [];
  let match;
  while ((match = expression.exec(String(xml || ''))) !== null) {
    if (result.length >= TRIP_ROOM_IMPORT_MAX_CELLS) throw new Error('Workbook too large');
    result.push({ attributes: match[1] || '', body: match[2] || '' });
  }
  return result;
}

function tripRoomColorRgb_(hex) {
  const text = String(hex || '').replace(/^#/, '');
  if (!/^(?:[0-9a-f]{6}|[0-9a-f]{8})$/i.test(text)) return null;
  const rgb = text.slice(-6);
  return [parseInt(rgb.slice(0, 2), 16), parseInt(rgb.slice(2, 4), 16), parseInt(rgb.slice(4, 6), 16)];
}

function tripRoomColorTint_(rgb, tint) {
  if (!tint) return rgb;
  const channels = rgb.map(function (v) { return v / 255; });
  const maximum = Math.max.apply(null, channels), minimum = Math.min.apply(null, channels);
  const delta = maximum - minimum, lightness = (maximum + minimum) / 2;
  const saturation = delta ? delta / (1 - Math.abs(2 * lightness - 1)) : 0;
  let hue = 0;
  if (delta) {
    if (maximum === channels[0]) hue = ((channels[1] - channels[2]) / delta + 6) % 6;
    else if (maximum === channels[1]) hue = (channels[2] - channels[0]) / delta + 2;
    else hue = (channels[0] - channels[1]) / delta + 4;
  }
  const adjusted = tint < 0 ? lightness * (1 + tint) : lightness * (1 - tint) + tint;
  const chroma = (1 - Math.abs(2 * adjusted - 1)) * saturation;
  const x = chroma * (1 - Math.abs(hue % 2 - 1)), offset = adjusted - chroma / 2;
  const sectors = [[chroma, x, 0], [x, chroma, 0], [0, chroma, x], [0, x, chroma], [x, 0, chroma], [chroma, 0, x]];
  return sectors[Math.floor(hue) % 6].map(function (v) { return Math.max(0, Math.min(255, Math.round((v + offset) * 255))); });
}

function tripRoomThemeColors_(xml) {
  const scheme = tripRoomXmlElements_(xml, 'clrScheme')[0];
  if (!scheme) return [];
  // Spreadsheet theme keys swap the first light/dark pairs from XML order.
  return ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink']
    .map(function (name) {
      const slot = tripRoomXmlElements_(scheme.body, name)[0];
      if (!slot) return null;
      const srgb = tripRoomXmlElements_(slot.body, 'srgbClr')[0];
      const system = tripRoomXmlElements_(slot.body, 'sysClr')[0];
      return tripRoomColorRgb_(srgb ? tripRoomXmlAttribute_(srgb.attributes, 'val') :
        system ? tripRoomXmlAttribute_(system.attributes, 'lastClr') : '');
    });
}

function tripRoomColorEnvironment_(stylesXml, themeXml) {
  const defaultPalette = ('000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF ' +
    '000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF ' +
    '800000 008000 000080 808000 800080 008080 C0C0C0 808080 ' +
    '9999FF 993366 FFFFCC CCFFFF 660066 FF8080 0066CC CCCCFF ' +
    '000080 FF00FF FFFF00 00FFFF 800080 800000 008080 0000FF ' +
    '00CCFF CCFFFF CCFFCC FFFF99 99CCFF FF99CC CC99FF FFCC99 ' +
    '3366FF 33CCCC 99CC00 FFCC00 FF9900 FF6600 666699 969696 ' +
    '003366 339966 003300 333300 993300 993366 333399 333333').split(' ').map(tripRoomColorRgb_);
  const indexed = tripRoomXmlElements_(stylesXml, 'indexedColors')[0];
  const palette = indexed ? tripRoomXmlElements_(indexed.body, 'rgbColor').map(function (color) {
    return tripRoomColorRgb_(tripRoomXmlAttribute_(color.attributes, 'rgb'));
  }) : defaultPalette;
  return { theme: tripRoomThemeColors_(themeXml), indexed: palette };
}

function tripRoomColorValue_(attributes, environment) {
  if (/^(?:1|true)$/i.test(tripRoomXmlAttribute_(attributes, 'auto'))) return null;
  const rgb = tripRoomXmlAttribute_(attributes, 'rgb'), indexed = tripRoomXmlAttribute_(attributes, 'indexed');
  const theme = tripRoomXmlAttribute_(attributes, 'theme');
  let color = rgb ? tripRoomColorRgb_(rgb) : null;
  if (!color && /^\d+$/.test(indexed)) color = environment.indexed[Number(indexed)] || null;
  if (!color && /^\d+$/.test(theme)) color = environment.theme[Number(theme)] || null;
  if (!color) return null;
  const rawTint = tripRoomXmlAttribute_(attributes, 'tint'), tint = rawTint ? Number(rawTint) : 0;
  if (!Number.isFinite(tint) || tint < -1 || tint > 1) return null;
  return tripRoomColorTint_(color, tint);
}

function tripRoomColorVegetarian_(attributes, environment) {
  const rgb = tripRoomColorValue_(attributes, environment);
  return !!rgb && rgb[1] >= rgb[0] + 8 && rgb[1] >= rgb[2] + 8 && Math.max.apply(null, rgb) - Math.min.apply(null, rgb) >= 16;
}

function tripRoomWorkbookStyles_(stylesXml, themeXml) {
  const environment = tripRoomColorEnvironment_(stylesXml, themeXml);
  const fontsElement = tripRoomXmlElements_(stylesXml, 'fonts')[0];
  const fillsElement = tripRoomXmlElements_(stylesXml, 'fills')[0];
  const fonts = tripRoomXmlElements_(fontsElement ? fontsElement.body : '', 'font').map(function (font) {
    const color = tripRoomXmlElements_(font.body, 'color')[0];
    return !!color && tripRoomColorVegetarian_(color.attributes, environment);
  });
  const fills = tripRoomXmlElements_(fillsElement ? fillsElement.body : '', 'fill').map(function (fill) {
    const pattern = tripRoomXmlElements_(fill.body, 'patternFill')[0];
    if (!pattern || tripRoomXmlAttribute_(pattern.attributes, 'patternType').toLowerCase() !== 'solid') return false;
    const color = tripRoomXmlElements_(pattern.body, 'fgColor')[0];
    return !!color && tripRoomColorVegetarian_(color.attributes, environment);
  });
  const baseElement = tripRoomXmlElements_(stylesXml, 'cellStyleXfs')[0];
  const bases = tripRoomXmlElements_(baseElement ? baseElement.body : '', 'xf');
  const stylesElement = tripRoomXmlElements_(stylesXml, 'cellXfs')[0];
  const styles = tripRoomXmlElements_(stylesElement ? stylesElement.body : '', 'xf').map(function (style) {
    const baseIndex = tripRoomXmlAttribute_(style.attributes, 'xfId');
    const base = /^\d+$/.test(baseIndex) ? bases[Number(baseIndex)] : null;
    function id(name, apply) {
      const own = tripRoomXmlAttribute_(style.attributes, name);
      const inherit = base && (own === '' || /^(?:0|false)$/i.test(tripRoomXmlAttribute_(style.attributes, apply)));
      const value = inherit ? tripRoomXmlAttribute_(base.attributes, name) : own;
      return /^\d+$/.test(value) ? Number(value) : 0;
    }
    return { fontVegetarian: fonts[id('fontId', 'applyFont')] === true, fillVegetarian: fills[id('fillId', 'applyFill')] === true };
  });
  return { colors: environment, styles: styles };
}

function tripRoomRichTextVegetarian_(xml, environment, baseFont) {
  const runs = tripRoomXmlElements_(xml, 'r');
  if (!runs.length) return !!baseFont;
  return runs.some(function (run) {
    if (!tripRoomXmlRuns_(run.body).trim()) return false;
    const properties = tripRoomXmlElements_(run.body, 'rPr')[0];
    const color = properties && tripRoomXmlElements_(properties.body, 'color')[0];
    return color ? tripRoomColorVegetarian_(color.attributes, environment) : !!baseFont;
  });
}

function tripDiningCellVegetarian_(rows, row, column) {
  return !!(rows && rows.cellStyles && rows.cellStyles[row + ',' + column] && rows.cellStyles[row + ',' + column].vegetarian === true);
}

function tripRoomWorksheetRows_(xml, sharedStrings, workbookStyles) {
  const rows = [], cellStyles = Object.create(null), rowExpression = /<row\b([^>]*)>([\s\S]*?)<\/row>/gi;
  const columnStyles = Object.create(null);
  if (workbookStyles) tripRoomXmlElements_(xml, 'col').forEach(function (column) {
    const min = Number(tripRoomXmlAttribute_(column.attributes, 'min'));
    const max = Number(tripRoomXmlAttribute_(column.attributes, 'max'));
    const style = tripRoomXmlAttribute_(column.attributes, 'style');
    if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max < min || !/^\d+$/.test(style)) return;
    for (let index = min - 1; index < Math.min(max, TRIP_ROOM_IMPORT_MAX_COLUMNS); index++) columnStyles[index] = Number(style);
  });
  let rowMatch, populated = 0;
  while ((rowMatch = rowExpression.exec(xml)) !== null) {
    const rowAttribute = rowMatch[1].match(/\br="(\d+)"/i);
    const rowIndex = rowAttribute ? Number(rowAttribute[1]) - 1 : rows.length;
    if (!Number.isInteger(rowIndex) || rowIndex < 0 || rowIndex >= TRIP_ROOM_IMPORT_MAX_ROWS) throw new Error('Workbook too large');
    if (!rows[rowIndex]) rows[rowIndex] = [];
    const rowStyle = tripRoomXmlAttribute_(rowMatch[1], 's');
    const customRowStyle = /^(?:1|true)$/i.test(tripRoomXmlAttribute_(rowMatch[1], 'customFormat')) && /^\d+$/.test(rowStyle)
      ? Number(rowStyle) : null;
    const cellExpression = /<c\b([^>]*?)(?:\/\s*>|>([\s\S]*?)<\/c>)/gi;
    let cellMatch;
    while ((cellMatch = cellExpression.exec(rowMatch[2])) !== null) {
      const reference = cellMatch[1].match(/\br="([^"]+)"/i);
      if (!reference) continue;
      const column = tripRoomColumnIndex_(reference[1]);
      if (column < 0 || column >= TRIP_ROOM_IMPORT_MAX_COLUMNS) continue;
      if (++populated > TRIP_ROOM_IMPORT_MAX_CELLS) throw new Error('Workbook too large');
      const body = cellMatch[2] || '';
      const type = (cellMatch[1].match(/\bt="([^"]+)"/i) || [])[1] || '';
      const raw = (body.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/i) || [])[1];
      let value = '', rich = '';
      if (type === 'inlineStr') { value = tripRoomXmlRuns_(body); rich = body; }
      else if (type === 's') {
        const index = Number(tripRoomXmlDecode_(raw));
        value = Number.isInteger(index) && index >= 0 && index < sharedStrings.length ? sharedStrings[index] : '';
        rich = sharedStrings.richText && sharedStrings.richText[index] || '';
      } else if (raw !== undefined) value = tripRoomXmlDecode_(raw.replace(/<[^>]*>/g, ''));
      rows[rowIndex][column] = String(value || '').slice(0, 500);
      if (value && workbookStyles) {
        const styleId = tripRoomXmlAttribute_(cellMatch[1], 's');
        const index = /^\d+$/.test(styleId) ? Number(styleId) : customRowStyle !== null ? customRowStyle : columnStyles[column] || 0;
        const style = workbookStyles.styles[index] || workbookStyles.styles[0] || {};
        if (style.fillVegetarian || tripRoomRichTextVegetarian_(rich, workbookStyles.colors, style.fontVegetarian)) {
          cellStyles[rowIndex + ',' + column] = { vegetarian: true };
        }
      }
    }
  }
  const mergeExpression = /<mergeCell\b[^>]*\bref="([^"]+)"[^>]*\/?\s*>/gi;
  let merge, mergeCount = 0;
  while ((merge = mergeExpression.exec(xml)) !== null) {
    if (++mergeCount > 1000) throw new Error('Workbook too large');
    const parts = merge[1].split(':'), start = tripRoomCellPoint_(parts[0]), end = tripRoomCellPoint_(parts[1] || parts[0]);
    if (!start || !end || end.row < start.row || end.column < start.column ||
        (end.row - start.row + 1) * (end.column - start.column + 1) > 10000) throw new Error('Workbook too large');
    const value = rows[start.row] && rows[start.row][start.column];
    if (value === undefined || value === '') continue;
    for (let row = start.row; row <= end.row; row++) {
      if (!rows[row]) rows[row] = [];
      for (let column = start.column; column <= end.column; column++) {
        if (rows[row][column] === undefined || rows[row][column] === '') {
          rows[row][column] = value;
          if (cellStyles[start.row + ',' + start.column]) cellStyles[row + ',' + column] = { vegetarian: true };
        }
      }
    }
  }
  const result = rows.map(function (row) { return row || []; });
  if (Object.keys(cellStyles).length) result.cellStyles = cellStyles;
  return result;
}

function tripRoomCsvRows_(text) {
  text = String(text || '').replace(/^\ufeff/, '');
  if (!text || text.length > TRIP_ROOM_IMPORT_MAX_UNZIPPED_BYTES || /\u0000/.test(text)) throw new Error('Invalid CSV');
  let comma = 0, tab = 0, semicolon = 0, quoted = false;
  for (let i = 0; i < Math.min(text.length, 2000); i++) {
    const character = text[i];
    if (character === '"') quoted = !quoted;
    else if (!quoted && (character === '\r' || character === '\n')) break;
    else if (!quoted && character === ',') comma++;
    else if (!quoted && character === '\t') tab++;
    else if (!quoted && character === ';') semicolon++;
  }
  const delimiter = tab > comma && tab >= semicolon ? '\t' : semicolon > comma ? ';' : ',';
  const rows = [], row = [];
  let field = '', inQuotes = false, cells = 0;
  function pushField() {
    if (row.length < TRIP_ROOM_IMPORT_MAX_COLUMNS) row.push(field.slice(0, 500));
    field = '';
    if (++cells > TRIP_ROOM_IMPORT_MAX_CELLS) throw new Error('CSV too large');
  }
  function pushRow() {
    pushField();
    rows.push(row.splice(0));
    if (rows.length > TRIP_ROOM_IMPORT_MAX_ROWS) throw new Error('CSV too large');
  }
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (inQuotes) {
      if (character === '"' && text[index + 1] === '"') { field += '"'; index++; }
      else if (character === '"') inQuotes = false;
      else field += character;
    } else if (character === '"' && !field) inQuotes = true;
    else if (character === delimiter) pushField();
    else if (character === '\n') pushRow();
    else if (character !== '\r') field += character;
  }
  if (inQuotes) throw new Error('Invalid CSV');
  if (field || row.length) pushRow();
  return rows;
}

function tripRoomZipUInt16_(bytes, offset) {
  if (offset < 0 || offset + 2 > bytes.length) return null;
  return (bytes[offset] & 255) | ((bytes[offset + 1] & 255) << 8);
}

function tripRoomZipUInt32_(bytes, offset) {
  if (offset < 0 || offset + 4 > bytes.length) return null;
  return ((bytes[offset] & 255) | ((bytes[offset + 1] & 255) << 8) |
    ((bytes[offset + 2] & 255) << 16) | ((bytes[offset + 3] & 255) * 0x1000000)) >>> 0;
}

// Inspect the central directory before Utilities.unzip allocates the
// uncompressed workbook. ZIP64 and encrypted archives are unsupported.
function tripRoomZipSummary_(bytes) {
  let end = -1;
  for (let index = bytes.length - 22; index >= Math.max(0, bytes.length - 65557); index--) {
    if (tripRoomZipUInt32_(bytes, index) === 0x06054b50) { end = index; break; }
  }
  if (end < 0) return { error: 'encrypted_or_invalid_file' };
  const entries = tripRoomZipUInt16_(bytes, end + 10), centralSize = tripRoomZipUInt32_(bytes, end + 12);
  const centralOffset = tripRoomZipUInt32_(bytes, end + 16), commentLength = tripRoomZipUInt16_(bytes, end + 20);
  if (entries === null || centralSize === null || centralOffset === null || commentLength === null ||
      entries === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff ||
      entries < 1 || entries > TRIP_ROOM_IMPORT_MAX_ENTRIES || end + 22 + commentLength !== bytes.length ||
      centralOffset + centralSize > end) return { error: 'encrypted_or_invalid_file' };
  let offset = centralOffset, uncompressed = 0;
  for (let index = 0; index < entries; index++) {
    if (tripRoomZipUInt32_(bytes, offset) !== 0x02014b50) return { error: 'encrypted_or_invalid_file' };
    const flags = tripRoomZipUInt16_(bytes, offset + 8), size = tripRoomZipUInt32_(bytes, offset + 24);
    const nameLength = tripRoomZipUInt16_(bytes, offset + 28), extraLength = tripRoomZipUInt16_(bytes, offset + 30);
    const entryComment = tripRoomZipUInt16_(bytes, offset + 32);
    if ([flags, size, nameLength, extraLength, entryComment].some(function (value) { return value === null; }) ||
        (flags & 1) || size === 0xffffffff) return { error: 'encrypted_or_invalid_file' };
    uncompressed += size;
    if (uncompressed > TRIP_ROOM_IMPORT_MAX_UNZIPPED_BYTES) return { error: 'file_too_large' };
    offset += 46 + nameLength + extraLength + entryComment;
    if (offset > end) return { error: 'encrypted_or_invalid_file' };
  }
  if (offset !== centralOffset + centralSize) return { error: 'encrypted_or_invalid_file' };
  return { entries: entries, uncompressedBytes: uncompressed };
}

function tripRoomWorkbookTables_(filename, bytes) {
  const lower = filename.toLowerCase();
  if (/\.xls$/.test(lower)) return { error: 'unsupported_format' };
  if (!/\.(xlsx|csv)$/.test(lower)) return { error: 'unsupported_format' };
  if (!bytes.length || bytes.length > TRIP_ROOM_IMPORT_MAX_FILE_BYTES) return { error: 'file_too_large' };
  if (/\.csv$/.test(lower)) {
    const csv = Utilities.newBlob(bytes, 'text/csv', filename).getDataAsString('UTF-8');
    return { tables: [tripRoomCsvRows_(csv)] };
  }
  const zip = tripRoomZipSummary_(bytes);
  if (zip.error) return zip;
  let blobs;
  // XLSX is a ZIP container. Give the unzip service a ZIP Blob explicitly.
  try { blobs = Utilities.unzip(Utilities.newBlob(bytes, 'application/zip', 'workbook.zip')); }
  catch (ignored) { return { error: 'encrypted_or_invalid_file' }; }
  if (!Array.isArray(blobs) || !blobs.length || blobs.length > TRIP_ROOM_IMPORT_MAX_ENTRIES) {
    return { error: 'encrypted_or_invalid_file' };
  }
  const entries = Object.create(null);
  let totalBytes = 0;
  for (let i = 0; i < blobs.length; i++) {
    const name = String(blobs[i].getName() || '').replace(/\\/g, '/').replace(/^\/+/, '');
    const entryBytes = blobs[i].getBytes();
    totalBytes += entryBytes.length;
    if (totalBytes > TRIP_ROOM_IMPORT_MAX_UNZIPPED_BYTES) return { error: 'file_too_large' };
    if (/^(EncryptionInfo|EncryptedPackage)$/i.test(name)) return { error: 'encrypted_or_invalid_file' };
    if (/^(xl\/workbook\.xml|xl\/_rels\/workbook\.xml\.rels|xl\/sharedStrings\.xml|xl\/styles\.xml|xl\/theme\/theme1\.xml|xl\/worksheets\/[^/]+\.xml)$/i.test(name)) {
      entries[name.toLowerCase()] = blobs[i].getDataAsString('UTF-8');
    }
  }
  const shared = tripRoomSharedStrings_(entries['xl/sharedstrings.xml'] || '');
  shared.richText = tripRoomXmlElements_(entries['xl/sharedstrings.xml'] || '', 'si').map(function (string) { return string.body; });
  const styles = tripRoomWorkbookStyles_(entries['xl/styles.xml'] || '', entries['xl/theme/theme1.xml'] || '');
  const sheetNames = Object.keys(entries).filter(function (name) {
    return /^xl\/worksheets\/[^/]+\.xml$/i.test(name);
  }).sort();
  if (sheetNames.length > TRIP_ROOM_IMPORT_MAX_SHEETS) return { error: 'file_too_large' };
  if (!sheetNames.length) return { error: 'encrypted_or_invalid_file' };
  const worksheetLabels = tripRoomWorkbookSheetLabels_(entries['xl/workbook.xml'], entries['xl/_rels/workbook.xml.rels']);
  const workbookProperties = tripRoomXmlElements_(entries['xl/workbook.xml'] || '', 'workbookPr')[0];
  const date1904 = workbookProperties && /^(1|true)$/i.test(tripRoomXmlAttribute_(workbookProperties.attributes, 'date1904'));
  return { tables: sheetNames.map(function (name) {
    const rows = tripRoomWorksheetRows_(entries[name], shared, styles);
    if (worksheetLabels[name]) rows.sheetName = worksheetLabels[name];
    if (date1904) rows.excelDate1904 = true;
    return rows;
  }) };
}

function tripRoomWorkbookSheetLabels_(workbookXml, relationshipsXml) {
  const labels = Object.create(null), targets = Object.create(null), counts = Object.create(null);
  if (!workbookXml || !relationshipsXml) return labels;
  tripRoomXmlElements_(relationshipsXml, 'Relationship').forEach(function (relationship) {
    const id = tripRoomXmlAttribute_(relationship.attributes, 'Id');
    const type = tripRoomXmlAttribute_(relationship.attributes, 'Type');
    let target = tripRoomXmlAttribute_(relationship.attributes, 'Target');
    if (!id || !/\/worksheet$/i.test(type) || /^external$/i.test(tripRoomXmlAttribute_(relationship.attributes, 'TargetMode'))) return;
    try { target = decodeURIComponent(target).replace(/\\/g, '/'); } catch (ignored) { return; }
    const parts = (target.charAt(0) === '/' ? target.slice(1) : 'xl/' + target).split('/'), resolved = [];
    for (let i = 0; i < parts.length; i++) {
      if (!parts[i] || parts[i] === '.') continue;
      if (parts[i] === '..') { if (!resolved.length) return; resolved.pop(); }
      else resolved.push(parts[i]);
    }
    const path = resolved.join('/').toLowerCase();
    if (!/^xl\/worksheets\/[^/]+\.xml$/.test(path)) return;
    counts[id] = (counts[id] || 0) + 1;
    targets[id] = path;
  });
  const pathCounts = Object.create(null);
  tripRoomXmlElements_(workbookXml, 'sheet').forEach(function (sheet) {
    const id = tripRoomXmlAttribute_(sheet.attributes, 'r:id'), name = tripRoomXmlAttribute_(sheet.attributes, 'name');
    if (!name || name.length > 100 || counts[id] !== 1 || !targets[id]) return;
    const path = targets[id];
    pathCounts[path] = (pathCounts[path] || 0) + 1;
    labels[path] = name;
  });
  Object.keys(labels).forEach(function (path) { if (pathCounts[path] !== 1) delete labels[path]; });
  return labels;
}

function tripRoomHeaderKey_(value) {
  return tripText_(value).normalize('NFKC').toLowerCase().replace(/[\s_\-.:：／\/()（）#]/g, '');
}

function tripRoomHeaderType_(value) {
  const key = tripRoomHeaderKey_(value);
  if (['員工id', '員工編號', '員編', '工號', 'employeeid', 'staffid'].includes(key)) return 'id';
  if (['房號', '房間號碼', '客房號碼', 'room', 'roomno', 'roomnumber'].includes(key)) return 'room';
  if (['姓名', '員工姓名', '中文姓名', 'name', 'guestname'].includes(key) ||
      /^(旅客姓名|房客姓名|入住人|同住人|旅客|房客)\d*$/.test(key)) return 'name';
  return '';
}

// Registration rosters use the travel agency's existing workbook layout.
// Employees and dependants are both participants. Dependants keep A/I blank
// and receive an internal key in D so they can bind by their own name.
function tripRosterHeaderType_(value) {
  const key = tripRoomHeaderKey_(value);
  const roomType = tripRoomHeaderType_(value);
  if (roomType === 'id' || roomType === 'name' || roomType === 'room') return roomType;
  if (['部門', '單位', 'department', 'dept'].includes(key)) return 'department';
  if (['參加aorb', '參加方案', '參加行程', '方案', '路線', '路線id', 'route', 'routeid'].includes(key)) return 'route';
  if (['不參加', '未參加', '不報名'].includes(key)) return 'notParticipating';
  if (['眷屬', '家屬', 'dependent'].includes(key)) return 'dependent';
  if (['同行員工id', '所屬員工id', '家屬所屬員工id', '陪同員工id', 'owneremployeeid'].includes(key)) return 'familyOwner';
  if (['梯次', '福森號梯次', '福勝號梯次', '福森梯次', '福森號組合', '福森組合', '福森號行程組合', '福森號分組', '福森號路線', 'fusencombination', 'fusencombo'].includes(key)) return 'fusenCombo';
  if (['狀態', 'status'].includes(key)) return 'status';
  if (['車次', '班次', 'vehicle', 'coach'].includes(key)) return 'vehicle';
  if (['用餐座位', '用餐桌次', '桌次', '餐桌', 'diningseat', 'diningtable', 'mealseat'].includes(key)) return 'dining';
  if (['第二天上午選擇', '第二天上午行程', '第二天1000前選擇', '第二天10點前選擇',
      '1000前選擇', '10點前選擇', '上午行程選擇', '晨間選擇'].includes(key)) return 'morningChoice';
  return '';
}

function tripRosterNamedRoute_(key) {
  if (['台中南投', '南投台中', '台中南投三天兩夜'].includes(key)) return 'R02';
  const match = key.match(/^福(?:森|勝)號(?:(AC|BD|A|B))?(?:第([一二12])梯次|梯次([12]))?$/);
  if (!match) return '';
  const code = match[1] ? (['A', 'AC'].includes(match[1]) ? 'AC' : 'BD') : '';
  const batchNumber = match[2] || match[3];
  const batch = batchNumber ? (['一', '1'].includes(batchNumber) ? 'AC' : 'BD') : '';
  if (code && batch && code !== batch) return '';
  return code || batch ? 'R01-' + (code || batch) : 'R01';
}

function tripRosterRoute_(value) {
  const text = tripText_(value).normalize('NFKC').toUpperCase();
  if (!text) return '';
  const rawParts = text.split(/[+、,，;；|／\/]+/).map(function (part) {
    return part.replace(/[\s_.:：()（）]/g, '');
  }).filter(Boolean);
  const routes = [];
  for (let index = 0; index < rawParts.length; index++) {
    const key = rawParts[index];
    let route = '';
    if (['A', 'A案', '方案A', 'R01'].includes(key)) route = 'R01';
    if (['B', 'B案', '方案B', 'R02'].includes(key)) route = 'R02';
    const combo = key.replace(/^R01-?/, '');
    if (['AC', 'BD'].includes(combo)) route = 'R01-' + combo;
    if (!route) route = tripRosterNamedRoute_(key);
    if (!route) return '';
    if (!routes.includes(route)) routes.push(route);
  }
  if (routes.filter(function (route) { return route === 'R01' || TRIP_FUSEN_ROUTES.includes(route); }).length > 1) return '';
  return ['R01'].concat(TRIP_FUSEN_ROUTES, ['R02']).filter(function (route) { return routes.includes(route); }).join(',');
}

function tripRosterFusenCombo_(value) {
  const text = tripText_(value).normalize('NFKC').toUpperCase().replace(/[\s_.:：()（）]/g, '').replace(/^R01-?/, '');
  if (!text) return '';
  if (['1', '梯次1', '第1梯次', '第一梯次'].includes(text)) return 'AC';
  if (['2', '梯次2', '第2梯次', '第二梯次'].includes(text)) return 'BD';
  if (['AC', 'BD'].includes(text)) return text;
  const route = tripRosterNamedRoute_(text);
  return TRIP_FUSEN_ROUTES.includes(route) ? route.slice(4) : null;
}

function tripRosterResolvedRoutes_(route, existingRoute) {
  const routes = tripEmployeeRouteIds_(route), existing = tripEmployeeRouteIds_(existingRoute) || [];
  const assigned = existing.filter(function (id) { return TRIP_FUSEN_ROUTES.includes(id); });
  if (routes && routes.includes('R01') && assigned.length === 1) {
    return routes.map(function (id) { return id === 'R01' ? assigned[0] : id; }).join(',');
  }
  return route;
}

function tripRosterTruthy_(value) {
  const key = tripText_(value).normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  return ['1', 'true', 'yes', 'y', '是', '有', 'v', '✓', '✔'].includes(key);
}

function tripRosterStatus_(value) {
  const status = tripRoomValue_(value);
  if (!status) return '';
  return ['啟用', '停用'].includes(status) ? status : null;
}

function tripRosterEmployeeId_(value) {
  return tripEmployeeId_(tripRoomValue_(value));
}

function tripRosterSameNumericId_(first, second) {
  const a = tripText_(first), b = tripText_(second);
  return /^\d+$/.test(a) && /^\d+$/.test(b) && a.replace(/^0+(?=\d)/, '') === b.replace(/^0+(?=\d)/, '');
}

function tripRosterMorningChoice_(value) {
  return tripR02MorningChoice_(tripRoomValue_(value));
}

function tripRosterMergeValue_(items, field) {
  const values = [];
  items.forEach(function (item) {
    const value = tripText_(item[field]);
    if (value && !values.includes(value)) values.push(value);
  });
  return values.length <= 1 ? { value: values[0] || '' } : { conflict: true };
}

function tripRosterMergeCandidates_(candidates, issues) {
  const groups = Object.create(null), merged = [], outputIssues = (issues || []).slice();
  candidates.forEach(function (candidate) {
    const key = candidate.dependent ? 'D:' + tripRoomNormalizeName_(candidate.name) : 'E:' + candidate.employeeId;
    if (!groups[key]) groups[key] = [];
    groups[key].push(candidate);
  });
  Object.keys(groups).forEach(function (key) {
    const items = groups[key], routeIds = [], seenRoutes = Object.create(null);
    if (outputIssues.some(function (issue) { return issue.participantKey && issue.participantKey === items[0].participantKey; })) return;
    let reason = '';
    items.forEach(function (item) {
      const routes = tripEmployeeRouteIds_(item.route) || [];
      routes.forEach(function (route) {
        if (seenRoutes[route]) reason = 'duplicate_file_participant';
        seenRoutes[route] = true;
        if (!routeIds.includes(route)) routeIds.push(route);
      });
    });
    const fields = ['status', 'room', 'vehicle', 'dining', 'department', 'morningChoice', 'fusenCombo', 'ownerEmployeeId'];
    const values = Object.create(null);
    fields.forEach(function (field) {
      const mergedValue = tripRosterMergeValue_(items, field);
      if (mergedValue.conflict) reason = field === 'morningChoice' ? 'conflicting_morning_choice' :
        field === 'fusenCombo' ? 'conflicting_fusen_combo' : 'conflicting_file_data';
      values[field] = mergedValue.value || '';
    });
    const names = [];
    items.forEach(function (item) {
      const name = tripRoomNormalizeName_(item.name);
      if (name && !names.includes(name)) names.push(name);
    });
    if (names.length !== 1) reason = 'conflicting_file_data';
    const fusenRoutes = routeIds.filter(function (id) { return id === 'R01' || TRIP_FUSEN_ROUTES.includes(id); });
    if (fusenRoutes.length > 1) reason = 'conflicting_fusen_combo';
    if (values.fusenCombo && !fusenRoutes.length) reason = 'fusen_combo_not_applicable';
    const assignedRoute = values.fusenCombo ? 'R01-' + values.fusenCombo : '';
    if (assignedRoute && fusenRoutes.length === 1 && fusenRoutes[0] !== 'R01' && fusenRoutes[0] !== assignedRoute) reason = 'conflicting_fusen_combo';
    const route = ['R01'].concat(TRIP_FUSEN_ROUTES, ['R02']).filter(function (id) { return routeIds.includes(id); })
      .map(function (id) { return id === 'R01' && assignedRoute ? assignedRoute : id; }).join(',');
    if (values.morningChoice && !routeIds.includes('R02')) reason = 'morning_choice_not_applicable';
    if (reason) {
      outputIssues.push({ source: items.map(function (item) { return item.source; }).join('、'),
        value: items[0].name || items[0].employeeId, reason: reason });
      return;
    }
    const first = items[0], dependent = !!first.dependent;
    merged.push({ source: items.map(function (item) { return item.source; }).join('、'),
      employeeId: dependent ? '' : first.employeeId, participantKey: dependent ? tripDependentKey_(first.name) : first.employeeId,
      dependent: dependent, name: first.name, route: route, status: values.status,
      room: values.room, vehicle: values.vehicle, dining: values.dining,
      department: dependent ? '' : values.department, morningChoice: values.morningChoice,
      ownerEmployeeId: dependent ? values.ownerEmployeeId : '' });
  });
  return { candidates: merged, issues: outputIssues };
}

function tripRosterCandidatesFromTables_(tables) {
  const candidates = [], issues = [], rosterTableIndices = [];
  let headerFound = false, ignoredCount = 0;
  tables.forEach(function (rows, tableIndex) {
    let best = null;
    for (let rowIndex = 0; rowIndex < Math.min(rows.length, 30); rowIndex++) {
      const columns = Object.create(null);
      (rows[rowIndex] || []).slice(0, TRIP_ROOM_IMPORT_MAX_COLUMNS).forEach(function (cell, column) {
        const type = tripRosterHeaderType_(cell);
        if (type && columns[type] === undefined) columns[type] = column;
      });
      if (columns.id !== undefined && columns.name !== undefined && columns.route !== undefined) {
        const score = 20 + ['department', 'notParticipating', 'dependent', 'status', 'room', 'vehicle', 'dining', 'morningChoice', 'fusenCombo']
          .filter(function (type) { return columns[type] !== undefined; }).length - rowIndex / 100;
        if (!best || score > best.score) best = { rowIndex: rowIndex, columns: columns, score: score };
      }
    }
    if (!best) return;
    headerFound = true;
    rosterTableIndices.push(tableIndex);
    let familyOwner = '';
    for (let rowIndex = best.rowIndex + 1; rowIndex < rows.length; rowIndex++) {
      const row = rows[rowIndex] || [], columns = best.columns;
      const source = '工作表' + (tableIndex + 1) + ' 第' + (rowIndex + 1) + '列';
      const rawId = columns.id === undefined ? '' : row[columns.id];
      const rawName = columns.name === undefined ? '' : row[columns.name];
      const rawRoute = columns.route === undefined ? '' : row[columns.route];
      const employeeId = tripRosterEmployeeId_(rawId), name = tripRoomValue_(rawName);
      const hasRawId = !!tripText_(rawId);
      if (hasRawId) familyOwner = '';
      if (!employeeId && !name && !tripText_(rawRoute)) { familyOwner = ''; continue; }
      const markedDependent = columns.dependent !== undefined && tripRosterTruthy_(row[columns.dependent]);
      const explicitFamilyOwner = columns.familyOwner === undefined ? '' : tripText_(row[columns.familyOwner]);
      const dependent = markedDependent || (!hasRawId && !!name && (!!familyOwner || !!explicitFamilyOwner));
      if (!tripText_(rawRoute) && columns.notParticipating !== undefined && tripRosterTruthy_(row[columns.notParticipating])) {
        ignoredCount++;
        continue;
      }
      const route = tripRosterRoute_(rawRoute);
      let reason = '';
      if (!dependent && !employeeId) reason = tripText_(rawId) ? 'invalid_employee_id' : 'missing_employee_id';
      else if (!name) reason = 'missing_name';
      else if (!tripText_(rawRoute)) reason = 'missing_route';
      else if (!route) reason = 'invalid_route';
      const status = columns.status === undefined ? '' : tripRosterStatus_(row[columns.status]);
      if (!reason && status === null) reason = 'invalid_status';
      const morningChoice = columns.morningChoice === undefined ? '' : tripRosterMorningChoice_(row[columns.morningChoice]);
      if (!reason && morningChoice === null) reason = 'invalid_morning_choice';
      const fusenCombo = columns.fusenCombo === undefined ? '' : tripRosterFusenCombo_(row[columns.fusenCombo]);
      if (!reason && fusenCombo === null) reason = 'invalid_fusen_combo';
      if (reason) {
        if (!hasRawId) familyOwner = '';
        issues.push({ source: source, value: name || employeeId || tripText_(rawRoute), reason: reason,
          participantKey: dependent ? tripDependentKey_(name) : employeeId });
        continue;
      }
      if (!dependent && employeeId && status !== '停用') familyOwner = employeeId;
      const explicitOwner = columns.familyOwner === undefined ? undefined : tripText_(row[columns.familyOwner]);
      const ownerEmployeeId = dependent ? (explicitOwner === undefined ? familyOwner : tripRosterEmployeeId_(explicitOwner)) : '';
      if (dependent && explicitOwner && !ownerEmployeeId) {
        issues.push({ source: source, value: name, reason: 'invalid_family_owner', participantKey: tripDependentKey_(name) });
        continue;
      }
      candidates.push({ source: source, employeeId: dependent ? '' : employeeId,
        participantKey: dependent ? tripDependentKey_(name) : employeeId, dependent: dependent,
        name: name, route: route, status: status || '',
        room: columns.room === undefined ? '' : tripRoomValue_(row[columns.room]),
        vehicle: columns.vehicle === undefined ? '' : tripRoomValue_(row[columns.vehicle]),
        dining: columns.dining === undefined ? '' : tripRoomValue_(row[columns.dining]),
        department: dependent || columns.department === undefined ? '' : tripRoomValue_(row[columns.department]),
        morningChoice: morningChoice || '', fusenCombo: fusenCombo || '', ownerEmployeeId: ownerEmployeeId });
      if (candidates.length > TRIP_ROOM_IMPORT_MAX_ASSIGNMENTS) throw new Error('Too many assignments');
    }
  });
  const merged = tripRosterMergeCandidates_(candidates, issues);
  return { candidates: merged.candidates, issues: merged.issues, headerFound: headerFound, ignoredCount: ignoredCount,
    rosterTableIndices: rosterTableIndices };
}

function tripRoomSplitNames_(value) {
  const text = tripText_(value).normalize('NFKC');
  if (!text) return [];
  let parts = text.split(/[\r\n、,，;；/]+/).map(tripText_).filter(Boolean);
  if (parts.length === 1 && /\s/.test(parts[0])) {
    const spaces = parts[0].split(/\s+/).map(tripText_).filter(Boolean);
    if (spaces.length > 1 && spaces.every(function (part) { return part.length >= 2 && part.length <= 30; })) parts = spaces;
  }
  return parts.filter(function (part) { return part.length <= 50; });
}

function tripRoomCandidatesFromTables_(tables) {
  const result = [], issues = [];
  let headerFound = false;
  tables.forEach(function (rows, tableIndex) {
    let best = null;
    for (let rowIndex = 0; rowIndex < Math.min(rows.length, 30); rowIndex++) {
      const names = [], ids = [], rooms = [];
      (rows[rowIndex] || []).slice(0, TRIP_ROOM_IMPORT_MAX_COLUMNS).forEach(function (cell, column) {
        const type = tripRoomHeaderType_(cell);
        if (type === 'name') names.push(column);
        if (type === 'id') ids.push(column);
        if (type === 'room') rooms.push(column);
      });
      if (rooms.length && (names.length || ids.length)) {
        const score = names.length * 3 + ids.length * 2 - rowIndex / 100;
        if (!best || score > best.score) best = { rowIndex: rowIndex, names: names, ids: ids, room: rooms[0], score: score };
      }
    }
    if (!best) return;
    headerFound = true;
    let carriedRoom = '';
    for (let rowIndex = best.rowIndex + 1; rowIndex < rows.length; rowIndex++) {
      const row = rows[rowIndex] || [];
      if (!row.some(function (cell) { return tripText_(cell); })) { carriedRoom = ''; continue; }
      const explicitRoom = tripRoomValue_(row[best.room]);
      if (explicitRoom) carriedRoom = explicitRoom;
      const room = explicitRoom || carriedRoom;
      const names = [];
      best.names.forEach(function (column) { Array.prototype.push.apply(names, tripRoomSplitNames_(row[column])); });
      const ids = best.ids.map(function (column) { return tripRoomNormalizeId_(row[column]); });
      if (!names.length && !ids.some(Boolean)) continue;
      const count = Math.max(names.length, ids.length);
      if (!room) {
        issues.push({ source: '工作表' + (tableIndex + 1) + ' 第' + (rowIndex + 1) + '列', value: names.join('、') || ids.join('、'), reason: 'missing_room' });
        continue;
      }
      for (let index = 0; index < count; index++) {
        result.push({ source: '工作表' + (tableIndex + 1) + ' 第' + (rowIndex + 1) + '列',
          employeeId: ids[index] || '', name: names[index] || '', room: room });
        if (result.length > TRIP_ROOM_IMPORT_MAX_ASSIGNMENTS) throw new Error('Too many assignments');
      }
    }
  });
  return { candidates: result, issues: issues, headerFound: headerFound };
}

function tripRoomTextCandidates_(text) {
  if (typeof text !== 'string' || !text.trim() || text.length > 20000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) {
    return { error: 'invalid_text' };
  }
  text = text.trim();
  if (text.indexOf('房號批次更新') === 0) text = text.slice(6).replace(/^[\s:：]+/, '');
  if (!text) return { error: 'invalid_text' };
  const candidates = [], issues = [], lines = text.split(/\r?\n/);
  if (lines.length > TRIP_ROOM_IMPORT_MAX_ROWS) return { error: 'too_many_rows' };
  lines.forEach(function (line, index) {
    const value = tripText_(line);
    if (!value || value === '房號批次更新' || /^房號\s*(?:姓名|入住人)/.test(value)) return;
    const match = value.match(/^([^\s:：,，\t]{1,40})[\s:：,，\t]+(.+)$/);
    if (!match) { issues.push({ source: '第' + (index + 1) + '列', value: value.slice(0, 80), reason: 'invalid_row' }); return; }
    const room = tripRoomValue_(match[1]), names = tripRoomSplitNames_(match[2]);
    if (!room || !names.length) { issues.push({ source: '第' + (index + 1) + '列', value: value.slice(0, 80), reason: 'invalid_row' }); return; }
    names.forEach(function (name) { candidates.push({ source: '第' + (index + 1) + '列', employeeId: '', name: name, room: room }); });
  });
  if (candidates.length > TRIP_ROOM_IMPORT_MAX_ASSIGNMENTS) return { error: 'too_many_rows' };
  return { candidates: candidates, issues: issues, headerFound: true };
}

function tripRoomEmployeeData_(ss) {
  const table = tripEmployees_(ss);
  if (tripText_(table.headers[5]) !== '房間號碼' || tripText_(table.headers[9]) !== '管理權限') throw new Error('Invalid employee schema');
  const formulas = table.rows.length ? table.sheet.getRange(2, 6, table.rows.length, 1).getFormulas() : [];
  return { table: table, formulas: formulas };
}

function tripRoomEmployeeRevision_(row, formula) {
  return tripDigest_(JSON.stringify(row.slice(0, 10).map(tripText_).concat([tripText_(formula)])));
}

function tripRosterEmployeeData_(ss) {
  const table = tripEmployees_(ss);
  const expected = ['員工ID', '姓名', '路線ID', '驗證識別碼雜湊', '狀態', '房間號碼', '車次', '用餐座位', '部門', '管理權限'];
  expected.forEach(function (header, index) {
    if (tripText_(table.headers[index]) !== header) throw new Error('Invalid employee schema');
  });
  const morningHeader = tripText_(table.headers[10]);
  if (morningHeader && morningHeader !== TRIP_R02_MORNING_HEADER) throw new Error('Invalid employee schema');
  const formulas = table.rows.length ? table.sheet.getRange(2, 1, table.rows.length, Math.max(11, table.headers.length)).getFormulas() : [];
  return { table: table, formulas: formulas, morningHeaderReady: morningHeader === TRIP_R02_MORNING_HEADER };
}

function tripRosterEmployeeRevision_(row, formulas) {
  return tripDigest_(JSON.stringify(row.map(tripText_).concat((formulas || []).map(tripText_))));
}

// Persist an imported relationship independently of physical roster order.
// Older rosters can be read by adjacency until their first family import;
// afterwards a blank owner cell deliberately means "not assigned".
function tripRosterFamilyState_(table) {
  const header = '同行員工ID', positions = [];
  table.headers.forEach(function (value, index) { if (tripText_(value) === header) positions.push(index); });
  if (positions.length > 1 || (positions.length && positions[0] < 11)) throw new Error('Invalid family schema');
  const column = positions.length ? positions[0] : Math.max(11, table.headers.length);
  const owners = Object.create(null), counts = Object.create(null), names = Object.create(null);
  table.rows.forEach(function (row) {
    const key = tripParticipantKey_(row), name = tripRoomNormalizeName_(row[1]);
    if (key) counts[key] = (counts[key] || 0) + 1;
    if (name) names[name] = (names[name] || 0) + 1;
  });
  let owner = '';
  table.rows.forEach(function (row) {
    const rawId = tripText_(row[0]), id = tripEmployeeId_(row[0]), key = tripParticipantKey_(row);
    const name = tripRoomNormalizeName_(row[1]);
    if (rawId) {
      owner = id && counts[id] === 1 && name && names[name] === 1 && tripText_(row[4]) === '啟用' ? id : '';
      return;
    }
    if (!name || !key || counts[key] !== 1 || names[name] !== 1) { owner = ''; return; }
    owners[key] = positions.length ? tripText_(row[column]) : owner;
  });
  return { column: column, present: !!positions.length, owners: owners };
}

function tripRosterFamilyPlan_(data, assignments) {
  const state = tripRosterFamilyState_(data.table), rows = tripWorkbookProjectRows_(data.table.rows, assignments);
  const owners = Object.assign(Object.create(null), state.owners), issues = [];
  const employees = rows.filter(function (row) { return tripEmployeeId_(row[0]); });
  assignments.forEach(function (assignment) {
    if (assignment.employeeId || assignment.ownerEmployeeId === undefined) return;
    const rawOwner = assignment.ownerEmployeeId;
    if (typeof rawOwner !== 'string' || (rawOwner && !tripRosterEmployeeId_(rawOwner))) {
      issues.push({ value: assignment.fields[0], reason: 'invalid_family_owner' }); return;
    }
    const matches = rawOwner ? employees.filter(function (row) {
      return tripEmployeeId_(row[0]) === rawOwner || tripRosterSameNumericId_(row[0], rawOwner);
    }) : [];
    if (rawOwner && (matches.length !== 1 || tripText_(matches[0][4]) !== '啟用')) {
      issues.push({ value: assignment.fields[0], reason: 'invalid_family_owner' }); return;
    }
    const ownerId = matches.length ? tripEmployeeId_(matches[0][0]) : '';
    const rowIndex = assignment.mode === 'update' ? assignment.rowNumber - 2 : -1;
    if (rowIndex >= 0 && tripText_((data.formulas[rowIndex] || [])[state.column]) &&
        tripText_(data.table.rows[rowIndex][state.column]) !== ownerId) {
      issues.push({ value: assignment.fields[0], reason: 'protected_formula' }); return;
    }
    owners[assignment.participantKey] = ownerId;
  });
  const hasDependants = rows.some(function (row) { return !tripText_(row[0]) && !!tripParticipantKey_(row); });
  if (!hasDependants) return { plan: null, issues: issues };
  const values = rows.map(function (row) {
    return tripText_(row[0]) ? (state.present ? tripText_(row[state.column]) : '') : (owners[tripParticipantKey_(row)] || '');
  });
  const changed = !state.present || values.some(function (value, index) {
    return value !== tripText_((data.table.rows[index] || [])[state.column]);
  });
  return { plan: changed ? { column: state.column, initialize: !state.present, values: values } : null, issues: issues };
}

function tripRosterIssueLines_(issues, limit) {
  const labels = { missing_employee_id: '缺少員工編號', invalid_employee_id: '員工編號格式錯誤', missing_name: '缺少姓名', missing_route: '未填參加方案',
    invalid_route: '無法辨識參加方案，請填A、B或完整行程名稱', invalid_status: '狀態只能是啟用或停用', duplicate_file_id: '檔案內員工編號重複',
    duplicate_file_name: '檔案內姓名重複', ambiguous_employee: '資料庫員工編號重複',
    identity_mismatch: '姓名與員編不一致', name_exists_with_different_id: '姓名已屬於其他員編',
    protected_formula: '資料庫欄位為公式', duplicate_file_participant: '同一人同一路線重複',
    invalid_fusen_combo: '梯次只能填1或2', conflicting_fusen_combo: '同一人有不同的福森號梯次',
    fusen_combo_not_applicable: '梯次僅適用福森號',
    conflicting_file_data: '同一人的資料互相衝突', invalid_morning_choice: '第二天上午只能填飯店設施或水蛙頭步道',
    morning_choice_not_applicable: '第二天上午選擇僅適用 R02', conflicting_morning_choice: '同一人有兩個不同的第二天上午選擇',
    invalid_family_owner: '同行員工ID無法對應唯一啟用員工' };
  return issues.slice(0, limit).map(function (issue) {
    return tripMessageText_(issue.value || issue.source || '未辨識資料', 60) + '：' + (labels[issue.reason] || '未匯入');
  });
}

function tripRosterSummary_(counts, samples, issues, ignoredCount, noChanges) {
  const lines = [noChanges ? '員工名單沒有需要寫入的變更。' : '員工名單已整理完成，請確認後寫入。',
    '新增 ' + counts.new + ' 人', '更新 ' + counts.updated + ' 人', '無變更 ' + counts.unchanged + ' 人'];
  if (ignoredCount) lines.push('略過不參加 ' + ignoredCount + ' 人');
  if (counts.conflict) lines.push('未匯入 ' + counts.conflict + ' 筆');
  if (samples && samples.length) lines.push('', samples.join('\n'));
  const issueSamples = tripRosterIssueLines_(issues || [], 6);
  if (issueSamples.length) {
    lines.push('', '請檢查：', issueSamples.join('\n'));
    if (counts.conflict > issueSamples.length) lines.push('其餘 ' + (counts.conflict - issueSamples.length) + ' 筆未列出。');
  }
  return lines.join('\n').slice(0, 1800);
}

function tripRosterPreview_(ss, ownerHash, parsed, pendingTasks, planOnly) {
  const employeeData = tripRosterEmployeeData_(ss), table = employeeData.table;
  const familyState = tripRosterFamilyState_(table);
  const tasks = Array.isArray(pendingTasks) ? pendingTasks : pendingTasks && pendingTasks.headerFound ? [{ kind: 'dining', parsed: pendingTasks }] : [];
  const keys = Object.create(null), names = Object.create(null);
  table.rows.forEach(function (row, index) {
    const entry = { row: row, rowNumber: index + 2, formulas: employeeData.formulas[index] || [] };
    const key = tripParticipantKey_(row), name = tripRoomNormalizeName_(row[1]);
    if (key) { if (!keys[key]) keys[key] = []; keys[key].push(entry); }
    if (name) { if (!names[name]) names[name] = []; names[name].push(entry); }
  });
  const fileKeys = Object.create(null), fileNames = Object.create(null);
  parsed.candidates.forEach(function (candidate) {
    const key = tripText_(candidate.participantKey), name = tripRoomNormalizeName_(candidate.name);
    if (!fileKeys[key]) fileKeys[key] = [];
    fileKeys[key].push(candidate);
    if (!fileNames[name]) fileNames[name] = [];
    fileNames[name].push(candidate);
  });
  const issues = (parsed.issues || []).slice(0, 200), assignments = [], samples = [];
  let issueCount = (parsed.issues || []).length, newCount = 0, updatedCount = 0, unchangedCount = 0;
  parsed.candidates.forEach(function (candidate) {
    let key = tripText_(candidate.participantKey);
    const normalizedName = tripRoomNormalizeName_(candidate.name);
    let reason = '';
    if (!key) reason = candidate.dependent ? 'missing_name' : 'missing_employee_id';
    else if ((fileKeys[key] || []).length > 1) reason = 'duplicate_file_id';
    else if ((fileNames[normalizedName] || []).length > 1) reason = 'duplicate_file_name';
    let existing = keys[key] || [];
    // Excel may display the same numeric employee ID with different zero
    // padding. Keep the existing stable key so bindings and pickup overrides
    // remain valid; never match genuinely different IDs by name alone.
    if (!reason && !existing.length && !candidate.dependent && names[normalizedName] && names[normalizedName].length === 1) {
      const sameName = names[normalizedName][0], existingKey = tripParticipantKey_(sameName.row);
      if (tripRosterSameNumericId_(candidate.employeeId, sameName.row[0]) && (keys[existingKey] || []).length === 1) {
        existing = [sameName]; key = existingKey;
      }
    }
    if (!existing.length && candidate.dependent && names[normalizedName] && names[normalizedName].length === 1 &&
        !tripEmployeeId_(names[normalizedName][0].row[0])) existing = names[normalizedName];
    if (!reason && existing.length > 1) reason = 'ambiguous_employee';
    if (!reason && existing.length === 1 && tripRoomNormalizeName_(existing[0].row[1]) !== normalizedName) reason = 'identity_mismatch';
    if (!reason && !existing.length && names[normalizedName] && names[normalizedName].length) reason = 'name_exists_with_different_id';
    if (reason) {
      issueCount++;
      if (issues.length < 200) issues.push({ source: candidate.source, value: candidate.name || candidate.employeeId, reason: reason });
      return;
    }
    if (!existing.length) {
      const fields = [candidate.name, candidate.route, candidate.dependent ? key : '', candidate.status || '啟用',
        candidate.room || '', candidate.vehicle || '', candidate.dining || '', candidate.department || '', candidate.morningChoice || ''];
      assignments.push({ mode: 'new', rowNumber: 0, employeeId: candidate.employeeId || '', participantKey: key,
        revision: '', fields: fields, ownerEmployeeId: candidate.dependent ? candidate.ownerEmployeeId : undefined });
      newCount++;
      if (samples.length < 8) samples.push('新增 ' + (candidate.employeeId || '眷屬') + ' ' + candidate.name + ' → ' + tripRouteLabel_(candidate.route));
      return;
    }
    const entry = existing[0], row = entry.row;
    const fields = [tripText_(row[1]), tripRosterResolvedRoutes_(candidate.route, row[2]),
      candidate.dependent ? key : tripText_(row[3]), candidate.status || '啟用',
      candidate.room || tripText_(row[5]), candidate.vehicle || tripText_(row[6]),
      candidate.dining || tripText_(row[7]), candidate.dependent ? '' : (candidate.department || tripText_(row[8])),
      candidate.morningChoice || tripText_(row[10])];
    const targetColumns = [1, 2, 3, 4, 5, 6, 7, 8, 10];
    let changed = false, protectedFormula = false;
    targetColumns.forEach(function (column, index) {
      if (tripText_(row[column]) !== tripText_(fields[index])) {
        changed = true;
        if (tripText_(entry.formulas[column])) protectedFormula = true;
      }
    });
    if (protectedFormula) {
      issueCount++;
      if (issues.length < 200) issues.push({ source: candidate.source, value: candidate.name, reason: 'protected_formula' });
      return;
    }
    const ownerChanged = candidate.dependent && candidate.ownerEmployeeId !== undefined &&
      tripText_(familyState.owners[key]) !== tripText_(candidate.ownerEmployeeId) &&
      !tripRosterSameNumericId_(familyState.owners[key], candidate.ownerEmployeeId);
    if (!changed && !ownerChanged) { unchangedCount++; return; }
    assignments.push({ mode: 'update', rowNumber: entry.rowNumber, employeeId: candidate.dependent ? '' : tripEmployeeId_(row[0]), participantKey: key,
      revision: tripRosterEmployeeRevision_(row, entry.formulas), fields: fields,
      ownerEmployeeId: candidate.dependent ? candidate.ownerEmployeeId : undefined });
    updatedCount++;
    if (samples.length < 8) samples.push('更新 ' + (candidate.employeeId || '眷屬') + ' ' + candidate.name + ' → ' + tripRouteLabel_(fields[1]));
  });
  const counts = { new: newCount, updated: updatedCount, unchanged: unchangedCount, conflict: issueCount };
  const family = tripRosterFamilyPlan_(employeeData, assignments);
  if (family.issues.length) return { success: true, status: 'no_rows', kind: 'roster', canConfirm: false,
    assignments: [], familyPlan: null, issueCount: issueCount + family.issues.length,
    issues: issues.concat(family.issues), counts: { new: 0, updated: 0, unchanged: unchangedCount, conflict: issueCount + family.issues.length },
    summary: ('家屬關係尚未匯入，請先修正後重傳。\n本次名單沒有寫入。\n' + tripRosterIssueLines_(family.issues, 6).join('\n')).slice(0, 1800) };
  let summary = tripRosterSummary_(counts, samples, issues, parsed.ignoredCount || 0, !assignments.length);
  if (family.plan) summary += '\n同行家屬關係：' + family.plan.values.filter(Boolean).length + ' 人；確認後一起保存。';
  if (family.plan && family.plan.initialize) summary += '\n後續新增人員不受名單列順序影響。';
  if (planOnly) return { assignments: assignments, counts: counts, issues: issues, issueCount: issueCount,
    ignoredCount: parsed.ignoredCount || 0, summary: summary, familyPlan: family.plan };
  if (tasks.length && issueCount > 0) {
    // A rejected roster identity must not reach a later name-only plan and
    // accidentally select an older person with the same name. Mixed files
    // require a clean roster before any preview or auxiliary task is cached.
    return { success: true, status: 'no_rows', kind: 'roster', canConfirm: false,
      summary: ('名單有 ' + issueCount + ' 筆問題，請先修正名單問題後重傳原 Excel。\n本次名單、桌次與車次都沒有寫入；其他分頁尚未寫入。\n\n' +
        tripRosterIssueLines_(issues, 6).join('\n')).slice(0, 1800),
      counts: { new: 0, updated: 0, unchanged: unchangedCount, conflict: issueCount },
      inputCount: parsed.candidates.length, newCount: 0, updatedCount: 0, unchangedCount: unchangedCount,
      issueCount: issueCount, issues: issues };
  }
  if (!assignments.length && !family.plan) return { success: true, status: 'no_rows', kind: 'roster', summary: summary,
    counts: counts, inputCount: parsed.candidates.length, newCount: newCount, updatedCount: updatedCount,
    unchangedCount: unchangedCount, issueCount: issueCount, issues: issues };
  const metadata = { counts: counts, samples: samples, ignoredCount: parsed.ignoredCount || 0, familyPlan: family.plan };
  if (tasks.length) {
    metadata.pendingImports = tripImportTasksSave_(ownerHash, tasks, 'pending_roster');
    if (!metadata.pendingImports) return tripStatus_('preview_too_large');
    const diningIndex = tasks.findIndex(function (task) { return task.kind === 'dining'; });
    if (diningIndex >= 0) metadata.pendingDiningId = metadata.pendingImports[diningIndex];
    const descriptions = tasks.map(function (task) { return '另有' + tripImportKindLabel_(task.kind) + '工作表：辨識 ' + task.parsed.candidates.length +
      ' 筆姓名，格式問題 ' + (task.parsed.issues || []).length + ' 筆。'; });
    const labels = tasks.map(function (task) { return tripImportKindLabel_(task.kind); }).join('、');
    summary = summary.slice(0, 1300) + '\n\n' + descriptions.join('\n') +
      '\n確認先寫入名單，接著依序另外確認' + labels + '；取消' + labels + '不會回復已確認的名單。';
  }
  const importId = tripRoomCacheSave_(ownerHash, assignments, 'roster', metadata);
  if (!importId) {
    (metadata.pendingImports || []).forEach(function (id) { CacheService.getScriptCache().remove(tripRoomImportKey_(id)); });
    return tripStatus_('preview_too_large');
  }
  return { success: true, status: 'preview', kind: 'roster', importId: importId,
    expiresInSeconds: TRIP_ROOM_IMPORT_TTL_SECONDS, canConfirm: true, summary: summary, counts: counts, samples: samples,
    inputCount: parsed.candidates.length, newCount: newCount, updatedCount: updatedCount,
    unchangedCount: unchangedCount, issueCount: issueCount, issues: issues };
}

function tripRosterConfirmSaved_(ss, saved, importId, validateOnly) {
  if ((!saved.assignments.length && !(saved.metadata && saved.metadata.familyPlan)) ||
      saved.assignments.length > TRIP_ROOM_IMPORT_MAX_ASSIGNMENTS) return tripStatus_('invalid_request');
  const data = tripRosterEmployeeData_(ss), rows = data.table.rows;
  const keys = Object.create(null), names = Object.create(null);
  rows.forEach(function (row, index) {
    const key = tripParticipantKey_(row), name = tripRoomNormalizeName_(row[1]);
    if (key) { if (!keys[key]) keys[key] = []; keys[key].push(index); }
    if (name) { if (!names[name]) names[name] = []; names[name].push(key); }
  });
  const newKeys = Object.create(null), newNames = Object.create(null);
  for (let index = 0; index < saved.assignments.length; index++) {
    const assignment = saved.assignments[index], fields = assignment && assignment.fields;
    if (!assignment || !['new', 'update'].includes(assignment.mode) || !Array.isArray(fields) || fields.length !== 9) {
      return tripStatus_('invalid_request');
    }
    const participantKey = tripText_(assignment.participantKey);
    const employeeId = tripRosterEmployeeId_(assignment.employeeId);
    const dependent = !employeeId && new RegExp('^' + TRIP_DEPENDENT_KEY_PREFIX + '[0-9a-f]{32}$').test(participantKey);
    const routeIds = tripEmployeeRouteIds_(fields[1]);
    const morningChoice = tripR02MorningChoice_(fields[8]);
    if ((!employeeId && !dependent) || (employeeId && participantKey !== employeeId) ||
        (dependent && tripText_(fields[2]) !== participantKey) || !routeIds || !routeIds.length ||
        routeIds.some(function (id) { return !['R01', 'R02'].concat(TRIP_FUSEN_ROUTES).includes(id); }) ||
        !['啟用', '停用'].includes(tripText_(fields[3])) || morningChoice === null ||
        (morningChoice && !routeIds.includes('R02'))) return tripStatus_('invalid_request');
    if (assignment.mode === 'update') {
      const rowIndex = assignment.rowNumber - 2, row = rows[rowIndex];
      const existingKey = row && tripParticipantKey_(row);
      if (!row || (employeeId && tripEmployeeId_(row[0]) !== employeeId) ||
          (dependent && (tripEmployeeId_(row[0]) || (existingKey && existingKey !== participantKey) ||
           tripRoomNormalizeName_(row[1]) !== tripRoomNormalizeName_(fields[0]))) ||
          tripRosterEmployeeRevision_(row, data.formulas[rowIndex] || []) !== assignment.revision) return tripStatus_('stale');
    } else {
      const normalizedName = tripRoomNormalizeName_(fields[0]);
      if ((keys[participantKey] && keys[participantKey].length) ||
          (names[normalizedName] && names[normalizedName].length) || newKeys[participantKey] || newNames[normalizedName]) {
        return tripStatus_('stale');
      }
      newKeys[participantKey] = true;
      newNames[normalizedName] = true;
    }
  }
  const family = tripRosterFamilyPlan_(data, saved.assignments);
  if (family.issues.length) return tripStatus_('invalid_request');
  if (!validateOnly && JSON.stringify(family.plan) !== JSON.stringify((saved.metadata || {}).familyPlan || null)) return tripStatus_('stale');
  if (validateOnly) return tripStatus_('ok');
  const updates = saved.assignments.filter(function (assignment) { return assignment.mode === 'update'; });
  const additions = saved.assignments.filter(function (assignment) { return assignment.mode === 'new'; });
  // Activate explicit ownership before appending any new rows. A partial
  // standalone import therefore cannot fall back to incorrect tail adjacency.
  if (family.plan) {
    if (family.plan.initialize) data.table.sheet.getRange(1, family.plan.column + 1).setValue('同行員工ID');
    if (family.plan.values.length) data.table.sheet.getRange(2, family.plan.column + 1, family.plan.values.length, 1)
      .setValues(family.plan.values.map(function (value, index) {
        return [tripText_((data.formulas[index] || [])[family.plan.column]) || value];
      }));
  }
  if (!data.morningHeaderReady) data.table.sheet.getRange(1, 11).setValue(TRIP_R02_MORNING_HEADER);
  if (updates.length) {
    const sortedUpdates = updates.slice().sort(function (a, b) { return a.rowNumber - b.rowNumber; });
    const groups = [];
    sortedUpdates.forEach(function (assignment) {
      const group = groups[groups.length - 1];
      if (!group || assignment.rowNumber !== group[group.length - 1].rowNumber + 1) groups.push([assignment]);
      else group.push(assignment);
    });
    groups.forEach(function (group) {
      const firstRow = group[0].rowNumber, height = group.length;
      const routeRange = data.table.sheet.getRange(firstRow, 3, height, 2);
      const routeValues = routeRange.getValues(), routeFormulas = routeRange.getFormulas();
      const detailRange = data.table.sheet.getRange(firstRow, 5, height, 5);
      const detailValues = detailRange.getValues(), detailFormulas = detailRange.getFormulas();
      const morningRange = data.table.sheet.getRange(firstRow, 11, height, 1);
      const morningValues = morningRange.getValues(), morningFormulas = morningRange.getFormulas();
      group.forEach(function (assignment, offset) {
        const fields = assignment.fields;
        routeValues[offset] = [fields[1], fields[2]];
        detailValues[offset] = [fields[3], fields[4], fields[5], fields[6], fields[7]];
        morningValues[offset][0] = fields[8];
      });
      routeRange.setValues(routeValues.map(function (row, index) {
        return row.map(function (value, column) { return tripText_(routeFormulas[index][column]) || value; });
      }));
      detailRange.setValues(detailValues.map(function (row, rowIndex) {
        return row.map(function (value, column) { return tripText_(detailFormulas[rowIndex][column]) || value; });
      }));
      morningRange.setValues(morningValues.map(function (row, index) {
        return [tripText_(morningFormulas[index][0]) || row[0]];
      }));
    });
  }
  if (additions.length) {
    const appendRows = additions.map(function (assignment) {
      const fields = assignment.fields;
      return [assignment.employeeId, fields[0], fields[1], fields[2], fields[3], fields[4], fields[5], fields[6], fields[7], '', fields[8]];
    });
    data.table.sheet.getRange(rows.length + 2, 1, appendRows.length, 11).setValues(appendRows);
  }
  SpreadsheetApp.flush();
  CacheService.getScriptCache().remove(tripRoomImportKey_(importId));
  const metadata = saved.metadata || {}, counts = metadata.counts ||
    { new: additions.length, updated: updates.length, unchanged: 0, conflict: 0 };
  return { success: true, status: 'ok', kind: 'roster',
    summary: '員工名單已更新：新增 ' + additions.length + ' 人、更新 ' + updates.length + ' 人。',
    counts: counts, newCount: additions.length, updatedCount: updates.length };
}

function tripRosterConfirmWithDining_(ss, saved, importId, ownerHash) {
  return tripImportConfirmWithQueue_(ss, saved, importId, ownerHash);
}

function tripImportKindLabel_(kind) {
  return { roster: '員工名單', dining: '桌次', vehicle: '車次', room: '房號' }[kind] || '資料';
}

function tripImportPendingIds_(saved) {
  const meta = saved.metadata || {};
  return Array.isArray(meta.pendingImports) ? meta.pendingImports : meta.pendingDiningId ? [meta.pendingDiningId] : [];
}

function tripImportTasksSave_(ownerHash, tasks, stage) {
  const ids = [];
  try {
    for (let i = 0; i < tasks.length; i++) {
      const task = tasks[i], id = tripRoomCacheSave_(ownerHash, [], task.kind, { stage: stage, parsed: task.parsed });
      if (!id) throw new Error('Pending import too large');
      ids.push(id);
    }
    return ids;
  } catch (ignored) {
    ids.forEach(function (id) { CacheService.getScriptCache().remove(tripRoomImportKey_(id)); });
    return null;
  }
}

function tripImportQueueRead_(ss, saved, ownerHash) {
  const ids = tripImportPendingIds_(saved), queue = [];
  if (ids.length > 3 || new Set(ids).size !== ids.length) return null;
  const routes = ids.length ? tripDiningRoutes_(ss).map(function (route) { return route.id; }) : [];
  for (let i = 0; i < ids.length; i++) {
    const task = tripRoomCacheRead_(ids[i], ownerHash), meta = task && task.metadata;
    if (!task || !['dining', 'vehicle'].includes(task.kind) || !meta || !['pending_roster', 'next_import'].includes(meta.stage) ||
        !meta.parsed || !meta.parsed.headerFound || !Array.isArray(meta.parsed.candidates)) return null;
    const taskRoutes = task.kind === 'dining' ? meta.parsed.routeId ? [meta.parsed.routeId] : [] : meta.parsed.routeIds || [];
    if (!routes.length || !Array.isArray(taskRoutes) || taskRoutes.some(function (id) { return !routes.includes(id); })) return null;
    queue.push({ id: ids[i], saved: task });
  }
  return queue;
}

function tripImportAttachQueue_(ownerHash, result, queue, history) {
  const active = tripRoomCacheRead_(result.importId, ownerHash);
  if (!active || !['preview', 'choose_route'].includes(result.status)) return false;
  const expiresAt = Date.now() + TRIP_ROOM_IMPORT_TTL_SECONDS * 1000;
  const remaining = [];
  for (let i = 0; i < queue.length; i++) {
    const task = queue[i], meta = task.saved && task.saved.metadata;
    if (!task.saved || task.saved.ownerHash !== ownerHash || !meta || !['pending_roster', 'next_import'].includes(meta.stage)) return false;
    const refreshed = Object.assign({}, task.saved, { expiresAt: expiresAt }), text = JSON.stringify(refreshed);
    if (Utilities.newBlob(text, 'application/json').getBytes().length > TRIP_ROOM_IMPORT_MAX_CACHE_BYTES) return false;
    remaining.push({ id: task.id, saved: refreshed, text: text });
  }
  active.expiresAt = expiresAt;
  const meta = active.metadata || (active.metadata = {});
  meta.pendingImports = queue.map(function (task) { return task.id; });
  delete meta.pendingDiningId;
  const dining = queue.filter(function (task) { return task.saved.kind === 'dining'; })[0];
  if (dining) meta.pendingDiningId = dining.id;
  meta.importHistory = history;
  const text = JSON.stringify(active);
  if (Utilities.newBlob(text, 'application/json').getBytes().length > TRIP_ROOM_IMPORT_MAX_CACHE_BYTES) return false;
  // Renew every still-pending payload together with the new active preview.
  // Otherwise an apparently valid later preview could retain a raw task that
  // expired ten minutes after the original upload rather than this step.
  remaining.forEach(function (task) {
    CacheService.getScriptCache().put(tripRoomImportKey_(task.id), task.text, TRIP_ROOM_IMPORT_TTL_SECONDS);
  });
  CacheService.getScriptCache().put(tripRoomImportKey_(result.importId), text, TRIP_ROOM_IMPORT_TTL_SECONDS);
  return true;
}

function tripImportHistoryResult_(result, history) {
  const lines = history.map(function (entry) { return entry.summary; }).filter(Boolean);
  const roster = history.filter(function (entry) { return entry.kind === 'roster'; })[0];
  if (roster) result.rosterSummary = roster.summary;
  if (lines.length) result.summary = (lines.join('\n\n') + (result.summary ? '\n\n' + result.summary : '')).slice(0, 3800);
  return result;
}

function tripImportAdvance_(ss, ownerHash, queue, completed, priorHistory) {
  const history = (priorHistory || []).slice();
  if (completed && completed.summary) history.push({ kind: completed.kind || '', summary: completed.summary, committed: completed.status === 'ok' });
  for (let i = 0; i < queue.length; i++) {
    const task = queue[i];
    try {
      CacheService.getScriptCache().remove(tripRoomImportKey_(task.id));
      const next = task.saved.kind === 'dining'
        ? tripDiningStart_(ss, ownerHash, task.saved.metadata.parsed, completed && completed.kind === 'roster' && completed.status === 'ok')
        : tripVehicleStart_(ss, ownerHash, task.saved.metadata.parsed);
      if (['preview', 'choose_route'].includes(next.status)) {
        if (!tripImportAttachQueue_(ownerHash, next, queue.slice(i + 1), history)) {
          if (next.importId) CacheService.getScriptCache().remove(tripRoomImportKey_(next.importId));
          throw new Error('Cannot preserve remaining imports');
        }
        return tripImportHistoryResult_(next, history);
      }
      if (next.status === 'no_rows') {
        history.push({ kind: task.saved.kind, summary: next.summary || tripImportKindLabel_(task.saved.kind) + '沒有可寫入的資料。', committed: false });
        if (i === queue.length - 1) {
          const base = Object.assign({}, next, { summary: '' });
          return tripImportHistoryResult_(base, history);
        }
        continue;
      }
      throw new Error('Cannot start next import');
    } catch (ignored) {
      const labels = queue.slice(i).map(function (item) { return tripImportKindLabel_(item.saved.kind); }).join('、');
      queue.slice(i).forEach(function (item) { try { CacheService.getScriptCache().remove(tripRoomImportKey_(item.id)); } catch (ignoredCleanup) {} });
      const committed = history.some(function (entry) { return entry.committed; });
      const lastCommitted = history.filter(function (entry) { return entry.committed; }).pop();
      const result = committed ? completed && completed.status === 'ok' ? Object.assign({}, completed, { summary: '' })
        : { success: true, status: 'ok', kind: lastCommitted.kind, summary: '' }
        : { success: true, status: 'no_rows', kind: task.saved.kind, summary: '' };
      if (!result.kind) result.kind = task.saved.kind;
      tripImportHistoryResult_(result, history);
      result.summary = (result.summary + '\n' + labels + '尚未開始匯入，請重新傳送原 Excel；已確認寫入的資料會保留。').slice(0, 3800);
      return result;
    }
  }
  if (completed) return tripImportHistoryResult_(Object.assign({}, completed, { summary: '' }), history);
  return tripStatus_('no_rows');
}

function tripImportTasksStart_(ss, ownerHash, tasks, prior) {
  const ids = tripImportTasksSave_(ownerHash, tasks, 'next_import');
  if (!ids) return tripStatus_('preview_too_large');
  const saved = { metadata: { pendingImports: ids } }, queue = tripImportQueueRead_(ss, saved, ownerHash);
  if (!queue) return tripStatus_('expired');
  return tripImportAdvance_(ss, ownerHash, queue, prior, []);
}

function tripImportConfirmWithQueue_(ss, saved, importId, ownerHash) {
  if (saved.metadata && ['pending_roster', 'next_import'].includes(saved.metadata.stage)) return tripStatus_('invalid_request');
  const queue = tripImportQueueRead_(ss, saved, ownerHash);
  if (!queue) return tripStatus_('expired');
  const result = saved.kind === 'roster' ? tripRosterConfirmSaved_(ss, saved, importId)
    : saved.kind === 'dining' ? tripDiningConfirmSaved_(ss, saved, importId) : tripVehicleConfirmSaved_(ss, saved, importId);
  if (result.status !== 'ok') return result;
  const history = saved.metadata && saved.metadata.importHistory || [];
  return !queue.length && !history.length ? result : tripImportAdvance_(ss, ownerHash, queue, result, history);
}

function tripRoomIssueLines_(issues, limit) {
  const labels = { missing_room: '缺少房號', invalid_row: '格式錯誤', ambiguous_employee: '重複姓名或編號',
    employee_not_found: '查無', employee_disabled: '停用', room_formula_protected: '原房號為公式',
    conflicting_room: '房號衝突', identity_mismatch: '姓名與員編不一致' };
  return issues.slice(0, limit).map(function (issue) {
    return tripMessageText_(issue.value || issue.source || '未辨識資料', 60) + '：' + (labels[issue.reason] || '未匯入');
  });
}

function tripRoomPreview_(ss, ownerHash, parsed) {
  const employeeData = tripRoomEmployeeData_(ss), table = employeeData.table;
  const ids = Object.create(null), names = Object.create(null);
  table.rows.forEach(function (row, index) {
    const entry = { row: row, rowNumber: index + 2, formula: tripText_((employeeData.formulas[index] || [])[0]) };
    const id = tripRoomNormalizeId_(row[0]), name = tripRoomNormalizeName_(row[1]);
    if (id) { if (!ids[id]) ids[id] = []; ids[id].push(entry); }
    if (name) { if (!names[name]) names[name] = []; names[name].push(entry); }
  });
  const issues = (parsed.issues || []).slice(0, 200), selected = Object.create(null);
  let issueCount = (parsed.issues || []).length;
  parsed.candidates.forEach(function (candidate) {
    const id = tripRoomNormalizeId_(candidate.employeeId), name = tripRoomNormalizeName_(candidate.name);
    let matches = null;
    if (id) matches = ids[id] && ids[id].length === 1 ? ids[id] : null;
    else if (name && names[name] && names[name].length === 1) matches = names[name];
    let reason = '';
    if (!matches) reason = (id && ids[id] && ids[id].length > 1) || (!id && name && names[name] && names[name].length > 1) ? 'ambiguous_employee' : 'employee_not_found';
    else if (name && tripRoomNormalizeName_(matches[0].row[1]) !== name) reason = 'identity_mismatch';
    else if (tripText_(matches[0].row[4]) !== '啟用') reason = 'employee_disabled';
    else if (matches[0].formula) reason = 'room_formula_protected';
    if (reason) {
      issueCount++;
      if (issues.length < 200) issues.push({ source: candidate.source, value: candidate.name || candidate.employeeId, room: candidate.room, reason: reason });
      return;
    }
    const match = matches[0], key = tripParticipantKey_(match.row);
    if (!key) {
      issueCount++;
      if (issues.length < 200) issues.push({ source: candidate.source, value: candidate.name || candidate.employeeId,
        room: candidate.room, reason: 'employee_not_found' });
      return;
    }
    const assignment = { rowNumber: match.rowNumber, participantKey: key,
      employeeId: tripEmployeeId_(match.row[0]), name: tripText_(match.row[1]), room: candidate.room,
      previousRoom: tripText_(match.row[5]), revision: tripRoomEmployeeRevision_(match.row, match.formula) };
    if (!selected[key]) selected[key] = { assignment: assignment, conflict: false };
    else if (selected[key].assignment.room !== assignment.room) {
      selected[key].conflict = true;
      issueCount++;
      if (issues.length < 200) issues.push({ source: candidate.source, value: assignment.name, room: candidate.room, reason: 'conflicting_room' });
    }
  });
  const assignments = Object.keys(selected).filter(function (key) { return !selected[key].conflict; })
    .map(function (key) { return selected[key].assignment; }).sort(function (a, b) { return a.rowNumber - b.rowNumber; });
  if (!assignments.length) {
    const noRowsSamples = tripRoomIssueLines_(issues, 6);
    return { success: true, status: 'no_rows', summary: ('沒有可匯入的房號資料。請確認姓名、員工編號與房號欄位。' +
      (noRowsSamples.length ? '\n' + noRowsSamples.join('\n') : '') +
      (issueCount > noRowsSamples.length ? '\n其餘 ' + (issueCount - noRowsSamples.length) + ' 筆未列出。' : '')).slice(0, 1800),
    inputCount: parsed.candidates.length, matchedCount: 0, issueCount: issueCount, issues: issues };
  }
  const importId = tripRoomCacheSave_(ownerHash, assignments);
  if (!importId) return tripStatus_('preview_too_large');
  const samples = assignments.slice(0, 8).map(function (assignment) { return assignment.name + ' → ' + assignment.room; });
  const issueSamples = tripRoomIssueLines_(issues, 6);
  const issueText = issueCount ? '\n未匯入 ' + issueCount + ' 筆：\n' + issueSamples.join('\n') +
    (issueCount > issueSamples.length ? '\n其餘 ' + (issueCount - issueSamples.length) + ' 筆未列出。' : '') : '';
  const summary = '已辨識 ' + assignments.length + ' 人，待確認寫入。\n' + samples.join('\n') +
    (assignments.length > samples.length ? '\n其餘 ' + (assignments.length - samples.length) + ' 人未列出。' : '') + issueText;
  return { success: true, status: 'preview', importId: importId, expiresInSeconds: TRIP_ROOM_IMPORT_TTL_SECONDS,
    canConfirm: true, summary: summary.slice(0, 1800), inputCount: parsed.candidates.length, matchedCount: assignments.length,
    issueCount: issueCount, matched: assignments.slice(0, 200).map(function (assignment) {
      return { name: assignment.name, room: assignment.room, previousRoom: assignment.previousRoom };
    }), issues: issues };
}

function tripRoomConfirm_(ss, request) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(4000)) return tripStatus_('busy');
  try {
    const access = tripRoomAdminAccess_(ss, request.lineUserId);
    if (!access) return tripStatus_('forbidden');
    const saved = tripRoomCacheRead_(request.importId, access.ownerHash);
    if (!saved) return tripStatus_('expired');
    if (saved.kind === 'workbook' && saved.metadata && saved.metadata.stage === 'completed') return saved.metadata.result;
    if (saved.kind === 'workbook') return tripWorkbookConfirmSaved_(ss, saved, request.importId);
    if (saved.kind === 'roster') return tripRosterConfirmWithDining_(ss, saved, request.importId, access.ownerHash);
    if (['dining', 'vehicle'].includes(saved.kind)) return tripImportConfirmWithQueue_(ss, saved, request.importId, access.ownerHash);
    if (!saved.assignments.length || saved.assignments.length > TRIP_ROOM_IMPORT_MAX_ASSIGNMENTS) return tripStatus_('invalid_request');
    const data = tripRoomEmployeeData_(ss), rows = data.table.rows;
    for (let index = 0; index < saved.assignments.length; index++) {
      const assignment = saved.assignments[index], rowIndex = assignment.rowNumber - 2;
      const row = rows[rowIndex], formula = tripText_((data.formulas[rowIndex] || [])[0]);
      if (!row || tripParticipantKey_(row) !== assignment.participantKey || formula ||
          tripRoomEmployeeRevision_(row, formula) !== assignment.revision) return tripStatus_('stale');
    }
    const range = data.table.sheet.getRange(2, 6, rows.length, 1), values = range.getValues(), formulas = range.getFormulas();
    saved.assignments.forEach(function (assignment) { values[assignment.rowNumber - 2][0] = assignment.room; });
    const output = values.map(function (row, index) {
      const formula = tripText_((formulas[index] || [])[0]);
      return [formula || row[0]];
    });
    range.setValues(output);
    SpreadsheetApp.flush();
    CacheService.getScriptCache().remove(tripRoomImportKey_(request.importId));
    return { success: true, status: 'ok', summary: '已更新 ' + saved.assignments.length + ' 人的房號。',
      updatedCount: saved.assignments.length };
  } finally { lock.releaseLock(); }
}

function tripRoomCancel_(ss, request) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(4000)) return tripStatus_('busy');
  try {
    const access = tripRoomAdminAccess_(ss, request.lineUserId);
    if (!access) return tripStatus_('forbidden');
    const saved = tripRoomCacheRead_(request.importId, access.ownerHash);
    if (!saved) return tripStatus_('expired');
    if (saved.kind === 'workbook' && saved.metadata && saved.metadata.stage === 'completed') return {
      success: true, status: 'ok', kind: 'workbook', summary: '這份資料已匯入完成，不能取消已完成的匯入。' };
    CacheService.getScriptCache().remove(tripRoomImportKey_(request.importId));
    if (saved.kind === 'workbook') return { success: true, status: 'ok', kind: 'workbook',
      summary: '已取消，本次名單、桌次與車次都沒有寫入。' };
    const pendingIds = tripImportPendingIds_(saved);
    if (pendingIds.length) {
      const labels = [tripImportKindLabel_(saved.kind)];
      pendingIds.forEach(function (id) {
        const task = tripRoomCacheRead_(id, access.ownerHash);
        if (task) labels.push(tripImportKindLabel_(task.kind));
        CacheService.getScriptCache().remove(tripRoomImportKey_(id));
      });
      const suffix = (saved.metadata && saved.metadata.importHistory || []).some(function (entry) { return entry.committed; })
        ? '已確認寫入的資料保留。' : '';
      const last = labels.pop(), label = labels.length ? labels.join('、') + '與' + last : last;
      return { success: true, status: 'ok', kind: saved.kind, summary: '已取消，本次' + label + '資料都沒有寫入。' + suffix };
    }
    if (saved.kind === 'dining') return { success: true, status: 'ok', kind: 'dining',
      summary: '已取消，本次桌次資料沒有寫入。' };
    if (saved.kind === 'vehicle') return { success: true, status: 'ok', kind: 'vehicle',
      summary: '已取消，本次車次資料沒有寫入。' };
    if (saved.kind === 'roster') return { success: true, status: 'ok', kind: 'roster',
      summary: '已取消，本次員工名單沒有寫入。' };
    return { success: true, status: 'ok', summary: '已取消，本次房號資料沒有寫入。' };
  } finally { lock.releaseLock(); }
}

function tripRoomAdmin_(ss, request) {
  const operation = request.operation;
  if (!['authorize', 'previewText', 'previewFile', 'selectDiningRoute', 'confirm', 'cancel'].includes(operation)) return tripStatus_('invalid_request');
  if (operation === 'confirm' || operation === 'cancel') {
    if (!tripRoomImportId_(request.importId)) return tripStatus_('invalid_request');
    return operation === 'confirm' ? tripRoomConfirm_(ss, request) : tripRoomCancel_(ss, request);
  }
  const access = tripRoomAdminAccess_(ss, request.lineUserId);
  if (!access) return tripStatus_('forbidden');
  if (operation === 'authorize') return tripStatus_('approved');
  if (operation === 'selectDiningRoute') return tripDiningSelectRoute_(ss, access, request);
  let parsed;
  if (operation === 'previewText') parsed = tripRoomTextCandidates_(request.text);
  else {
    if (typeof request.fileName !== 'string' || request.fileName.length < 1 || request.fileName.length > 255 ||
        /[\\/\u0000-\u001f\u007f]/.test(request.fileName) || !Number.isInteger(request.fileSize) ||
        request.fileSize < 1 || request.fileSize > TRIP_ROOM_IMPORT_MAX_FILE_BYTES || typeof request.fileBase64 !== 'string' ||
        request.fileBase64.length > Math.ceil(TRIP_ROOM_IMPORT_MAX_FILE_BYTES * 4 / 3) + 8 ||
        !/^[A-Za-z0-9+/]*={0,2}$/.test(request.fileBase64)) return tripStatus_('invalid_request');
    let bytes;
    try { bytes = Utilities.base64Decode(request.fileBase64); }
    catch (ignored) { return tripStatus_('invalid_request'); }
    if (bytes.length !== request.fileSize) return tripStatus_('invalid_request');
    let workbook;
    try { workbook = tripRoomWorkbookTables_(request.fileName, bytes); }
    catch (ignored) { return tripStatus_('invalid_file'); }
    if (workbook.error) return tripStatus_(workbook.error);
    let roster, fusen, rail, sync;
    const onlyFusen = request.importKind === 'fusen' || request.importType === 'fusen';
    let otherTables;
    try {
      sync = tripSyncCandidates_(workbook.tables);
      const inputTables = workbook.tables.map(function (table, index) { return sync.tableIndices.includes(index) ? [] : table; });
      rail = onlyFusen ? { headerFound: false, candidates: [], issues: [] } : tripRailCandidatesFromTables_(inputTables);
      const classifiedTables = inputTables.map(function (table, index) {
        return (rail.railDiagramIndices || []).includes(index) || (rail.diagramFound && !tripRailOtherTable_(table)) ? [] : table;
      });
      fusen = tripFusenCandidatesFromTables_(classifiedTables, onlyFusen);
      otherTables = classifiedTables.map(function (table, index) {
        return onlyFusen || (fusen.fusenTableIndices || []).includes(index) ? [] : table;
      });
      roster = tripRosterCandidatesFromTables_(otherTables);
    }
    catch (ignored) { return tripStatus_('file_too_large'); }
    let dining, vehicle;
    try {
      // Keep original worksheet positions for error locations. A roster's
      // optional dining column is not a separate seating-plan worksheet.
      const remainingTables = otherTables.map(function (table, index) {
        return (roster.rosterTableIndices || []).includes(index) ? [] : table;
      });
      vehicle = tripVehicleCandidatesFromTables_(remainingTables);
      const diningTables = tripImportDiningTables_(remainingTables, vehicle);
      dining = tripDiningCandidatesFromTables_(diningTables);
    }
    catch (ignored) { return tripStatus_('file_too_large'); }
    if (vehicle.error) return tripStatus_(vehicle.error);
    if (dining.error) return tripStatus_(dining.error);
    if (sync.headerFound || fusen.headerFound || rail.headerFound || ((dining.headerFound || vehicle.headerFound) && workbook.tables.some(function (table) { return !!tripText_(table.sheetName); }))) {
      return tripWorkbookPreview_(ss, access.ownerHash, roster, dining, vehicle, rail, fusen, sync);
    }
    if (onlyFusen) return tripStatus_('columns_not_found');
    const tasks = [];
    if (dining.headerFound) tasks.push({ kind: 'dining', parsed: dining });
    if (vehicle.headerFound) tasks.push({ kind: 'vehicle', parsed: vehicle });
    if (roster.headerFound) {
      if (dining.headerFound) {
        const routes = tripDiningRoutes_(ss);
        if (!routes.length || (dining.routeId && !routes.some(function (r) { return r.id === dining.routeId; }))) return tripStatus_('invalid_dining_route');
      }
      if (!roster.candidates.length && !(roster.issues && roster.issues.length)) {
        return tasks.length ? tripImportTasksStart_(ss, access.ownerHash, tasks, null) : tripStatus_('no_rows');
      }
      const result = tripRosterPreview_(ss, access.ownerHash, roster, tasks);
      if (tasks.length && result.status === 'no_rows') {
        if (result.issueCount > 0) return result;
        return tripImportTasksStart_(ss, access.ownerHash, tasks, result);
      }
      return result;
    }
    if (tasks.length) return tripImportTasksStart_(ss, access.ownerHash, tasks, null);
    try { parsed = tripRoomCandidatesFromTables_(workbook.tables); }
    catch (ignored) { return tripStatus_('file_too_large'); }
  }
  if (parsed.error) return tripStatus_(parsed.error);
  if (!parsed.headerFound) return tripStatus_('columns_not_found');
  if (!parsed.candidates.length && !(parsed.issues && parsed.issues.length)) return tripStatus_('no_rows');
  return tripRoomPreview_(ss, access.ownerHash, parsed);
}

const TRIP_SYNC_EVENT_HEADERS = ['行程ID', '路線ID', '日期', '開始時間', '活動名稱', '集合地點', '公開狀態', '備註'];
const TRIP_SYNC_REMINDER_HEADERS = ['提醒ID', '路線ID', '集合日期', '集合時間', '集合地點', '提前分鐘', '發送狀態', '公告ID'];

function tripSyncDate_(value, date1904) {
  const text = tripText_(value);
  const direct = tripTaiwanTime_(text, '00:00');
  if (direct) return direct.date;
  if (!/^\d{4,5}(?:\.\d+)?$/.test(text)) return '';
  const serial = Math.floor(Number(text));
  if (serial < 1 || serial > 100000) return '';
  const date = new Date((date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30)) + serial * 86400000);
  return date.toISOString().slice(0, 10);
}

function tripSyncHttps_(value) {
  const text = tripText_(value);
  return !text || (text.length <= 2000 && /^https:\/\/[^\s/@]+(?:[/?#][^\s]*)?$/i.test(text));
}

function tripSyncText_(value, limit) {
  const text = tripText_(value);
  return text.length <= limit && !/^[=+@]/.test(text) && !/[\u0000-\u0009\u000b-\u001f\u007f]/.test(text);
}

function tripSyncCandidates_(tables) {
  const result = { headerFound: false, events: [], reminders: [], issues: [], tableIndices: [] };
  tables.forEach(function (rows, sheetIndex) {
    const name = tripText_(rows.sheetName);
    if (!['行程更新', '集合提醒'].includes(name)) return;
    result.headerFound = true; result.tableIndices.push(sheetIndex);
    const expected = name === '行程更新'
      ? ['路線', '日期', '開始時間', '活動名稱', '集合地點', '備註', '行程圖片網址', '攻略網址']
      : ['路線', '提醒名稱', '集合日期', '集合時間', '集合地點', '地圖網址', '原集合時間'];
    const header = (rows[0] || []).map(tripText_);
    if (expected.some(function (key) { return header.indexOf(key) < 0 || header.indexOf(key) !== header.lastIndexOf(key); })) {
      result.issues.push({ source: name, reason: 'invalid_sync_headers' }); return;
    }
    rows.slice(1).forEach(function (row, rowIndex) {
      if (!row.some(function (cell) { return tripText_(cell); })) return;
      const get = function (key) { return tripText_(row[header.indexOf(key)]); }, source = name + ' 第' + (rowIndex + 2) + '列';
      const routeId = tripVehicleRoute_(get('路線'));
      const isEvent = name === '行程更新', date = tripSyncDate_(get(isEvent ? '日期' : '集合日期'), rows.excelDate1904);
      const time = tripRailTime_(get(isEvent ? '開始時間' : '集合時間'), rows.excelDate1904);
      const when = date && time && tripTaiwanTime_(date, time);
      let reason = !TRIP_FUSEN_ROUTES.concat(['R02']).includes(routeId) ? 'invalid_sync_route' : !when ? 'invalid_sync_time' : '';
      if (isEvent) {
        const title = get('活動名稱'), place = get('集合地點'), note = get('備註'), imageUrl = get('行程圖片網址'), guideUrl = get('攻略網址');
        if (!reason && (!title || !tripSyncText_(title, 200) || !tripSyncText_(place, 200) || !tripSyncText_(note, 600))) reason = 'invalid_sync_event';
        if (!reason && (!tripSyncHttps_(imageUrl) || !tripSyncHttps_(guideUrl))) reason = 'invalid_sync_url';
        if (reason) result.issues.push({ source: source, reason: reason });
        else result.events.push({ routeId: routeId, date: date, time: time, title: title, place: place, note: note,
          imageUrl: imageUrl, guideUrl: guideUrl, source: source });
      } else {
        const reminderName = get('提醒名稱'), place = get('集合地點'), mapUrl = get('地圖網址');
        const rawOldTime = get('原集合時間'), oldTime = rawOldTime ? tripRailTime_(rawOldTime, rows.excelDate1904) : '';
        if (!reason && (!tripSyncText_(reminderName, 80) || !tripSyncText_(place, 80) || !tripSyncHttps_(mapUrl))) reason = 'invalid_sync_place';
        if (!reason && rawOldTime && !oldTime) reason = 'invalid_sync_time';
        if (reason) result.issues.push({ source: source, reason: reason });
        else result.reminders.push({ routeId: routeId, name: reminderName, date: date, time: time, place: place,
          mapUrl: mapUrl, oldTime: oldTime, source: source });
      }
      if (result.events.length + result.reminders.length + result.issues.length > TRIP_ROOM_IMPORT_MAX_ASSIGNMENTS) throw new Error('Too many schedule rows');
    });
  });
  return result;
}

function tripSyncHeaderColumn_(image, headers, name, minimum) {
  const found = headers.map(function (value, index) { return tripText_(value) === name ? index : -1; }).filter(function (index) { return index >= 0; });
  if (found.length > 1) throw new Error('Duplicate schedule header');
  if (found.length) return found[0];
  let column = minimum;
  while (tripText_(headers[column]) || image.values.slice(1).some(function (row, index) {
    return tripText_(row[column]) || tripText_((image.formulas[index + 1] || [])[column]);
  })) column++;
  headers[column] = name;
  return column;
}

function tripSyncTable_(ss, name, expected) {
  const image = tripWorkbookImage_(ss, name);
  if (!image.sheet) return { image: image, rows: [expected.slice()], displayed: [], headers: expected.slice() };
  const table = tripTable_(ss, name, expected);
  return { image: image, rows: tripWorkbookCells_(image), displayed: table.rows, headers: table.headers.slice() };
}

function tripSyncPlan_(ss, parsed, savedIds) {
  const plan = { ids: Object.assign({}, savedIds || {}), writes: [], issues: (parsed && parsed.issues || []).slice(),
    counts: { events: 0, reminders: 0, replacedEvents: 0, removedEvents: 0, clearedImages: 0 } };
  const events = parsed && parsed.events || [], reminders = parsed && parsed.reminders || [];
  if (plan.issues.length || (!events.length && !reminders.length)) return plan;
  const routeTable = tripTable_(ss, '旅遊路線', ['路線ID', '路線名稱', '交通方式', '開始日期', '結束日期']);
  const routeRows = routeTable.rows, routeCounts = Object.create(null);
  routeRows.forEach(function (row) { const id = tripText_(row[0]); routeCounts[id] = (routeCounts[id] || 0) + 1; });
  const issue = function (candidate, reason) { plan.issues.push({ source: candidate.source, reason: reason }); };
  const nextId = function (key, prefix) {
    if (!plan.ids[key]) plan.ids[key] = prefix + Utilities.getUuid();
    if (!tripSafeKey_(plan.ids[key]) || /^[=+@]/.test(plan.ids[key])) throw new Error('Invalid planned identifier');
    return plan.ids[key];
  };
  if (events.length) {
    const data = tripSyncTable_(ss, '每日行程', TRIP_SYNC_EVENT_HEADERS), groups = Object.create(null);
    const image = tripWorkbookImage_(ss, '旅遊路線'), routeValues = tripWorkbookCells_(image), routeHeaders = routeTable.headers.slice();
    const imageColumn = tripSyncHeaderColumn_(image, routeHeaders, '行程圖片網址', 7);
    const dynamicColumn = tripSyncHeaderColumn_(image, routeHeaders, '動態行程', 8);
    const incomingTimes = Object.create(null), incomingRouteUrls = Object.create(null);
    events.forEach(function (candidate, index) {
      if (routeCounts[candidate.routeId] !== 1) { issue(candidate, 'invalid_sync_route'); return; }
      const key = candidate.routeId + '\u0000' + candidate.date, timeKey = key + '\u0000' + candidate.time;
      if (incomingTimes[timeKey]) { issue(candidate, 'duplicate_sync_event'); return; }
      incomingTimes[timeKey] = true;
      if (!groups[key]) groups[key] = [];
      groups[key].push({ value: candidate, index: index });
      if (!incomingRouteUrls[candidate.routeId]) incomingRouteUrls[candidate.routeId] = { images: [], guides: [] };
      const urls = incomingRouteUrls[candidate.routeId];
      if (candidate.imageUrl && !urls.images.includes(candidate.imageUrl)) urls.images.push(candidate.imageUrl);
      if (candidate.guideUrl && !urls.guides.includes(candidate.guideUrl)) urls.guides.push(candidate.guideUrl);
    });
    Object.keys(groups).forEach(function (key) {
      const input = groups[key].sort(function (a, b) { return a.value.time.localeCompare(b.value.time); }), first = input[0].value;
      const slots = [];
      data.displayed.forEach(function (row, index) {
        if (tripText_(row[1]) === first.routeId && tripSyncDate_(row[2]) === first.date && ['', '公開'].includes(tripText_(row[6]))) slots.push(index);
      });
      plan.counts.replacedEvents += slots.length;
      const used = Object.create(null);
      input.forEach(function (entry) {
        const candidate = entry.value;
        let matches = slots.filter(function (index) { const row = data.displayed[index]; return !used[index] &&
          tripText_(row[4]) === candidate.title && tripRailTime_(row[3]) === candidate.time; });
        if (!matches.length) matches = slots.filter(function (index) { return !used[index] && tripText_(data.displayed[index][4]) === candidate.title; });
        const matched = matches.length === 1 ? matches[0] : -1;
        let target = matched >= 0 ? matched : slots.filter(function (index) { return !used[index]; })[0];
        if (target === undefined) { target = data.rows.length - 1; data.rows.push([]); }
        used[target] = true;
        const oldId = matched >= 0 ? tripText_(data.displayed[matched][0]) : '';
        const id = oldId && tripSafeKey_(oldId) && !/^[=+@]/.test(oldId) ? oldId : nextId('event:' + entry.index, 'E-');
        const row = data.rows[target + 1];
        [id, candidate.routeId, candidate.date, candidate.time, candidate.title, candidate.place, '公開', candidate.note]
          .forEach(function (value, column) { row[column] = value; });
        plan.counts.events++;
      });
      slots.forEach(function (index) { if (!used[index]) { for (let column = 0; column < 8; column++) data.rows[index + 1][column] = ''; plan.counts.removedEvents++; } });
    });
    Object.keys(incomingRouteUrls).forEach(function (id) {
      const urls = incomingRouteUrls[id], input = events.filter(function (candidate) { return candidate.routeId === id; })[0];
      if (urls.images.length > 1 || urls.guides.length > 1) { issue(input, 'conflicting_sync_url'); return; }
      const rowIndex = routeRows.findIndex(function (row) { return tripText_(row[0]) === id; }) + 1;
      const row = routeValues[rowIndex], newImage = urls.images[0] || '';
      if (tripText_(row[imageColumn]) && !newImage) plan.counts.clearedImages++;
      row[imageColumn] = newImage; row[dynamicColumn] = '啟用';
      if (urls.guides.length) {
        let guideColumn = routeHeaders.indexOf('攻略網址');
        if (guideColumn < 0) guideColumn = routeHeaders.indexOf('旅遊攻略網址');
        if (guideColumn < 0) guideColumn = tripSyncHeaderColumn_(image, routeHeaders, '攻略網址', 6);
        row[guideColumn] = urls.guides[0];
      }
    });
    routeValues[0] = routeHeaders;
    plan.writes.push({ name: '每日行程', rows: data.rows, columnLimit: 8 });
    plan.writes.push({ name: '旅遊路線', rows: routeValues, columnLimit: routeHeaders.length });
  }
  if (reminders.length) {
    const data = tripSyncTable_(ss, '集合提醒', TRIP_SYNC_REMINDER_HEADERS), headers = data.headers.slice();
    const nameColumn = tripSyncHeaderColumn_(data.image, headers, '提醒名稱', 8), ids = Object.create(null), usedRows = Object.create(null);
    const inputNames = Object.create(null), inputTimes = Object.create(null);
    data.displayed.forEach(function (row) { const id = tripText_(row[0]); if (id) ids[id] = (ids[id] || 0) + 1; });
    reminders.forEach(function (candidate, index) {
      if (routeCounts[candidate.routeId] !== 1) { issue(candidate, 'invalid_sync_route'); return; }
      const when = tripTaiwanTime_(candidate.date, candidate.time), now = Date.now();
      if (!when || when.ms < now + 11 * 60000) { issue(candidate, 'sync_reminder_too_soon'); return; }
      const timeKey = candidate.routeId + '\u0000' + candidate.date + '\u0000' + candidate.time;
      const nameKey = candidate.routeId + '\u0000' + candidate.date + '\u0000' + (candidate.name || candidate.oldTime);
      if (inputTimes[timeKey] || inputNames[nameKey]) { issue(candidate, 'duplicate_sync_reminder'); return; }
      inputTimes[timeKey] = true; inputNames[nameKey] = true;
      const dayRows = [];
      data.displayed.forEach(function (row, rowIndex) {
        if (tripText_(row[1]) === candidate.routeId && tripSyncDate_(row[2]) === candidate.date) dayRows.push(rowIndex);
      });
      let matches;
      if (candidate.oldTime) matches = dayRows.filter(function (i) { return tripRailTime_(data.displayed[i][3]) === candidate.oldTime; });
      else {
        matches = candidate.name ? dayRows.filter(function (i) { return tripText_(data.displayed[i][nameColumn]) === candidate.name; }) : [];
        if (!matches.length) matches = dayRows.filter(function (i) { return !tripText_(data.displayed[i][nameColumn]); });
      }
      if (matches.length > 1 || (candidate.oldTime && matches.length !== 1)) { issue(candidate, 'ambiguous_sync_reminder'); return; }
      const target = matches.length ? matches[0] : data.rows.length - 1, old = matches.length ? data.displayed[target] : null;
      if (usedRows[target]) { issue(candidate, 'duplicate_sync_reminder'); return; }
      if (old) {
        const oldWhen = tripTaiwanTime_(old[2], old[3]);
        if (!oldWhen || oldWhen.ms <= now + 10 * 60000 || !['', '待發送'].includes(tripText_(old[6])) ||
            (tripText_(old[0]) && ids[tripText_(old[0])] !== 1)) { issue(candidate, 'locked_sync_reminder'); return; }
      }
      const name = candidate.name || (old && tripText_(old[nameColumn])) || '';
      if (!name && !old) { issue(candidate, 'missing_sync_reminder_name'); return; }
      if (data.displayed.some(function (row, rowIndex) { const other = tripTaiwanTime_(row[2], row[3]);
        return rowIndex !== target && tripText_(row[1]) === candidate.routeId && other && other.ms === when.ms &&
          !['取消', '停用'].includes(tripText_(row[6])); })) { issue(candidate, 'duplicate_sync_reminder'); return; }
      const oldPlace = old ? tripText_(old[4]).split(/\r?\n/) : [], last = oldPlace[oldPlace.length - 1];
      const oldMap = /^https:\/\/[^\s]+$/i.test(last || '') ? oldPlace.pop() : '';
      const priorPlace = oldPlace.join(' '), newPlace = candidate.place || priorPlace;
      const map = candidate.mapUrl || (candidate.place && candidate.place !== priorPlace ? '' : oldMap);
      const payload = tripAdminPayload_({ routeIds: [candidate.routeId], date: candidate.date, time: candidate.time, placeName: newPlace, mapUrl: map });
      if (payload.error) { issue(candidate, 'invalid_sync_place'); return; }
      usedRows[target] = true;
      if (!old) data.rows.push([]);
      const id = old && tripText_(old[0]) || nextId('reminder:' + index, 'M-');
      if (!tripSafeKey_(id) || /^[=+@]/.test(id)) { issue(candidate, 'invalid_sync_reminder_id'); return; }
      const row = data.rows[target + 1];
      [id, candidate.routeId, candidate.date, candidate.time, payload.place, '10', '待發送', old ? tripText_(old[7]) : '']
        .forEach(function (value, column) { row[column] = value; });
      row[nameColumn] = name;
      plan.counts.reminders++;
    });
    data.rows[0] = headers;
    plan.writes.push({ name: '集合提醒', rows: data.rows, columnLimit: headers.length });
  }
  return plan;
}

function tripSyncIssueLines_(issues) {
  const labels = { invalid_sync_headers: '欄位標題不完整', invalid_sync_route: '路線不明確', invalid_sync_time: '日期或時間尚未填妥',
    invalid_sync_event: '活動名稱或內容格式不完整', invalid_sync_url: '連結須為完整HTTPS網址', conflicting_sync_url: '同一路線的圖片或攻略網址不一致',
    duplicate_sync_event: '同一路線同一天開始時間重複', invalid_sync_place: '集合地點或地圖網址格式不完整',
    sync_reminder_too_soon: '新集合時間須至少在11分鐘後', ambiguous_sync_reminder: '無法判定原提醒，請填原集合時間',
    locked_sync_reminder: '原提醒已發送、取消或進入發送時段', duplicate_sync_reminder: '提醒或集合時間重複',
    missing_sync_reminder_name: '新增提醒須填提醒名稱', invalid_sync_reminder_id: '原提醒識別資料有誤' };
  return issues.slice(0, 8).map(function (issue) { return issue.source + '：' + (labels[issue.reason] || '同步資料不完整'); });
}

// One route keeps one fixed seating plan for the entire trip. The complete
// route plan is replaced only after its owner confirms an unchanged preview.
const TRIP_DINING_HEADERS = ['人員識別碼', '路線ID', '桌號', '座位序號', '姓名', '飲食習慣'];

// Named XLSX workbooks are planned against the roster after its proposed
// changes. Preview never writes; one confirmation validates every plan first.
function tripWorkbookImage_(ss, name) {
  const sheet = ss.getSheetByName(name);
  if (!sheet) return { name: name, sheet: null, values: [], formulas: [], displayed: [], snapshot: 'missing' };
  const range = sheet.getDataRange(), values = range.getValues(), formulas = range.getFormulas();
  return { name: name, sheet: sheet, values: values, formulas: formulas, displayed: range.getDisplayValues(),
    snapshot: tripDigest_(JSON.stringify([values, formulas])) };
}

// Confirmation validates a single set of live snapshots, then reuses those
// values in memory. This avoids rereading the same Sheets for every planner.
function tripWorkbookSnapshotSs_(ss, images) {
  const cache = Object.create(null), clone = function (rows) { return rows.map(function (r) { return r.slice(); }); };
  images.forEach(function (image) { cache[image.name] = image; });
  return { getSheetByName: function (name) {
    let data = cache[name];
    if (!data) {
      const sheet = ss.getSheetByName(name);
      if (!sheet) { cache[name] = { sheet: null }; return null; }
      const range = sheet.getDataRange();
      data = { sheet: sheet, displayed: range.getDisplayValues(), range: range }; cache[name] = data;
    }
    if (!data.sheet) return null;
    const values = function () { if (!data.values) data.values = data.range.getValues(); return data.values; };
    const formulas = function () { if (!data.formulas) data.formulas = data.range.getFormulas(); return data.formulas; };
    return {
      getDataRange: function () { return { getDisplayValues: function () { return clone(data.displayed); },
        getValues: function () { return clone(values()); }, getFormulas: function () { return clone(formulas()); } }; },
      getRange: function (row, column, height, width) {
        const extract = function (rows) { return Array.from({ length: height || 1 }, function (_, r) {
          return Array.from({ length: width || 1 }, function (_, c) { return (rows[row - 1 + r] || [])[column - 1 + c] ?? ''; });
        }); };
        return { getValues: function () { return extract(values()); }, getFormulas: function () { return extract(formulas()); } };
      }
    };
  } };
}

function tripWorkbookProjectRows_(rows, assignments, familyPlan) {
  const result = rows.map(function (row) { return row.slice(); }), columns = [1, 2, 3, 4, 5, 6, 7, 8, 10];
  assignments.forEach(function (a) {
    const row = a.mode === 'new' ? Array(11).fill('') : result[a.rowNumber - 2];
    if (!row) throw new Error('Missing roster row');
    if (a.mode === 'new') row[0] = a.employeeId;
    columns.forEach(function (column, i) { row[column] = a.fields[i]; });
    if (a.mode === 'new') result.push(row);
  });
  if (familyPlan) result.forEach(function (row, index) { row[familyPlan.column] = familyPlan.values[index] || ''; });
  return result;
}

function tripWorkbookProjectedSs_(ss, headers, rows) {
  return { getSheetByName: function (name) {
    if (name !== '員工名單') return ss.getSheetByName(name);
    return { getDataRange: function () { return { getDisplayValues: function () {
      return [headers].concat(rows).map(function (row) { return row.map(tripText_); });
    } }; } };
  } };
}

function tripWorkbookPackRoster_(a) { return [a.mode, a.rowNumber, a.employeeId, a.participantKey, a.revision, a.fields,
  a.ownerEmployeeId === undefined ? null : a.ownerEmployeeId]; }
function tripWorkbookUnpackRoster_(a) { return { mode: a[0], rowNumber: a[1], employeeId: a[2], participantKey: a[3], revision: a[4], fields: a[5],
  ownerEmployeeId: a[6] == null ? undefined : a[6] }; }
function tripWorkbookPackDining_(a) { return [a.participantKey, a.name, a.routeId, a.table, a.seat || '', a.diet || '']; }
function tripWorkbookPackVehicle_(a) { return [a.participantKey, a.name, a.routeId, a.vehicle]; }
function tripWorkbookPackRail_(a) { return [a.participantKey, a.name, a.routeId, a.vehicle || '', a.seat || '', a.departure || '', a.arrival || '', a.car || '', a.leg || '']; }
function tripWorkbookPayloadHash_(meta) {
  return tripDigest_(JSON.stringify([meta.roster, meta.dining, meta.vehicle, meta.diningRoutes, meta.vehicleRoutes, meta.rail, meta.fusen, meta.fusenRoutes, meta.sync, meta.familyPlan || null]));
}

function tripWorkbookPreview_(ss, ownerHash, roster, dining, vehicle, rail, fusen, sync) {
  const tableNames = ['員工名單', '用餐安排', '乘車安排', '高鐵安排', '福森號安排', '每日行程', '旅遊路線', '集合提醒'];
  const snapshots = tableNames.map(function (name) { return tripWorkbookImage_(ss, name).snapshot; });
  const employeeData = tripRosterEmployeeData_(ss);
  const rosterPlan = roster.headerFound ? tripRosterPreview_(ss, ownerHash, roster, [], true) :
    { assignments: [], counts: { new: 0, updated: 0, unchanged: 0 }, issues: [], issueCount: 0, ignoredCount: 0 };
  const projectedRows = tripWorkbookProjectRows_(employeeData.table.rows, rosterPlan.assignments, rosterPlan.familyPlan);
  const projected = tripWorkbookProjectedSs_(ss, employeeData.table.headers, projectedRows);
  const diningPlan = dining.headerFound ? tripDiningWorkbookPlan_(projected, dining) : { assignments: [], routeIds: [], issues: [] };
  const vehiclePlan = vehicle.headerFound ? tripVehicleStart_(projected, '', vehicle, true) : { assignments: [], routeIds: [], issues: [] };
  const railPlan = tripRailPlan_(projected, rail || { candidates: [], issues: [] });
  const fusenPlan = tripFusenPlan_(projected, fusen || { candidates: [], issues: [] });
  const syncInput = sync || { headerFound: false, events: [], reminders: [], issues: [] };
  const syncPlan = tripSyncPlan_(projected, syncInput);
  const issues = [].concat(rosterPlan.issues, diningPlan.issues, vehiclePlan.issues, railPlan.issues, fusenPlan.issues, syncPlan.issues);
  if (rosterPlan.issueCount || issues.length) return { success: true, status: 'ok', kind: 'workbook', canConfirm: false,
    issueCount: Math.max(rosterPlan.issueCount, rosterPlan.issues.length) + diningPlan.issues.length + vehiclePlan.issues.length + railPlan.issues.length + fusenPlan.issues.length + syncPlan.issues.length,
    issues: issues.slice(0, 100),
    summary: ('整份 Excel 尚未匯入，請先修正下列問題後重傳。\n本次名單、桌次與車次都沒有寫入。\n\n' +
      tripRosterIssueLines_(rosterPlan.issues, 4).concat(tripDiningIssueLines_(diningPlan.issues), tripVehicleIssueLines_(vehiclePlan.issues), tripFusenIssueLines_(fusenPlan.issues), tripSyncIssueLines_(syncPlan.issues),
        tripDiningIssueLines_(railPlan.issues).map(function (line) { return '高鐵：' + line; })).join('\n')).slice(0, 1800) };
  if (!rosterPlan.assignments.length && !rosterPlan.familyPlan && !diningPlan.assignments.length && !vehiclePlan.assignments.length && !railPlan.assignments.length && !fusenPlan.assignments.length && !syncPlan.writes.length) {
    return { success: true, status: 'ok', kind: 'workbook', canConfirm: false, issueCount: 0,
      summary: '這份 Excel 沒有需要匯入的資料；資料庫保持不變。' };
  }
  const routes = tripDiningRoutes_(ss), routeIds = routes.map(function (r) { return r.id; });
  const counts = rosterPlan.counts;
  const summary = ['整份 Excel 匯入預覽',
    '名單：新增 ' + counts.new + ' 人、更新 ' + counts.updated + ' 人、無變更 ' + counts.unchanged + ' 人',
    ...(rosterPlan.familyPlan ? ['同行家屬關係：' + rosterPlan.familyPlan.values.filter(Boolean).length + ' 人；確認後一起保存。'] : []),
    ...(rosterPlan.ignoredCount ? ['略過不參加 ' + rosterPlan.ignoredCount + ' 人'] : []),
    ...routes.filter(function (route) { return diningPlan.routeIds.includes(route.id) || vehiclePlan.routeIds.includes(route.id) || railPlan.routeIds.includes(route.id) || fusenPlan.routeIds.includes(route.id); }).map(function (route) {
      return route.name + '：桌次 ' + diningPlan.assignments.filter(function (a) { return a.routeId === route.id; }).length +
        ' 人、遊覽車 ' + vehiclePlan.assignments.filter(function (a) { return a.routeId === route.id; }).length + ' 人' +
        (TRIP_FUSEN_ROUTES.includes(route.id) ? '、高鐵 ' + railPlan.assignments.filter(function (a) { return a.routeId === route.id; }).length + ' 筆、福森號車次 ' + fusenPlan.assignments.filter(function (a) { return a.routeId === route.id; }).length + ' 人' : '');
    }),
    '素食 ' + diningPlan.assignments.filter(function (a) { return a.diet === '素食'; }).length + ' 筆',
    ...(syncInput.headerFound ? ['行程：' + syncPlan.counts.events + ' 筆，取代原公開行程 ' + syncPlan.counts.replacedEvents + ' 筆',
      '集合提醒：' + syncPlan.counts.reminders + ' 筆；清除過期行程圖片 ' + syncPlan.counts.clearedImages + ' 張'] : []),
    '桌次／車次將取代有列出行程的原安排；檔案沒有的行程保留。',
    '核對後按一次「確認匯入」，一起更新名單、桌次與車次。'].join('\n');
  const meta = { stage: 'preview', roster: rosterPlan.assignments.map(tripWorkbookPackRoster_), familyPlan: rosterPlan.familyPlan || null,
    dining: diningPlan.assignments.map(tripWorkbookPackDining_), vehicle: vehiclePlan.assignments.map(tripWorkbookPackVehicle_),
    rail: railPlan.assignments.map(tripWorkbookPackRail_),
    fusen: fusenPlan.assignments.map(tripWorkbookPackVehicle_), fusenRoutes: fusenPlan.routeIds,
    sync: { parsed: { headerFound: syncInput.headerFound, events: syncInput.events, reminders: syncInput.reminders, issues: syncInput.issues },
      ids: syncPlan.ids, planHash: tripDigest_(JSON.stringify(syncPlan.writes)), counts: syncPlan.counts },
    diningRoutes: diningPlan.routeIds, vehicleRoutes: vehiclePlan.routeIds, routes: routeIds, counts: counts,
    snapshots: snapshots };
  if (tableNames.some(function (name, i) { return tripWorkbookImage_(ss, name).snapshot !== snapshots[i]; })) return tripStatus_('busy');
  meta.payloadHash = tripWorkbookPayloadHash_(meta);
  const importId = tripRoomCacheSave_(ownerHash, [], 'workbook', meta);
  if (!importId) return tripStatus_('preview_too_large');
  return { success: true, status: 'preview', kind: 'workbook', canConfirm: true, importId: importId,
    expiresInSeconds: TRIP_ROOM_IMPORT_TTL_SECONDS, summary: summary, issueCount: 0, counts: counts,
    diningCount: diningPlan.assignments.length, vehicleCount: vehiclePlan.assignments.length, railCount: railPlan.assignments.length, fusenCount: fusenPlan.assignments.length,
    eventCount: syncPlan.counts.events, reminderCount: syncPlan.counts.reminders, replacedEventCount: syncPlan.counts.replacedEvents,
    removedEventCount: syncPlan.counts.removedEvents, clearedImageCount: syncPlan.counts.clearedImages };
}

function tripWorkbookCells_(image) {
  return image.values.map(function (row, r) { return row.map(function (value, c) {
    return (image.formulas[r] || [])[c] || value;
  }); });
}

function tripWorkbookWrite_(ss, image, rows, columnLimit) {
  const height = Math.max(rows.length, image.values.length, 1);
  const width = columnLimit || Math.max.apply(null, [1].concat(rows.map(function (row) { return row.length; }), image.values.map(function (row) { return row.length; })));
  image.writeHeight = height; image.writeWidth = width;
  if (!image.sheet) { image.sheet = ss.insertSheet(image.name); image.created = true; }
  if (height > image.sheet.getMaxRows()) image.sheet.insertRowsAfter(image.sheet.getMaxRows(), height - image.sheet.getMaxRows());
  const cells = Array.from({ length: height }, function (_, r) { return Array.from({ length: width }, function (_, c) {
    return rows[r] && rows[r][c] !== undefined ? rows[r][c] : '';
  }); });
  image.sheet.getRange(1, 1, height, width).setValues(cells);
}

function tripWorkbookConfirmSaved_(ss, saved, importId) {
  const meta = saved.metadata;
  if (!meta || meta.stage !== 'preview' || !Array.isArray(meta.roster) || !Array.isArray(meta.dining) || !Array.isArray(meta.vehicle) || !Array.isArray(meta.rail) || !Array.isArray(meta.fusen) ||
      [meta.roster, meta.dining, meta.vehicle, meta.rail, meta.fusen].some(function (rows) { return rows.length > TRIP_ROOM_IMPORT_MAX_ASSIGNMENTS; }) ||
      !Array.isArray(meta.diningRoutes) || !Array.isArray(meta.vehicleRoutes) || !Array.isArray(meta.fusenRoutes) || !meta.sync ||
      !meta.sync.parsed || !Array.isArray(meta.sync.parsed.events) || !Array.isArray(meta.sync.parsed.reminders) ||
      !Array.isArray(meta.snapshots) || meta.snapshots.length !== 8 ||
      tripWorkbookPayloadHash_(meta) !== meta.payloadHash) return tripStatus_('invalid_request');
  const images = ['員工名單', '用餐安排', '乘車安排', '高鐵安排', '福森號安排', '每日行程', '旅遊路線', '集合提醒'].map(function (name) { return tripWorkbookImage_(ss, name); });
  const readSs = tripWorkbookSnapshotSs_(ss, images);
  if (images.some(function (image, i) { return image.snapshot !== meta.snapshots[i]; }) ||
      JSON.stringify(tripDiningRoutes_(readSs).map(function (r) { return r.id; })) !== JSON.stringify(meta.routes)) return tripStatus_('stale');
  const roster = meta.roster.map(tripWorkbookUnpackRoster_);
  if (roster.length || meta.familyPlan) {
    const valid = tripRosterConfirmSaved_(readSs, { assignments: roster, metadata: { familyPlan: meta.familyPlan } }, importId, true);
    if (valid.status !== 'ok') return valid;
  }
  const employeeData = tripRosterEmployeeData_(readSs);
  const family = roster.length || meta.familyPlan ? tripRosterFamilyPlan_(employeeData, roster) : { plan: null, issues: [] };
  if (family.issues.length || JSON.stringify(family.plan) !== JSON.stringify(meta.familyPlan || null)) return tripStatus_('stale');
  const projected = tripWorkbookProjectedSs_(readSs, employeeData.table.headers, tripWorkbookProjectRows_(employeeData.table.rows, roster, family.plan));
  const dining = tripDiningWorkbookPlan_(projected, { issues: [], candidates: meta.dining.map(function (r) {
    return { name: r[1], routeId: r[2], table: r[3], seat: r[4], diet: r[5] };
  }) });
  const vehicle = tripVehicleStart_(projected, '', { issues: [], routeIds: meta.vehicleRoutes, candidates: meta.vehicle.map(function (r) {
    return { name: r[1], routeId: r[2], vehicle: r[3] };
  }) }, true);
  const rail = tripRailPlan_(projected, { issues: [], candidates: meta.rail.map(function (r) {
    return { name: r[1], routeId: r[2], vehicle: r[3], seat: r[4], departure: r[5], arrival: r[6], car: r[7], leg: r[8] };
  }) });
  const fusen = tripFusenPlan_(projected, { issues: [], routeIds: meta.fusenRoutes, candidates: meta.fusen.map(function (r) {
    return { name: r[1], routeId: r[2], vehicle: r[3] };
  }) });
  const sync = tripSyncPlan_(projected, meta.sync.parsed, meta.sync.ids);
  if (dining.issues.length || vehicle.issues.length || rail.issues.length || fusen.issues.length || sync.issues.length ||
      tripDigest_(JSON.stringify(sync.writes)) !== meta.sync.planHash || JSON.stringify(sync.counts) !== JSON.stringify(meta.sync.counts) ||
      JSON.stringify(dining.assignments.map(tripWorkbookPackDining_)) !== JSON.stringify(meta.dining) ||
      JSON.stringify(vehicle.assignments.map(tripWorkbookPackVehicle_)) !== JSON.stringify(meta.vehicle) ||
      JSON.stringify(rail.assignments.map(tripWorkbookPackRail_)) !== JSON.stringify(meta.rail) ||
      JSON.stringify(fusen.assignments.map(tripWorkbookPackVehicle_)) !== JSON.stringify(meta.fusen) ||
      JSON.stringify(dining.routeIds) !== JSON.stringify(meta.diningRoutes) || JSON.stringify(vehicle.routeIds) !== JSON.stringify(meta.vehicleRoutes) ||
      JSON.stringify(fusen.routeIds) !== JSON.stringify(meta.fusenRoutes)) return tripStatus_('stale');
  const writes = [], attempted = [];
  if (roster.length || family.plan) {
    const original = tripWorkbookCells_(images[0]), rows = tripWorkbookProjectRows_(original.slice(1), roster, family.plan);
    // A roster change can leave another target field unchanged. Keep that
    // field's existing formula instead of replacing its displayed result.
    images[0].formulas.slice(1).forEach(function (formulas, r) {
      formulas.forEach(function (formula, c) { if (formula) rows[r][c] = formula; });
    });
    const headers = original[0].slice();
    if (tripText_(employeeData.table.headers[10]) !== TRIP_R02_MORNING_HEADER) headers[10] = TRIP_R02_MORNING_HEADER;
    if (family.plan && family.plan.initialize) headers[family.plan.column] = '同行員工ID';
    writes.push({ image: images[0], rows: [headers].concat(rows) });
  }
  if (meta.diningRoutes.length) writes.push({ image: images[1], columnLimit: TRIP_DINING_HEADERS.length, rows: [TRIP_DINING_HEADERS].concat(
    tripDiningData_(readSs).rows.filter(function (r) { return !meta.diningRoutes.includes(r[1]) && r.some(Boolean); }),
    dining.assignments.map(function (a) { return [a.participantKey, a.routeId, a.table, a.seat, a.name, a.diet]; })) });
  if (meta.vehicleRoutes.length) writes.push({ image: images[2], columnLimit: TRIP_VEHICLE_HEADERS.length, rows: [TRIP_VEHICLE_HEADERS].concat(
    tripVehicleData_(readSs).rows.filter(function (r) { return !meta.vehicleRoutes.includes(r[1]) && r.some(Boolean); }),
    vehicle.assignments.map(function (a) { return [a.participantKey, a.routeId, a.vehicle, a.name]; })) });
  if (rail.assignments.length) writes.push({ image: images[3], columnLimit: TRIP_RAIL_HEADERS.length, rows: [TRIP_RAIL_HEADERS].concat(
    tripVehicleData_(readSs, '高鐵安排').rows.filter(function (row) {
      return !rail.assignments.some(function (a) { return a.participantKey === row[0] && a.routeId === row[1] &&
        (tripRailLeg_(row[8]) === a.leg || (!tripRailLeg_(row[8]) && a.leg === '去程')); });
    }), rail.assignments.map(function (a) { return [a.participantKey, a.routeId, a.vehicle, a.name, a.seat, a.departure, a.arrival, a.car, a.leg]; })) });
  if (meta.fusenRoutes.length) writes.push({ image: images[4], columnLimit: TRIP_FUSEN_HEADERS.length, rows: [TRIP_FUSEN_HEADERS].concat(
    tripFusenData_(readSs).rows.filter(function (row) { return !meta.fusenRoutes.includes(row[1]) && row.some(Boolean); }),
    fusen.assignments.map(function (a) { return [a.participantKey, a.routeId, a.vehicle, a.name]; })) });
  sync.writes.forEach(function (write) {
    writes.push({ image: images.filter(function (image) { return image.name === write.name; })[0], rows: write.rows, columnLimit: write.columnLimit });
  });
  try {
    writes.forEach(function (write) { attempted.push(write.image); tripWorkbookWrite_(ss, write.image, write.rows, write.columnLimit); });
    SpreadsheetApp.flush();
  } catch (error) {
    let restored = true;
    attempted.reverse().forEach(function (image) {
      try {
        if (image.created) ss.deleteSheet(image.sheet);
        else {
          const cells = tripWorkbookCells_(image), height = Math.max(image.writeHeight || 1, cells.length);
          const width = image.writeWidth || 1;
          image.sheet.getRange(1, 1, height, width).setValues(Array.from({ length: height }, function (_, r) {
            return Array.from({ length: width }, function (_, c) { return cells[r] && cells[r][c] !== undefined ? cells[r][c] : ''; });
          }));
        }
      } catch (ignored) { restored = false; }
    });
    try { SpreadsheetApp.flush(); } catch (ignored) { restored = false; }
    try { CacheService.getScriptCache().remove(tripRoomImportKey_(importId)); } catch (ignored) {}
    return { success: true, status: 'ok', kind: 'workbook', canConfirm: false, importFailed: true, restored: restored,
      summary: restored ? '整份 Excel 匯入未完成，已回復本次寫入。請重新傳送檔案再試一次。' :
        '整份 Excel 匯入未完成，部分資料無法自動回復。請先聯絡管理人員核對名單、用餐安排、乘車安排、高鐵安排與福森號安排，再重新匯入。' };
  }
  const result = { success: true, status: 'ok', kind: 'workbook',
    summary: '整份 Excel 已匯入完成！\n名單：新增 ' + meta.counts.new + ' 人、更新 ' + meta.counts.updated +
      ' 人\n桌次：' + meta.dining.length + ' 筆\n車次：' + meta.vehicle.length + ' 筆' +
      (meta.rail.length ? '\n高鐵：' + meta.rail.length + ' 筆' : '') + (meta.fusen.length ? '\n福森號車次：' + meta.fusen.length + ' 筆' : '') +
      (meta.sync.parsed.headerFound ? '\n行程：' + sync.counts.events + ' 筆\n集合提醒：' + sync.counts.reminders + ' 筆\n清除過期行程圖片：' + sync.counts.clearedImages + ' 張' : '') +
      '\n不需要再選擇行程或重傳同一份檔案。',
    counts: meta.counts, diningCount: meta.dining.length, vehicleCount: meta.vehicle.length, railCount: meta.rail.length, fusenCount: meta.fusen.length,
    eventCount: sync.counts.events, reminderCount: sync.counts.reminders, replacedEventCount: sync.counts.replacedEvents,
    removedEventCount: sync.counts.removedEvents, clearedImageCount: sync.counts.clearedImages };
  // A client can lose the response after the write finishes. Keep a short,
  // owner-bound receipt so pressing the same confirmation cannot reapply it.
  try {
    CacheService.getScriptCache().put(tripRoomImportKey_(importId), JSON.stringify({ version: 2, kind: 'workbook', ownerHash: saved.ownerHash,
      expiresAt: Date.now() + TRIP_ROOM_IMPORT_TTL_SECONDS * 1000, assignments: [], metadata: { stage: 'completed', result: result } }), TRIP_ROOM_IMPORT_TTL_SECONDS);
  } catch (ignored) { try { CacheService.getScriptCache().remove(tripRoomImportKey_(importId)); } catch (alsoIgnored) {} }
  return result;
}

function tripDiningRoutes_(ss) {
  const table = tripTable_(ss, '旅遊路線', ['路線ID', '路線名稱', '交通方式', '開始日期', '結束日期']);
  const allowed = TRIP_FUSEN_ROUTES.concat(['R02']), counts = Object.create(null);
  table.rows.forEach(function (r) { const id = tripText_(r[0]); counts[id] = (counts[id] || 0) + 1; });
  return table.rows.filter(function (r) { return allowed.includes(tripText_(r[0])) && counts[tripText_(r[0])] === 1; })
    .map(function (r) {
      const id = tripText_(r[0]), names = { 'R01-AC': '福森號第1梯次', 'R01-BD': '福森號第2梯次', R02: '台中南投' };
      return { id: id, name: names[id] };
    });
}

function tripDiningDiet_(value) {
  const key = tripText_(value).normalize('NFKC').replace(/\s+/g, '').toLowerCase();
  if (['素食', '素', '全素', '蛋奶素', '奶蛋素', '蛋素', '奶素', 'vegetarian', 'vegan', '1', '是', 'yes', 'true', '✓', '✔', 'v'].includes(key)) return '素食';
  if (['', '葷', '葷食', '一般', '無', '否', '0', 'no', 'false'].includes(key)) return '';
  return null;
}

function tripDiningData_(ss) {
  const sheet = ss.getSheetByName('用餐安排');
  if (!sheet) return { sheet: null, rows: [], snapshot: 'missing' };
  const range = sheet.getDataRange(), displayed = range.getDisplayValues(), formulas = range.getFormulas();
  if (TRIP_DINING_HEADERS.some(function (h, i) { return tripText_((displayed[0] || [])[i]) !== h; }) ||
      formulas.some(function (row) { return row.some(function (v) { return !!v; }); })) throw new Error('Invalid dining schema');
  const rows = displayed.slice(1).map(function (r) { return TRIP_DINING_HEADERS.map(function (_, i) { return tripText_(r[i]); }); });
  while (rows.length && !rows[rows.length - 1].some(Boolean)) rows.pop();
  return { sheet: sheet, rows: rows, snapshot: tripDigest_(JSON.stringify(rows)) };
}

function tripDiningEmployeeSnapshot_(rows) {
  return tripDigest_(JSON.stringify(rows.map(function (r) {
    return [tripParticipantKey_(r), tripText_(r[1]), tripText_(r[2]), tripText_(r[4])];
  })));
}

function tripDiningSheetScope_(table) {
  const name = tripText_(table && table.sheetName).normalize('NFKC');
  const fusen = /阿里山|福(?:森|勝)號/.test(name);
  const city = /台中.*南投|南投.*台中|(?:台中|南投)\s*(?:行程\s*)?(?:午餐|晚餐|早餐|用餐|桌次|車次|分房|房型)/.test(name);
  return fusen === city ? '' : fusen ? 'R01' : 'R02';
}

function tripImportDiningTables_(tables, vehicle) {
  const regions = Array.isArray(vehicle.vehicleRegions) ? vehicle.vehicleRegions : null;
  return tables.map(function (table, index) {
    if (!regions) return (vehicle.vehicleTableIndices || vehicle.carTableIndices || []).includes(index) ? [] : table;
    const columns = [];
    regions.filter(function (region) { return region.sheetIndex === index; }).forEach(function (region) {
      (region.columns || []).forEach(function (column) { if (!columns.includes(column)) columns.push(column); });
    });
    if (!columns.length) return table;
    const copy = table.map(function (row) { return row.slice(); });
    if (table.sheetName !== undefined) copy.sheetName = table.sheetName;
    if (table.cellStyles) copy.cellStyles = table.cellStyles;
    copy.forEach(function (row) { columns.forEach(function (column) { row[column] = ''; }); });
    return copy;
  });
}

function tripDiningCandidatesFromTables_(tables) {
  const candidates = [], issues = [], routes = [];
  let headerFound = false;
  tables.forEach(function (rows, sheetIndex) {
    let header = null;
    for (let i = 0; i < Math.min(rows.length, 30); i++) {
      const cells = rows[i] || [], types = cells.map(tripRoomHeaderKey_);
      const name = types.indexOf('姓名'), table = types.indexOf('桌號') >= 0 ? types.indexOf('桌號') : types.indexOf('桌次');
      if (name >= 0 && table >= 0) {
        const diet = types.findIndex(function (key) { return ['飲食習慣', '飲食', '素食'].includes(key); });
        header = { row: i, name: name, table: table, seat: types.indexOf('座位序號'), diet: diet }; break;
      }
      for (let column = 0; column < cells.length; column++) {
        if (['桌次人數', '桌次', '桌號'].includes(types[column]) && cells.slice(column + 1).some(function (v) { return !!tripText_(v); })) {
          header = { row: i, horizontal: true, start: column }; break;
        }
      }
      if (header) break;
    }
    if (!header) return;
    headerFound = true;
    const routeScope = tripDiningSheetScope_(rows);
    for (let i = 0; i < header.row; i++) {
      const r = rows[i] || [], key = tripRoomHeaderKey_(r[0]);
      if (['行程', '路線', '路線id', '參加方案'].includes(key)) {
        const value = tripText_(r[1]);
        if (!value) continue;
        const route = tripRosterRoute_(value);
        if (!route || !TRIP_FUSEN_ROUTES.concat(['R02']).includes(route)) routes.push('invalid');
        else if (!routes.includes(route)) routes.push(route);
      }
    }
    const tableColumns = Object.create(null), duplicateTables = Object.create(null);
    if (header.horizontal) {
      const columns = rows[header.row] || [];
      for (let column = header.start + 1; column < Math.min(columns.length, TRIP_ROOM_IMPORT_MAX_COLUMNS); column++) {
        const value = columns[column], table = tripRoomValue_(value);
        if (['桌次人數', '桌次', '桌號'].includes(tripRoomHeaderKey_(value))) break;
        if (!table) {
          if (tripText_(value)) issues.push({ source: '工作表' + (sheetIndex + 1), value: tripText_(value), reason: 'invalid_table' });
          continue;
        }
        let context = tripText_(rows.sheetName) || '工作表' + (sheetIndex + 1);
        for (let above = header.row - 1; above >= 0; above--) {
          const label = tripText_((rows[above] || [])[column]);
          if (label && !/^\d+$/.test(label)) { context = label; break; }
        }
        const groupKey = context + '\u0000' + table;
        if (Object.keys(tableColumns).some(function (c) { return tableColumns[c].groupKey === groupKey; })) duplicateTables[groupKey] = true;
        tableColumns[column] = { table: table, context: context, groupKey: groupKey };
      }
    }
    const diningColumns = Object.keys(tableColumns), participantCounts = Object.create(null);
    const repeatedDiningHeader = function (row) {
      if (!['桌次人數', '桌次', '桌號', '人數'].includes(tripRoomHeaderKey_(row[header.start]))) return false;
      const populated = diningColumns.filter(function (column) { return !!tripText_(row[Number(column)]); });
      return populated.length > 0 && populated.every(function (column) { return tripRoomValue_(row[Number(column)]) === tableColumns[column].table; });
    };
    let lastDiningNameRow = header.row;
    if (header.horizontal) rows.forEach(function (row, index) {
      if (index > header.row && !repeatedDiningHeader(row || []) && diningColumns.some(function (column) {
        const value = tripText_((row || [])[Number(column)]).normalize('NFKC');
        return value && !/^\d+$/.test(value);
      })) lastDiningNameRow = index;
    });
    for (let i = header.row + 1; i < rows.length; i++) {
      const row = rows[i] || [], source = '工作表' + (sheetIndex + 1) + ' 第' + (i + 1) + '列';
      const ordinal = header.horizontal ? row[header.start] : '';
      if (header.horizontal) {
        const ordinalKey = tripRoomHeaderKey_(ordinal);
        const populatedColumns = diningColumns.filter(function (column) { return !!tripText_(row[Number(column)]); });
        // Travel-agency tables may end with an unlabelled row of per-table counts.
        // Only skip verified counts after the final name; numeric typos must still fail validation.
        const numericSummary = populatedColumns.length > 0 && i > lastDiningNameRow &&
          (!tripText_(ordinal) || ['合計', '總計', '人數', '合計人數', '總人數', '每桌人數', '各桌人數', '人數合計'].includes(ordinalKey)) &&
          populatedColumns.every(function (column) {
            const value = tripText_(row[Number(column)]).normalize('NFKC');
            return /^\d+$/.test(value) && Number(value) === (participantCounts[column] || 0);
          });
        if (numericSummary || repeatedDiningHeader(row)) continue;
      }
      const append = function (rawName, rawTable, rawSeat, duplicate, column, context) {
        if (!tripText_(rawName)) return;
        let nameText = tripText_(rawName).normalize('NFKC');
        const suffix = nameText.match(/\(([^()]*)\)\s*$/);
        const dietSuffix = suffix && ['純素', '方便素', '全素', '蛋奶素', '奶蛋素', '蛋素', '奶素', '素食', '素', 'vegetarian', 'vegan']
          .includes(suffix[1].replace(/\s+/g, '').toLowerCase());
        if (dietSuffix) nameText = nameText.slice(0, suffix.index).trim();
        const name = tripRoomValue_(nameText), table = tripRoomValue_(rawTable), seat = tripRoomValue_(rawSeat);
        const colored = typeof tripDiningCellVegetarian_ === 'function' && tripDiningCellVegetarian_(rows, i, column);
        const explicitDiet = !header.horizontal && header.diet >= 0 ? tripDiningDiet_(row[header.diet]) : '';
        const diet = colored || dietSuffix ? '素食' : explicitDiet;
        let reason = duplicate ? 'duplicate_table_header' : !name || /^\d+$/.test(name) ? 'invalid_name' : !table ? 'invalid_table' : '';
        if (!reason && tripText_(rawSeat) && (!seat || !/^\d{1,3}$/.test(seat))) reason = 'invalid_seat';
        if (!reason && diet === null) reason = 'invalid_diet';
        if (reason) issues.push({ source: source, value: tripText_(rawName), reason: reason });
        else {
          const candidate = { source: source, name: name, table: table, seat: seat, diet: diet };
          if (routeScope) candidate.routeScope = routeScope;
          if (context) candidate.context = context;
          candidates.push(candidate);
          if (header.horizontal) participantCounts[column] = (participantCounts[column] || 0) + 1;
        }
        if (candidates.length + issues.length > TRIP_ROOM_IMPORT_MAX_ASSIGNMENTS) throw new Error('Too many dining rows');
      };
      if (header.horizontal) Object.keys(tableColumns).forEach(function (column) {
        const entry = tableColumns[column];
        append(row[Number(column)], entry.table, ordinal, duplicateTables[entry.groupKey], Number(column), entry.context);
      });
      else append(row[header.name], row[header.table], header.seat >= 0 ? row[header.seat] : '', false, header.name, '');
    }
  });
  return { headerFound: headerFound, candidates: candidates, issues: issues, routeId: routes.length === 1 ? routes[0] : '',
    error: routes.includes('invalid') || routes.length > 1 ? 'invalid_dining_route' : '' };
}

function tripDiningWorkbookPlan_(ss, parsed) {
  const employees = tripEmployees_(ss).rows, data = tripDiningData_(ss);
  const allowed = TRIP_FUSEN_ROUTES.concat(['R02']);
  const configured = tripDiningRoutes_(ss).map(function (route) { return route.id; }).filter(function (id) { return allowed.includes(id); });
  const names = Object.create(null), keys = Object.create(null), selected = Object.create(null), occupied = Object.create(null);
  const issues = parsed && Array.isArray(parsed.issues) ? parsed.issues.slice() : [];
  employees.forEach(function (row) {
    const name = tripRoomNormalizeName_(row[1]), key = tripParticipantKey_(row);
    if (name) { if (!names[name]) names[name] = []; names[name].push(row); }
    if (key) keys[key] = (keys[key] || 0) + 1;
  });
  if (parsed && parsed.error) issues.push({ source: '整份檔案', value: '', reason: parsed.error });
  const candidates = parsed && Array.isArray(parsed.candidates) ? parsed.candidates : [];
  candidates.forEach(function (candidate) {
    const issue = function (reason) {
      issues.push({ source: tripText_(candidate && candidate.source), value: tripText_(candidate && candidate.name), reason: reason });
    };
    if (!candidate || typeof candidate !== 'object') { issue('invalid_name'); return; }
    const name = tripRoomValue_(candidate.name), table = tripRoomValue_(candidate.table), seat = tripRoomValue_(candidate.seat);
    const diet = tripDiningDiet_(candidate.diet);
    if (!name || /^\d+$/.test(name)) { issue('invalid_name'); return; }
    if (!table) { issue('invalid_table'); return; }
    if (tripText_(candidate.seat) && (!seat || !/^\d{1,3}$/.test(seat))) { issue('invalid_seat'); return; }
    if (diet === null) { issue('invalid_diet'); return; }
    const matches = names[tripRoomNormalizeName_(name)] || [];
    if (!matches.length) { issue('employee_not_found'); return; }
    if (matches.length !== 1) { issue('ambiguous_employee'); return; }
    const employee = matches[0], key = tripParticipantKey_(employee);
    if (!key || keys[key] !== 1) { issue('ambiguous_employee'); return; }
    if (tripText_(employee[4]) !== '啟用') { issue('employee_disabled'); return; }
    const rawMembership = tripText_(employee[2]).normalize('NFKC').split(/[,、+／\/|;；]+/).map(tripText_);
    if (rawMembership.filter(function (id) { return TRIP_FUSEN_ROUTES.includes(id); }).length > 1) {
      issue('ambiguous_route'); return;
    }
    const memberships = tripEmployeeRouteIds_(employee[2]);
    if (!memberships || !memberships.length) { issue('invalid_dining_route'); return; }
    const explicit = tripText_(candidate.routeId) || tripText_(parsed && parsed.routeId);
    const scope = tripText_(candidate.routeScope);
    if ((explicit && !allowed.concat(['R01']).includes(explicit)) || (scope && !allowed.concat(['R01']).includes(scope))) {
      issue('invalid_dining_route'); return;
    }
    let routes = memberships.slice();
    if (explicit) routes = routes.filter(function (id) { return explicit === 'R01' ? TRIP_FUSEN_ROUTES.includes(id) : id === explicit; });
    if (scope) routes = routes.filter(function (id) { return scope === 'R01' ? TRIP_FUSEN_ROUTES.includes(id) : id === scope; });
    if (routes.length > 1) { issue('ambiguous_route'); return; }
    if (!routes.length) {
      const wantsFusen = explicit === 'R01' || scope === 'R01' || TRIP_FUSEN_ROUTES.includes(explicit) ||
        TRIP_FUSEN_ROUTES.includes(scope) || (!explicit && !scope);
      issue(memberships.includes('R01') && wantsFusen ? 'invalid_dining_route' : 'route_mismatch'); return;
    }
    const routeId = routes[0];
    if (!allowed.includes(routeId) || !configured.includes(routeId)) { issue('invalid_dining_route'); return; }
    const participantRoute = routeId + '\u0000' + key;
    if (selected[participantRoute]) {
      issue('conflicting_dining'); return;
    }
    const assignment = { participantKey: key, name: tripText_(employee[1]), routeId: routeId, table: table, seat: seat, diet: diet || '' };
    selected[participantRoute] = assignment;
    if (seat) {
      const position = routeId + '\u0000' + table + '\u0000' + seat;
      if (occupied[position] && occupied[position] !== key) issue('duplicate_seat');
      else occupied[position] = key;
    }
  });
  const blocked = issues.some(function (issue) { return ['conflicting_dining', 'duplicate_seat', 'duplicate_table_header'].includes(issue.reason); });
  const assignments = blocked ? [] : Object.keys(selected).map(function (key) { return selected[key]; });
  const routeIds = allowed.filter(function (routeId) { return assignments.some(function (assignment) { return assignment.routeId === routeId; }); });
  const previous = data.rows.filter(function (row) { return routeIds.includes(row[1]); });
  const removedCount = previous.filter(function (row) {
    return !assignments.some(function (assignment) { return assignment.routeId === row[1] && assignment.participantKey === row[0]; });
  }).length;
  return { assignments: assignments, routeIds: routeIds, issues: issues, blocked: blocked,
    previousCount: previous.length, removedCount: removedCount };
}

function tripDiningStart_(ss, ownerHash, parsed, forceRouteChoice) {
  if (!parsed.candidates.length) return { success: true, status: 'no_rows', kind: 'dining',
    summary: ['沒有可匯入的桌次資料，請確認桌號與姓名。', ...tripDiningIssueLines_(parsed.issues || [])].join('\n').slice(0, 1800),
    issueCount: (parsed.issues || []).length };
  let routes = tripDiningRoutes_(ss);
  if (parsed.routeId) {
    if (!routes.some(function (r) { return r.id === parsed.routeId; })) return tripStatus_('invalid_dining_route');
    if (!forceRouteChoice) return tripDiningPreview_(ss, ownerHash, parsed, parsed.routeId);
    routes = routes.filter(function (r) { return r.id === parsed.routeId; });
  }
  if (!routes.length) return tripStatus_('invalid_dining_route');
  const importId = tripRoomCacheSave_(ownerHash, [], 'dining', { stage: 'choose_route', parsed: parsed });
  if (!importId) return tripStatus_('preview_too_large');
  return { success: true, status: 'choose_route', kind: 'dining', importId: importId,
    expiresInSeconds: TRIP_ROOM_IMPORT_TTL_SECONDS, routes: routes,
    summary: '已辨識桌次表，請選擇這份桌次適用的行程。選擇後會先預覽，不會立即寫入。' };
}

function tripDiningSelectRoute_(ss, access, request) {
  if (!tripRoomImportId_(request.importId) || typeof request.routeId !== 'string') return tripStatus_('invalid_request');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(4000)) return tripStatus_('busy');
  try {
    const currentAccess = tripRoomAdminAccess_(ss, request.lineUserId);
    if (!currentAccess || currentAccess.ownerHash !== access.ownerHash) return tripStatus_('forbidden');
    const saved = tripRoomCacheRead_(request.importId, access.ownerHash);
    if (!saved) return tripStatus_('expired');
    if (saved.kind !== 'dining' || !saved.metadata || saved.metadata.stage !== 'choose_route') return tripStatus_('invalid_request');
    const queue = tripImportQueueRead_(ss, saved, access.ownerHash);
    if (!queue) return tripStatus_('expired');
    if (saved.metadata.parsed.routeId && saved.metadata.parsed.routeId !== request.routeId) return tripStatus_('invalid_dining_route');
    if (!tripDiningRoutes_(ss).some(function (r) { return r.id === request.routeId; })) return tripStatus_('invalid_dining_route');
    const result = tripDiningPreview_(ss, access.ownerHash, saved.metadata.parsed, request.routeId);
    const history = saved.metadata.importHistory || [];
    if (result.status === 'preview') {
      if (!tripImportAttachQueue_(access.ownerHash, result, queue, history)) {
        CacheService.getScriptCache().remove(tripRoomImportKey_(result.importId));
        return tripStatus_('preview_too_large');
      }
      CacheService.getScriptCache().remove(tripRoomImportKey_(request.importId));
      return tripImportHistoryResult_(result, history);
    }
    if (result.status === 'no_rows') {
      CacheService.getScriptCache().remove(tripRoomImportKey_(request.importId));
      return tripImportAdvance_(ss, access.ownerHash, queue, result, history);
    }
    return result;
  } finally { lock.releaseLock(); }
}

function tripDiningIssueLines_(issues) {
  const labels = { invalid_name: '姓名格式錯誤', invalid_table: '桌號格式錯誤', invalid_seat: '座位序號格式錯誤', invalid_diet: '飲食習慣無法判定',
    duplicate_table_header: '桌號欄位重複', employee_not_found: '查無此人', ambiguous_employee: '同名人員無法判定',
    ambiguous_route: '同時符合多個行程或梯次，無法自動判定', invalid_dining_route: '行程或福森號梯次尚未確認',
    invalid_rail_time: '高鐵時間格式錯誤，請填日期時間或HH:mm', invalid_vehicle: '車次或座位號格式錯誤', conflicting_vehicle: '同一人的高鐵安排互相衝突',
    employee_disabled: '人員已停用', route_mismatch: '不屬於這個行程', conflicting_dining: '同一人重複安排座位',
    duplicate_seat: '同一座位有多位人員' };
  return issues.slice(0, 6).map(function (issue) { return tripMessageText_(issue.value || issue.source, 60) + '：' + (labels[issue.reason] || '未匯入'); });
}

function tripDiningPreview_(ss, ownerHash, parsed, routeId) {
  const data = tripDiningData_(ss), employees = tripEmployees_(ss).rows;
  const names = Object.create(null), keys = Object.create(null), selected = Object.create(null), occupied = Object.create(null);
  employees.forEach(function (row) {
    const name = tripRoomNormalizeName_(row[1]), key = tripParticipantKey_(row);
    if (!names[name]) names[name] = [];
    names[name].push(row);
    if (key) keys[key] = (keys[key] || 0) + 1;
  });
  const issues = (parsed.issues || []).slice();
  parsed.candidates.forEach(function (candidate) {
    if (candidate.routeScope === 'R01' && !TRIP_FUSEN_ROUTES.includes(routeId)) return;
    if (candidate.routeScope === 'R02' && routeId !== 'R02') return;
    const all = names[tripRoomNormalizeName_(candidate.name)] || [];
    const matches = all.filter(function (r) { const ids = tripEmployeeRouteIds_(r[2]); return ids && ids.includes(routeId); });
    const row = matches[0], key = row && tripParticipantKey_(row);
    const reason = !all.length ? 'employee_not_found' : !matches.length ? 'route_mismatch' : matches.length !== 1 ? 'ambiguous_employee' :
      tripText_(row[4]) !== '啟用' ? 'employee_disabled' : !key || keys[key] !== 1 ? 'ambiguous_employee' : '';
    if (reason) { issues.push({ source: candidate.source, value: candidate.name, reason: reason }); return; }
    const entry = { participantKey: key, name: tripText_(row[1]), table: candidate.table, seat: candidate.seat,
      diet: candidate.diet || '', conflict: false };
    if (selected[key]) {
      selected[key].conflict = true;
      entry.conflict = true;
      issues.push({ source: candidate.source, value: candidate.name, reason: 'conflicting_dining' });
    } else selected[key] = entry;
    if (candidate.seat) {
      const seatKey = candidate.table + '\u0000' + candidate.seat;
      if (occupied[seatKey] && occupied[seatKey] !== key) {
        selected[occupied[seatKey]].conflict = true;
        selected[key].conflict = true;
        issues.push({ source: candidate.source, value: candidate.name, reason: 'duplicate_seat' });
      } else occupied[seatKey] = key;
    }
  });
  const assignments = Object.keys(selected).filter(function (key) { return !selected[key].conflict; }).map(function (key) {
    const r = selected[key]; return { participantKey: r.participantKey, name: r.name, table: r.table, seat: r.seat, diet: r.diet };
  });
  const previous = data.rows.filter(function (r) { return r[1] === routeId; });
  const retained = data.rows.filter(function (r) { return r[1] !== routeId && r.some(Boolean); }).length;
  const removed = previous.filter(function (r) { return !assignments.some(function (a) { return a.participantKey === r[0]; }); }).length;
  const route = tripDiningRoutes_(ss).filter(function (r) { return r.id === routeId; })[0];
  if (!route) return tripStatus_('invalid_dining_route');
  const tableCounts = Object.create(null);
  assignments.forEach(function (a) { tableCounts[a.table] = (tableCounts[a.table] || 0) + 1; });
  const lines = ['桌次匯入預覽｜' + tripMessageText_(route.name, 150),
    '確認後將取代這個行程的整份原桌次；其他行程保留。',
    '原安排 ' + previous.length + ' 人 → 新安排 ' + assignments.length + ' 人',
    '未匹配／未匯入 ' + issues.length + ' 筆；移除原安排 ' + removed + ' 人；其他行程保留 ' + retained + ' 筆',
    '素食 ' + assignments.filter(function (a) { return a.diet === '素食'; }).length + ' 人',
    ...Object.keys(tableCounts).slice(0, 30).map(function (table) { return table + '：' + tableCounts[table] + ' 人'; })];
  lines.push('', ...assignments.slice(0, 8).map(function (a) { return a.name + (a.diet === '素食' ? '(素食)' : '') + ' → ' + a.table; }));
  if (issues.length) lines.push('', ...tripDiningIssueLines_(issues));
  if (!assignments.length) return { success: true, status: 'no_rows', kind: 'dining',
    summary: ['沒有可寫入的桌次；原安排保持不變。', ...lines].join('\n').slice(0, 1800),
    matchedCount: 0, issueCount: issues.length, issues: issues.slice(0, 100) };
  const importId = tripRoomCacheSave_(ownerHash, assignments, 'dining', { stage: 'preview', routeId: routeId,
    diningSnapshot: data.snapshot, employeeSnapshot: tripDiningEmployeeSnapshot_(employees) });
  if (!importId) return tripStatus_('preview_too_large');
  return { success: true, status: 'preview', kind: 'dining', importId: importId, canConfirm: true,
    expiresInSeconds: TRIP_ROOM_IMPORT_TTL_SECONDS, summary: lines.join('\n').slice(0, 1800),
    matchedCount: assignments.length, issueCount: issues.length, removedCount: removed,
    previousCount: previous.length, issues: issues.slice(0, 100) };
}

function tripDiningConfirmSaved_(ss, saved, importId) {
  const meta = saved.metadata;
  if (!meta || meta.stage !== 'preview' || !TRIP_FUSEN_ROUTES.concat(['R02']).includes(meta.routeId) ||
      !saved.assignments.length || saved.assignments.length > TRIP_ROOM_IMPORT_MAX_ASSIGNMENTS) return tripStatus_('invalid_request');
  if (!tripDiningRoutes_(ss).some(function (r) { return r.id === meta.routeId; })) return tripStatus_('stale');
  const data = tripDiningData_(ss), employees = tripEmployees_(ss).rows;
  if (data.snapshot !== meta.diningSnapshot || tripDiningEmployeeSnapshot_(employees) !== meta.employeeSnapshot) return tripStatus_('stale');
  const seen = Object.create(null), seats = Object.create(null), replacement = [];
  for (let i = 0; i < saved.assignments.length; i++) {
    const a = saved.assignments[i], matches = employees.filter(function (r) { return tripParticipantKey_(r) === a.participantKey; });
    const row = matches[0], ids = row && tripEmployeeRouteIds_(row[2]);
    if (matches.length !== 1 || tripText_(row[1]) !== a.name || tripText_(row[4]) !== '啟用' || !ids || !ids.includes(meta.routeId) ||
        seen[a.participantKey] || !tripRoomValue_(a.table) || tripRoomValue_(a.table) !== a.table ||
        (a.seat && !/^\d{1,3}$/.test(a.seat)) || !['', '素食'].includes(a.diet || '')) return tripStatus_('stale');
    const seatKey = a.table + '\u0000' + a.seat;
    if (a.seat && seats[seatKey]) return tripStatus_('invalid_request');
    seats[seatKey] = true; seen[a.participantKey] = true;
    replacement.push([a.participantKey, meta.routeId, a.table, a.seat, a.name, a.diet || '']);
  }
  const kept = data.rows.filter(function (r) { return r[1] !== meta.routeId && r.some(Boolean); });
  const rows = [TRIP_DINING_HEADERS].concat(kept, replacement), oldHeight = data.rows.length + 1;
  while (rows.length < oldHeight) rows.push(['', '', '', '', '', '']);
  const sheet = data.sheet || ss.insertSheet('用餐安排');
  try {
    if (rows.length > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), rows.length - sheet.getMaxRows());
    sheet.getRange(1, 1, rows.length, TRIP_DINING_HEADERS.length).setValues(rows);
  } catch (error) {
    // The route plan is written in one call. If its first write fails, do not
    // leave an empty, invalid new table blocking all later seating queries.
    if (!data.sheet) ss.deleteSheet(sheet);
    throw error;
  }
  SpreadsheetApp.flush();
  CacheService.getScriptCache().remove(tripRoomImportKey_(importId));
  return { success: true, status: 'ok', kind: 'dining', updatedCount: replacement.length,
    summary: '已更新 ' + replacement.length + ' 人的桌次。其他行程的桌次保留。' };
}

function tripDiningReply_(ss, access, routeIds) {
  const data = tripDiningData_(ss), employees = tripEmployees_(ss).rows;
  const ownRows = employees.filter(function (r) {
    return access.employee.id ? tripEmployeeId_(r[0]) === access.employee.id :
      !tripEmployeeId_(r[0]) && tripRoomNormalizeName_(r[1]) === tripRoomNormalizeName_(access.employee.name);
  });
  if (ownRows.length !== 1) return '';
  const own = ownRows[0], ownKey = tripParticipantKey_(own), keys = Object.create(null), routeNames = Object.create(null);
  if (!ownKey) return '';
  employees.forEach(function (r) { const key = tripParticipantKey_(r); if (key) { if (!keys[key]) keys[key] = []; keys[key].push(r); } });
  tripDiningRoutes_(ss).forEach(function (r) { routeNames[r.id] = r.name; });
  const sections = [];
  routeIds.forEach(function (routeId) {
    if (!TRIP_FUSEN_ROUTES.concat(['R02']).includes(routeId)) return;
    let seat = '', diet = '', colleagues = [];
    const rows = data.rows.filter(function (r) { return r[1] === routeId; }), hasRoutePlan = rows.length > 0;
    if (hasRoutePlan) {
      const ownDining = rows.filter(function (r) { return r[0] === ownKey; });
      if (ownDining.length === 1 && tripRoomNormalizeName_(ownDining[0][4]) === tripRoomNormalizeName_(own[1])) {
        seat = tripRoomValue_(ownDining[0][2]);
        diet = ownDining[0][5] === '素食' ? '素食' : '';
        if (seat) rows.forEach(function (r) {
          if (r[0] === ownKey || r[2] !== seat || rows.filter(function (q) { return q[0] === r[0]; }).length !== 1) return;
          const matches = keys[r[0]] || [], person = matches[0], ids = person && tripEmployeeRouteIds_(person[2]);
          if (matches.length === 1 && tripText_(person[4]) === '啟用' && ids && ids.includes(routeId) &&
              tripRoomNormalizeName_(person[1]) === tripRoomNormalizeName_(r[4])) colleagues.push(tripText_(person[1]));
        });
      }
    } else {
      // H predates multiple routes and cannot identify which journey a seat
      // belongs to. Use it only when both people have one explicit route.
      const ownRouteIds = tripEmployeeRouteIds_(own[2]);
      seat = ownRouteIds && ownRouteIds.length === 1 ? tripRoomValue_(own[7]) : '';
      if (seat) employees.forEach(function (r) {
        const key = tripParticipantKey_(r), ids = tripEmployeeRouteIds_(r[2]);
        if (key && key !== ownKey && (keys[key] || []).length === 1 && tripText_(r[4]) === '啟用' && ids && ids.length === 1 && ids.includes(routeId) &&
            tripRoomValue_(r[7]) === seat) colleagues.push(tripText_(r[1]));
      });
    }
    // An absent legacy seat keeps the existing image-only experience.
    if (!hasRoutePlan && !seat) return;
    let text = seat ? '您今日的用餐座位為：' + seat : '您的用餐座位尚未安排。';
    if (seat && diet) text += '\n飲食：素食';
    if (seat && colleagues.length) text += '\n您與' + colleagues.slice(0, 50).map(function (n) { return tripMessageText_(n, 50); }).join('、') +
      (colleagues.length > 50 ? '等人' : '') + '同桌。';
    if (routeIds.length > 1) text = '【' + tripMessageText_(routeNames[routeId] || routeId, 150) + '】\n' + text;
    sections.push(text);
  });
  return sections.join('\n\n').slice(0, 3800);
}

// Vehicle plans are separate per journey, so A+B participants keep both cars.
const TRIP_VEHICLE_HEADERS = ['人員識別碼', '路線ID', '車次', '姓名'];
const TRIP_RAIL_HEADERS = ['人員識別碼', '路線ID', '高鐵車次', '姓名', '座位號', '高鐵時間', '抵達目的地時間', '車廂', '去回程'];
const TRIP_FUSEN_HEADERS = ['人員識別碼', '路線ID', '福森號車次', '姓名'];

function tripFusenSheetRoute_(value) {
  const label = tripText_(value).normalize('NFKC').replace(/\s+/g, '');
  const first = /第?[一1]梯(?:次)?/.test(label), second = /第?[二2]梯(?:次)?/.test(label);
  if (first === second) return '';
  return first ? 'R01-AC' : 'R01-BD';
}

function tripFusenValue_(value, seatValue) {
  let text = tripRoomValue_(value).normalize('NFKC').replace(/[｜|：:,，]/g, ' ').replace(/\s+/g, ' ').trim();
  let car, seat;
  if (seatValue !== undefined) {
    car = text.match(/^(?:第\s*)?([1-5])(?:\s*(?:號)?車(?:廂)?)?$/);
    seat = tripRoomValue_(seatValue).normalize('NFKC').replace(/[－–—]/g, '-').replace(/\s+/g, '').match(/^([1-5])-(\d{1,2})$/);
  } else {
    const joined = text.replace(/[－–—]/g, '-').match(/^(?:(?:第\s*)?([1-5])\s*(?:號)?車(?:廂)?\s*)?([1-5])\s*-\s*(\d{1,2})$/);
    if (!joined) return '';
    car = [joined[0], joined[1] || joined[2]];
    seat = [joined[0], joined[2], joined[3]];
  }
  if (!car || !seat || Number(car[1]) !== Number(seat[1])) return '';
  const number = Number(car[1]), position = Number(seat[2]), limits = [0, 16, 14, 8, 14, 16];
  if (position < 1 || position > limits[number]) return '';
  return '第' + number + '車 ' + number + '-' + position;
}

// The supplied diagram places a passenger directly beneath each printed seat
// number. Repeated merged titles, aisles and grey staff seats are not people.
function tripFusenCandidatesFromTables_(tables, explicit) {
  const candidates = [], issues = [], routeIds = [], fusenTableIndices = [];
  let headerFound = false;
  tables.forEach(function (rows, sheetIndex) {
    const sheetLabel = tripText_(rows.sheetName), sheetRoute = tripFusenSheetRoute_(sheetLabel);
    const labelled = !!explicit || /福森號|福森座位|福勝號/.test(sheetLabel) || rows.slice(0, 5).some(function (row) {
      return row.some(function (cell) { return /福森號/.test(tripText_(cell)); });
    });
    let header = null;
    for (let rowIndex = 0; rowIndex < Math.min(rows.length, 30); rowIndex++) {
      const cells = rows[rowIndex] || [], keys = cells.map(tripRoomHeaderKey_);
      const names = cells.map(function (cell, column) { return tripRoomHeaderType_(cell) === 'name' ? column : -1; }).filter(function (column) { return column >= 0; });
      const combined = keys.findIndex(function (key) { return ['福森號車次', '福森號車號', '福森號座位', '福森座位', 'fusen'].includes(key); });
      const car = keys.findIndex(function (key) { return ['車廂', '車廂號', '車廂號碼', '福森號車廂', 'car', 'carriage'].includes(key) || (labelled && ['車號', '車次'].includes(key)); });
      const seat = keys.findIndex(function (key) { return ['座號', '座位', '座位號', '座位編號', '座位序號', 'seat'].includes(key); });
      if (names.length === 1 && (combined >= 0 || (labelled && car >= 0 && seat >= 0))) {
        header = { row: rowIndex, name: names[0], combined: combined, car: car, seat: seat,
          route: cells.findIndex(function (cell) { return tripRosterHeaderType_(cell) === 'route' || tripRoomHeaderKey_(cell) === '行程'; }),
          batch: cells.findIndex(function (cell) { return tripRosterHeaderType_(cell) === 'fusenCombo'; }) };
        break;
      }
    }
    const carAt = Object.create(null);
    if (!header && labelled) rows.slice(0, 30).forEach(function (row, rowIndex) {
      row.forEach(function (cell, column) {
        const match = tripText_(cell).normalize('NFKC').match(/^第\s*([1-5])\s*車(?:[｜|]|$)/);
        if (match) carAt[rowIndex + ',' + column] = Number(match[1]);
      });
    });
    if (!header && !Object.keys(carAt).length) return;
    headerFound = true; fusenTableIndices.push(sheetIndex);
    if (sheetRoute && !routeIds.includes(sheetRoute)) routeIds.push(sheetRoute);
    function append(rawName, routeId, vehicle, source) {
      if (!tripText_(rawName)) return;
      const name = tripRoomValue_(rawName);
      const reason = !name || /^\d+$/.test(name) ? 'invalid_name' : !TRIP_FUSEN_ROUTES.includes(routeId) ? 'invalid_fusen_route' : !vehicle ? 'invalid_fusen_seat' : '';
      if (reason) issues.push({ source: source, value: tripText_(rawName), reason: reason });
      else { candidates.push({ name: name, routeId: routeId, vehicle: vehicle, source: source }); if (!routeIds.includes(routeId)) routeIds.push(routeId); }
      if (candidates.length + issues.length > TRIP_ROOM_IMPORT_MAX_ASSIGNMENTS) throw new Error('Too many Fusen seats');
    }
    if (header) {
      for (let index = header.row + 1; index < rows.length; index++) {
        const row = rows[index] || [], rawName = row[header.name];
        if (!tripText_(rawName)) continue;
        const routeSupplied = header.route >= 0 && !!tripText_(row[header.route]);
        const batchSupplied = header.batch >= 0 && !!tripText_(row[header.batch]);
        let route = routeSupplied ? tripVehicleRoute_(row[header.route], header.batch >= 0 ? row[header.batch] : '') : '';
        let invalidScope = routeSupplied && !route;
        if (!route && header.batch >= 0) {
          const combo = tripRosterFusenCombo_(row[header.batch]);
          if (batchSupplied && !combo) invalidScope = true;
          if (!invalidScope) route = combo ? 'R01-' + combo : '';
        }
        if (!route && !invalidScope) route = sheetRoute;
        if (sheetRoute && route !== sheetRoute) route = '';
        const vehicle = header.combined >= 0 ? tripFusenValue_(row[header.combined]) : tripFusenValue_(row[header.car], row[header.seat]);
        append(rawName, route, vehicle, '工作表' + (sheetIndex + 1) + ' 第' + (index + 1) + '列');
      }
    } else rows.forEach(function (row, rowIndex) {
      row.forEach(function (cell, column) {
        const seat = tripText_(cell).normalize('NFKC').replace(/[－–—]/g, '-').replace(/\s+/g, '').match(/^([1-5])-(\d{1,2})$/);
        if (!seat) return;
        let car = null;
        for (let top = rowIndex - 1; top >= 0 && car === null; top--) {
          if (Object.prototype.hasOwnProperty.call(carAt, top + ',' + column)) car = carAt[top + ',' + column];
        }
        if (car === null) return;
        const name = (rows[rowIndex + 1] || [])[column];
        if (!tripText_(name) || /^(?:空位|管家席?|走道|小計|合計)$/.test(tripText_(name))) return;
        append(name, sheetRoute, tripFusenValue_('第' + car + '車', seat[0]),
          '工作表' + (sheetIndex + 1) + ' 第' + (rowIndex + 2) + '列 第' + (column + 1) + '欄');
      });
    });
  });
  return { headerFound: headerFound, candidates: candidates, issues: issues, routeIds: routeIds, fusenTableIndices: fusenTableIndices };
}

function tripFusenData_(ss) { return tripVehicleData_(ss, '福森號安排'); }

function tripFusenPlan_(ss, parsed) {
  const data = tripFusenData_(ss), issues = (parsed.issues || []).slice(), seats = Object.create(null), candidates = [];
  (parsed.candidates || []).forEach(function (candidate) {
    const vehicle = tripFusenValue_(candidate.vehicle), key = candidate.routeId + '\u0000' + vehicle;
    const reason = !TRIP_FUSEN_ROUTES.includes(candidate.routeId) ? 'invalid_fusen_route' : !vehicle ? 'invalid_fusen_seat' : seats[key] ? 'conflicting_fusen_seat' : '';
    if (reason) issues.push({ source: candidate.source, value: candidate.name, reason: reason });
    else { seats[key] = true; candidates.push(Object.assign({}, candidate, { vehicle: vehicle })); }
  });
  const projected = { getSheetByName: function (name) {
    if (name !== '乘車安排') return ss.getSheetByName(name);
    if (!data.sheet) return null;
    const rows = [TRIP_VEHICLE_HEADERS].concat(data.rows);
    return { getDataRange: function () { return { getDisplayValues: function () { return rows.map(function (row) { return row.slice(); }); },
      getFormulas: function () { return rows.map(function (row) { return row.map(function () { return ''; }); }); } }; } };
  } };
  return tripVehicleStart_(projected, '', { candidates: candidates, issues: issues, routeIds: parsed.routeIds || [] }, true);
}

function tripFusenIssueLines_(issues) {
  const labels = { invalid_fusen_route: '請明確填寫福森號第1或第2梯次', invalid_fusen_seat: '車廂與座號不一致或超出範圍',
    conflicting_fusen_seat: '同一梯次的座位重複', employee_not_found: '查無此人', ambiguous_employee: '同名或人員識別資料無法判定',
    employee_disabled: '人員已停用', route_mismatch: '不屬於這個福森號梯次', conflicting_vehicle: '同一人同一梯次重複安排' };
  return issues.slice(0, 6).map(function (issue) { return tripMessageText_(issue.value || issue.source, 60) + '：' + (labels[issue.reason] || '未匯入'); });
}

function tripFusenReply_(ss, access, routeIds) {
  const participant = tripTransportParticipant_(ss, access, routeIds);
  if (!participant) return '您福森號的車次為：尚未安排';
  const routes = routeIds.filter(function (id) { return participant.ownRoutes.includes(id) && (id === 'R01' || TRIP_FUSEN_ROUTES.includes(id)); });
  if (!routes.length) return '本行程未安排福森號車次。';
  const data = tripFusenData_(ss), sections = routes.map(function (routeId) {
    if (routeId === 'R01') return TRIP_FUSEN_PENDING;
    const rows = data.rows.filter(function (row) { return row[0] === participant.key && row[1] === routeId; });
    const row = rows.length === 1 && tripRoomNormalizeName_(rows[0][3]) === tripRoomNormalizeName_(participant.own[1]) ? rows[0] : null;
    const vehicle = row ? tripFusenValue_(row[2]) : '';
    const text = '您福森號的車次為：' + (vehicle || '尚未安排');
    return routes.length > 1 ? '【' + tripRouteLabel_(routeId) + '】\n' + text : text;
  });
  return sections.join('\n\n').slice(0, 3800);
}

function tripRailTime_(value, date1904) {
  const raw = tripText_(value).normalize('NFKC');
  if (!raw) return '';
  const pad = function (n) { return String(n).padStart(2, '0'); };
  if (/^\d+(?:\.\d+)?$/.test(raw)) {
    const serial = Number(raw);
    if (!Number.isFinite(serial) || serial < 0 || serial > 200000 || (!date1904 && Math.floor(serial) === 60)) return null;
    const timeOnly = serial < 1;
    const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, serial < 60 ? 31 : 30);
    const date = new Date(epoch + Math.round(serial * 86400) * 1000);
    const clock = pad(date.getUTCHours()) + ':' + pad(date.getUTCMinutes()) + (date.getUTCSeconds() ? ':' + pad(date.getUTCSeconds()) : '');
    return timeOnly ? clock : date.getUTCFullYear() + '-' + pad(date.getUTCMonth() + 1) + '-' + pad(date.getUTCDate()) + ' ' + clock;
  }
  const match = raw.match(/^(?:(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T])?(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!match || Number(match[4]) > 23 || Number(match[5]) > 59 || Number(match[6] || 0) > 59) return null;
  const clock = pad(Number(match[4])) + ':' + match[5] + (Number(match[6] || 0) ? ':' + match[6] : '');
  if (!match[1]) return clock;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (date.getUTCFullYear() !== Number(match[1]) || date.getUTCMonth() + 1 !== Number(match[2]) || date.getUTCDate() !== Number(match[3])) return null;
  return match[1] + '-' + pad(Number(match[2])) + '-' + pad(Number(match[3])) + ' ' + clock;
}

function tripRailLeg_(value) {
  const label = tripText_(value).normalize('NFKC').replace(/\s+/g, '').toLowerCase();
  if (!label) return '';
  if (['去程', '往程', 'outbound'].includes(label)) return '去程';
  if (['回程', '返程', 'return'].includes(label)) return '回程';
  return null;
}

function tripRailCar_(value) {
  const label = tripText_(value).normalize('NFKC').replace(/\s+/g, '');
  if (!label) return '';
  const match = label.match(/^(?:第)?(\d{1,2})(?:號?車(?:廂)?)?$/);
  return match && Number(match[1]) >= 1 && Number(match[1]) <= 12 ? String(Number(match[1])) : null;
}

function tripRailTrain_(value) {
  let text = tripRoomValue_(value).normalize('NFKC'), leg = '';
  const direction = text.match(/^(去程|回程)\s*/);
  if (direction) { leg = direction[1]; text = text.slice(direction[0].length); }
  text = text.replace(/班次$/, '').trim();
  return { vehicle: tripRoomValue_(text), leg: leg };
}

function tripRailOtherTable_(rows) {
  if (/桌次|車次|用餐|名單|報名|房號/.test(tripText_(rows.sheetName))) return true;
  return rows.slice(0, 8).some(function (row) { return row.some(function (cell) {
    return ['姓名', '員工編號', '員工ID', '桌次', '桌號', '車次', '車號', '房號'].includes(tripText_(cell));
  }); });
}

function tripRailDiagram_(rows, sheetIndex) {
  const candidates = [], issues = [], label = tripText_(rows.sheetName);
  const sheetTrain = label.match(/班次\s*(\d{1,5})/), carRow = rows[1] || [];
  const hasCars = carRow.some(function (cell) { return /車/.test(tripText_(cell)) && !!tripRailCar_(cell); });
  if (!sheetTrain || !hasCars) return null;
  const routeId = /A梯次/i.test(label) ? 'R01-AC' : /B梯次/i.test(label) ? 'R01-BD' : '';
  const leg = /回程/.test(label) ? '回程' : /去程|[AB]梯次/i.test(label) ? '去程' : '';
  rows.forEach(function (row, rowIndex) {
    if (rowIndex < 2) return;
    row.forEach(function (cell, column) {
      const seat = tripText_(cell).normalize('NFKC').toUpperCase();
      if (!/^\d{1,2}[A-E]$/.test(seat)) return;
      const rawName = tripText_(row[column + 1]);
      if (!rawName || /^(?:領隊|管家|司機|空位|服務員|工作人員)$/.test(rawName)) return;
      // The supplied return diagram puts the ticket-type marker 成人 in I3,
      // beside H3=1B. It belongs to the diagram's first seat/header row, not
      // the passenger list. Keep ordinary name tables and lower name rows
      // untouched so genuinely unknown passengers still block preview.
      if (rowIndex === 2 && /^(?:成人票?|兒童票?|孩童票?|敬老票?|愛心票?|票種|票別)$/.test(rawName)) return;
      const title = tripText_((rows[0] || [])[column]), train = title.match(/班次\s*(\d{1,5})/);
      const car = tripRailCar_(carRow[column]);
      if (!train || !car) return;
      const name = tripRoomValue_(rawName), clocks = [], pattern = /(?:^|\D)(\d{4})(?!\d)/g;
      let match;
      while ((match = pattern.exec(title)) !== null) clocks.push(match[1]);
      const clock = function (index) { return clocks[index] ? tripRailTime_(clocks[index].slice(0, 2) + ':' + clocks[index].slice(2)) || '' : ''; };
      const source = '工作表' + (sheetIndex + 1) + ' 第' + (rowIndex + 1) + '列 第' + (column + 2) + '欄';
      if (!name || /^\d+$/.test(name)) issues.push({ source: source, value: rawName, reason: 'invalid_name' });
      else candidates.push({ name: name, routeId: routeId, vehicle: train[1], car: car, seat: seat, leg: leg,
        departure: clock(0), arrival: clock(1), source: source });
    });
  });
  return { candidates: candidates, issues: issues };
}

function tripRailCandidatesFromTables_(tables) {
  const candidates = [], issues = [], railDiagramIndices = [];
  let headerFound = false;
  tables.forEach(function (rows, sheetIndex) {
    const diagram = tripRailDiagram_(rows, sheetIndex);
    if (diagram) {
      headerFound = true; railDiagramIndices.push(sheetIndex);
      Array.prototype.push.apply(candidates, diagram.candidates); Array.prototype.push.apply(issues, diagram.issues);
      if (candidates.length + issues.length > TRIP_ROOM_IMPORT_MAX_ASSIGNMENTS) throw new Error('Too many rail assignments');
      return;
    }
    let header = null;
    for (let r = 0; r < Math.min(rows.length, 30); r++) {
      const cells = rows[r] || [], types = cells.map(tripRosterHeaderType_);
      const names = types.map(function (type, c) { return type === 'name' ? c : -1; }).filter(function (c) { return c >= 0; });
      const train = cells.findIndex(function (value) { return ['高鐵車次', '高鐵班次', '高鐵車號', 'hsrtrain'].includes(tripRoomHeaderKey_(value)); });
      const seat = cells.findIndex(function (value) { return ['座位', '座位號', '座位號碼', '高鐵座位', '高鐵座位號'].includes(tripRoomHeaderKey_(value)); });
      const car = cells.findIndex(function (value) { return ['車廂', '車廂號', '車廂號碼'].includes(tripRoomHeaderKey_(value)); });
      const leg = cells.findIndex(function (value) { return ['去回程', '方向', '行向'].includes(tripRoomHeaderKey_(value)); });
      const departure = cells.findIndex(function (value) { return ['高鐵時間', '高鐵發車時間', '高鐵出發時間', '高鐵開車時間'].includes(tripRoomHeaderKey_(value)); });
      const arrival = cells.findIndex(function (value) { return ['抵達目的地時間', '高鐵抵達時間', '高鐵到達時間'].includes(tripRoomHeaderKey_(value)); });
      if (names.length === 1 && (train >= 0 || departure >= 0 || (car >= 0 && seat >= 0))) { header = { row: r, name: names[0], train: train, seat: seat, car: car, leg: leg, departure: departure, arrival: arrival,
        route: cells.findIndex(function (v, c) { return types[c] === 'route' || tripRoomHeaderKey_(v) === '行程'; }), batch: types.indexOf('fusenCombo') }; break; }
    }
    if (!header) return;
    headerFound = true;
    for (let r = header.row + 1; r < rows.length; r++) {
      const row = rows[r] || [], rawTrain = header.train >= 0 ? tripText_(row[header.train]) : '';
      const rawSeat = header.seat >= 0 ? tripText_(row[header.seat]) : '';
      const rawCar = header.car >= 0 ? tripText_(row[header.car]) : '';
      const rawLeg = header.leg >= 0 ? tripText_(row[header.leg]) : '';
      const rawDeparture = header.departure >= 0 ? tripText_(row[header.departure]) : '';
      const rawArrival = header.arrival >= 0 ? tripText_(row[header.arrival]) : '';
      if (![rawTrain, rawSeat, rawCar, rawDeparture, rawArrival].some(Boolean)) continue;
      const trainValue = tripRailTrain_(rawTrain), name = tripRoomValue_(row[header.name]), vehicle = trainValue.vehicle;
      const seat = rawSeat ? tripRoomValue_(rawSeat) : '';
      const car = tripRailCar_(rawCar), explicitLeg = tripRailLeg_(rawLeg), leg = explicitLeg || trainValue.leg;
      const departure = tripRailTime_(rawDeparture, rows.excelDate1904), arrival = tripRailTime_(rawArrival, rows.excelDate1904);
      const source = '工作表' + (sheetIndex + 1) + ' 第' + (r + 1) + '列';
      const rawRoute = header.route >= 0 ? tripText_(row[header.route]) : '';
      const routes = rawRoute ? tripEmployeeRouteIds_(tripRosterRoute_(rawRoute)) : [];
      const combo = header.batch >= 0 ? tripRosterFusenCombo_(row[header.batch]) : '';
      const leaves = (routes || []).filter(function (id) { return TRIP_FUSEN_ROUTES.includes(id); });
      let routeId = leaves[0] || '';
      let reason = !name ? 'invalid_name' : (rawTrain && !vehicle) || (rawSeat && !seat) || car === null || explicitLeg === null ||
        (explicitLeg && trainValue.leg && explicitLeg !== trainValue.leg) ? 'invalid_vehicle' :
        departure === null || arrival === null ? 'invalid_rail_time' :
        combo === null || (rawRoute && (!routes || !routes.some(function (id) { return id === 'R01' || TRIP_FUSEN_ROUTES.includes(id); }))) ? 'invalid_dining_route' : '';
      if (combo) {
        if (routeId && routeId !== 'R01-' + combo) reason = 'invalid_dining_route';
        routeId = 'R01-' + combo;
      }
      if (reason) issues.push({ source: source, value: name || tripText_(row[header.name]), reason: reason });
      else candidates.push({ name: name, routeId: routeId, vehicle: vehicle, seat: seat, car: car, leg: leg, departure: departure, arrival: arrival, source: source });
      if (candidates.length + issues.length > TRIP_ROOM_IMPORT_MAX_ASSIGNMENTS) throw new Error('Too many rail assignments');
    }
  });
  return { headerFound: headerFound, candidates: candidates, issues: issues, railDiagramIndices: railDiagramIndices, diagramFound: railDiagramIndices.length > 0 };
}

function tripRailPlan_(ss, parsed) {
  const employees = tripEmployees_(ss).rows, names = Object.create(null), keys = Object.create(null), selected = Object.create(null);
  const previous = tripVehicleData_(ss, '高鐵安排').rows;
  const configured = tripDiningRoutes_(ss).map(function (r) { return r.id; });
  const issues = (parsed.issues || []).slice();
  employees.forEach(function (row) {
    const name = tripRoomNormalizeName_(row[1]), key = tripParticipantKey_(row);
    if (!names[name]) names[name] = [];
    names[name].push(row); if (key) keys[key] = (keys[key] || 0) + 1;
  });
  (parsed.candidates || []).forEach(function (candidate) {
    const matches = names[tripRoomNormalizeName_(candidate.name)] || [], row = matches[0], key = row && tripParticipantKey_(row);
    const routes = row && tripEmployeeRouteIds_(row[2]);
    const leaves = (routes || []).filter(function (id) { return TRIP_FUSEN_ROUTES.includes(id); });
    const routeId = tripText_(candidate.routeId) || (leaves.length === 1 ? leaves[0] : '');
    const trainValue = tripRailTrain_(candidate.vehicle), vehicle = trainValue.vehicle;
    const seat = tripText_(candidate.seat) ? tripRoomValue_(candidate.seat) : '';
    const car = tripRailCar_(candidate.car), requestedLeg = tripRailLeg_(candidate.leg);
    let leg = requestedLeg || trainValue.leg;
    const departure = tripRailTime_(candidate.departure), arrival = tripRailTime_(candidate.arrival);
    const ownPrevious = previous.filter(function (r) { return r[0] === key && r[1] === routeId; });
    if (!leg) {
      const supplied = (parsed.candidates || []).filter(function (item) {
        return tripRoomNormalizeName_(item.name) === tripRoomNormalizeName_(candidate.name) &&
          (tripRailLeg_(item.leg) || tripRailTrain_(item.vehicle).leg) && (!vehicle || tripRailTrain_(item.vehicle).vehicle === vehicle);
      }).map(function (item) { return tripRailLeg_(item.leg) || tripRailTrain_(item.vehicle).leg; });
      const unique = Array.from(new Set(supplied));
      if (unique.length === 1) leg = unique[0];
      else if (!unique.length && ownPrevious.length === 1) leg = tripRailLeg_(ownPrevious[0][8]) || '';
      else if (!unique.length && vehicle) {
        const sameTrain = ownPrevious.filter(function (r) { return tripText_(r[2]) === vehicle; });
        if (sameTrain.length === 1) leg = tripRailLeg_(sameTrain[0][8]) || '';
      }
    }
    let reason = !matches.length ? 'employee_not_found' : matches.length !== 1 || !key || keys[key] !== 1 ? 'ambiguous_employee' :
      tripText_(row[4]) !== '啟用' ? 'employee_disabled' : leaves.length !== 1 ? 'invalid_dining_route' :
      !leaves.includes(routeId) || !configured.includes(routeId) ? 'route_mismatch' :
      (tripText_(candidate.vehicle) && !vehicle) || (tripText_(candidate.seat) && !seat) || car === null || requestedLeg === null ||
        (requestedLeg && trainValue.leg && requestedLeg !== trainValue.leg) ? 'invalid_vehicle' :
      departure === null || arrival === null ? 'invalid_rail_time' : !vehicle && !seat && !car && !departure && !arrival ? 'invalid_vehicle' :
      !leg && ownPrevious.length > 1 ? 'conflicting_vehicle' : '';
    const assignmentKey = routeId + '\u0000' + key + '\u0000' + leg;
    let existing = ownPrevious.filter(function (r) { return (tripRailLeg_(r[8]) || '') === leg; });
    if (!existing.length && leg === '去程') existing = ownPrevious.filter(function (r) { return !tripRailLeg_(r[8]); });
    if (!reason && existing.length > 1) reason = 'conflicting_vehicle';
    if (reason) { issues.push({ source: candidate.source, value: candidate.name, reason: reason }); return; }
    const prior = existing[0] || [];
    if (!selected[assignmentKey]) selected[assignmentKey] = { participantKey: key, name: tripText_(row[1]), routeId: routeId,
      vehicle: tripText_(prior[2]), seat: tripText_(prior[4]), departure: tripText_(prior[5]), arrival: tripText_(prior[6]),
      car: tripText_(prior[7]), leg: leg, supplied: Object.create(null) };
    const entry = selected[assignmentKey], values = { vehicle: vehicle, seat: seat, departure: departure, arrival: arrival, car: car };
    Object.keys(values).forEach(function (field) {
      if (!values[field]) return;
      if (entry.supplied[field] && entry[field] !== values[field]) {
        issues.push({ source: candidate.source, value: candidate.name, reason: 'conflicting_vehicle' });
      } else { entry[field] = values[field]; entry.supplied[field] = true; }
    });
  });
  const assignments = Object.keys(selected).map(function (key) {
    const a = selected[key]; return { participantKey: a.participantKey, name: a.name, routeId: a.routeId,
      vehicle: a.vehicle, seat: a.seat, departure: a.departure, arrival: a.arrival, car: a.car, leg: a.leg };
  });
  return { assignments: assignments, issues: issues, routeIds: TRIP_FUSEN_ROUTES.filter(function (id) {
    return assignments.some(function (a) { return a.routeId === id; });
  }) };
}

function tripVehicleRoute_(value, batch) {
  const label = tripText_(value).normalize('NFKC').replace(/\s+/g, '')
    .replace(/\(\d+人\)$/, '');
  let route = tripRosterRoute_(label);
  const combo = tripRosterFusenCombo_(batch);
  if (combo === null || !route || route.indexOf(',') >= 0) return '';
  if (combo) {
    if (route === 'R01') route = 'R01-' + combo;
    else if (route !== 'R01-' + combo) return '';
  }
  return TRIP_FUSEN_ROUTES.concat(['R02']).includes(route) ? route : '';
}

function tripVehicleHeader_(value) {
  const label = tripText_(value).normalize('NFKC').replace(/\s+/g, '').replace(/\(\d+人\)$/, '');
  return /^(?:(?:第)?(?:\d{1,3}|[一二三四五六七八九十百]{1,4})|[A-Za-z]{1,3}\d{1,3})(?:-\d{1,3})?(?:號)?車$/.test(label)
    ? tripRoomValue_(label) : '';
}

function tripVehicleSheetRoute_(name) {
  const label = tripText_(name).normalize('NFKC').replace(/\s+/g, '');
  return tripDiningSheetScope_({ sheetName: label }) === 'R02' || /^(?:台中南投|南投台中)(?:行程|旅遊|車次|用車|乘車|$)/.test(label) ? 'R02' : '';
}

function tripVehicleCandidatesFromTables_(tables) {
  const candidates = [], issues = [], routeIds = [], vehicleTableIndices = [], vehicleRegions = [];
  let headerFound = false;
  tables.forEach(function (rows, sheetIndex) {
    let header = null;
    for (let rowIndex = 0; rowIndex < Math.min(rows.length, 30); rowIndex++) {
      const cells = rows[rowIndex] || [], types = cells.map(tripRoomHeaderKey_);
      const names = types.map(function (value, column) { return tripRoomHeaderType_(cells[column]) === 'name' ? column : -1; }).filter(function (i) { return i >= 0; });
      const vehicle = types.findIndex(function (key) { return ['車次', '車號', '乘車車次', '班次', 'vehicle', 'coach'].includes(key); });
      if (names.length === 1 && vehicle >= 0) {
        const route = types.findIndex(function (key, column) { return key === '行程' || tripRosterHeaderType_(cells[column]) === 'route'; });
        const batch = types.findIndex(function (_, column) { return tripRosterHeaderType_(cells[column]) === 'fusenCombo'; });
        header = { row: rowIndex, name: names[0], vehicle: vehicle, route: route, batch: batch }; break;
      }
      if (['人數', '乘車人數', '序號', '編號', '車次', '車號'].includes(types[0]) && cells.slice(1).some(function (value) {
        return !!tripVehicleHeader_(value);
      })) { header = { row: rowIndex, horizontal: true }; break; }
    }
    if (!header) return;
    headerFound = true; vehicleTableIndices.push(sheetIndex);
    const regionColumns = header.horizontal ? (rows[header.row] || []).slice(0, TRIP_ROOM_IMPORT_MAX_COLUMNS).map(function (value, column) {
      return column > 0 && tripVehicleHeader_(value) ? column : -1;
    }).filter(function (column) { return column >= 0; }) : [header.vehicle];
    vehicleRegions.push({ sheetIndex: sheetIndex, columns: regionColumns, headerRow: header.row });
    let defaultRoute = tripVehicleSheetRoute_(rows.sheetName);
    for (let i = 0; i < header.row; i++) {
      const row = rows[i] || [], key = tripRoomHeaderKey_(row[0]);
      if (['行程', '路線', '路線id', '參加方案'].includes(key) && tripText_(row[1])) defaultRoute = tripVehicleRoute_(row[1]);
    }
    const columns = Object.create(null), seenVehicles = Object.create(null);
    if (header.horizontal) {
      (rows[header.row] || []).slice(1, TRIP_ROOM_IMPORT_MAX_COLUMNS).forEach(function (rawVehicle, offset) {
        const vehicle = tripVehicleHeader_(rawVehicle);
        if (!vehicle) return;
        const column = offset + 1;
        let routeId = '';
        for (let i = header.row - 1; i >= 0 && !routeId; i--) routeId = tripVehicleRoute_((rows[i] || [])[column]);
        if (!routeId) routeId = defaultRoute;
        const reason = !vehicle ? 'invalid_vehicle' : !routeId ? 'invalid_vehicle_route' : '';
        if (reason) {
          issues.push({ source: '工作表' + (sheetIndex + 1) + ' 第' + (column + 1) + '欄', value: tripText_(rawVehicle), reason: reason });
          return;
        }
        const key = routeId + '\u0000' + vehicle;
        if (seenVehicles[key]) seenVehicles[key].duplicate = true;
        const entry = { routeId: routeId, vehicle: vehicle, duplicate: !!seenVehicles[key] };
        columns[column] = entry;
        if (!seenVehicles[key]) seenVehicles[key] = entry;
        if (!routeIds.includes(routeId)) routeIds.push(routeId);
      });
    }
    for (let i = header.row + 1; i < rows.length; i++) {
      const row = rows[i] || [], source = '工作表' + (sheetIndex + 1) + ' 第' + (i + 1) + '列';
      if (header.horizontal && ['合計', '總計', '人數', '備註'].includes(tripRoomHeaderKey_(row[0]))) continue;
      function append(rawName, routeId, rawVehicle, duplicate) {
        if (!tripText_(rawName)) return;
        const name = tripRoomValue_(rawName), vehicle = tripRoomValue_(rawVehicle);
        const reason = !name || /^\d+$/.test(name) ? 'invalid_name' : !routeId ? 'invalid_vehicle_route' :
          !vehicle ? 'invalid_vehicle' : duplicate ? 'duplicate_vehicle_header' : '';
        if (reason) issues.push({ source: source, value: tripText_(rawName), reason: reason });
        else {
          candidates.push({ name: name, routeId: routeId, vehicle: vehicle, source: source });
          if (!routeIds.includes(routeId)) routeIds.push(routeId);
        }
        if (candidates.length + issues.length > TRIP_ROOM_IMPORT_MAX_ASSIGNMENTS) throw new Error('Too many vehicle rows');
      }
      if (header.horizontal) Object.keys(columns).forEach(function (column) {
        const entry = columns[column]; append(row[Number(column)], entry.routeId, entry.vehicle, entry.duplicate);
      });
      else {
        if (!tripText_(row[header.name]) && !tripText_(row[header.vehicle])) continue;
        const routeId = header.route >= 0 ? tripVehicleRoute_(row[header.route], header.batch >= 0 ? row[header.batch] : '') : defaultRoute;
        append(row[header.name], routeId, row[header.vehicle], false);
      }
    }
  });
  return { headerFound: headerFound, candidates: candidates, issues: issues, routeIds: routeIds,
    vehicleTableIndices: vehicleTableIndices, vehicleRegions: vehicleRegions };
}

function tripVehicleData_(ss, sheetName) {
  const headers = sheetName === '高鐵安排' ? TRIP_RAIL_HEADERS : sheetName === '福森號安排' ? TRIP_FUSEN_HEADERS : TRIP_VEHICLE_HEADERS;
  const sheet = ss.getSheetByName(sheetName || '乘車安排');
  if (!sheet) return { sheet: null, rows: [], snapshot: 'missing' };
  const range = sheet.getDataRange(), displayed = range.getDisplayValues(), formulas = range.getFormulas();
  if (headers.some(function (header, i) { return tripText_((displayed[0] || [])[i]) !== header &&
      !(sheetName === '高鐵安排' && i >= 4 && !tripText_((displayed[0] || [])[i])); }) ||
      formulas.some(function (row) { return row.some(function (value) { return !!value; }); })) throw new Error('Invalid vehicle schema');
  const rows = displayed.slice(1).map(function (row) { return headers.map(function (_, i) { return tripText_(row[i]); }); });
  while (rows.length && !rows[rows.length - 1].some(Boolean)) rows.pop();
  return { sheet: sheet, rows: rows, snapshot: tripDigest_(JSON.stringify(rows)) };
}

function tripVehicleIssueLines_(issues) {
  const labels = { invalid_name: '姓名格式錯誤', invalid_vehicle: '車次格式錯誤', invalid_vehicle_route: '請明確填寫行程及福森號梯次',
    duplicate_vehicle_header: '同一行程的車號欄位重複', employee_not_found: '查無此人', ambiguous_employee: '同名或人員識別資料無法判定',
    employee_disabled: '人員已停用', route_mismatch: '不屬於這個行程', conflicting_vehicle: '同一人同一行程重複安排車次' };
  return issues.slice(0, 6).map(function (issue) {
    return tripMessageText_(issue.value || issue.source, 60) + '：' + (labels[issue.reason] || '未匯入');
  });
}

function tripVehicleStart_(ss, ownerHash, parsed, planOnly) {
  const data = tripVehicleData_(ss), employees = tripEmployees_(ss).rows;
  const allowed = tripDiningRoutes_(ss).map(function (route) { return route.id; });
  const names = Object.create(null), keys = Object.create(null), selected = Object.create(null);
  employees.forEach(function (row) {
    const name = tripRoomNormalizeName_(row[1]), key = tripParticipantKey_(row);
    if (!names[name]) names[name] = [];
    names[name].push(row);
    if (key) keys[key] = (keys[key] || 0) + 1;
  });
  const issues = (parsed.issues || []).slice();
  (parsed.candidates || []).forEach(function (candidate) {
    const matches = names[tripRoomNormalizeName_(candidate.name)] || [], row = matches[0];
    const key = row && tripParticipantKey_(row), routes = row && tripEmployeeRouteIds_(row[2]);
    const reason = !allowed.includes(candidate.routeId) ? 'invalid_vehicle_route' : !matches.length ? 'employee_not_found' :
      matches.length !== 1 || !key || keys[key] !== 1 ? 'ambiguous_employee' : tripText_(row[4]) !== '啟用' ? 'employee_disabled' :
      !routes || !routes.includes(candidate.routeId) ? 'route_mismatch' : !tripRoomValue_(candidate.vehicle) ? 'invalid_vehicle' : '';
    if (reason) { issues.push({ source: candidate.source, value: candidate.name, reason: reason }); return; }
    const assignmentKey = candidate.routeId + '\u0000' + key;
    if (selected[assignmentKey]) {
      selected[assignmentKey].conflict = true;
      issues.push({ source: candidate.source, value: candidate.name, reason: 'conflicting_vehicle' });
      return;
    }
    selected[assignmentKey] = { participantKey: key, name: tripText_(row[1]), routeId: candidate.routeId, vehicle: tripRoomValue_(candidate.vehicle) };
  });
  const assignments = Object.keys(selected).filter(function (key) { return !selected[key].conflict; }).map(function (key) { return selected[key]; });
  const routeIds = allowed.filter(function (routeId) { return assignments.some(function (a) { return a.routeId === routeId; }); });
  const previous = data.rows.filter(function (row) { return routeIds.includes(row[1]); });
  const retained = data.rows.filter(function (row) { return !routeIds.includes(row[1]) && row.some(Boolean); }).length;
  const removed = previous.filter(function (row) { return !assignments.some(function (a) { return a.routeId === row[1] && a.participantKey === row[0]; }); }).length;
  if (planOnly) return { assignments: assignments, routeIds: routeIds, issues: issues,
    previousCount: previous.length, removedCount: removed };
  const vehicleCounts = Object.create(null);
  assignments.forEach(function (a) { const key = tripRouteLabel_(a.routeId) + '｜' + a.vehicle; vehicleCounts[key] = (vehicleCounts[key] || 0) + 1; });
  const skippedRoutes = (parsed.routeIds || []).filter(function (id) { return !routeIds.includes(id); });
  const lines = ['車次匯入預覽', '確認後將取代下列行程的整份原車次；其他行程保留。',
    routeIds.map(tripRouteLabel_).join('、') || '沒有可更新的行程',
    '原安排 ' + previous.length + ' 筆 → 新安排 ' + assignments.length + ' 筆',
    '未匹配／未匯入 ' + issues.length + ' 筆；移除原安排 ' + removed + ' 筆；其他行程保留 ' + retained + ' 筆',
    ...Object.keys(vehicleCounts).slice(0, 30).map(function (key) { return key + '：' + vehicleCounts[key] + ' 人'; })];
  if (skippedRoutes.length) lines.push('以下行程沒有可配對名單，原車次保留：' + skippedRoutes.map(tripRouteLabel_).join('、'));
  lines.push('', ...assignments.slice(0, 8).map(function (a) { return a.name + ' → ' + tripRouteLabel_(a.routeId) + ' ' + a.vehicle; }));
  if (issues.length) lines.push('', ...tripVehicleIssueLines_(issues));
  if (!assignments.length) return { success: true, status: 'no_rows', kind: 'vehicle', summary: ['沒有可寫入的車次；原安排保持不變。', ...lines].join('\n').slice(0, 1800),
    matchedCount: 0, issueCount: issues.length, issues: issues.slice(0, 100) };
  const importId = tripRoomCacheSave_(ownerHash, assignments, 'vehicle', { stage: 'preview', routeIds: routeIds,
    vehicleSnapshot: data.snapshot, employeeSnapshot: tripDiningEmployeeSnapshot_(employees) });
  if (!importId) return tripStatus_('preview_too_large');
  return { success: true, status: 'preview', kind: 'vehicle', importId: importId, canConfirm: true,
    expiresInSeconds: TRIP_ROOM_IMPORT_TTL_SECONDS, summary: lines.join('\n').slice(0, 1800),
    matchedCount: assignments.length, issueCount: issues.length, routeIds: routeIds, previousCount: previous.length,
    removedCount: removed, issues: issues.slice(0, 100) };
}

function tripVehicleConfirmSaved_(ss, saved, importId) {
  const meta = saved.metadata, allowed = tripDiningRoutes_(ss).map(function (route) { return route.id; });
  if (!meta || meta.stage !== 'preview' || !Array.isArray(meta.routeIds) || !meta.routeIds.length ||
      meta.routeIds.length > 3 || new Set(meta.routeIds).size !== meta.routeIds.length ||
      meta.routeIds.some(function (id) { return !TRIP_FUSEN_ROUTES.concat(['R02']).includes(id); }) || !saved.assignments.length ||
      saved.assignments.length > TRIP_ROOM_IMPORT_MAX_ASSIGNMENTS) return tripStatus_('invalid_request');
  if (meta.routeIds.some(function (id) { return !allowed.includes(id); })) return tripStatus_('stale');
  const data = tripVehicleData_(ss), employees = tripEmployees_(ss).rows;
  if (data.snapshot !== meta.vehicleSnapshot || tripDiningEmployeeSnapshot_(employees) !== meta.employeeSnapshot) return tripStatus_('stale');
  const seen = Object.create(null), replacement = [];
  for (let i = 0; i < saved.assignments.length; i++) {
    const a = saved.assignments[i], matches = employees.filter(function (row) { return tripParticipantKey_(row) === a.participantKey; });
    const row = matches[0], routes = row && tripEmployeeRouteIds_(row[2]), key = a.routeId + '\u0000' + a.participantKey;
    if (!meta.routeIds.includes(a.routeId) || matches.length !== 1 || tripText_(row[1]) !== a.name || tripText_(row[4]) !== '啟用' ||
        !routes || !routes.includes(a.routeId) || seen[key] || !tripRoomValue_(a.vehicle) || tripRoomValue_(a.vehicle) !== a.vehicle) return tripStatus_('stale');
    seen[key] = true; replacement.push([a.participantKey, a.routeId, a.vehicle, a.name]);
  }
  if (meta.routeIds.some(function (routeId) { return !replacement.some(function (row) { return row[1] === routeId; }); })) return tripStatus_('invalid_request');
  const kept = data.rows.filter(function (row) { return !meta.routeIds.includes(row[1]) && row.some(Boolean); });
  const rows = [TRIP_VEHICLE_HEADERS].concat(kept, replacement), oldHeight = data.rows.length + 1;
  while (rows.length < oldHeight) rows.push(['', '', '', '']);
  const sheet = data.sheet || ss.insertSheet('乘車安排');
  try {
    if (rows.length > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), rows.length - sheet.getMaxRows());
    sheet.getRange(1, 1, rows.length, TRIP_VEHICLE_HEADERS.length).setValues(rows);
  } catch (error) { if (!data.sheet) ss.deleteSheet(sheet); throw error; }
  SpreadsheetApp.flush();
  CacheService.getScriptCache().remove(tripRoomImportKey_(importId));
  return { success: true, status: 'ok', kind: 'vehicle', updatedCount: replacement.length,
    summary: '已更新 ' + replacement.length + ' 筆乘車安排。其他行程的車次保留。' };
}

function tripTransportParticipant_(ss, access, routeIds) {
  if (!access || access.status !== 'approved' || !access.employee || !Array.isArray(routeIds)) return null;
  const employees = tripEmployees_(ss).rows;
  const ownRows = employees.filter(function (row) {
    return access.employee.id ? tripEmployeeId_(row[0]) === access.employee.id :
      !tripEmployeeId_(row[0]) && tripRoomNormalizeName_(row[1]) === tripRoomNormalizeName_(access.employee.name);
  });
  if (ownRows.length !== 1 || tripText_(ownRows[0][4]) !== '啟用') return null;
  const own = ownRows[0], key = tripParticipantKey_(own), ownRoutes = tripEmployeeRouteIds_(own[2]);
  if (!key || !ownRoutes || employees.filter(function (row) { return tripParticipantKey_(row) === key; }).length !== 1) return null;
  return { own: own, key: key, ownRoutes: ownRoutes };
}

function tripVehicleReply_(ss, access, routeIds) {
  const participant = tripTransportParticipant_(ss, access, routeIds);
  if (!participant) return '您的車次尚未安排。';
  const data = tripVehicleData_(ss), own = participant.own, key = participant.key, ownRoutes = participant.ownRoutes;
  const sections = [];
  (routeIds || []).forEach(function (routeId) {
    if (!ownRoutes.includes(routeId)) return;
    if (routeId === 'R01') { sections.push(TRIP_FUSEN_PENDING); return; }
    if (!TRIP_FUSEN_ROUTES.concat(['R02']).includes(routeId)) return;
    const routeRows = data.rows.filter(function (row) { return row[1] === routeId; });
    const assignments = routeRows.filter(function (row) { return row[0] === key; });
    let vehicle = '';
    if (routeRows.length) {
      if (assignments.length === 1 && tripRoomNormalizeName_(assignments[0][3]) === tripRoomNormalizeName_(own[1])) vehicle = tripRoomValue_(assignments[0][2]);
    } else if (ownRoutes.length === 1) vehicle = tripRoomValue_(own[6]);
    const vehicleLabel = TRIP_FUSEN_ROUTES.includes(routeId) ? '您抵達嘉義的遊覽車車次為：' : '您的行程車次為：';
    let text = vehicleLabel + (vehicle || '尚未安排');
    if (routeIds.length > 1) text = '【' + tripRouteLabel_(routeId) + '】\n' + text;
    sections.push(text);
  });
  return sections.join('\n\n').slice(0, 3800) || '您的車次尚未安排。';
}

function tripRailReply_(ss, access, routeIds) {
  const participant = tripTransportParticipant_(ss, access, routeIds);
  if (!participant) return '您的高鐵車次尚未安排。';
  const own = participant.own, key = participant.key, ownRoutes = participant.ownRoutes;
  const railRoutes = routeIds.filter(function (id) { return ownRoutes.includes(id) && (id === 'R01' || TRIP_FUSEN_ROUTES.includes(id)); });
  if (!railRoutes.length) return '本行程未安排高鐵車次。';
  const rail = railRoutes.some(function (id) { return TRIP_FUSEN_ROUTES.includes(id); }) ? tripVehicleData_(ss, '高鐵安排') : { rows: [] };
  const sections = railRoutes.map(function (routeId) {
    if (routeId === 'R01') return TRIP_FUSEN_PENDING;
    const trains = rail.rows.filter(function (row) { return row[0] === key && row[1] === routeId; });
    const seen = Object.create(null);
    const valid = trains.length && trains.every(function (row) {
      const leg = tripRailLeg_(row[8]) || tripRailTrain_(row[2]).leg;
      if (leg === null || seen[leg] || tripRoomNormalizeName_(row[3]) !== tripRoomNormalizeName_(own[1])) return false;
      seen[leg] = true; return true;
    });
    let lines = [];
    if (valid) trains.slice().sort(function (a, b) {
      return ((tripRailLeg_(a[8]) || tripRailTrain_(a[2]).leg) === '回程' ? 1 : 0) -
        ((tripRailLeg_(b[8]) || tripRailTrain_(b[2]).leg) === '回程' ? 1 : 0);
    }).forEach(function (train) {
      const trainValue = tripRailTrain_(train[2]), pieces = [], vehicle = tripMessageText_(trainValue.vehicle, 100), car = tripRailCar_(train[7]), seat = tripMessageText_(train[4], 100);
      if (vehicle) pieces.push((tripRailLeg_(train[8]) || trainValue.leg || '') + vehicle + '班次');
      if (car) pieces.push('第' + car + '車廂');
      if (seat) pieces.push('座位' + seat);
      if (!vehicle && !car && !seat) {
        if (tripText_(train[5])) pieces.push('高鐵時間：' + tripMessageText_(train[5], 100));
        if (tripText_(train[6])) pieces.push('抵達目的地時間：' + tripMessageText_(train[6], 100));
      }
      if (pieces.length) lines.push(pieces.join(' / '));
    });
    let text = '高鐵車次為：' + (lines.length ? lines.join('\n') : '尚未安排');
    if (routeIds.length > 1) text = '【' + tripRouteLabel_(routeId) + '】\n' + text;
    return text;
  });
  return (tripMessageText_(own[1], 100) + '\n' + sections.join('\n\n')).slice(0, 3800);
}
