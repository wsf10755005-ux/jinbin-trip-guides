const TABLE_PLACEHOLDERS = {"/images/table-black.png":"iVBORw0KGgoAAAANSUhEUgAAAyAAAAJYCAIAAAAVFBUnAAAFi0lEQVR4nO3BAQ0AAADCoPdPbQ43oAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIBXA/yTAAFLZiwOAAAAAElFTkSuQmCC","/images/table-white.png":"iVBORw0KGgoAAAANSUhEUgAAAyAAAAJYCAIAAAAVFBUnAAAKqElEQVR4nO3WQQkAMAzAwPo3vZoIDMqdgjwzDwCA1PwOAAC4xmABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAzGABAMQMFgBAbAFY5E9dFFEQ0wAAAABJRU5ErkJggg=="};
const HELP = '請輸入全名，如:王少甫';
const BIND_SUCCESS = '綁定成功！\n\n本次兩方案集合地點都在「金賓汽車頂湖廠」\nhttps://share.google/D0maFrCaCc2iNcHVA\n\n請點選下方選單查詢行程、車次、桌次或旅遊攻略。';
const FUSEN_RICH_MENU_ID = 'richmenu-9664a7bac3775f4da3ba0ad127b3332b';
const STANDARD_RICH_MENU_ID = 'richmenu-84cce62bcad0e047c49958145c5018f8';
const FUSEN_MENU_BUILD = 'fusen-seat-20261222';
const FUSEN_MENU_ASSET_URL = 'https://wsf10755005-ux.github.io/jinbin-trip-guides/assets/rich-menu-six.png?v=fusen-seat-20261222';
const FUSEN_MENU_IMAGE_SHA256 = '9db8322caa7ed04bc89f4599f161d4e67aaadb8dc72df6cd4580516974ce9b50';
let fusenMenuReady;
let menuAccountReady;
let transportDefaultVerified = false;
const FUSEN_ASSIGNMENT_PENDING = '福森號梯次尚未設定，請聯絡旅遊承辦人。';
const RETRY = '目前無法取得行程，請稍後再試。';
const NAME_REQUIRED = '請先綁定帳號才能查詢喔～';
const TRIP_UNAVAILABLE = '查無此人，請重新輸入';
const USAGE_HELP_TEXT = '此為機器人的使用方法，如若還有問題可以留言，或是撥打電話:0928955328，稍後會有專員回復您。';
const MAX_TEXT_LENGTH = 4999;
const ROOM_FILE_MAX_BYTES = 3 * 1024 * 1024;
const ROOM_ADMIN_ONLY = '此功能僅限管理員使用。';
const ROOM_FILE_ACK = '已收到檔案，正在整理資料。完成後會再傳送預覽。';
const ROOM_FILE_TYPES = new Set(['.xlsx', '.csv']);
// Best-effort deduplication within this Worker isolate. Apps Script must also
// enforce one binding per LINE user under LockService for cross-isolate races.
const recentEvents = new Map();

class EmployeeApiError extends Error {
  constructor(code, details = {}) {
    super(code);
    this.code = code;
    this.details = details;
  }
}

export default {
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname.startsWith('/admin/')) return handleAdminRequest(request, env);
    const placeholder = TABLE_PLACEHOLDERS[new URL(request.url).pathname];
    if (request.method === 'GET' && placeholder) {
      return new Response(Uint8Array.from(atob(placeholder), c => c.charCodeAt(0)), {
        headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' }
      });
    }
    if (request.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });
    const body = await request.text();
    if (!await validSignature(body, request.headers.get('x-line-signature'), env.LINE_CHANNEL_SECRET)) {
      console.error('LINE signature verification failed');
      return new Response('Unauthorized', { status: 401 });
    }
    let data;
    try { data = JSON.parse(body); } catch { return new Response('Bad Request', { status: 400 }); }
    if (!Array.isArray(data.events)) return new Response('Bad Request', { status: 400 });
    if (data.events.length === 0) return new Response('OK');
    if (!env.LINE_CHANNEL_ACCESS_TOKEN) {
      console.error('Missing LINE_CHANNEL_ACCESS_TOKEN');
      return new Response('Service Unavailable', { status: 503 });
    }
    // Start promptly, acknowledge the webhook, and keep work alive for the reply.
    const work = Promise.allSettled(data.events.map(event => handleEvent(event, env)));
    if (ctx?.waitUntil) ctx.waitUntil(work);
    else await work;
    return new Response('OK');
  },

  async scheduled(controller, env, ctx) {
    const work = Promise.all([
      deliverReminders(env).catch(error => logApiError('Reminder run failed', error)),
      refreshTransportMenus(env).catch(error => logApiError('Transport menu refresh failed', error))
    ]);
    if (ctx?.waitUntil) ctx.waitUntil(work);
    else await work;
  }
};

async function validSignature(body, signature, secret) {
  if (!signature || !secret) return false;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const digest = await crypto.subtle.sign('HMAC', key, encoder.encode(body));
  const expected = btoa(String.fromCharCode(...new Uint8Array(digest)));
  if (signature.length !== expected.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i++) difference |= signature.charCodeAt(i) ^ expected.charCodeAt(i);
  return difference === 0;
}

async function handleEvent(event, env) {
  if (!['follow', 'message', 'postback'].includes(event.type) ||
      (event.type === 'message' && !['text', 'file'].includes(event.message?.type)) ||
      !event.replyToken || event.mode === 'standby') return;
  const now = Date.now();
  for (const [key, expires] of recentEvents) if (expires <= now) recentEvents.delete(key);
  const eventKey = event.webhookEventId || event.replyToken;
  if (recentEvents.has(eventKey)) return;
  recentEvents.set(eventKey, now + 20 * 60 * 1000);
  if (recentEvents.size > 5000) recentEvents.delete(recentEvents.keys().next().value);
  // New-friend greeting is managed in LINE Official Account Manager.
  // Only synchronize the appropriate menu here; do not send a second greeting.
  if (event.type === 'follow') {
    if (event.source?.type === 'user' && event.source.userId && env.APPS_SCRIPT_URL && env.API_SECRET) {
      try { await syncGuideMenu(event.source.userId, env, undefined, now + 29000); }
      catch (error) { logApiError('Guide menu sync failed', error); }
    }
    return;
  }
  if (event.type === 'message' && event.message?.type === 'file') {
    await handleRoomFileEvent(event, env, now);
    return;
  }
  let text;
  const menuContext = {};
  const requestText = event.type === 'postback' ? (event.postback?.data || '') :
    typeof event.message?.text === 'string' ? event.message.text.trim() : '';
  const importConfirmation = /^room-import:confirm:[A-Za-z0-9_-]{16,80}$/.test(requestText);
  const menuRepairRequest = ['更新選單', '修復選單'].includes(requestText);
  const importRequest = /^(?:room-import:|dining-import:|房號批次更新(?:\s|$)|福森號車次匯入$|匯入福森號車次$)/u.test(requestText);
  try {
    text = event.source?.type !== 'user' || !event.source.userId
      ? '為保護個人資料，請在官方帳號的一對一聊天室查詢行程。'
      : await buildReply(requestText, event.source.userId, env, now + (menuRepairRequest ? 23000 : importConfirmation ? 26000 : 18000), menuContext);
  } catch (error) {
    // Never log request bodies, API responses, names, user IDs, tokens or URLs.
    const code = logApiError('Employee API request failed', error);
    text = importConfirmation && code === 'APPS_TIMEOUT'
      ? `匯入回覆等待逾時，資料可能仍在處理。請勿重傳檔案；稍後可再按原「確認匯入」查詢已完成結果。\n參考代碼：${code}`
      : `${RETRY}\n參考代碼：${code}`;
  }
  let messages;
  try {
    messages = lineReplyMessages(text);
  } catch (error) {
    const code = logApiError('LINE reply message validation failed', error);
    messages = [{ type: 'text', text: `${RETRY}\n參考代碼：${code}` }];
  }
  try {
    const response = await fetch('https://api.line.me/v2/bot/message/reply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.LINE_CHANNEL_ACCESS_TOKEN}` },
      body: JSON.stringify({ replyToken: event.replyToken, messages }),
      signal: AbortSignal.timeout(Math.max(1, Math.min(8000, now + 29000 - Date.now())))
    });
    if (!response.ok) console.error('LINE reply failed', response.status);
    else if (!importRequest && !menuRepairRequest && event.source?.type === 'user' && event.source.userId && env.APPS_SCRIPT_URL && env.API_SECRET) {
      try { await syncGuideMenu(event.source.userId, env, menuContext.variant, now + 29000); }
      catch (error) { logApiError('Guide menu sync failed', error); }
    }
  } catch { console.error('LINE reply request failed'); }
}

function lineReplyMessages(value) {
  const values = Array.isArray(value) ? value : [value];
  if (values.length < 1 || values.length > 5) throw new EmployeeApiError('LINE_MESSAGES_INVALID');
  return values.map(item => {
    if (typeof item === 'string') {
      if (!validText(item)) throw new EmployeeApiError('LINE_MESSAGES_INVALID');
      return { type: 'text', text: item };
    }
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new EmployeeApiError('LINE_MESSAGES_INVALID');
    if (item.type === 'text' && validText(item.text)) return item;
    if (item.type === 'image' && validImageUrl(item.originalContentUrl) && validImageUrl(item.previewImageUrl)) return item;
    throw new EmployeeApiError('LINE_MESSAGES_INVALID');
    return item;
  });
}

