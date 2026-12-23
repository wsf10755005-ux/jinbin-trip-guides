(() => {
  'use strict';
  const slot = document.querySelector('[data-live-itinerary-route]');
  if (!slot) return;
  const routeId = slot.getAttribute('data-live-itinerary-route');
  if (!['R01-AC', 'R01-BD', 'R02'].includes(routeId)) return;
  const API = 'https://script.google.com/macros/s/AKfycbyNHd8T0-5ZQSRxApv1vlTLkaa5_PqLo_7JlzEXhnJ4qaQfxDo_Zf1ncBcuqAp_dq-h/exec';
  const endpoint = API + '?action=itinerary&routeId=' + encodeURIComponent(routeId) + '&v=' + Date.now();
  const node = (tag, text, className) => {
    const item = document.createElement(tag);
    if (text !== undefined) item.textContent = text;
    if (className) item.className = className;
    return item;
  };
  const text = (value, limit, required = false) => typeof value === 'string' && value.length <= limit && (!required || value.trim().length > 0);
  const validDate = value => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(value + 'T00:00:00Z');
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  };
  function validate(result) {
    if (!result || result.success !== true || result.status !== 'ok' || result.dynamic !== true || result.routeId !== routeId ||
        !text(result.routeName, 200, true) || !Array.isArray(result.events) || result.events.length < 1 || result.events.length > 500 ||
        result.events.some(event => !event || !text(event.date, 10, true) || !validDate(event.date) ||
          !text(event.time, 100, true) || !text(event.title, 300, true) || !text(event.place, 500) || !text(event.note, 1500))) {
      throw new Error('INVALID_ITINERARY');
    }
    return result;
  }
  function styles() {
    if (document.getElementById('live-itinerary-style')) return;
    const style = node('style');
    style.id = 'live-itinerary-style';
    style.textContent = '.live-itinerary-panel{font-family:"Noto Sans TC","Microsoft JhengHei",sans-serif;color:#193e35;padding:24px 0;line-height:1.65;text-align:left}.live-itinerary-panel h2{font-size:clamp(26px,3vw,42px);margin:0 0 8px}.live-itinerary-panel .live-itinerary-status{font-size:14px;color:#607065;margin:0 0 24px}.live-itinerary-day{border-top:1px solid #d5cdb9;padding:24px 0 8px}.live-itinerary-day h3{font-size:24px;margin:0 0 18px}.live-itinerary-events{list-style:none;padding:0;margin:0}.live-itinerary-event{display:grid;grid-template-columns:130px 1fr;gap:20px;padding:15px 0;border-bottom:1px solid #e6e2d7;break-inside:avoid}.live-itinerary-time{font-weight:700;color:#8b6838}.live-itinerary-event h4{font-size:19px;margin:0}.live-itinerary-event p{font-size:16px;margin:5px 0 0;white-space:pre-wrap;overflow-wrap:anywhere}.live-itinerary-warning{font-size:14px;padding:12px 16px;background:#fbf3df;border-left:3px solid #b58c4b;color:#665332}.poster .live-itinerary-panel{padding:30px 46px}@media(max-width:560px){.live-itinerary-event{grid-template-columns:86px 1fr;gap:12px}.live-itinerary-day h3{font-size:22px}.live-itinerary-event h4{font-size:18px}}';
    style.textContent += '#itinerary>[hidden],#poster>.day[hidden],#poster>.notice[hidden],#poster>.foot[hidden],.hero-copy>.intro[hidden],.poster .hero .sub[hidden]{display:none!important}';
    document.head.append(style);
  }
  function render(result) {
    const fragment = document.createDocumentFragment();
    fragment.append(node('h2', '最新每日行程'));
    const loaded = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
    fragment.append(node('p', result.routeName + '｜依最新匯入資料顯示；讀取時間：' + loaded, 'live-itinerary-status'));
    const days = new Map();
    result.events.slice().sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)).forEach(event => {
      if (!days.has(event.date)) days.set(event.date, []);
      days.get(event.date).push(event);
    });
    for (const [date, events] of days) {
      const section = node('section', undefined, 'live-itinerary-day');
      section.append(node('h3', date));
      const list = node('ol', undefined, 'live-itinerary-events');
      for (const event of events) {
        const row = node('li', undefined, 'live-itinerary-event');
        row.append(node('span', event.time, 'live-itinerary-time'));
        const content = node('div');
        content.append(node('h4', event.title));
        if (event.place) content.append(node('p', '集合地點：' + event.place));
        if (event.note) content.append(node('p', event.note));
        row.append(content); list.append(row);
      }
      section.append(list); fragment.append(section);
    }
    // Build the complete validated replacement before hiding reference times.
    styles(); slot.replaceChildren(fragment); slot.className = 'live-itinerary-panel'; slot.hidden = false;
    const host = document.getElementById('itinerary');
    if (host && host.contains(slot)) {
      for (const child of host.children) if (child !== slot) child.hidden = true;
    } else {
      const poster = document.getElementById('poster');
      if (poster && poster.contains(slot)) {
        for (const child of poster.children) if (child !== slot && (child.matches('.day') || child.matches('.notice'))) child.hidden = true;
      }
    }
    const dateRange = Array.from(days.keys());
    const dates = dateRange[0] + (dateRange.length > 1 ? ' — ' + dateRange[dateRange.length - 1] : '');
    document.querySelectorAll('.hero .trip-dates,.hero .date').forEach(item => { item.textContent = dates; });
    document.querySelectorAll('.hero-copy .intro,.poster .hero .sub,.poster .foot').forEach(item => { item.hidden = true; });
    const meeting = document.getElementById('meet');
    if (meeting) {
      const heading = node('div'); heading.append(node('p', '集合資訊', 'eyebrow'), node('h2', '請依最新行程集合'));
      const details = node('div'); details.append(node('p', '集合日期、時間與地點請查看上方最新每日行程及 LINE 通知。'));
      const link = node('a', '查看個人集合訊息', 'button light');
      link.href = 'https://line.me/R/ti/p/%40063yxazi'; link.rel = 'noopener noreferrer';
      details.append(link); meeting.replaceChildren(heading, details);
    }
    for (const id of ['explore', 'morning']) {
      const section = document.getElementById(id);
      if (section) section.prepend(node('p', '本區為景點參考介紹，活動日期、時間與路線請以上方最新每日行程為準。', 'live-itinerary-warning'));
    }
    document.documentElement.setAttribute('data-live-itinerary', 'current');
  }
  function fallback() {
    styles(); slot.replaceChildren(node('p', '目前無法取得更新行程，請以 LINE 查詢結果為準。以下保留原版參考資料。', 'live-itinerary-warning'));
    slot.hidden = false;
    document.documentElement.setAttribute('data-live-itinerary', 'reference');
  }
  function jsonp() {
    return new Promise((resolve, reject) => {
      const previous = window.jinbinItineraryCallback;
      const script = document.createElement('script');
      let settled = false;
      const finish = (error, result) => {
        if (settled) return;
        settled = true; clearTimeout(timer); script.remove();
        if (previous === undefined) delete window.jinbinItineraryCallback;
        else window.jinbinItineraryCallback = previous;
        error ? reject(error) : resolve(result);
      };
      const timer = setTimeout(() => finish(new Error('ITINERARY_TIMEOUT')), 8000);
      window.jinbinItineraryCallback = result => finish(null, result);
      script.async = true; script.src = endpoint + '&callback=jinbinItineraryCallback';
      script.onerror = () => finish(new Error('ITINERARY_UNAVAILABLE'));
      script.onload = () => finish(new Error('ITINERARY_NO_CALLBACK'));
      document.head.append(script);
    });
  }
  async function load() {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let result;
    try {
      let response;
      try { response = await fetch(endpoint, { mode: 'cors', credentials: 'omit', cache: 'no-store', redirect: 'follow', signal: controller.signal }); }
      catch (error) {
        if (error?.name !== 'TypeError') throw error;
        result = await jsonp();
      }
      if (response) {
        if (!response.ok) throw new Error('ITINERARY_UNAVAILABLE');
        result = await response.json();
      }
      // Existing deployments return health JSON here; no import means the
      // reference guide remains exactly as it was.
      if (!result || result.success !== true || result.status !== 'ok') throw new Error('ITINERARY_UNAVAILABLE');
      if (result.dynamic === undefined || result.dynamic === false) {
        document.documentElement.setAttribute('data-live-itinerary', 'reference');
        return;
      }
      if (result.dynamic !== true) throw new Error('INVALID_ITINERARY');
      render(validate(result));
    } finally { clearTimeout(timer); }
  }
  load().catch(fallback);
})();
