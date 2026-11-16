(() => {
  const button = document.getElementById('copy-apps');
  const status = document.getElementById('setup-status'); let source = '';
  fetch('../update-line/apps-script.txt?v=excel-refresh-20261116', { cache: 'no-store' })
    .then(r => { if (!r.ok) throw Error(); return r.text(); })
    .then(text => {
      if ((!text.includes("build: 'excel-refresh-20261116'") && !text.includes("build: 'transport-split-20261116'")) || !text.includes('tripRosterSameNumericId_')) throw Error();
      source = text; button.disabled = false; button.textContent = '複製完整 Apps Script 程式';
    }).catch(() => { button.textContent = '載入失敗，請重新整理'; });
  button.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(source); button.textContent = '✓ 已複製完整程式'; status.textContent = '請貼到 Code.gs，儲存並更新原部署為新版本。'; }
    catch {
      let box = document.getElementById('manual-source');
      if (!box) { box = document.createElement('textarea'); box.id = 'manual-source'; box.setAttribute('aria-label', 'Apps Script 完整程式'); box.style.width = '100%'; box.style.height = '200px'; button.after(box); }
      box.value = source; box.focus(); box.select(); status.textContent = '請全選程式後手動複製。';
    }
  });
})();