function roomLineMessage(value) {
  return typeof value === 'string' ? { type: 'text', text: value } : value;
}

async function roomLineReply(env, replyToken, value) {
  try {
    const response = await fetch('https://api.line.me/v2/bot/message/reply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.LINE_CHANNEL_ACCESS_TOKEN}` },
      body: JSON.stringify({ replyToken, messages: [roomLineMessage(value)] }),
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) console.error('LINE room import reply failed', response.status);
    return response.ok;
  } catch {
    console.error('LINE room import reply request failed');
    return false;
  }
}

async function roomLinePush(env, lineUserId, value) {
  try {
    const response = await fetch('https://api.line.me/v2/bot/message/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.LINE_CHANNEL_ACCESS_TOKEN}` },
      body: JSON.stringify({ to: lineUserId, messages: [roomLineMessage(value)] }),
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) console.error('LINE room import push failed', response.status);
    return response.ok;
  } catch {
    console.error('LINE room import push request failed');
    return false;
  }
}

function roomImportSummary(result, operation) {
  if (['forbidden', 'not_admin', 'unbound', 'disabled', 'pending'].includes(result.status)) return ROOM_ADMIN_ONLY;
  if (result.status === 'choose_route') return diningImportRouteChoice(result, operation);
  if (['roster', 'dining', 'vehicle', 'fusen'].includes(result.kind) && result.status === 'no_rows' && validText(result.summary) && result.summary.length <= 3800) {
    return result.summary;
  }
  const fileImport = ['previewFile', 'selectDiningRoute'].includes(operation);
  const errors = {
    invalid_request: '資料格式不正確，請確認後重新傳送。',
    invalid_file: '無法辨識這份檔案，請確認檔案內有員工名單、車次、福森號車次、房號或桌次資料。',
    unsupported_format: '請傳送 .xlsx 或 .csv 檔案；舊式 .xls 請先另存成 .xlsx。',
    encrypted_or_invalid_file: '無法開啟這份 Excel；若檔案有密碼，請先取消密碼後重新傳送。',
    file_too_large: '檔案內容過大，請只保留需要匯入的人員資料後重新傳送。',
    columns_not_found: '找不到可辨識的員工名單、車次、福森號車次、房號或桌次欄位，請確認表頭後重新傳送。',
    roster_columns_not_found: '找不到員工編號、姓名或方案欄位，請確認名單格式後重新傳送。',
    invalid_route: '參加方案請填 A／B／A+B 或完整行程名稱；福森號請在「梯次」欄填 1 或 2。',
    invalid_dining_route: '桌次表行程無法確認，請重新傳送，並選擇福森號第1梯次、第2梯次或台中南投。',
    invalid_vehicle_route: '車次表行程無法確認，請檢查行程名稱與福森號梯次後重新傳送。',
    vehicle_columns_not_found: '找不到可辨識的姓名或車次欄位，請確認表頭後重新傳送。',
    duplicate_employee: '名單內有重複的員工編號，請修正後重新傳送。',
    invalid_text: '房號文字格式不正確，請依照範例重新傳送。',
    too_many_rows: '資料筆數過多，請分成兩次匯入。',
    preview_too_large: '匯入資料過多，請分成兩次傳送。',
    no_rows: '檔案內找不到可匯入的資料。',
    expired: '這份匯入預覽已失效，請重新傳送資料。',
    stale: '員工資料已被修改，為避免覆蓋新資料，請重新傳送並確認。',
    busy: '系統忙碌中，請稍後再試。'
  };
  if (!['ok', 'preview'].includes(result.status)) return errors[result.status] ||
    (fileImport ? '目前無法處理這份資料，請稍後再試。' : '目前無法處理員工名單、車次、福森號車次、房號或桌次資料，請稍後再試。');
  let text = result.kind === 'roster'
    ? rosterImportSummaryText(result, result.status === 'preview' ? 'previewFile' : operation)
    : result.status === 'ok' && operation === 'cancel' && result.kind === 'dining' ? '已取消桌次匯入。'
      : result.status === 'ok' && operation === 'cancel' && result.kind === 'vehicle' ? '已取消車次匯入。'
        : result.status === 'ok' && operation === 'cancel' && result.kind === 'fusen' ? '已取消福森號車次匯入。' : result.summary;
  if (operation !== 'cancel' && Number.isSafeInteger(result.fusenCount) && result.fusenCount > 0 &&
      validText(text) && !text.includes('福森號車次')) text += `\n福森號車次：${result.fusenCount} 筆`;
  if (!validText(text) || text.length > 3800) {
    throw new EmployeeApiError('APPS_ROOM_SUMMARY_INVALID', { operation });
  }
  if (result.status !== 'preview') return text;
  if (typeof result.importId !== 'string' || !/^[A-Za-z0-9_-]{16,80}$/.test(result.importId)) {
    throw new EmployeeApiError('APPS_ROOM_IMPORT_ID_INVALID', { operation });
  }
  const label = result.kind === 'roster' ? '員工名單' : result.kind === 'dining' ? '桌次' : result.kind === 'vehicle' ? '車次' : result.kind === 'fusen' ? '福森號車次' : result.kind === 'room' || operation === 'previewText' ? '房號' : '資料';
  return {
    type: 'text',
    text,
    quickReply: {
      items: [
        { type: 'action', action: { type: 'postback', label: '確認匯入',
          data: `room-import:confirm:${result.importId}`, displayText: `確認匯入${label}` } },
        { type: 'action', action: { type: 'postback', label: '取消',
          data: `room-import:cancel:${result.importId}`, displayText: `取消${label}匯入` } }
      ]
    }
  };
}

function diningImportRouteChoice(result, operation) {
  if (result.kind !== 'dining' || typeof result.importId !== 'string' ||
      !/^[A-Za-z0-9_-]{16,80}$/.test(result.importId)) {
    throw new EmployeeApiError('APPS_ROOM_IMPORT_ID_INVALID', { operation });
  }
  const labels = { 'R01': '福森號兩梯次', 'R01-AC': '福森號第1梯次', 'R01-BD': '福森號第2梯次', 'R02': '台中南投' };
  if (!Array.isArray(result.routes) || result.routes.length < 1 || result.routes.length > 4 ||
      result.routes.some(route => !route || typeof route !== 'object' || Array.isArray(route) ||
        typeof route.id !== 'string' || !Object.hasOwn(labels, route.id)) ||
      new Set(result.routes.map(route => route.id)).size !== result.routes.length) {
    throw new EmployeeApiError('APPS_DINING_ROUTES_INVALID', { operation });
  }
  return {
    type: 'text', text: '請選擇這份桌次表適用的行程，選好後會先產生匯入預覽。',
    quickReply: { items: [
      ...result.routes.map(route => ({ type: 'action', action: { type: 'postback', label: labels[route.id],
        data: `dining-import:route:${result.importId}:${route.id}`, displayText: `桌次表行程：${labels[route.id]}` } })),
      { type: 'action', action: { type: 'postback', label: '取消',
        data: `room-import:cancel:${result.importId}`, displayText: '取消桌次匯入' } }
    ] }
  };
}

function rosterImportSummaryText(result, operation) {
  if (validText(result.summary)) return result.summary;
  const raw = result.counts && typeof result.counts === 'object' && !Array.isArray(result.counts)
    ? result.counts
    : result.summary && typeof result.summary === 'object' && !Array.isArray(result.summary)
      ? result.summary
      : result;
  const readCount = (...keys) => {
    for (const source of raw === result ? [raw] : [raw, result]) {
      for (const key of keys) {
        const value = source[key];
        if (Number.isSafeInteger(value) && value >= 0 && value <= 100000) return value;
      }
    }
    return null;
  };
  const counts = {
    input: readCount('input', 'total', 'inputCount', 'totalCount'),
    added: readCount('new', 'added', 'newCount', 'addedCount'),
    updated: readCount('updated', 'update', 'updatedCount', 'updateCount'),
    unchanged: readCount('unchanged', 'same', 'unchangedCount', 'sameCount'),
    conflict: readCount('conflict', 'conflicts', 'conflictCount', 'issueCount')
  };
  if (operation === 'cancel') return '已取消員工名單匯入。';
  if (Object.values(counts).every(value => value === null)) return '';
  const title = operation === 'confirm' ? '員工名單匯入完成' : '員工名單匯入預覽';
  const lines = [title];
  if (counts.input !== null) lines.push(`讀取 ${counts.input} 人`);
  if (counts.added !== null) lines.push(`新增 ${counts.added} 人`);
  if (counts.updated !== null) lines.push(`更新 ${counts.updated} 人`);
  if (counts.unchanged !== null) lines.push(`資料相同 ${counts.unchanged} 人`);
  if (counts.conflict !== null) lines.push(`需確認 ${counts.conflict} 人`);
  const samples = Array.isArray(result.samples) ? result.samples : Array.isArray(raw.samples) ? raw.samples : [];
  const safeSamples = samples.slice(0, 5).map(value => typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 120)
    : '').filter(Boolean);
  if (safeSamples.length) lines.push('', '需確認的資料：', ...safeSamples.map(value => `- ${value}`));
  if (operation === 'previewFile') lines.push('', '請確認後寫入。');
  return lines.join('\n');
}

