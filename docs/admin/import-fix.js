(() => {
  const status = document.getElementById('setup-status');
  const button = document.getElementById('copy-apps');
  let source = '';
  fetch('../update-line/apps-script.txt?v=transport-labels-20261208', { cache: 'no-store' })
    .then(response => { if (!response.ok) throw Error(); return response.text(); })
    .then(text => {
      if (!text.includes("build: 'transport-labels-20261208'")) throw Error();
      source = text;
      button.disabled = false;
      button.textContent = '複製完整 Apps Script 程式';
    })
    .catch(() => {
      button.textContent = '載入失敗，請重新整理';
      status.textContent = '尚未載入新版程式，請稍後重新整理。';
    });
  button.addEventListener('click', async () => {
    if (!source) return;
    try {
      await navigator.clipboard.writeText(source);
      button.textContent = '✓ 已複製 Apps Script';
      status.textContent = '請貼上 Code.gs、儲存，再部署新版本。';
    } catch {
      let box = document.getElementById('apps-source');
      if (!box) {
        box = document.createElement('textarea');
        box.id = 'apps-source';
        box.setAttribute('aria-label', 'Apps Script 完整程式');
        box.style.width = '100%';
        box.style.height = '200px';
        button.after(box);
      }
      box.value = source;
      box.focus();
      box.select();
      status.textContent = '請全選下方程式後手動複製，再貼上 Code.gs。';
    }
  });
})();
