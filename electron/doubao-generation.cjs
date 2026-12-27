const { BrowserWindow } = require('electron');
const fs = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const { pageAction } = require('./doubao-page.cjs');
const { parseVideoConfirmation } = require('./doubao-confirmation.cjs');
const { validateDoubaoParameters } = require('./doubao-capabilities.cjs');
const official = value => { try { return new URL(value).origin === 'https://www.doubao.com'; } catch { return false; } };
const normalize = value => String(value || '').replace(/\s+/g, ' ').trim();
// Rendered paragraphs and collapsed previews use different whitespace. Keep
// every non-whitespace character for binding; do not weaken to a short prefix.
const {matchesPrompt}=require('./doubao-receipt.cjs');
const confirmation = '确认，请按上述参数和原参考素材生成视频。';
const confirmationReceipt = text => matchesPrompt(text, confirmation) || /^(?:确认|确认生成|开始生成|生成吧)[，,。.!！]?$/.test(normalize(text));
const recoveryMatches = (state,request) => matchesPrompt(state.lastUser,request.prompt) || request.kind==='video' && confirmationReceipt(state.lastUser) && matchesPrompt(state.recentUsers?.at(-2),request.prompt);
const allowedMedia = value => { try { const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password && /(^|\.)(doubao\.com|doubaocdn\.com|byteimg\.com|bytecdn\.(com|cn)|douyinvod\.com|volcvideo\.com|ibytedtos\.com|byteoversea\.com|bytedance\.com|pstatp\.com|zjcdn\.com|snssdk\.com|douyin\.com)$/.test(u.hostname); } catch { return false; } };