function roomFileMetadata(message) {
  if (!message || typeof message.id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(message.id) ||
      typeof message.fileName !== 'string' || message.fileName.length < 1 || message.fileName.length > 255 ||
      /[\u0000-\u001f\u007f]/.test(message.fileName) ||
      !Number.isSafeInteger(message.fileSize) || message.fileSize < 1 || message.fileSize > ROOM_FILE_MAX_BYTES) return null;
  const fileName = message.fileName.split(/[\\/]/).pop();
  const dot = fileName.lastIndexOf('.');
  const extension = dot >= 0 ? fileName.slice(dot).toLowerCase() : '';
  if (!ROOM_FILE_TYPES.has(extension)) return { unsupported: true };
  return { id: message.id, fileName, fileSize: message.fileSize, extension };
}

function roomBytesBase64(bytes) {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, Math.min(index + 0x8000, bytes.length)));
  }
  return btoa(binary);
}

async function roomDownloadFile(env, metadata) {
  let response;
  try {
    response = await fetch(`https://api-data.line.me/v2/bot/message/${encodeURIComponent(metadata.id)}/content`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${env.LINE_CHANNEL_ACCESS_TOKEN}` },
      signal: AbortSignal.timeout(10000)
    });
  } catch (error) {
    throw new EmployeeApiError(
      ['TimeoutError', 'AbortError'].includes(error?.name) ? 'LINE_ROOM_FILE_TIMEOUT' : 'LINE_ROOM_FILE_NETWORK_ERROR'
    );
  }
  if (!response.ok) throw new EmployeeApiError('LINE_ROOM_FILE_HTTP_ERROR', { httpStatus: response.status });
  const length = Number(response.headers.get('content-length'));
  if (Number.isFinite(length) && (length < 1 || length > ROOM_FILE_MAX_BYTES)) {
    throw new EmployeeApiError('LINE_ROOM_FILE_SIZE_INVALID');
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.length || bytes.length > ROOM_FILE_MAX_BYTES) throw new EmployeeApiError('LINE_ROOM_FILE_SIZE_INVALID');
  if (metadata.extension === '.xlsx') {
    if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) {
      throw new EmployeeApiError('LINE_ROOM_FILE_CONTENT_INVALID');
    }
  } else {
    if (bytes.includes(0)) throw new EmployeeApiError('LINE_ROOM_FILE_CONTENT_INVALID');
    try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { throw new EmployeeApiError('LINE_ROOM_FILE_CONTENT_INVALID'); }
  }
  return bytes;
}

async function handleRoomFileEvent(event, env, now) {
  const lineUserId = event.source?.type === 'user' ? event.source.userId : '';
  if (!lineUserId || !/^U[0-9a-f]{32}$/.test(lineUserId)) {
    await roomLineReply(env, event.replyToken, '為保護個人資料，請在官方帳號的一對一聊天室匯入資料。');
    return;
  }
  let access;
  try {
    access = await appsScript(env, 'roomAdmin', { operation: 'authorize', lineUserId }, now + 12000);
  } catch (error) {
    const code = logApiError('Room import authorization failed', error);
    await roomLineReply(env, event.replyToken, `${RETRY}\n參考代碼：${code}`);
    return;
  }
  if (access.status !== 'approved') {
    await roomLineReply(env, event.replyToken, ROOM_ADMIN_ONLY);
    return;
  }
  const metadata = roomFileMetadata(event.message);
  if (!metadata) {
    await roomLineReply(env, event.replyToken, event.message?.fileSize > ROOM_FILE_MAX_BYTES
      ? '檔案不可超過 3 MB。' : '檔案資訊不完整，請重新傳送。');
    return;
  }
  if (metadata.unsupported) {
    await roomLineReply(env, event.replyToken, '請傳送 .xlsx 或 .csv 檔案；舊式 .xls 請先另存成 .xlsx。');
    return;
  }
  if (!await roomLineReply(env, event.replyToken, ROOM_FILE_ACK)) return;
  try {
    const bytes = await roomDownloadFile(env, metadata);
    const result = await appsScript(env, 'roomAdmin', {
      operation: 'previewFile', lineUserId, fileName: metadata.fileName,
      fileSize: bytes.length, fileBase64: roomBytesBase64(bytes)
    }, Date.now() + 26000);
    await roomLinePush(env, lineUserId, roomImportSummary(result, 'previewFile'));
  } catch (error) {
    logApiError('Room file import failed', error);
    await roomLinePush(env, lineUserId, '無法分析這份檔案，請確認檔案格式後重新傳送。');
  }
}

async function syncGuideMenu(lineUserId, env, variant, deadline = Date.now() + 18000) {
  // The default is the four-button menu. Only approved Fusen participants get
  // the six-button transport menu; every query still checks binding.
  if (!['fusen', 'standard'].includes(variant)) {
    const access = await appsScript(env, 'lookup', { lineUserId }, Math.min(deadline, Date.now() + 12000));
    const routes = Array.isArray(access.employee?.routeIds) ? access.employee.routeIds
      : typeof access.employee?.routeId === 'string' ? access.employee.routeId.split(',') : [];
    variant = access.status === 'approved' && ['fusen', 'standard'].includes(access.menuVariant)
      ? access.menuVariant
      : access.status === 'approved' && routes.some(route => ['R01', 'R01-AC', 'R01-BD'].includes(route)) ? 'fusen' : 'standard';
  }
  await ensureLineMenuAccount(env, deadline);
  const endpoint = `https://api.line.me/v2/bot/user/${encodeURIComponent(lineUserId)}/richmenu`;
  const richMenuId = variant === 'fusen' ? await ensureFusenMenu(env, deadline) : '';
  if (variant === 'fusen' && (typeof richMenuId !== 'string' || !/^richmenu-[0-9a-f]{32}$/.test(richMenuId))) {
    throw new EmployeeApiError('LINE_GUIDE_MENU_CONFIG_MISSING');
  }
  const response = await fetch(variant === 'fusen' ? `${endpoint}/${richMenuId}` : endpoint, {
    method: variant === 'fusen' ? 'POST' : 'DELETE',
    headers: { Authorization: `Bearer ${env.LINE_CHANNEL_ACCESS_TOKEN}` },
    signal: menuSetupSignal(deadline)
  });
  if (!response.ok && !(variant === 'standard' && response.status === 404)) {
    throw new EmployeeApiError('LINE_GUIDE_MENU_FAILED', { httpStatus: response.status });
  }
}

async function repairGuideMenu(lineUserId, env, deadline) {
  try {
    const access = await appsScript(env, 'lookup', { lineUserId }, deadline);
    if (access.status !== 'approved') return NAME_REQUIRED;
    const routes = Array.isArray(access.employee?.routeIds) ? access.employee.routeIds
      : typeof access.employee?.routeId === 'string' ? access.employee.routeId.split(',') : [];
    const variant = ['fusen', 'standard'].includes(access.menuVariant) ? access.menuVariant
      : routes.some(route => ['R01', 'R01-AC', 'R01-BD'].includes(route)) ? 'fusen' : 'standard';
    await ensureLineMenuAccount(env, deadline);
    const richMenuId = variant === 'fusen' ? await ensureFusenMenu(env, deadline) : STANDARD_RICH_MENU_ID;
    const endpoint = `https://api.line.me/v2/bot/user/${encodeURIComponent(lineUserId)}/richmenu`;
    const headers = { Authorization: `Bearer ${env.LINE_CHANNEL_ACCESS_TOKEN}` };
    const linked = await fetch(`${endpoint}/${richMenuId}`, {
      method: 'POST', headers, signal: menuSetupSignal(deadline)
    });
    if (!linked.ok) throw new EmployeeApiError('LINE_MENU_REPAIR_LINK_FAILED', { httpStatus: linked.status });
    const current = await fetch(endpoint, { headers, signal: menuSetupSignal(deadline) });
    if (!current.ok) throw new EmployeeApiError('LINE_MENU_REPAIR_VERIFY_FAILED', { httpStatus: current.status });
    const actual = await current.json();
    if (actual?.richMenuId !== richMenuId) throw new EmployeeApiError('LINE_MENU_REPAIR_VERIFY_FAILED');
    const response = await fetch(`https://api.line.me/v2/bot/richmenu/${richMenuId}`, {
      headers, signal: menuSetupSignal(deadline)
    });
    if (!response.ok) throw new EmployeeApiError('LINE_MENU_REPAIR_VERIFY_FAILED', { httpStatus: response.status });
    const menu = await response.json();
    const labels = variant === 'fusen' ? ['行程', '遊覽車車次', '桌次', '高鐵車次', '旅遊攻略', '福森號車次']
      : ['行程', '車次', '桌次', '旅遊攻略'];
    if (!Array.isArray(menu.areas) || menu.areas.length !== labels.length ||
        menu.areas.some((area, index) => area.action?.type !== 'message' || area.action.text !== labels[index])) {
      throw new EmployeeApiError('LINE_MENU_REPAIR_DEFINITION_INVALID');
    }
    return variant === 'fusen'
      ? 'LINE 已確認套用六格選單，包含「福森號車次」。請把下方選單收起再展開；若仍顯示舊圖，請離開聊天室再進入。'
      : 'LINE 已確認套用四格選單，目前交通查詢對應台中南投。請把下方選單收起再展開。';
  } catch (error) {
    const code = logApiError('Manual menu refresh failed', error);
    const status = error instanceof EmployeeApiError && Number.isInteger(error.details?.httpStatus)
      ? `（HTTP ${error.details.httpStatus}）` : '';
    return `選單尚未更新成功，請把這個代碼貼給承辦人：\n${code}${status}`;
  }
}

function menuSetupSignal(deadline, limit = 5000) {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new EmployeeApiError('LINE_GUIDE_MENU_SETUP_TIMEOUT');
  return AbortSignal.timeout(Math.min(limit, remaining));
}

async function ensureLineMenuAccount(env, deadline) {
  if (!menuAccountReady) menuAccountReady = (async () => {
    if (!env.LINE_CHANNEL_ACCESS_TOKEN) throw new EmployeeApiError('LINE_CONFIG_MISSING');
    let response;
    try { response = await fetch('https://api.line.me/v2/bot/info', {
      headers: { Authorization: `Bearer ${env.LINE_CHANNEL_ACCESS_TOKEN}` }, signal: menuSetupSignal(deadline, 4000)
    }); } catch { throw new EmployeeApiError('LINE_GUIDE_MENU_SETUP_NETWORK'); }
    if (!response.ok) throw new EmployeeApiError('LINE_GUIDE_MENU_SETUP_HTTP', { httpStatus: response.status });
    let bot;
    try { bot = await response.json(); } catch { throw new EmployeeApiError('LINE_GUIDE_MENU_SETUP_INVALID'); }
    if (bot?.basicId !== '@063yxazi') throw new EmployeeApiError('LINE_GUIDE_MENU_ACCOUNT_MISMATCH');
  })().catch(error => { menuAccountReady = undefined; throw error; });
  return menuAccountReady;
}

function fusenMenuDefinition() {
  const labels = ['行程', '遊覽車車次', '桌次', '高鐵車次', '旅遊攻略', '福森號車次'];
  const geometry = [[0, 0, 833, 843], [833, 0, 833, 843], [1666, 0, 834, 843],
    [0, 843, 833, 843], [833, 843, 833, 843], [1666, 843, 834, 843]];
  return { size: { width: 2500, height: 1686 }, selected: true,
    name: `金賓員工旅遊福森號六格-${FUSEN_MENU_BUILD}`, chatBarText: '旅遊服務・點我收合',
    areas: labels.map((label, index) => ({
      bounds: Object.fromEntries(['x', 'y', 'width', 'height'].map((key, i) => [key, geometry[index][i]])),
      action: { type: 'message', label, text: label }
    })) };
}

function matchesFusenMenu(value, definition) {
  const canonical = item => Array.isArray(item) ? item.map(canonical) : item && typeof item === 'object'
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key, canonical(item[key])])) : item;
  const fields = ['size', 'selected', 'name', 'chatBarText', 'areas'];
  return value && typeof value.richMenuId === 'string' && /^richmenu-[0-9a-f]{32}$/.test(value.richMenuId) &&
    JSON.stringify(canonical(Object.fromEntries(fields.map(key => [key, value[key]])))) === JSON.stringify(canonical(definition));
}

