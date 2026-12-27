const { BrowserWindow } = require('electron');

// Dedicated browser partitions preserve login across restarts without sharing
// cookies with any other account or giving remote content local-file access.
function createDoubaoLoginDriver() {
  const windows = new Map();
  const generation = require('./doubao-generation.cjs').createGenerationDriver();
  const official = value => { try { return new URL(value).origin === 'https://www.doubao.com'; } catch { return false; } };
  const probe = `(() => {
    const visible = element => { const rect = element.getBoundingClientRect(); const style = getComputedStyle(element); return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none'; };
    const actions = [...document.querySelectorAll('button,a,[role="button"]')].filter(visible);
    const login = actions.some(e => /^(登录|登录\\/注册|立即登录|登录豆包)$/.test((e.innerText || '').trim()));
    const blocked = [...document.querySelectorAll('[role="dialog"],iframe')].filter(visible).some(e => /验证码|安全验证|人机验证/.test((e.innerText || '') + (e.title || '')));
    const editor = [...document.querySelectorAll('textarea,[contenteditable="true"]')].some(visible);
    const avatar = [...document.querySelectorAll('[class*="avatar"] img,[class*="Avatar"] img,img[class*="avatar"],[data-testid*="avatar"]')].some(visible);
    return { state: blocked ? 'verification' : login ? 'expired' : editor && avatar ? 'ready' : 'loading', message: blocked ? '请在豆包官方窗口完成验证' : login ? '请在豆包官方窗口登录' : editor && avatar ? '已检测到登录会话' : '正在等待页面和登录状态，暂未确认可用' };
  })()`;
  return {
    generate(id, request, options) { return generation.generate(id, request, options); },
    isOpen(id) { const win = windows.get(id); return !!win && !win.isDestroyed(); },
    async open(id) {
      if (!/^db-[a-f0-9-]{36}$/.test(id)) throw new Error('账号编号无效');
      let win = windows.get(id);
      if (win && !win.isDestroyed()) { win.show(); if (win.isMinimized()) win.restore(); win.focus(); if (win.neoLoginError || (!win.webContents.getURL() && !win.webContents.isLoadingMainFrame())) { win.neoLoginError=''; try { await win.loadURL('https://www.doubao.com/chat/'); } catch (e) { if (!/ERR_ABORTED/.test(e.message)) { win.neoLoginError='豆包登录页加载失败，请检查网络后重试'; throw new Error(win.neoLoginError); } } } return; }
      win = new BrowserWindow({ width: 1100, height: 820, minWidth: 800, minHeight: 600, title: '豆包 · 登录账号', backgroundColor: '#111111', autoHideMenuBar: true,
        webPreferences: { partition: 'persist:neocanvas-' + id, contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, spellcheck: false } });
      windows.set(id, win);
      win.webContents.on('did-start-loading', () => { win.neoLoginError=''; });
      win.webContents.on('did-fail-load', (_event, code, _description, _url, mainFrame) => { if (mainFrame && code !== -3) win.neoLoginError='豆包登录页加载失败，请检查网络后重试'; });
      win.webContents.setWindowOpenHandler(({ url }) => { if (official(url)) void win.loadURL(url).catch(e => { if (!/ERR_ABORTED/.test(e.message)) win.neoLoginError='豆包登录页加载失败，请检查网络后重试'; }); return { action: 'deny' }; });
      win.webContents.on('will-navigate', (event, url) => { if (!official(url)) event.preventDefault(); });
      win.on('closed', () => { if (windows.get(id) === win) windows.delete(id); });
      try { await win.loadURL('https://www.doubao.com/chat/'); } catch(e) { if (!/ERR_ABORTED/.test(e.message)) { win.neoLoginError='豆包登录页加载失败，请检查网络后重试'; throw new Error(win.neoLoginError); } }
    },
    async diagnostics(id,task){if(task?.conversationUrl)return generation.inspect(id,task.conversationUrl);const win=windows.get(id);if(!win||win.isDestroyed())return {available:false};return win.webContents.executeJavaScript('('+require('./doubao-page.cjs').pageAction.toString()+')("replyDiagnostics")');},
    async check(id) {
      const win = windows.get(id); if (!win || win.isDestroyed()) return { state: 'closed', message: '窗口已关闭，登录资料仍保存在本机' };
      if (win.neoLoginError) return { state: 'unavailable', message: win.neoLoginError };
      if (!official(win.webContents.getURL())) return { state: 'unavailable', message: '登录窗口不在豆包官网，请重新打开' };
      if (win.webContents.isLoadingMainFrame()) return { state: 'loading', message: '豆包页面正在加载' };
      return win.webContents.executeJavaScript(probe);
    },
    async close(id) { const win = windows.get(id); if (win && !win.isDestroyed()) win.destroy(); windows.delete(id); },
    async closeAll() { generation.close(); for (const win of windows.values()) if (!win.isDestroyed()) win.destroy(); windows.clear(); },
  };
}
module.exports = { createDoubaoLoginDriver };
