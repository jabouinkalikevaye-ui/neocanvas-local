// Distribute a script across the known timeline. This is an estimate, not speech alignment.
export function distributeScript(script, duration) {
  if (!Number.isFinite(duration) || duration <= 0 || duration > 180) throw Error('请先添加主画面素材');
  const source=String(script||'').trim();
  if (!source) throw Error('请先输入文稿');
  const sentences=source.split(/(?<=[。！？!?；;])|\r?\n/u).map(x=>x.trim()).filter(Boolean);
  const lines=[];
  for (const sentence of sentences) {
    const chars=Array.from(sentence);
    while(chars.length) lines.push(chars.splice(0,22).join(''));
  }
  if (lines.length>100) throw Error('文稿拆分后超过 100 条字幕，请缩短文稿');
  const weights=lines.map(x=>Math.max(1,Array.from(x.replace(/[\s，。！？、,.!?；;：:]/gu,'')).length));
  const weightTotal=weights.reduce((a,b)=>a+b,0);
  if (weights.some(weight=>duration*weight/weightTotal<0.01)) throw Error('主画面太短，请延长画面或缩短文稿');
  let accumulated=0;
  return lines.map((text,i)=>{
    const start=duration*accumulated/weightTotal;
    accumulated+=weights[i];
    return {text,start,end:i===lines.length-1?duration:duration*accumulated/weightTotal,style:'classic'};
  });
}

// Align source text to ASR segments using common characters. The recognizer supplies
// segment timing, so this is sentence/segment-level alignment, not word timing.
export function alignScriptToSpeech(script, segments) {
 const chars=Array.from(String(script||'').trim());
 if(!chars.length)throw Error('请先输入文稿');
 const normalized=(s)=>Array.from(String(s)).map(c=>c.toLowerCase()).filter(c=>/[\p{L}\p{N}]/u.test(c));
 const scriptTokens=[];
 chars.forEach((c,i)=>{const n=normalized(c);n.forEach(t=>scriptTokens.push({text:t,index:i}))});
 const valid=(segments||[]).filter(s=>typeof s.text==='string'&&Number.isFinite(s.start)&&Number.isFinite(s.end)&&s.end>s.start&&normalized(s.text).length);
 if(!valid.length)throw Error('没有识别到语音，请检查素材是否有声音');
 if(valid.length>100)throw Error('识别片段超过 100 条，请分段处理');
 let transcript=[],ends=[];
 for(const s of valid){transcript.push(...normalized(s.text));ends.push(transcript.length)}
 const n=scriptTokens.length,m=transcript.length;
 if(!n||n>2500||m>2500)throw Error('文稿或识别内容过长，请分段处理');
 const width=m+1,dp=new Uint16Array((n+1)*width);
 for(let i=1;i<=n;i++)for(let j=1;j<=m;j++)dp[i*width+j]=scriptTokens[i-1].text===transcript[j-1]?dp[(i-1)*width+j-1]+1:Math.max(dp[(i-1)*width+j],dp[i*width+j-1]);
 if(dp[n*width+m]/Math.max(n,m)<.55)throw Error('文稿与识别内容差异较大，请检查文稿或选择正确的片段');
 let i=n,j=m;const pairs=[];
 while(i&&j){if(scriptTokens[i-1].text===transcript[j-1]){pairs.push([j-1,scriptTokens[i-1].index]);i--;j--}else if(dp[(i-1)*width+j]>=dp[i*width+j-1])i--;else j--}
 pairs.reverse();
 const cuts=[0];
 for(let k=0;k<valid.length-1;k++){
   const boundary=ends[k];let before=-1,after=chars.length;
   for(const [t,s] of pairs){if(t<boundary)before=s;else {after=s;break}}
   let cut=before<0?0:before+1;
   while(cut<after&&!/[\p{L}\p{N}]/u.test(chars[cut]))cut++;
   cut=Math.max(cuts.at(-1),Math.min(chars.length,cut));cuts.push(cut);
 }
 cuts.push(chars.length);
 const rows=valid.map((s,k)=>({text:chars.slice(cuts[k],cuts[k+1]).join('').trim(),start:s.start,end:s.end,style:'classic'})).filter(s=>s.text);
 if(rows.some(s=>s.text.length>500))throw Error('单条字幕过长，请拆分文稿或分段处理');
 return rows;
}