async function ensureFusenMenu(env, deadline) {
  // Within one isolate, concurrent assigned users share setup. A failed setup
  // remains retryable. Equivalent menus from cross-isolate races are harmless.
  if (!fusenMenuReady) fusenMenuReady = prepareFusenMenu(env, deadline).catch(error => {
    fusenMenuReady = undefined;
    throw error;
  });
  return fusenMenuReady;
}

async function prepareFusenMenu(env, deadline) {
  const fetchBounded = async (url, options = {}, allowedStatuses = []) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new EmployeeApiError('LINE_GUIDE_MENU_SETUP_TIMEOUT');
    let response;
    try { response = await fetch(url, { ...options, signal: AbortSignal.timeout(Math.min(4000, remaining)) }); }
    catch { throw new EmployeeApiError('LINE_GUIDE_MENU_SETUP_NETWORK'); }
    if (!response.ok && !allowedStatuses.includes(response.status)) throw new EmployeeApiError('LINE_GUIDE_MENU_SETUP_HTTP', { httpStatus: response.status });
    return response;
  };
  const readJson = async response => {
    try { return await response.json(); }
    catch { throw new EmployeeApiError('LINE_GUIDE_MENU_SETUP_INVALID'); }
  };
  let appsUrl;
  try { appsUrl = new URL(env.APPS_SCRIPT_URL); } catch { throw new EmployeeApiError('APPS_URL_INVALID'); }
  if (appsUrl.origin !== 'https://script.google.com' || !/^\/macros\/s\/[^/]+\/exec$/.test(appsUrl.pathname) || appsUrl.search || appsUrl.hash) {
    throw new EmployeeApiError('APPS_URL_INVALID');
  }
  const health = await readJson(await fetchBounded(appsUrl.toString(), { redirect: 'follow', cache: 'no-store' }));
  if (health?.build !== FUSEN_MENU_BUILD) throw new EmployeeApiError('APPS_MENU_BUILD_MISMATCH');
  const headers = { Authorization: `Bearer ${env.LINE_CHANNEL_ACCESS_TOKEN}` };
  await ensureLineMenuAccount(env, deadline);
  const list = await readJson(await fetchBounded('https://api.line.me/v2/bot/richmenu/list', { headers }));
  if (!Array.isArray(list?.richmenus) || list.richmenus.length > 1000) throw new EmployeeApiError('LINE_GUIDE_MENU_SETUP_INVALID');
  const definition = fusenMenuDefinition();
  const matches = list.richmenus.filter(menu => matchesFusenMenu(menu, definition))
    .sort((a, b) => a.richMenuId.localeCompare(b.richMenuId));
  // An explicit override is only a preference among verified six-button menus;
  // it can never bypass this version's account, definition or image checks.
  let richMenuId = (matches.find(menu => menu.richMenuId === env.FUSEN_RICH_MENU_ID) || matches[0])?.richMenuId;
  if (richMenuId) {
    const existing = await fetchBounded(`https://api-data.line.me/v2/bot/richmenu/${richMenuId}/content`, { headers }, [404]);
    if (existing.ok) {
      await readFusenMenuImage(existing, true);
      return richMenuId;
    }
  }
  // This fixed, versioned public asset is the only image source used for setup.
  // This Worker uses a pre-2026-12-22 compatibility date. "manual" avoids
  // unsupported redirect:"error"; fetchBounded still rejects every 3xx.
  let bytes, imageError;
  const imageSources = [FUSEN_MENU_ASSET_URL,
    'https://raw.githubusercontent.com/wsf10755005-ux/jinbin-trip-guides/35823deaaee9d3b4753d2d3cf476444364c51a53/docs/assets/rich-menu-six.png'];
  for (const source of imageSources) {
    try {
      bytes = await readFusenMenuImage(await fetchBounded(source, { redirect: 'manual', cache: 'no-store' }));
      break;
    } catch (error) { if (!imageError) imageError = error; }
  }
  if (!bytes) throw imageError;
  if (!richMenuId) {
    const created = await readJson(await fetchBounded('https://api.line.me/v2/bot/richmenu', {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(definition)
    }));
    richMenuId = created?.richMenuId;
    if (typeof richMenuId !== 'string' || !/^richmenu-[0-9a-f]{32}$/.test(richMenuId)) throw new EmployeeApiError('LINE_GUIDE_MENU_SETUP_INVALID');
  }
  // LINE rich-menu images are immutable. Repair only a missing image. Another
  // isolate may win that upload; accept its 400 only after exact-image readback.
  const uploaded = await fetchBounded(`https://api-data.line.me/v2/bot/richmenu/${richMenuId}/content`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'image/png' }, body: bytes
  }, [400]);
  if (uploaded.status === 400) {
    const existing = await fetchBounded(`https://api-data.line.me/v2/bot/richmenu/${richMenuId}/content`, { headers });
    await readFusenMenuImage(existing, true);
  }
  return richMenuId;
}

