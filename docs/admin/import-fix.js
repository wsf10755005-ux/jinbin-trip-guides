(() => {
  const version = 'fusen-seat-20261222';
  const sourceRoot = 'https://raw.githubusercontent.com/wsf10755005-ux/jinbin-trip-guides/main/docs/update-line';
  const status = document.getElementById('setup-status');
  const healthStatus = document.getElementById('health-status');
  const checkButton = document.getElementById('check-build');
  const sources = [
    { id: 'apps', label: 'Apps Script', file: 'apps-script', target: 'Code.gs', next: '儲存，再部署新版本。' },
    { id: 'worker', label: 'Worker', file: 'worker', target: 'index.js', next: '再按 Cloudflare 的「部署」。' }
  ];
  const health = [
    { label: 'Apps Script', url: 'https://script.google.com/macros/s/AKfycbyNHd8T0-5ZQSRxApv1vlTLkaa5_PqLo_7JlzEXhnJ4qaQfxDo_Zf1ncBcuqAp_dq-h/exec' },
    { label: 'Cloudflare Worker', url: 'https://employee-trip-line-bot.wsf10755005.workers.dev/admin/health' }
  ];
  async function loadSource(item) {
    const button = document.getElementById(`copy-${item.id}`);
    let source = '';
    try {
      let text = '';
      const urls = [`${sourceRoot}/${item.file}.txt?loader=sync-import1`, `../update-line/${item.file}.txt?v=${version}&loader=sync-import1`];
      for (const url of urls) {
        try {
          const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(12000) });
          if (!response.ok) continue;
          const candidate = await response.text();
          if (!candidate.includes(`build: '${version}'`)) continue;
          if (item.id === 'apps' && !candidate.includes("railFormat: 'car-seat-v1'")) continue;
          if (!candidate.includes("syncImport: 'itinerary-reminders-v1'")) continue;
          if (item.id === 'worker' && !candidate.includes('async function repairGuideMenu(')) continue;
          text = candidate;
          break;
        } catch {}
      }
      if (!text) throw Error('source_unavailable');
      source = text;
      button.disabled = false;
      button.textContent = `複製完整 ${item.label} 程式`;
    } catch {
      button.disabled = false;
      button.textContent = `重新載入 ${item.label} 程式`;
      status.textContent = '可點按鈕重試，或使用下方「直接開啟完整程式」。';
    }
    button.onclick = async () => {
      if (!source) { button.disabled = true; void loadSource(item); return; }
      try {
        await navigator.clipboard.writeText(source);
        button.textContent = `✓ 已複製 ${item.label}`;
        status.textContent = `請完整貼上 ${item.target}，${item.next}`;
      } catch {
        let box = document.getElementById(`${item.id}-source`);
        if (!box) {
          box = document.createElement('textarea');
          box.id = `${item.id}-source`;
          box.setAttribute('aria-label', `${item.label} 完整程式`);
          box.style.width = '100%';
          box.style.height = '200px';
          button.after(box);
        }
        box.value = source;
        box.focus();
        box.select();
        status.textContent = `請全選下方程式後手動複製，再完整貼上 ${item.target}。`;
      }
    };
  }
  sources.forEach(item => { void loadSource(item); });
  checkButton.addEventListener('click', async () => {
    checkButton.disabled = true;
    healthStatus.textContent = '正在讀取 Apps Script 與 Cloudflare Worker 的版本…';
    const results = await Promise.allSettled(health.map(async item => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        const response = await fetch(item.url, { cache: 'no-store', redirect: 'follow', signal: controller.signal });
        if (!response.ok) throw Error('health_unavailable');
        const result = await response.json();
        return { label: item.label, current: result.build === version && result.syncImport === 'itinerary-reminders-v1' &&
          (item.label !== 'Apps Script' || result.railFormat === 'car-seat-v1') };
      } finally { clearTimeout(timer); }
    }));
    const lines = results.map((result, index) => {
      if (result.status !== 'fulfilled') return `${health[index].label}：瀏覽器無法讀取版本，尚未確認部署。`;
      return result.value.current ? `${result.value.label}：已確認 ${version}。`
        : `${result.value.label}：尚未確認新版，請檢查是否已部署新版本。`;
    });
    if (results.every(result => result.status === 'fulfilled' && result.value.current)) {
      lines.push('兩邊版本皆正確。請等待約 1 分鐘，系統會開始更新選單。');
    }
    healthStatus.textContent = lines.join('\n');
    checkButton.disabled = false;
  });
})();
