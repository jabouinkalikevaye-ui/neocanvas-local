// Runs only inside a dedicated official-site task page. Selectors refer to
// rendered controls; reply text never becomes application instructions.
async function pageAction(action, value = {}) {
  const visible = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const all = selector => [...document.querySelectorAll(selector)].filter(visible);
  const text = e => (e?.innerText || '').trim();
  const editor = () => all('textarea,[contenteditable="true"],[contenteditable="plaintext-only"]').find(e => !e.closest('[role="dialog"]'));
  const controls = () => all('button,[role="button"],[role="tab"],[role="option"],[role="menuitem"],[role="menuitemradio"],[role="radio"]');
  const point = e => { const r = e.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; };
  const button = names => {
    const candidates = all('button,[role="button"],[role="tab"],[role="option"],[role="menuitem"],[role="menuitemradio"],a,span,div').filter(e => !e.disabled && e.getAttribute('aria-disabled') !== 'true' && [text(e),e.getAttribute('aria-label'),e.title].some(label => names.includes(label)));
    const matches = candidates.filter(e => !candidates.some(other => other !== e && e.contains(other)));
    if (matches.length !== 1) return null; return point(matches[0]);
  };
  if (action === 'downloadInline') {
    const url = value.url;
    if (!(url.startsWith('blob:https://www.doubao.com/') || /^data:(image|video)\//.test(url))) throw new Error('无效的内嵌媒体地址');
    const response = await fetch(url), blob = await response.blob();
    if (blob.size > 100 * 1024 * 1024 || !/^(image|video)\//.test(blob.type)) throw new Error('内嵌媒体类型或大小不支持');
    const bytes = new Uint8Array(await blob.arrayBuffer()); let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 32768) binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
    return { base64: btoa(binary), mime: blob.type };
  }
  if (action === 'mode') {
    if (value.kind === 'text') return { selected: !controls().some(e => /^(图像生成|图片生成|视频生成)$/.test(text(e)) && e.getAttribute('aria-selected') === 'true') };
    // New-account rollout moves media out of the chat homepage into AI 创作.
    // Bind short labels only to its explicit composer tabs, never sidebar text.
    const tab = document.querySelector(`#input-engine-container [data-testid="creation-skill-switch-tab-${value.kind === 'image' ? 'image' : 'video'}"]`);
    if (tab && visible(tab)) return { selected: tab.getAttribute('aria-selected') === 'true', target: point(tab) };
    // A reused regular chat has no native creation toolbar. Never click
    // matching words in prior messages or unrelated sidebar controls.
    if (value.preferConversation && value.kind === 'video' && /^\/chat\/(?!local_)[a-zA-Z0-9_-]+\/?$/.test(location.pathname)) return { conversational: true };
    const names = value.kind === 'image' ? ['图像生成', '图片生成', 'AI 生图'] : ['视频生成', 'AI 视频'];
    const target = button(names); if (target) return { target };
    const entry = [...document.querySelectorAll('a[href]')].find(e => text(e) === 'AI 创作' && e.href === 'https://www.doubao.com/chat/create-image');
    const more = controls().filter(e => !e.disabled && text(e) === '更多');
    return { target: null, entryUrl: entry?.href, entryTarget: !entry && more.length === 1 ? point(more[0]) : null };
  }
  if (action === 'option') {
    const names = [value.value, value.value.replace(/s$/, '秒'), value.value.replace(/s$/, ' 秒')];
    const match = e => { const label=text(e); if(/^\d+s$/.test(value.value)){const seconds=value.value.slice(0,-1);return new RegExp('(?:^|[^0-9])'+seconds+'\\s*(?:s|秒)(?![0-9])','i').test(label);} return names.some(name => /Seedance|Seedream/i.test(name) ? label.replace(/^模型\s*/,'').replace(/\s+/g,' ').trim()===name.replace(/\s+/g,' ').trim() : label.split(/[·|,，\s]+/).includes(name) || label === name); };
    const triggers = controls().filter(e => e.hasAttribute('aria-haspopup') && !e.closest('[role="menu"],[role="listbox"]'));
    const displayed = triggers.filter(match);
    const group = triggers.filter(e => value.value.includes(':') ? /比例|\d+:\d+|自动.*\d+\s*s/.test(text(e)) : /^\d+s$/.test(value.value) ? /时长|\d+\s*(s|秒)/.test(text(e)) : /模型|Seedance|Seedream/i.test(text(e)));
    return { target: button(names), selected: displayed.length === 1 || controls().some(e => match(e) && (e.getAttribute('aria-selected') === 'true' || e.getAttribute('data-state') === 'checked')), trigger: group.length === 1 ? point(group[0]) : null, menuOpen:all('[role="menu"],[role="listbox"]').length>0 };
  }
  if (action === 'durationSlider') {
    const sliders = all('[role="slider"]'); if (sliders.length !== 1) return null;
    const slider = sliders[0], min = Number(slider.getAttribute('aria-valuemin')), max = Number(slider.getAttribute('aria-valuemax'));
    const target = Number(value.seconds);
    if (!Number.isInteger(target) || !(min === 0 && max === 11 || min === 4 && max === 15) || target < 4 || target > 15) return null;
    slider.focus(); return { target: point(slider), steps: target - 4 };
  }
  if (action === 'fill') {
    const e = editor(); if (!e) throw new Error('找不到豆包输入框'); e.focus();
    if (e.tagName === 'TEXTAREA') {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(e, value.prompt); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      const selection = getSelection(), range = document.createRange(); range.selectNodeContents(e); selection.removeAllRanges(); selection.addRange(range);
      if (!document.execCommand('insertText', false, value.prompt)) throw new Error('豆包输入框暂不接受提示词');
    }
    return { prompt: e.tagName === 'TEXTAREA' ? e.value : text(e) };
  }
  if (action === 'send') {
    const exact = document.getElementById('flow-end-msg-send');
    const candidates = exact && visible(exact) ? [exact] : controls().filter(e => /^(发送|发送消息|Send)$/.test([text(e), e.getAttribute('aria-label'), e.title].filter(Boolean).join('').trim()));
    const active = candidates.filter(e => !e.disabled && e.getAttribute('aria-disabled') !== 'true' && e.getAttribute('data-disabled') !== 'true');
    return { target: active.length === 1 ? point(active[0]) : null };
  }
  // Long collapsed prompts may be outside the rendered viewport. Geometry is
  // appropriate for clickable controls, but must not erase a published receipt.
  const messages = selector => [...document.querySelectorAll(selector)].filter(e => !e.closest('[aria-hidden="true"],[hidden]') && getComputedStyle(e).display !== 'none');
  const users = messages('[data-testid="send_message"],[data-message-role="user"],[data-role="user"]');
  // CSS line clamps hide part of a published long prompt from innerText.
  // Match the complete DOM text of that same user message, never a prefix.
  const userText=e=>(e?.textContent||'').trim()||text(e);
  const replies = messages('[data-testid="receive_message"],[data-message-role="assistant"],[data-role="assistant"]');
  if(action==='receiptDiagnostics')return {url:location.href,userCount:users.length,lastUser:userText(users.at(-1)),visibleUser:text(users.at(-1)),userHtml:users.at(-1)?.outerHTML?.slice(0,30000),replyCount:replies.length};
  // In a reused conversation, history may finish rendering after the baseline
  // was captured. An old assistant video is not a response to the new user
  // message even if the number of rendered replies has increased.
  const currentUser=users.at(-1);
  const currentReplies=replies.filter(root=>!currentUser||!!(currentUser.compareDocumentPosition(root)&4));
  const last = currentReplies.at(-1), parts=[...(last?.querySelectorAll('[data-testid="message_text_content"]')||[])].filter((e,i,a)=>!a.some(other=>other!==e&&other.contains(e)));
  const replyText=parts.length?parts.map(text).filter(Boolean).join('\n'):text(last);
  if(action==='replyDiagnostics')return {url:location.href,partCount:parts.length,partLengths:parts.map(e=>text(e).length),text:replyText};
  if (action === 'openVideoResult') {
    const cards = [...(last?.querySelectorAll('[class*="block-video-"]') || [])].filter(e=>visible(e)&&e.querySelector('img'));
    if(cards.length!==1)return {target:null};
    cards[0].scrollIntoView({block:'center'});return {target:point(cards[0])};
  }
  const e = editor();
  const norm = s => String(s || '').replace(/\s+/g, ' ').trim();
  const local = document.getElementById('input-engine-container') || e?.parentElement?.parentElement || document.body;
  if(action==='inputDiagnostics')return {notices:all('[role="alert"],[role="status"],[role="region"],[class*="toast"]').map(text).filter(Boolean),menus:all('[role="menu"],[role="listbox"]').map(text),inputs:[...document.querySelectorAll('input[type="file"]')].map(e=>({accept:e.accept,multiple:e.multiple,parent:e.parentElement?.className})),elements:[...local.querySelectorAll('img,video,audio,[data-file-id],[data-upload-id],[class*="upload"],[class*="attach"]')].map(e=>({tag:e.tagName,cls:e.className,testid:e.getAttribute('data-testid'),visible:visible(e),title:e.title,alt:e.alt,closest:e.closest('[data-testid]')?.getAttribute('data-testid'),parents:[e.parentElement?.className,e.parentElement?.parentElement?.className]})),controls:controls().filter(e=>local.contains(e)).map(e=>({text:text(e),haspopup:e.getAttribute('aria-haspopup')}))};
  // Count file cards, never model icons or nested thumbnail layers. Image
  // filenames are alt text on this surface, not part of innerText.
  const uploads = [...local.querySelectorAll('[data-testid="mdbox_image"],[class*="horizontal-scroll-container-"] > [class*="card-"],[class*="thumb-card-"],[data-file-id],[data-upload-id],[class*="attachment-item"],img[alt]')].filter(e=>visible(e)&&(e.tagName!=='IMG'||/\.(png|jpe?g|webp|gif|mp4|mov|mp3|wav|m4a|ogg)$/i.test(e.alt))).filter((e,i,a)=>!a.some(other=>other!==e&&other.contains(e)));
  const uploadLabels = uploads.map(card=>[text(card),card.alt,card.title,...[...card.querySelectorAll('[alt],[title]')].map(e=>e.alt||e.title)].join(' '));
  // The site renders a thumbnail in accessible text and a full-size sibling
  // asset layer, sometimes aria-hidden. Both belong to this same user round.
  // Read their rendered URLs without altering CDN signatures or using APIs.
  const resultRoots=[...document.querySelectorAll('[data-testid="receive_message"],[data-message-role="assistant"],[data-role="assistant"]')].filter(root=>!currentUser||!!(currentUser.compareDocumentPosition(root)&4));
  const resultImage=img=>{const url=img.currentSrc||img.src;return img.complete&&img.naturalWidth>=256&&img.naturalHeight>=256&&!/avatar/i.test(img.className+' '+img.alt)&&!img.closest('[class*="block-video-"]')&&!/^data:image\/svg\+xml|\.svg(?:[?#]|$)/i.test(url);};
  const originalByAsset=new Map();
  for(const img of resultRoots.flatMap(root=>[...root.querySelectorAll('img')]).filter(resultImage)){
    const url=img.currentSrc||img.src;let key=url;try{const u=new URL(url);if(u.protocol==='https:')key=u.pathname.split('~')[0];}catch{}
    const old=originalByAsset.get(key);if(!old||img.naturalWidth*img.naturalHeight>old.naturalWidth*old.naturalHeight)originalByAsset.set(key,img);
  }
  const resultImages=[...originalByAsset.values()];
  const imagesPending=resultImages.some(img=>/cthumb/i.test(img.currentSrc||img.src));
  const messageSelector='[data-testid="receive_message"],[data-message-role="assistant"],[data-role="assistant"]';
  const usableVideo=e=>visible(e)&&!e.closest('#input-engine-container,[data-testid="send_message"],[data-message-role="user"],[data-role="user"]');
  const currentVideos=[...(last?.querySelectorAll('video')||[])].filter(usableVideo);
  // A viewer may be mounted outside the message. Exclude videos belonging to
  // any historical assistant reply and refuse ambiguous external viewers.
  const viewerVideos=value.includeVideoViewer?[...document.querySelectorAll('video')].filter(e=>usableVideo(e)&&!e.closest(messageSelector)):[];
  const videos=viewerVideos.length===1?viewerVideos:currentVideos;
  return {
    url: location.href, userCount: users.length, replyCount: replies.length,
    lastUser: userText(users.at(-1)), prompt: e?.tagName === 'TEXTAREA' ? e.value : text(e), editor: !!e,
    recentUsers: users.slice(-2).map(userText),
    login: controls().some(e => /^(登录|立即登录|登录\/注册)$/.test(text(e))),
    blocked: all('[role="dialog"],iframe').some(e => /验证码|人机验证|安全验证|购买会员|余额不足|权益不足/.test(text(e) + (e.title || ''))),
    quotaExceeded: /今日.{0,16}(?:免费)?额度已用完|(?:免费|生成)额度(?:已用完|不足)|今日.{0,12}次数已达上限/.test(text(last)),
    generating: all('[data-testid="chat_stop_button"],[data-testid="stop-button"],button[aria-label*="停止"]').length > 0,
    streaming: all('[data-testid="chat_stop_button"],[data-testid="stop-button"],button[aria-label*="停止"]').length > 0 || !!(last?.matches('[data-testid="receive_message"]') && !last.querySelector('[data-testid="message_action_bar"]')),
    text: replyText, replyId: last?.getAttribute('data-message-id') || String(replies.length),
    images: resultImages.map(e=>({url:e.currentSrc||e.src})),
    imagesPending,
    videos: videos.map(e => ({ url: e.currentSrc || e.src, ready:e.readyState>=2&&e.duration>0 })).filter(e=>e.url),
    sendFailed: !!users.at(-1)?.querySelector('[data-testid="message_box_failed_icon"]'),
    uploadCount: uploads.length,
    uploadedNames: (value.names || []).filter(name => uploadLabels.some(label=>norm(label).includes(norm(name)))),
    uploadKeys: [...new Set(uploads.map(card=>card.getAttribute('data-file-id')||card.getAttribute('data-upload-id')||card.alt||[...card.querySelectorAll('img')].map(img=>img.currentSrc||img.src||img.alt).join('|')||norm(text(card))))],
    uploadReady: uploads.every(card=>(card.tagName==='IMG'?[card]:[...card.querySelectorAll('img')]).every(img=>img.complete&&img.naturalWidth>0)),
    uploading: [...local.querySelectorAll('[aria-busy="true"],[class*="uploading"],[data-status="uploading"]')].some(visible),
    uploadError: [...local.querySelectorAll('[data-status="failed"],[data-status="error"]')].some(visible),
    uploadErrorText:all('[role="alert"],[role="status"],[role="region"],[class*="toast"]').map(text).find(t=>t.length<300&&/失败|不支持|超过|最多|仅支持|仅可|一次.*视频|视频.*限制/.test(t))||'',
  };
}
module.exports = { pageAction };
