const { app, BrowserWindow, shell, safeStorage, dialog, ipcMain } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
let backend, window;
app.commandLine.appendSwitch('force-renderer-accessibility');
const profile = require('./profile.cjs').chooseProfile({defaultProfile:app.getPath('userData'),overrideProfile:process.env.NEOCANVAS_USER_DATA,localAppData:process.env.LOCALAPPDATA});
if (profile.reason === 'explicit') require('node:fs').mkdirSync(profile.path, {recursive:true});
if (profile.reason === 'legacy' || profile.reason === 'explicit') app.setPath('userData', profile.path);
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (window && !window.isDestroyed()) { if (window.isMinimized()) window.restore(); window.show(); window.focus(); } });
  app.whenReady().then(async () => {
    const prefFile=path.join(app.getPath('userData'),'composer-sizes.json'),fs=require('node:fs');
    const validId=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(x);
    const readSizes=()=>{try{const data=JSON.parse(fs.readFileSync(prefFile,'utf8'));return data&&typeof data==='object'&&!Array.isArray(data)?data:{}}catch{return {}}};
    ipcMain.handle('neocanvas:composer-size-read',(event,project,id)=>{if(!window||event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame||!validId(project)||!validId(id))return null;return readSizes()[project+':'+id]||null});
    ipcMain.handle('neocanvas:composer-size-write',(event,project,id,size)=>{if(!window||event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame||!validId(project)||!validId(id)||!size||!Number.isFinite(size.width)||!Number.isFinite(size.height)||size.width<280||size.width>1100||size.height<140||size.height>1600)return false;const data=readSizes();data[project+':'+id]={width:size.width,height:size.height};const temp=prefFile+'.tmp';fs.writeFileSync(temp,JSON.stringify(data));fs.renameSync(temp,prefFile);return true});
    ipcMain.on('neocanvas:drag-file',(event,url)=>{if(!window||event.sender!==window.webContents||!backend||typeof url!=='string'||!/^\/media\/[a-z0-9-]+\.[a-z0-9]+$/i.test(url))return;const asset=backend.store.data.assets.find(a=>a.url===url);if(!asset)return;const fs=require('node:fs'),source=backend.assetLibrary.file(asset);if(!fs.existsSync(source))return;const dir=fs.mkdtempSync(path.join(app.getPath('temp'),'neocanvas-drag-'));const original=path.basename(asset.displayName||asset.name||path.basename(source)).replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/[. ]+$/,'')||path.basename(source);const ext=path.extname(source),name=path.extname(original).toLowerCase()===ext.toLowerCase()?original:original+ext;const file=path.join(dir,name);try{fs.copyFileSync(source,file)}catch(e){dialog.showErrorBox('无法拖出素材',e.message);return;}const icon=require('electron').nativeImage.createFromDataURL('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=');event.sender.startDrag({file,icon});});
    ipcMain.handle('neocanvas:clipboard-files',async event=>{if(!window||event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame||process.platform!=='win32')return [];const {execFile}=require('node:child_process'),{promisify}=require('node:util'),fs=require('node:fs/promises');const script='[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $files=@([System.Windows.Forms.Clipboard]::GetFileDropList() | ForEach-Object { $_ }); ConvertTo-Json -InputObject $files -Compress';const {stdout}=await promisify(execFile)(path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-STA','-Command',script],{windowsHide:true,timeout:10000,maxBuffer:1024*1024});const files=JSON.parse(stdout.trim()||'[]');if(!Array.isArray(files)||files.length>20)throw Error('一次最多粘贴 20 个文件');let total=0;const out=[];for(const file of files){if(typeof file!=='string'||!path.isAbsolute(file))throw Error('剪贴板文件路径无效');const name=path.basename(file),ext=path.extname(name).toLowerCase();if(!['.png','.jpg','.jpeg','.webp','.gif','.mp4','.webm','.mov','.mp3','.wav','.ogg','.m4a','.aac','.flac','.m4v'].includes(ext))throw Error('不支持的素材格式：'+name);const stat=await fs.stat(file);if(!stat.isFile()||stat.size<1||stat.size>100*1024*1024||(total+=stat.size)>100*1024*1024)throw Error('单次粘贴素材总大小不能超过 100 MB');out.push({name,bytes:await fs.readFile(file)});}return out;});

    window = new BrowserWindow({ width: 1500, height: 960, minWidth: 880, minHeight: 620, title: 'NeoCanvas · 黑色版 1.0.2', backgroundColor: '#101010', autoHideMenuBar: true, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload:path.join(__dirname,'preload.cjs') } });
    window.on('closed', () => { window = null; app.quit(); });
    await window.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<!doctype html><html><head><meta charset="utf-8"><style>body{background:#101010;color:#eee;font:16px Microsoft YaHei,sans-serif;display:grid;place-content:center;height:100vh;margin:0;text-align:center}small{color:#999;margin-top:12px}</style></head><body><div>NeoCanvas 正在启动…</div><small>正在加载本地素材与工作区，请稍候，无需重复点击。</small></body></html>'));
    const { createApp } = await import(pathToFileURL(path.join(__dirname, '..', 'server', 'index.mjs')).href);
    const doubaoDriver = require('./doubao-login.cjs').createDoubaoLoginDriver();
    const chatgptDriver = require('./chatgpt-login.cjs').createChatGPTLoginDriver();
    let seal;
    if (safeStorage.isEncryptionAvailable()) seal = { encrypt: text => safeStorage.encryptString(text).toString('base64'), decrypt: text => safeStorage.decryptString(Buffer.from(text, 'base64')) };
    try { backend = await createApp({ dataDir: path.join(app.getPath('userData'), 'workspace'), port: 43127, seal, doubaoDriver, chatgptDriver }); }
    catch (e) { if (e.code === 'EADDRINUSE') backend = await createApp({ dataDir: path.join(app.getPath('userData'), 'workspace'), port: 0, seal, doubaoDriver, chatgptDriver }); else throw e; }
    if (!window || window.isDestroyed()) { await backend.close(); return; }
    window.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
    window.webContents.on('will-navigate', (e, url) => { if (new URL(url).origin !== backend.origin) e.preventDefault(); });
    await window.loadURL(backend.origin);
    window.on('close', e => { if (backend.runner.active.size || backend.editorBusy?.size) { const choice = dialog.showMessageBoxSync(window, { type: 'question', buttons: ['继续创作', '取消任务并退出'], defaultId: 0, cancelId: 0, message: '仍有生成或剪辑导出任务进行中', detail: '退出将中断本地任务；供应商已接受的任务可能继续执行或计费。' }); if (choice === 0) e.preventDefault(); } });
  }).catch(e => { dialog.showErrorBox('NeoCanvas 启动失败', e.message); app.quit(); });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => { if (backend) { for (const c of backend.runner.active.values()) c.abort(); void backend.doubao.close(); void backend.chatgpt.close(); backend.server.close(); } });
}