async function readFusenMenuImage(response, fromLine = false) {
  const length = Number(response.headers.get('content-length'));
  const limit = fromLine ? 5 * 1024 * 1024 : 1000000;
  const mime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (Number.isFinite(length) && length > limit) {
    throw new EmployeeApiError(fromLine ? 'LINE_MENU_STORED_IMAGE_SIZE_INVALID' : 'LINE_MENU_ASSET_SIZE_INVALID');
  }
  if (!fromLine && !['', 'image/png', 'application/octet-stream'].includes(mime)) {
    throw new EmployeeApiError('LINE_MENU_ASSET_TYPE_INVALID');
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  const png = bytes.length >= 24 && [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value);
  const jpeg = bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  // LINE's download endpoint promises binary image data, not a specific MIME
  // header or a byte-identical copy of the uploaded file. The account and exact
  // six-action menu definition have already been verified before this read.
  if (fromLine) {
    if (bytes.length > limit || (!png && !jpeg)) throw new EmployeeApiError('LINE_MENU_STORED_IMAGE_FORMAT_INVALID');
    return bytes;
  }
  const uint32 = offset => bytes[offset] * 16777216 + bytes[offset + 1] * 65536 + bytes[offset + 2] * 256 + bytes[offset + 3];
  if (!png || bytes.length > limit ||
      uint32(12) !== 0x49484452 || uint32(16) !== 2500 || uint32(20) !== 1686) {
    throw new EmployeeApiError('LINE_MENU_ASSET_PNG_INVALID');
  }
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
  if (digest !== FUSEN_MENU_IMAGE_SHA256) throw new EmployeeApiError('LINE_MENU_ASSET_HASH_MISMATCH');
  return bytes;
}

function logApiError(message, error) {
  const code = error instanceof EmployeeApiError ? error.code : 'APPS_INTERNAL_ERROR';
  console.error(message, {
    code,
    ...(error instanceof EmployeeApiError ? error.details : {})
  });
  return code;
}

async function appsScript(env, action, fields, deadline) {
  if (!env.APPS_SCRIPT_URL || !env.API_SECRET) {
    throw new EmployeeApiError('APPS_CONFIG_MISSING', {
      missingUrl: !env.APPS_SCRIPT_URL,
      missingSecret: !env.API_SECRET
    });
  }
  let url;
  try { url = new URL(env.APPS_SCRIPT_URL); }
  catch { throw new EmployeeApiError('APPS_URL_INVALID'); }
  if (url.protocol !== 'https:' || url.hostname !== 'script.google.com' ||
      !/^\/macros\/s\/[^/]+\/exec$/.test(url.pathname) || url.search || url.hash) {
    throw new EmployeeApiError('APPS_URL_INVALID');
  }
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new EmployeeApiError('APPS_TIMEOUT');
  let response;
  const timeout = action === 'roomAdmin' && ['previewFile', 'confirm'].includes(fields?.operation) ? 24000 : 12000;
  try {
    response = await fetch(url.toString(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...fields, action, token: env.API_SECRET }),
    // Google ContentService returns 302/303 to a one-time googleusercontent
    // URL. Fetch follows with GET; do not replay this POST.
    redirect: 'follow',
    signal: AbortSignal.timeout(Math.min(timeout, remaining))
    });
  } catch (error) {
    throw new EmployeeApiError(
      ['TimeoutError', 'AbortError'].includes(error?.name) ? 'APPS_TIMEOUT' : 'APPS_NETWORK_ERROR',
      { action }
    );
  }
  if (!response.ok) throw new EmployeeApiError('APPS_HTTP_ERROR', { action, httpStatus: response.status });
  let result;
  try { result = await response.json(); }
  catch (error) {
    throw new EmployeeApiError(
      ['TimeoutError', 'AbortError'].includes(error?.name) ? 'APPS_TIMEOUT' : 'APPS_NOT_JSON',
      { action, httpStatus: response.status }
    );
  }
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    throw new EmployeeApiError('APPS_RESPONSE_INVALID', { action });
  }
  if (result.success !== true) {
    throw new EmployeeApiError('APPS_REJECTED', {
      action,
      hasSuccessField: Object.hasOwn(result, 'success')
    });
  }
  if (typeof result.status !== 'string') {
    throw new EmployeeApiError('APPS_STATUS_MISSING', { action });
  }
  return result;
}

async function buildReply(message, lineUserId, env, deadline, menuContext = {}) {
  if (['開啟家屬關係', '關閉家屬關係'].includes(message)) {
    const operation = message === '開啟家屬關係' ? 'enable' : 'disable';
    const result = await appsScript(env, 'family', { operation, lineUserId }, deadline);
    if (result.status === 'forbidden') return ROOM_ADMIN_ONLY;
    if (result.status === 'approved') throw new EmployeeApiError('APPS_FAMILY_RESPONSE_INVALID');
    if (result.status !== 'ok') return familyStatusReply(result.status);
    if (result.enabled !== (operation === 'enable')) throw new EmployeeApiError('APPS_FAMILY_RESPONSE_INVALID');
    return result.enabled
      ? '已開啟家屬關係。員工輸入自己同行家屬的姓名後，可選一項資料查詢；查完立即回到查詢自己。'
      : '已關閉家屬關係。所有查詢恢復為自己的資料。';
  }
  if (['我的家屬', '家屬關係', '家屬'].includes(message)) {
    const result = await appsScript(env, 'family', { operation: 'list', lineUserId }, deadline);
    if (result.status !== 'approved') return familyStatusReply(result.status);
    if (['fusen', 'standard'].includes(result.menuVariant)) menuContext.variant = result.menuVariant;
    return familySelectionReply(result, 'family_list');
  }
  if (message.startsWith('family:')) return '家屬查詢操作已失效，請重新輸入家屬姓名，再選擇一項資料。';
  if (['更新選單', '修復選單'].includes(message)) return repairGuideMenu(lineUserId, env, deadline);
  if (['福森號車次匯入', '匯入福森號車次'].includes(message)) {
    const access = await appsScript(env, 'roomAdmin', { operation: 'authorize', lineUserId }, deadline);
    return access.status === 'approved'
      ? '請直接傳送福森號車次 Excel（.xlsx）檔案，系統會辨識梯次與車號座位，先顯示匯入預覽；確認後才更新。'
      : ROOM_ADMIN_ONLY;
  }
  const diningRoute = message.match(/^dining-import:route:([A-Za-z0-9_-]{16,80}):(R01|R01-AC|R01-BD|R02)$/);
  if (diningRoute) {
    const result = await appsScript(env, 'roomAdmin', { operation: 'selectDiningRoute', lineUserId,
      importId: diningRoute[1], routeId: diningRoute[2] }, deadline);
    return roomImportSummary(result, 'selectDiningRoute');
  }
  if (message.startsWith('dining-import:')) return '桌次匯入操作無效，請重新傳送檔案。';
  const importAction = message.match(/^room-import:(confirm|cancel):([A-Za-z0-9_-]{16,80})$/);
  if (importAction) {
    const operation = importAction[1];
    const result = await appsScript(env, 'roomAdmin', { operation, lineUserId, importId: importAction[2] }, deadline);
    return roomImportSummary(result, operation);
  }
  if (/^房號批次更新(?:\s|$)/u.test(message)) {
    const result = await appsScript(env, 'roomAdmin', { operation: 'previewText', lineUserId, text: message }, deadline);
    return roomImportSummary(result, 'previewText');
  }
  const helpRequested = ['你好', '說明', 'help', '開始', '綁定'].includes(message);
  const commands = { '行程': '行程', '我的行程': '行程', '車次': '車次', '我的車次': '車次',
    '遊覽車車次': '遊覽車車次', '遊覽車次': '遊覽車車次', '高鐵車次': '高鐵車次', '高鐵班次': '高鐵車次',
    '福森號車次': '福森號車次', '福森號車號': '福森號車次',
    '桌次': '桌次', '旅遊攻略': '旅遊攻略', 'menu:itinerary': '行程', 'menu:vehicle': '車次',
    'menu:bus': '遊覽車車次', 'menu:rail': '高鐵車次', 'menu:fusen': '福森號車次', 'menu:table': '桌次', 'menu:guide': '旅遊攻略' };
  const topic = commands[message];
  const input = message.replace(/^綁定[\s：:]+/u, '').trim();
  if (!topic && (!input || input.length > 5000)) return HELP;
  const result = await appsScript(env, 'portal', topic ? { lineUserId, topic } : { lineUserId, name: input }, deadline);
  if (['fusen', 'standard'].includes(result.menuVariant) && result.status === 'approved') menuContext.variant = result.menuVariant;
  else if (['unbound', 'disabled', 'pending', 'bind_rejected'].includes(result.status)) menuContext.variant = 'standard';
  if (result.status === 'approved') {
    if (result.responseType !== undefined) {
      if (result.responseType === 'family_topics' && !topic) return familySelectionReply(result, 'family_topics');
      if (result.responseType !== 'usage_help' || topic) throw new EmployeeApiError('APPS_RESPONSE_INVALID');
      return usageGuideReply(result.menuVariant);
    }
    const render = () => {
    const morningMessage = topic === '行程' ? r02MorningMessage(result) : null;
    const pendingMessage = topic && result.routeAssignmentPending === true ? FUSEN_ASSIGNMENT_PENDING : null;
    let diningMessage = null;
    if (topic === '桌次' && Object.hasOwn(result, 'diningReply')) {
      if (!validText(result.diningReply) || result.diningReply.length > 3800) {
        throw new EmployeeApiError('APPS_DINING_REPLY_INVALID');
      }
      diningMessage = result.diningReply;
    }
    let itineraryMessage = null;
    if (topic === '行程' && Object.hasOwn(result, 'itineraryText')) {
      if (!validText(result.itineraryText)) throw new EmployeeApiError('APPS_ITINERARY_TEXT_INVALID');
      itineraryMessage = result.itineraryText;
    }
    const dynamicItinerary = topic === '行程' && result.itineraryDynamic === true;
    const notices = [itineraryMessage, morningMessage, pendingMessage, diningMessage].filter(Boolean);
    let usedItineraryFallback = false;
    let imageUrls = topic === '桌次'
      ? result.imageUrls !== undefined ? result.imageUrls : result.imageUrl !== undefined ? [result.imageUrl] : undefined
      : undefined;
    if (topic === '行程') {
      imageUrls = result.imageUrls !== undefined ? result.imageUrls : result.imageUrl !== undefined ? [result.imageUrl] : undefined;
      if ((dynamicItinerary || itineraryMessage) && (imageUrls === undefined || Array.isArray(imageUrls) && imageUrls.length === 0)) {
        const currentText = itineraryMessage || result.reply;
        if (!validText(currentText)) throw new EmployeeApiError('APPS_ITINERARY_TEXT_INVALID');
        const messages = [currentText, ...notices.filter(notice => notice !== currentText)];
        return messages.length === 1 ? messages[0] : messages;
      }
      if (imageUrls === undefined) {
        if (!validText(result.reply)) throw new EmployeeApiError('APPS_REPLY_INVALID', { action: 'trip' });
        // The Sheet links this note to the route's image URL. This also works
        // with the existing Apps Script deployment, without changing it.
        usedItineraryFallback = true;
        imageUrls = Array.from(result.reply.matchAll(/完整行程圖片[：:][ \t]*(https?:\/\/\S+)/giu), match => match[1]);
      }
      if (usedItineraryFallback && imageUrls.length === 0) {
        if (pendingMessage) return notices.length === 1 ? pendingMessage : notices;
        const missingImage = '行程圖片尚未設定，請聯絡旅遊承辦人。';
        return morningMessage ? [missingImage, morningMessage] : missingImage;
      }
    }
    if (imageUrls !== undefined) {
      if (!Array.isArray(imageUrls) || imageUrls.length < 1 || imageUrls.length > 5) {
        throw new EmployeeApiError('APPS_IMAGE_INVALID');
      }
      const messages = imageUrls.map(imageUrl => {
        const url = validImageUrl(imageUrl);
        if (!url) throw new EmployeeApiError('APPS_IMAGE_INVALID');
        return { type: 'image', originalContentUrl: url.toString(), previewImageUrl: url.toString() };
      });
      for (const notice of notices) messages.push({ type: 'text', text: notice });
      if (messages.length > 5) throw new EmployeeApiError('LINE_MESSAGES_INVALID');
      return messages.length === 1 ? messages[0] : messages;
    }
    // Only the approved, bounded itinerary text is rendered. Never render
    // employee objects, IDs, raw API messages or arbitrary response fields.
    if (!validText(result.reply)) {
      throw new EmployeeApiError('APPS_REPLY_INVALID', { action: 'trip' });
    }
    if (topic && notices.length) {
      const messages = [result.reply, ...notices.filter(notice => notice !== result.reply)];
      return messages.length === 1 ? messages[0] : messages;
    }
    return topic ? result.reply : bindingSuccessMessage(result);
    };
    return familyQueryReply(render(), result);
  }
  if (['family_disabled', 'family_unavailable', 'member_not_found', 'forbidden'].includes(result.status)) return familyStatusReply(result.status);
  if (['unbound', 'disabled', 'pending', 'bind_rejected'].includes(result.status) && topic) return NAME_REQUIRED;
  if (helpRequested) return HELP;
  if (message === 'menu:room') return NAME_REQUIRED;
  if (result.status === 'route_assignment_missing' && topic) return FUSEN_ASSIGNMENT_PENDING;
  if (result.status === 'meeting_point_unavailable') return '集合地點資料尚未確認，請聯絡旅遊承辦人。';
  if (result.status === 'busy') return '系統忙碌中，請稍後重新輸入。';
  return TRIP_UNAVAILABLE;
}