function createGenerationDriver() {
  const tasks = new Map(), queues = new Map();
  async function execute(accountId, request, { signal, progress = async () => {} } = {}) {
    validateDoubaoParameters(request);
    const abort = () => { if (signal?.aborted) throw new Error('任务已取消；已经受理的豆包任务可能继续执行'); };
    const wait = async ms => { abort(); await new Promise(resolve => setTimeout(resolve, ms)); abort(); };
    abort();
    const windowOptions = { show: false, width: 1250, height: 900, backgroundColor: '#111111', webPreferences: { partition: 'persist:neocanvas-' + accountId, contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, backgroundThrottling: false } };
    let win = new BrowserWindow(windowOptions);
    const taskWindows = new Set(); tasks.set(request.id, taskWindows); let directory, sent = false, completed = false;
    const bindWindow = child => {
      taskWindows.add(child);
      child.on('closed',()=>{taskWindows.delete(child);if(!taskWindows.size)tasks.delete(request.id);});
      // Let the website create its own official conversation window. Replacing
      // the opener with loadURL aborts the new UI's in-flight initial submission.
      child.webContents.setWindowOpenHandler(({url}) => official(url)&&/^\/chat(?:\/|$)/.test(new URL(url).pathname)
        ? {action:'allow',overrideBrowserWindowOptions:windowOptions} : {action:'deny'});
      child.webContents.on('did-create-window', popup => {bindWindow(popup);win=popup;});
      child.webContents.on('will-navigate', (e, url) => { if (!official(url)) e.preventDefault(); });
    };
    bindWindow(win);
    const invoke = async (action, payload) => { abort(); if (win.isDestroyed()) throw new Error('豆包任务页面已关闭'); for(let i=0;i<120&&(win.webContents.isLoadingMainFrame()||!win.webContents.getURL());i++)await wait(250); if (!official(win.webContents.getURL())) throw new Error('任务页面离开豆包官网，已停止'); return win.webContents.executeJavaScript(`(${pageAction.toString()})(${JSON.stringify(action)},${JSON.stringify(payload || {})})`); };
    const click = async target => { if (!target || !Number.isFinite(target.x) || !Number.isFinite(target.y)) throw new Error('页面控件尚未就绪，任务未发送'); win.webContents.sendInputEvent({ type: 'mouseDown', ...target, button: 'left', clickCount: 1 }); win.webContents.sendInputEvent({ type: 'mouseUp', ...target, button: 'left', clickCount: 1 }); await wait(400); };
    const applyOptions=async(values)=>{
        for (const value of values) {
          let option;
          for (let i = 0; i < 40; i++) { option = await invoke('option', { value }); if (option.selected || option.target || option.trigger) break; await wait(250); }
          if (!option.selected && !option.menuOpen && option.trigger) { await click(option.trigger); option = await invoke('option', { value }); }
          if (!option.selected && /^\d+s$/.test(value)) {
            const slider = await invoke('durationSlider', { seconds: Number(value.slice(0, -1)) });
            if (slider) {
              await click(slider.target);
              const press = keyCode => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode }); };
              press('Home'); for (let i = 0; i < slider.steps; i++) press('Right'); await wait(250);
              win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); await wait(250);
              option = await invoke('option', { value });
            }
          }
          if (!option.selected && !option.target) throw new Error(`豆包页面暂未提供可确认的“${value}”控件，任务未发送`);
          if (!option.selected) { await click(option.target); for(let i=0;i<60;i++){option=await invoke('option',{value});if(option.selected)break;await wait(250);} if (!option.selected) throw new Error(`无法回读豆包参数“${value}”，任务未发送`); }
        }
    };

    try {
      await progress({ stage: 'opening', message: '连接所选豆包账号' });
      if ((request.recoverUrl||request.sessionUrl) && (!official(request.recoverUrl||request.sessionUrl) || !/^\/chat\/(?!local_)[a-zA-Z0-9_-]+\/?$/.test(new URL(request.recoverUrl||request.sessionUrl).pathname))) throw new Error('请提供豆包原任务的正式会话链接');
      await win.loadURL(request.recoverUrl || request.sessionUrl || 'https://www.doubao.com/chat/');
      let state;
      for (let i = 0; i < 80; i++) { state = await invoke('inspect'); if (state.login || state.blocked) throw new Error('所选豆包账号需要登录或验证，请在画布“豆包账号”中重新登录'); if (state.editor) break; await wait(250); }
      if (!state?.editor) throw new Error('豆包输入框加载超时，任务未发送');
      if(request.sessionUrl){for(let i=0;i<100&&(!state.userCount||!state.replyCount);i++){await wait(300);state=await invoke('inspect');}}
      let baseline, received = false, recoveredConfirmation = false;
      if (request.recoverUrl) {
        for (let i = 0; i < 80; i++) { state = await invoke('inspect'); if (state.userCount && recoveryMatches(state,request)) break; await wait(250); }
        if (!state.userCount || !recoveryMatches(state,request)) throw new Error('原会话中的提示词与此任务不匹配，未取回也未发送');
        recoveredConfirmation = request.kind === 'video' && confirmationReceipt(state.lastUser) && matchesPrompt(state.recentUsers?.at(-2), request.prompt);
        baseline = { userCount: state.userCount - 1, replyCount: Math.max(0, state.replyCount - 1) }; received = true; sent = true;
        await progress({ stage: 'recovering', message: '只观察并取回原任务结果，不重新生成', conversationUrl: state.url });
      } else {
      // Never append a canvas job to an existing conversation with old results.
      if (!request.sessionUrl && (state.userCount || state.replyCount)) throw new Error('豆包没有打开空白会话，任务未发送；请重新连接账号后再试');
      if(request.sessionUrl&&(!state.userCount||!state.replyCount))throw new Error('豆包项目会话未加载完整，任务未发送');
      if (request.kind === 'text' && !(await invoke('mode', { kind: 'text' })).selected) throw new Error('豆包页面仍处于媒体生成模式，文字任务未发送');
      if (request.kind !== 'text') {
        await progress({ stage: 'mode', message: request.kind === 'image' ? '准备豆包生图模式' : '准备豆包视频模式' });
        let mode, modeReady = false, entryOpened = false, moreOpened = false;
        var conversationalVideo=false;
        for (let i = 0; i < 60; i++) {
          mode = await invoke('mode', { kind: request.kind, preferConversation:!!request.sessionUrl });
          if (mode.conversational) { conversationalVideo=true;modeReady=true;break; }
          if (mode.selected) { modeReady = true; break; }
          if (mode.target) { await click(mode.target); modeReady = true; break; }
          if (mode.entryUrl && !entryOpened && mode.entryUrl === 'https://www.doubao.com/chat/create-image') {
            if(request.sessionUrl&&request.kind==='video'){conversationalVideo=true;modeReady=true;break;} entryOpened = true; await progress({stage:'mode',message:'打开所选账号的AI创作页'}); await win.loadURL(mode.entryUrl); continue;
          }
          if (mode.entryTarget && !moreOpened) { moreOpened = true; await click(mode.entryTarget); continue; }
          await wait(250);
        }
        if (!modeReady) throw new Error('所选账号的豆包创作入口未就绪，任务未发送；请在豆包账号页检查AI创作是否可用');
        if(request.diagnostics==='models'){
          let probe;for(let i=0;i<60;i++){probe=await invoke('option',{value:'Seedance 2.0'});if(probe.trigger)break;await wait(250);}
          await click(probe.trigger);return {preparedOnly:true,diagnostics:await invoke('inputDiagnostics')};
        }
        // Specific model names are optional. Requested parameters must be visible;
        // failure to locate controls must not silently create the wrong output.
        const mixedVideo=request.kind==='video'&&request.references?.some(r=>/^(video|audio)\//.test(r.mime));
        const values = [request.webModel || (mixedVideo?'Seedance 2.0 Fast':null), request.aspectRatio, ...(request.kind === 'video' && request.duration>0 ? [request.duration + 's'] : [])].filter(Boolean);
        if(!conversationalVideo)await applyOptions(values);
      }
      const refs = request.references || [], names = []; let uploadBaseline, preparedUploadKeys = [];
      if (refs.length) {
        await progress({ stage: 'uploading', message: `上传 ${refs.length} 个画布参考素材` });
        uploadBaseline = await invoke('inspect');
        directory = await fs.mkdtemp(path.join(os.tmpdir(), 'neocanvas-doubao-upload-'));
        const files = [];
        for (let i = 0; i < refs.length; i++) {
          const ref = refs[i], match = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\r\n]+)$/i.exec(ref.data || '');
          if (!match || !/^(image|video|audio)\//.test(match[1])) throw new Error('参考素材格式不支持，请从本地素材库导入后连接节点');
          const extension = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a' }[match[1]];
          if (!extension) throw new Error('该参考素材格式尚不支持自动上传');
          const file = path.join(directory, `reference-${i + 1}.${extension}`); await fs.writeFile(file, Buffer.from(match[2], 'base64')); files.push(file); names.push(path.basename(file));
        }
        const dbg = win.webContents.debugger; dbg.attach('1.3');
        try {
          const { root } = await dbg.sendCommand('DOM.getDocument'); let { nodeIds } = await dbg.sendCommand('DOM.querySelectorAll', { nodeId: root.nodeId, selector: '#input-engine-container input[type="file"]' });
          if (!nodeIds.length) ({ nodeIds } = await dbg.sendCommand('DOM.querySelectorAll', { nodeId: root.nodeId, selector: 'input[type="file"]' }));
          const choices = [];
          for (const nodeId of nodeIds) {
            const { attributes } = await dbg.sendCommand('DOM.getAttributes', { nodeId }); const attr = Object.fromEntries(Array.from({length:attributes.length/2},(_,i)=>[attributes[i*2],attributes[i*2+1]]));
            const accepted = (attr.accept || '').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
            choices.push({nodeId,accepted,multiple:attr.multiple!==undefined});
          }
          for(let i=0;i<files.length;i++){
            const compatible=choices.filter(c=>!c.accepted.length||c.accepted.includes(refs[i].mime)||c.accepted.includes((refs[i].mime||'').split('/')[0]+'/*')||c.accepted.includes(path.extname(files[i])));
            if(compatible.length!==1)throw new Error(`当前豆包模型没有可用的${refs[i].mime?.split('/')[0]||''}参考入口，任务未发送；请换用支持该参考类型的模型`);
            await dbg.sendCommand('DOM.setFileInputFiles',{nodeId:compatible[0].nodeId,files:[files[i]]});
            let stable=0;
            for(let tick=0;tick<(request.diagnostics?30:180)&&stable<3;tick++){
              state=await invoke('inspect',{names:names.slice(0,i+1)});if(state.uploadErrorText)throw new Error('豆包参考素材限制：'+state.uploadErrorText+'；任务未发送');if(state.uploadError)throw new Error(`第${i+1}个参考素材上传失败，任务未发送`);
              const keys=state.uploadKeys||[],before=uploadBaseline.uploadKeys||[];
              const count=keys.filter(k=>!before.includes(k)).length;
              const found=state.uploadedNames?.includes(names[i])||count>=i+1;
              stable=found&&!state.uploading&&state.uploadReady!==false?stable+1:0;
              await wait(500);
            }
            if(stable<3){await progress({stage:'upload_failed',message:`未确认第${i+1}/${files.length}个参考素材`,uploadDiagnostic:{expected:i+1,cards:state.uploadCount,matchedNames:state.uploadedNames?.length,pending:state.uploading,ready:state.uploadReady}});throw new Error(`未确认第${i+1}/${files.length}个参考素材上传完成，任务未发送`);}
            await progress({stage:'uploading',message:`已确认 ${i+1}/${files.length} 个参考素材`,uploaded:i+1,totalReferences:files.length});
          }
        } finally { dbg.detach(); }
        preparedUploadKeys = [...new Set((state.uploadKeys || []).filter(key => key && !(uploadBaseline.uploadKeys || []).includes(key)))];
      }
      if(request.kind==='video'&&refs.length){
        await progress({stage:'checking_parameters',message:'上传完成，重新核对视频设置',expectedVideoParameters:{duration:request.duration,aspectRatio:request.aspectRatio}});
        const mixed=refs.some(r=>/^(video|audio)\//.test(r.mime));
        if(!conversationalVideo)await applyOptions([request.webModel||(mixed?'Seedance 2.0 Fast':null),request.aspectRatio,...request.duration>0?[request.duration+'s']:[]].filter(Boolean));
        const verified=await invoke('inspect',{names});
        if(verified.uploadCount<refs.length||!verified.uploadReady||verified.uploading||verified.uploadError)throw new Error('重新核对设置后参考素材未就绪，视频尚未发送');
      }
      // Changing media mode replaces the editor asynchronously. A successful
      // parameter readback does not imply the new composer has mounted yet.
      for (let i = 0; i < 80; i++) { state = await invoke('inspect'); if (state.editor) break; await wait(250); }
      if (!state?.editor) throw new Error('豆包生图输入框尚未就绪，任务未发送');
      let filled;
      for (let i=0;i<80;i++) { try { filled=await invoke('fill',{prompt:request.prompt});break; } catch(error) { if(!/找不到豆包输入框/.test(error.message)||i===79)throw error;await wait(250); } }
      if (normalize(filled.prompt) !== normalize(request.prompt)) throw new Error('提示词回读不一致，任务未发送');
      if (refs.length) {
        // Mode changes and editor replacement may remove or replace attachments
        // after individual upload acknowledgements. Verify the whole set at the
        // final send boundary, for images and text as well as videos.
        const verified = await invoke('inspect', { names });
        const keys = [...new Set((verified.uploadKeys || []).filter(key => key && !(uploadBaseline.uploadKeys || []).includes(key)))];
        const sameKeys = preparedUploadKeys.length === refs.length && keys.length === refs.length && preparedUploadKeys.every(key => keys.includes(key));
        const namesOnly = !preparedUploadKeys.length && !keys.length && verified.uploadedNames?.length === refs.length && verified.uploadCount - (uploadBaseline.uploadCount || 0) === refs.length;
        if ((!sameKeys && !namesOnly) || !verified.uploadReady || verified.uploading || verified.uploadError || verified.uploadErrorText) {
          await progress({ stage: 'upload_failed', message: '发送前参考素材已变化或未完整就绪，任务未发送', uploadDiagnostic: { expected: refs.length, observed: keys.length, pending: !!verified.uploading, ready: !!verified.uploadReady } });
          throw new Error('发送前参考素材已变化或未完整就绪，任务未发送；请重新上传核对');
        }
      }
      let target;for(let attempt=0;attempt<80;attempt++){target=(await invoke('send')).target;if(target)break;await wait(250);}
      if (!target) throw new Error('豆包发送按钮尚未就绪，任务未发送；请检查账号或重试');
      baseline = await invoke('inspect',{names});
      if(normalize(baseline.prompt)!==normalize(request.prompt))throw new Error('发送前提示词已变化，任务未发送');
      if(refs.length){const keys=[...new Set((baseline.uploadKeys||[]).filter(key=>key&&!(uploadBaseline.uploadKeys||[]).includes(key)))];const sameKeys=preparedUploadKeys.length===refs.length&&keys.length===refs.length&&preparedUploadKeys.every(key=>keys.includes(key));const namesOnly=!preparedUploadKeys.length&&!keys.length&&baseline.uploadedNames?.length===refs.length&&baseline.uploadCount-(uploadBaseline.uploadCount||0)===refs.length;if((!sameKeys&&!namesOnly)||!baseline.uploadReady||baseline.uploading||baseline.uploadError||baseline.uploadErrorText)throw new Error('发送前参考素材已变化或未完整就绪，任务未发送；请重新上传核对');}
      if (request.prepareOnly) { await progress({stage:'prepared',message:'视频页面已准备，尚未发送'});if(!request.diagnostics){win.show();win.focus();}return {preparedOnly:true,...request.diagnostics?{diagnostics:await invoke('inputDiagnostics')}:{} }; }
      await progress({ stage: 'sending', message: '发送至豆包', conversationUrl: baseline.url, sendIntent: Date.now() });
      abort(); sent = true; await click(target);
      }
      let last = '', stable = 0, confirmed = !!request.confirmSent || recoveredConfirmation, mediaKey = '', mediaStable = 0, videoViewerOpen=false, receiptReconciled=false,imageReconciled=false,confirmationText='',confirmationStable=0,confirmationSince=0,confirmationLogged=false,confirmReceiptLogged=false;
      for (let i = 0; i < (request.kind === 'video' ? 1200 : request.kind === 'image' ? 600 : 360); i++) {
        state = await invoke('inspect',{includeVideoViewer:videoViewerOpen});
        if (state.sendFailed) {
          const message = '豆包网页显示本轮消息发送失败，未确认受理；请在官方窗口检查网络、账号及安全验证。本轮不会自动重发';
          await progress({stage:'send_failed',message,conversationUrl:state.url});
          win.show();win.focus();const error=new Error(message);error.providerRejected=true;throw error;
        }
        if(request.kind!=='text'&&state.quotaExceeded){await progress({stage:'quota_exhausted',message:'当前豆包账号今日生成免费额度已用完',conversationUrl:state.url});const error=new Error('当前豆包账号今日生成免费额度已用完；请等待额度恢复，或在画布切换其他有额度的已登录账号。本轮不会重发，也不会自动开通订阅');error.providerRejected=true;throw error;}
        if (state.login || state.blocked) throw new Error('豆包需要登录、验证或权益处理；本轮不会重新发送');
        if(request.kind==='video'&&confirmed&&!confirmReceiptLogged&&matchesPrompt(state.lastUser,confirmation)&&matchesPrompt(state.recentUsers?.at(-2),request.prompt)){confirmReceiptLogged=true;await progress({stage:'generating',message:'官网已收到确认，正在生成视频',confirmReceivedAt:Date.now(),conversationUrl:state.url});}
        const reconciledReceipt = receiptReconciled && !matchesPrompt(baseline.lastUser, request.prompt) && matchesPrompt(state.lastUser, request.prompt) && !!(state.text || state.videos?.length || state.images?.length);
        if (!received && matchesPrompt(state.lastUser,request.prompt) && (state.userCount > baseline.userCount || reconciledReceipt)) {
          // Virtualized history can shrink after reload. Only rebase when the
          // complete new prompt and a reply scoped to it are both present.
          if (reconciledReceipt && state.replyCount <= baseline.replyCount) baseline.replyCount = Math.max(0,state.replyCount - 1);
          received = true; await progress({ stage: 'waiting', message: '豆包已收到本轮消息，等待结果', conversationUrl: state.url, receivedAt: Date.now() });
        }
        // The video composer can move to a formal conversation whose first
        // client render virtualizes message counts or omits the published user bubble.
        // Re-open that same conversation once, then require the full prompt receipt.
        // This is a read-only reconciliation, never another send.
        if(!received&&!receiptReconciled&&i>=8&&official(state.url)&&/^\/chat\/(?!local_)[a-zA-Z0-9_-]+\/?$/.test(new URL(state.url).pathname)){
          receiptReconciled=true;await progress({stage:'reconciling',message:'核对本轮会话回执，不重新发送',conversationUrl:state.url});await win.loadURL(state.url);continue;
        }
        if (!received && i > 40) {await progress({stage:'needs_review',message:'未确认消息回执，保留原任务，不自动重发',conversationUrl:state.url,receiptDiagnostic:{userCount:state.userCount,replyCount:state.replyCount,editorLength:state.prompt.length,userLength:state.lastUser?.length,expectedLength:request.prompt.length}});throw new Error('已尝试发送，但未确认本轮消息回执；请核对原会话，不会自动重发');}
        if (received && state.replyCount > baseline.replyCount) {
          if(request.kind==='image'&&state.imagesPending&&!state.generating&&!imageReconciled&&i>=8&&official(state.url)&&/^\/chat\/(?!local_)[a-zA-Z0-9_-]+\/?$/.test(new URL(state.url).pathname)){
            imageReconciled=true;await progress({stage:'fetching_original',message:'图片已生成，正在核对原图，不重新生成',conversationUrl:state.url});await win.loadURL(state.url);mediaKey='';mediaStable=0;continue;
          }
          if(request.kind==='video'){
            const observed=parseVideoConfirmation(state.text,request);
            if(observed.isConfirmation){
              if(confirmed){await wait(1000);continue;}
              if(request.recoverUrl&&!request.autoConfirmRecovery){
                await progress({stage:'awaiting_manual_confirmation',message:'原会话尚待视频参数确认；本次只取回，不会发送确认。请在官网核对并手动确认，再取回结果',conversationUrl:state.url});
                const error=new Error('原会话尚待视频参数确认；请在官网核对并手动确认后，再取回原结果。本次未发送任何确认消息');error.videoNotConfirmed=true;throw error;
              }
              confirmationSince||=Date.now();
              const signature=normalize(state.text);confirmationStable=signature===confirmationText?confirmationStable+1:0;confirmationText=signature;
              if(!confirmationLogged){confirmationLogged=true;await progress({stage:'confirmation_pending',message:'等待官网完整显示视频参数，再核对确认',conversationUrl:state.url,expectedVideoParameters:observed.expected});}
              // Some completed replies never render an action bar. If the
              // explicit stop control is absent, require a longer stable full
              // confirmation before treating that display heuristic as stale.
              const settledWithoutBar = state.streaming && state.generating === false && confirmationStable >= 5 && observed.complete;
              if((state.streaming&&!settledWithoutBar)||confirmationStable<3||!observed.complete){
                if(confirmationStable>=3&&Date.now()-confirmationSince>120000){
                  await progress({stage:'confirmation_unreadable',message:'官网确认状态或参数未能核实，原会话保留',confirmationObservation:observed});
                  const detail=observed.missing.length?'缺少'+observed.missing.join('、'):'官网仍显示正在输出';
                  const error=new Error('官网视频确认参数尚未读取完整（'+detail+'），尚未确认开始生成');error.videoNotConfirmed=true;throw error;
                }
                await wait(1000);continue;
              }
              await progress({stage:'checking_confirmation',message:'核对官网最终视频参数',confirmationObservation:observed,conversationUrl:state.url});
              if(observed.mismatch){const error=new Error('视频参数不一致：画布 '+request.duration+'秒 / '+request.aspectRatio+'，官网 '+(observed.automatic?'自动':observed.seconds.join('、')+'秒')+' / '+observed.ratios.join('、')+(observed.models.length?' / '+observed.models.join('、'):'')+'；尚未确认开始生成');error.videoNotConfirmed=true;throw error;}
              if(normalize((await invoke('fill',{prompt:confirmation})).prompt)!==normalize(confirmation))throw new Error('视频确认文字未能回读，未发送');
              let send;for(let attempt=0;attempt<30;attempt++){send=(await invoke('send')).target;if(send)break;await wait(250);}if(!send)throw new Error('视频确认发送按钮未就绪，未发送');
              await progress({stage:'confirming',message:'参数核对一致，确认本轮视频生成',confirmIntent:Date.now(),conversationUrl:state.url});
              confirmed=true;await click(send);continue;
            }
          }
          if(request.kind==='video'&&!videoViewerOpen&&!state.videos?.length){
            const poster=await invoke('openVideoResult');
            if(poster?.target){videoViewerOpen=true;await progress({stage:'loading_video',message:'视频已生成，打开本轮播放器取回结果',conversationUrl:state.url});await click(poster.target);continue;}
          }
          if (request.kind === 'text' && state.text && !state.streaming) {
            stable = state.text === last ? stable + 1 : 0; last = state.text;
            if (stable >= 4) { completed = true; return { text: state.text, model: '豆包网页', conversationUrl: state.url, accountId }; }
          }
          const media = request.kind === 'image' ? state.images : request.kind === 'video' ? state.videos : [];
          const nextMediaKey = JSON.stringify((media || []).map(m=>m.url).filter(Boolean).sort());
          mediaStable = nextMediaKey === mediaKey ? mediaStable + 1 : 0; mediaKey = nextMediaKey;
          // Image-only replies can omit the text action bar. Loaded images that
          // stay unchanged are results, even when that text-specific heuristic
          // remains "streaming". Never accept an actively generating response.
          const imageReady=request.kind!=='image'||!state.imagesPending&&mediaStable>=3;
          if (imageReady&&media?.length && (!state.streaming || request.kind === 'image' && state.generating === false && mediaStable >= 5 || request.kind==='video'&&media.every(m=>m.ready))) {
            const unique = [...new Set(media.map(m=>m.url))];
            if (unique.length > 16) throw new Error('本轮结果超过 16 个，已停止取回，不会重新生成');
            const items = [];
            for (const url of unique) {
            await progress({ stage: 'result_ready', message: '豆包已生成，准备取回结果', conversationUrl: state.url });
            if (url.startsWith('blob:https://www.doubao.com/') || /^data:(image|video)\//.test(url)) {
              const inline = await invoke('downloadInline', { url });
              const extension = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/webm': 'webm' }[inline.mime];
              if (!extension || !inline.mime.startsWith(request.kind + '/')) throw new Error('内嵌结果类型与节点不符');
              items.push({ base64: inline.base64, mime: inline.mime, extension }); continue;
            }
            if (!allowedMedia(url)) throw new Error('暂不支持该媒体来源：' + (()=>{try{return new URL(url).hostname;}catch{return '地址未就绪';}})() + '，本轮不会重发');
            await progress({ stage: 'downloading', message: '保存豆包生成结果', conversationUrl: state.url });
            let next = url, response;
            for (let j = 0; j < 6; j++) {
              if (!allowedMedia(next)) throw new Error('结果下载重定向到未支持的地址');
              response = await win.webContents.session.fetch(next, { redirect: 'manual', signal });
              if (response.status >= 300 && response.status < 400) { next = new URL(response.headers.get('location'), next).href; await response.body?.cancel(); } else break;
            }
            if (!response?.ok) throw new Error('豆包结果下载失败，本轮不会重新生成');
            const parts = []; let size = 0;
            for await (const part of response.body) { size += part.length; if (size > 100 * 1024 * 1024) throw new Error('生成结果超过 100 MB'); parts.push(Buffer.from(part)); }
            const bytes = Buffer.concat(parts), mime = (response.headers.get('content-type') || '').split(';')[0];
            const extension = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/webm': 'webm' }[mime];
            if (!extension || !mime.startsWith(request.kind + '/')) throw new Error('下载结果类型与节点不符，本轮不会重发');
            items.push({ bytes, mime, extension });
            }
            completed = true; return { ...(items.length === 1 ? items[0] : { items }), model: '豆包网页', accountId, conversationUrl: state.url };
          }
        }
        await wait(1000);
      }
      throw new Error('豆包结果等待超时，已保留原会话，不会自动重新提交');
    } catch (error) {
      if(request.diagnostics&&!signal?.aborted&&!win.isDestroyed())error.diagnostics=await invoke('inputDiagnostics').catch(()=>null);
      if (request.prepareOnly && !win.isDestroyed()) win.show();
      if(error.videoNotConfirmed)error.message+='；已保留原会话，可取回继续处理';
      if (sent&&!error.providerRejected&&!error.videoNotConfirmed) error.message += '；本轮可能已受理，请勿重复运行。'; throw error;
    } finally {
      if (directory) await fs.rm(directory, { recursive: true, force: true });
      if (!request.prepareOnly && (completed || !sent)) { for(const child of taskWindows)if(!child.isDestroyed())child.destroy(); tasks.delete(request.id); }
    }
  }
  return {
    async inspect(accountId,url){
      if(!official(url)||!/^\/chat\/(?!local_)[a-zA-Z0-9_-]+\/?$/.test(new URL(url).pathname))throw Error('仅可核对原任务的正式会话');
      const win=new BrowserWindow({show:false,webPreferences:{partition:'persist:neocanvas-'+accountId,contextIsolation:true,sandbox:true,nodeIntegration:false,webSecurity:true,backgroundThrottling:false}});
      win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',(e,next)=>{if(!official(next))e.preventDefault();});
      try{await win.loadURL(url);let state;for(let i=0;i<80;i++){if(!official(win.webContents.getURL()))throw Error('原会话页面离开官网');state=await win.webContents.executeJavaScript(`(${pageAction.toString()})("receiptDiagnostics")`);if(state.userCount){state.reply=await win.webContents.executeJavaScript(`(${pageAction.toString()})("replyDiagnostics")`);state.input=await win.webContents.executeJavaScript(`(${pageAction.toString()})("inputDiagnostics")`);return state;}await new Promise(r=>setTimeout(r,250));}return state;}finally{if(!win.isDestroyed())win.destroy();}
    },
    async generate(id, request, options) {
      const queueKey=request.independentSession?`${id}:${request.id}`:id,existing=queues.get(queueKey),prior=existing||Promise.resolve();
      if(options?.signal?.aborted)throw new Error('任务已取消，未发送');
      if(existing)await options?.progress?.({stage:'account_queue',message:'等待当前豆包账号的上一任务结束，尚未发送'});
      const task = prior.catch(() => {}).then(() => execute(id, request, options)); queues.set(queueKey, task);
      const clear=()=>{if(queues.get(queueKey)===task)queues.delete(queueKey);};task.then(clear,clear);
      let abort;
      const cancelled=new Promise((_,reject)=>{abort=()=>reject(new Error('任务已取消，排队任务未发送'));options?.signal?.addEventListener('abort',abort,{once:true});if(options?.signal?.aborted)abort();});
      try {return await Promise.race([task,cancelled]);}finally{options?.signal?.removeEventListener('abort',abort);}
    },
    close() { for (const windows of tasks.values()) for(const w of windows)if (!w.isDestroyed()) w.destroy(); tasks.clear(); },
  };
}
module.exports = { createGenerationDriver };