function familyStatusReply(status) {
  if (status === 'family_disabled') return '家屬關係功能目前關閉，請洽管理員開啟。';
  if (['unbound', 'disabled', 'pending', 'bind_rejected'].includes(status)) return NAME_REQUIRED;
  if (status === 'forbidden') return '此功能限已綁定且有員工 ID 的員工查詢自己帶的家屬。';
  if (status === 'member_not_found') return '查無您的同行家屬，請確認姓名或洽旅遊承辦人。';
  if (status === 'family_unavailable') return '家屬關係資料尚無法確認，請洽旅遊承辦人。';
  if (status === 'busy') return '系統忙碌中，請稍後重新輸入。';
  return '家屬查詢暫時無法使用，請稍後重新輸入家屬姓名。';
}

function validFamilyName(name) {
  return typeof name === 'string' && name.trim() === name && name.length > 0 && name.length <= 50 &&
    !/[\u0000-\u001f\u007f]/.test(name);
}

function validFamilyMember(member) {
  return member && typeof member === 'object' && !Array.isArray(member) &&
    typeof member.key === 'string' && /^DEP-[0-9a-f]{32}$/.test(member.key) && validFamilyName(member.name);
}

function familySelectionReply(result, type) {
  if (result.responseType !== type || !['standard', 'fusen'].includes(result.menuVariant)) {
    throw new EmployeeApiError('APPS_FAMILY_RESPONSE_INVALID');
  }
  if (type === 'family_list') {
    const members = result.members;
    if (!Array.isArray(members) || members.length > 100 || members.some(member => !validFamilyMember(member)) ||
        new Set(members.map(member => member.key)).size !== members.length ||
        new Set(members.map(member => member.name)).size !== members.length) {
      throw new EmployeeApiError('APPS_FAMILY_RESPONSE_INVALID');
    }
    if (!members.length) return '目前沒有登記在您名下的同行家屬。';
    const names = members.slice(0, 60).map(member => member.name).join('、');
    return { type: 'text', text: `您的同行家屬：\n${names}${members.length > 60 ? '等' : ''}\n\n請點選或輸入家屬姓名，再選擇一項資料。每次查完都會回到查詢自己。`,
      quickReply: { items: members.slice(0, 13).map(member => ({ type: 'action',
        action: { type: 'message', label: member.name.slice(0, 20), text: member.name } })) } };
  }
  const topics = result.familyTopics;
  const allowed = ['行程', '車次', '遊覽車車次', '高鐵車次', '福森號車次', '桌次'];
  if (!validFamilyMember(result.member) || !Array.isArray(topics) || !topics.length || topics.length > 6 ||
      topics.some(topic => !allowed.includes(topic)) || new Set(topics).size !== topics.length) {
    throw new EmployeeApiError('APPS_FAMILY_RESPONSE_INVALID');
  }
  return { type: 'text', text: `要查看家屬「${result.member.name}」的哪項資料？\n\n僅下一次查詢會顯示這位家屬的資料，查完立即回到自己。要查家屬其他資料，請重新輸入家屬姓名。`,
    quickReply: { items: topics.map(topic => ({ type: 'action', action: { type: 'message', label: topic, text: topic } })) } };
}

function familyQueryReply(value, result) {
  if (!Object.hasOwn(result, 'familyMemberName')) return value;
  if (!validFamilyName(result.familyMemberName)) throw new EmployeeApiError('APPS_FAMILY_RESPONSE_INVALID');
  const prefix = `家屬：${result.familyMemberName}\n\n`;
  const suffix = '\n\n本次查詢後已回到查詢自己；要查家屬其他資料，請重新輸入家屬姓名。';
  if (typeof value === 'string') {
    const text = prefix + value + suffix;
    if (!validText(text)) throw new EmployeeApiError('APPS_FAMILY_RESPONSE_INVALID');
    return text;
  }
  const messages = Array.isArray(value) ? value.slice() : [value];
  const index = messages.findIndex(item => typeof item === 'string' || item?.type === 'text');
  if (index >= 0) {
    const item = messages[index];
    const text = prefix + (typeof item === 'string' ? item : item.text) + suffix;
    if (!validText(text)) throw new EmployeeApiError('APPS_FAMILY_RESPONSE_INVALID');
    messages[index] = typeof item === 'string' ? text : { ...item, text };
  } else {
    if (messages.length >= 5) throw new EmployeeApiError('APPS_FAMILY_RESPONSE_INVALID');
    messages.unshift({ type: 'text', text: `家屬：${result.familyMemberName}${suffix}` });
  }
  return messages;
}

function usageGuideReply(variant) {
  if (variant !== undefined && !['fusen', 'standard'].includes(variant)) {
    throw new EmployeeApiError('APPS_MENU_VARIANT_INVALID');
  }
  const path = variant === 'fusen' ? 'fusen' : 'standard';
  const url = `https://wsf10755005-ux.github.io/jinbin-trip-guides/assets/bot-usage-${path}.png?v=fusen-seat-20261222`;
  return [
    { type: 'text', text: USAGE_HELP_TEXT },
    { type: 'image', originalContentUrl: url, previewImageUrl: url }
  ];
}

function bindingSuccessMessage(result) {
  let message;
  if (result.meetingPointCode === undefined || result.meetingPointCode === 'TINGHU') message = BIND_SUCCESS;
  else if (result.meetingPointCode === 'REN_AI_PARK') {
    message = '綁定成功！\n\n本次您的集合地點在「圳前仁愛公園」\nhttps://maps.app.goo.gl/gcE4gj3ieCw8eLFo7\n\n請點選下方選單查詢行程、車次、桌次或旅遊攻略。';
  } else throw new EmployeeApiError('APPS_MEETING_POINT_INVALID');
  return result.menuVariant === 'fusen'
    ? message.replace('行程、車次、桌次或旅遊攻略', '行程、遊覽車車次、高鐵車次、福森號車次、桌次或旅遊攻略') : message;
}

function r02MorningMessage(result) {
  if (result.r02MorningChoiceStatus === undefined) return null;
  if (result.r02MorningChoiceStatus === 'missing' && result.r02MorningChoice === undefined) {
    return 'R02 第二天上午（10:00 前）：尚未安排，請洽旅遊承辦人。';
  }
  if (result.r02MorningChoiceStatus === 'set' &&
      ['飯店設施', '水蛙頭步道'].includes(result.r02MorningChoice)) {
    return `R02 第二天上午（10:00 前）：${result.r02MorningChoice}`;
  }
  throw new EmployeeApiError('APPS_MORNING_CHOICE_INVALID');
}

function validText(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= MAX_TEXT_LENGTH;
}

function validImageUrl(value) {
  if (typeof value !== 'string' || value.length < 1 || value.length > 2000) return false;
  let url;
  try { url = new URL(value); } catch { return false; }
  return url.protocol === 'https:' && !url.username && !url.password && url.toString().length <= 2000 && url;
}

const ADMIN_ORIGIN = 'https://wsf10755005-ux.github.io';
const ADMIN_SESSION_MS = 8 * 60 * 60 * 1000;
const adminLoginAttempts = new Map();

function adminResponse(value, status = 200) {
  return new Response(status === 204 ? null : JSON.stringify(value), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': ADMIN_ORIGIN, 'Vary': 'Origin',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

function adminBase64(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function adminDecode(value) {
  const base = value.replaceAll('-', '+').replaceAll('_', '/');
  return Uint8Array.from(atob(base + '='.repeat((4 - base.length % 4) % 4)), c => c.charCodeAt(0));
}

async function adminKey(password) {
  return crypto.subtle.importKey('raw', new TextEncoder().encode('jinbin.admin.session.v1\0' + password),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

async function adminSession(password, now) {
  const payload = adminBase64(new TextEncoder().encode(JSON.stringify({
    purpose: 'reminder-admin', issuedAt: now, expiresAt: now + ADMIN_SESSION_MS, nonce: crypto.randomUUID()
  })));
  const signature = await crypto.subtle.sign('HMAC', await adminKey(password), new TextEncoder().encode(payload));
  return payload + '.' + adminBase64(signature);
}

async function adminAuthorized(request, password, now) {
  const header = request.headers.get('authorization') || '';
  if (header.length > 1200 || !/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(header)) return false;
  try {
    const [payload, signature] = header.slice(7).split('.');
    if (!await crypto.subtle.verify('HMAC', await adminKey(password), adminDecode(signature), new TextEncoder().encode(payload))) return false;
    const session = JSON.parse(new TextDecoder().decode(adminDecode(payload)));
    return session.purpose === 'reminder-admin' && Number.isSafeInteger(session.expiresAt) &&
      Number.isSafeInteger(session.issuedAt) && session.issuedAt <= now + 30000 &&
      session.expiresAt > now && session.expiresAt - session.issuedAt === ADMIN_SESSION_MS;
  } catch { return false; }
}

async function adminPasswordMatches(candidate, expected) {
  const encode = value => new TextEncoder().encode(value);
  const [a, b] = await Promise.all([crypto.subtle.digest('SHA-256', encode(candidate)), crypto.subtle.digest('SHA-256', encode(expected))]);
  const left = new Uint8Array(a), right = new Uint8Array(b);
  let mismatch = 0;
  for (let i = 0; i < left.length; i++) mismatch |= left[i] ^ right[i];
  return mismatch === 0;
}

async function adminBody(request) {
  if (!(request.headers.get('content-type') || '').toLowerCase().startsWith('application/json')) throw new Error('invalid');
  if (Number(request.headers.get('content-length')) > 4096) throw new Error('invalid');
  if (!request.body) throw new Error('invalid');
  const reader = request.body.getReader(), chunks = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read(); if (part.done) break;
      size += part.value.byteLength;
      if (size > 4096) { await reader.cancel(); throw new Error('invalid'); }
      chunks.push(part.value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  const text = new TextDecoder().decode(bytes);
  const body = JSON.parse(text);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('invalid');
  return body;
}

async function handleAdminRequest(request, env) {
  const origin = request.headers.get('origin');
  if (origin && origin !== ADMIN_ORIGIN) return adminResponse({ error: '不允許的來源。' }, 403);
  if (request.method === 'OPTIONS') return adminResponse(null, 204);
  const path = new URL(request.url).pathname;
  if (path === '/admin/health' && request.method === 'GET') {
    return adminResponse({ service: 'employee-trip', build: 'fusen-seat-20261222', syncImport: 'itinerary-reminders-v1', familyRelations: 'one-shot-v1',
      adminConfigured: typeof env.ADMIN_PASSWORD === 'string' && env.ADMIN_PASSWORD.trim().length >= 12 });
  }
  if (!['/admin/login', '/admin/reminders'].includes(path)) return adminResponse({ error: '找不到此功能。' }, 404);
  const password = env.ADMIN_PASSWORD;
  if (typeof password !== 'string' || password.trim().length < 12) {
    return adminResponse({ error: '管理功能尚未啟用，請先完成管理密碼設定。', code: 'ADMIN_NOT_CONFIGURED' }, 503);
  }
  const now = Date.now();
  if (path === '/admin/login') {
    if (request.method !== 'POST') return adminResponse({ error: '不支援此操作。' }, 405);
    for (const [ip, attempt] of adminLoginAttempts) if (attempt.until <= now) adminLoginAttempts.delete(ip);
    const ip = (request.headers.get('cf-connecting-ip') || 'unknown').slice(0, 64);
    const attempt = adminLoginAttempts.get(ip) || { count: 0, until: now + 15 * 60000 };
    if (attempt.count >= 5) return adminResponse({ error: '登入嘗試次數過多，請稍後再試。' }, 429);
    if (adminLoginAttempts.size >= 2000) adminLoginAttempts.delete(adminLoginAttempts.keys().next().value);
    attempt.count++;
    adminLoginAttempts.set(ip, attempt);
    let body;
    try { body = await adminBody(request); } catch { return adminResponse({ error: '輸入格式不正確。' }, 400); }
    if (typeof body.password !== 'string' || body.password.length > 512 || !await adminPasswordMatches(body.password, password)) {
      return adminResponse({ error: '管理密碼不正確。' }, 401);
    }
    adminLoginAttempts.delete(ip);
    return adminResponse({ token: await adminSession(password, now), expiresAt: now + ADMIN_SESSION_MS });
  }
  if (!await adminAuthorized(request, password, now)) return adminResponse({ error: '請重新登入。' }, 401);
  if (!['GET', 'POST'].includes(request.method)) return adminResponse({ error: '不支援此操作。' }, 405);
  let fields = { operation: 'list' };
  if (request.method === 'POST') {
    let body;
    try { body = await adminBody(request); } catch { return adminResponse({ error: '輸入格式不正確。' }, 400); }
    if (!['create', 'update', 'cancel'].includes(body.operation)) return adminResponse({ error: '不支援此操作。' }, 400);
    fields = { operation: body.operation };
    for (const key of ['submissionId', 'id', 'rowNumber', 'version', 'routeIds', 'date', 'time', 'placeName', 'mapUrl']) {
      if (Object.hasOwn(body, key)) fields[key] = body[key];
    }
  }
  try {
    const result = await appsScript(env, 'adminReminders', fields, now + 18000);
    if (result.status === 'ok') return adminResponse(result);
    const messages = {
      invalid_request: '輸入資料不完整，請重新檢查。', invalid_time: '日期或時間不正確。',
      too_soon: '集合時間需距現在至少 11 分鐘。', invalid_place: '請填寫集合地點，或可直接開啟的 HTTPS 地圖連結；地點加網址最多 200 字。',
      invalid_route: '找不到選擇的路線，請重新整理。', conflict: '這筆資料已變更，請重新整理後再試。',
      duplicate: '這個路線與時間已有提醒，請修改原本那一筆。', locked: '這筆已取消、已發送或已進入發送時段，無法再修改。',
      not_found: '找不到這筆提醒。', busy: '目前正在更新提醒，請稍後再試。'
    };
    return adminResponse({ error: messages[result.status] || '暫時無法處理，請稍後再試。', code: result.status },
      ['conflict', 'duplicate', 'locked'].includes(result.status) ? 409 : result.status === 'busy' ? 503 : 400);
  } catch (error) {
    logApiError('Admin reminder request failed', error);
    return adminResponse({ error: '管理頁尚未連接完成，請確認後台程式已更新。', code: 'ADMIN_BACKEND_UNAVAILABLE' }, 502);
  }
}

async function refreshTransportMenus(env) {
  if (!env.LINE_CHANNEL_ACCESS_TOKEN) throw new EmployeeApiError('LINE_CONFIG_MISSING');
  const deadline = Date.now() + 27000;
  const result = await appsScript(env, 'menuAssignments', {}, deadline);
  if (result.status !== 'ok' || !Array.isArray(result.assignments) || result.assignments.length > 50) {
    throw new EmployeeApiError('APPS_MENU_ASSIGNMENTS_INVALID');
  }
  const seen = new Set();
  for (const assignment of result.assignments) {
    if (!assignment || typeof assignment.lineUserId !== 'string' || !/^U[0-9a-f]{32}$/.test(assignment.lineUserId) ||
        !['fusen', 'standard'].includes(assignment.menuVariant) ||
        typeof assignment.revision !== 'string' || !/^[0-9a-f]{32}$/.test(assignment.revision) || seen.has(assignment.lineUserId)) {
      throw new EmployeeApiError('APPS_MENU_ASSIGNMENTS_INVALID');
    }
    seen.add(assignment.lineUserId);
  }
  if (!transportDefaultVerified) {
    await ensureLineMenuAccount(env, deadline - 3000);
    const endpoint = 'https://api.line.me/v2/bot/user/all/richmenu';
    const headers = { Authorization: `Bearer ${env.LINE_CHANNEL_ACCESS_TOKEN}` };
    const current = await fetch(endpoint, { headers, signal: menuSetupSignal(deadline - 3000) });
    if (!current.ok && current.status !== 404) throw new EmployeeApiError('LINE_GUIDE_MENU_FAILED', { httpStatus: current.status });
    const value = current.ok ? await current.json() : {};
    if (value.richMenuId !== STANDARD_RICH_MENU_ID) {
      const response = await fetch(`${endpoint}/${STANDARD_RICH_MENU_ID}`, { method: 'POST', headers, signal: menuSetupSignal(deadline - 3000) });
      if (!response.ok) throw new EmployeeApiError('LINE_GUIDE_MENU_FAILED', { httpStatus: response.status });
    }
    const confirmed = await fetch(endpoint, { headers, signal: menuSetupSignal(deadline - 3000) });
    if (!confirmed.ok || (await confirmed.json()).richMenuId !== STANDARD_RICH_MENU_ID) {
      throw new EmployeeApiError('LINE_GUIDE_MENU_VERIFY_FAILED');
    }
    transportDefaultVerified = true;
  }
  let next = 0;
  const applied = [];
  async function applyNext() {
    while (next < result.assignments.length && Date.now() < deadline - 6000) {
      const assignment = result.assignments[next++];
      try {
        await syncGuideMenu(assignment.lineUserId, env, assignment.menuVariant, deadline - 3000);
        applied.push({ lineUserId: assignment.lineUserId, revision: assignment.revision });
      } catch (error) { logApiError('Transport menu assignment failed', error); }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, result.assignments.length) }, applyNext));
  if (applied.length) {
    const ack = await appsScript(env, 'ackMenuAssignments', { assignments: applied }, deadline);
    if (ack.status !== 'ok') throw new EmployeeApiError('APPS_MENU_ACK_REJECTED');
  }
}

function validReminderBatch(batch) {
  const id = value => typeof value === 'string' && value.length > 0 && value.length <= 200 && !/[\u0000-\u001f\u007f]/.test(value);
  return batch && typeof batch === 'object' && !Array.isArray(batch) &&
    id(batch.reminderId) && id(batch.batchId) &&
    typeof batch.retryKey === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(batch.retryKey) &&
    Array.isArray(batch.to) && batch.to.length > 0 && batch.to.length <= 100 &&
    batch.to.every(value => typeof value === 'string' && /^U[0-9a-f]{32}$/.test(value)) &&
    new Set(batch.to).size === batch.to.length && validText(batch.text);
}

async function deliverReminders(env) {
  if (!env.LINE_CHANNEL_ACCESS_TOKEN) throw new EmployeeApiError('LINE_CONFIG_MISSING');
  const deadline = Date.now() + 28000;
  const result = await appsScript(env, 'claimReminders', {}, deadline);
  if (result.status !== 'ok' || !Array.isArray(result.batches)) {
    throw new EmployeeApiError('APPS_REMINDERS_INVALID', { action: 'claimReminders' });
  }
  if (result.batches.length === 0) return;
  if (!result.batches.every(validReminderBatch)) throw new EmployeeApiError('APPS_REMINDER_BATCH_INVALID');
  const needed = result.batches.reduce((total, batch) => total + batch.to.length, 0);
  await ensureReminderQuota(env, needed, deadline);
  // A failed batch must not prevent independent routes from being notified.
  // Backend leases retain each payload and retry key until acknowledgement.
  const outcomes = await Promise.allSettled(result.batches.map(batch => deliverReminderBatch(env, batch, deadline)));
  for (const outcome of outcomes) {
    if (outcome.status === 'rejected') logApiError('Reminder batch failed', outcome.reason);
  }
}

async function lineQuotaJson(env, path, deadline) {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new EmployeeApiError('LINE_QUOTA_TIMEOUT');
  let response, result;
  try {
    response = await fetch(`https://api.line.me/v2/bot/message/${path}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${env.LINE_CHANNEL_ACCESS_TOKEN}` },
      signal: AbortSignal.timeout(Math.min(4000, remaining))
    });
  } catch (error) {
    throw new EmployeeApiError(
      ['TimeoutError', 'AbortError'].includes(error?.name) ? 'LINE_QUOTA_TIMEOUT' : 'LINE_QUOTA_NETWORK_ERROR'
    );
  }
  if (!response.ok) throw new EmployeeApiError('LINE_QUOTA_HTTP_ERROR', { httpStatus: response.status });
  try { result = await response.json(); }
  catch (error) {
    throw new EmployeeApiError(
      ['TimeoutError', 'AbortError'].includes(error?.name) ? 'LINE_QUOTA_TIMEOUT' : 'LINE_QUOTA_RESPONSE_INVALID'
    );
  }
  if (!result || typeof result !== 'object' || Array.isArray(result)) throw new EmployeeApiError('LINE_QUOTA_RESPONSE_INVALID');
  return result;
}

async function ensureReminderQuota(env, needed, deadline) {
  const quota = await lineQuotaJson(env, 'quota', deadline);
  if (quota.type === 'none') return;
  if (quota.type !== 'limited' || !Number.isSafeInteger(quota.value) || quota.value < 0) {
    throw new EmployeeApiError('LINE_QUOTA_RESPONSE_INVALID');
  }
  const consumption = await lineQuotaJson(env, 'quota/consumption', deadline);
  if (!Number.isSafeInteger(consumption.totalUsage) || consumption.totalUsage < 0) {
    throw new EmployeeApiError('LINE_QUOTA_RESPONSE_INVALID');
  }
  const remaining = Math.max(0, quota.value - consumption.totalUsage);
  if (remaining < needed) throw new EmployeeApiError('LINE_QUOTA_INSUFFICIENT', { needed, remaining });
}

async function deliverReminderBatch(env, batch, deadline) {
  if (!validReminderBatch(batch)) throw new EmployeeApiError('APPS_REMINDER_BATCH_INVALID');
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new EmployeeApiError('LINE_REMINDER_TIMEOUT');
  let response;
  try {
    response = await fetch('https://api.line.me/v2/bot/message/multicast', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.LINE_CHANNEL_ACCESS_TOKEN}`,
        'X-Line-Retry-Key': batch.retryKey
      },
      body: JSON.stringify({ to: batch.to, messages: [{ type: 'text', text: batch.text }] }),
      signal: AbortSignal.timeout(Math.min(8000, remaining))
    });
  } catch (error) {
    throw new EmployeeApiError(
      ['TimeoutError', 'AbortError'].includes(error?.name) ? 'LINE_REMINDER_TIMEOUT' : 'LINE_REMINDER_NETWORK_ERROR'
    );
  }
  const acceptedRetry = response.status === 409 && Boolean(response.headers.get('x-line-accepted-request-id'));
  if (!response.ok && !acceptedRetry) {
    throw new EmployeeApiError('LINE_REMINDER_HTTP_ERROR', { httpStatus: response.status });
  }
  const ack = await appsScript(env, 'ackReminder', {
    reminderId: batch.reminderId,
    batchId: batch.batchId,
    retryKey: batch.retryKey
  }, deadline);
  if (ack.status !== 'ok') throw new EmployeeApiError('APPS_REMINDER_ACK_INVALID', { action: 'ackReminder' });
}
