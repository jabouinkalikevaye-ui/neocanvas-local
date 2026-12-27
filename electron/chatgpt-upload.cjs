function pickChatGPTFileInput(candidates){
 return candidates.filter(({attributes:a})=>!Object.hasOwn(a,'capture')&&!Object.hasOwn(a,'disabled')&&(!a.accept||/image|\.png|\.jpe?g|\.webp/i.test(a.accept))).map(c=>{const a=c.attributes;return {...c,score:(!a.accept?1:/video/i.test(a.accept)?20:30)+(Object.hasOwn(a,'multiple')?5:0)+(/添加照片|add photos|upload photos/i.test(a['aria-label']||'')?10:0)};}).sort((a,b)=>b.score-a.score)[0]?.nodeId;
}
module.exports={pickChatGPTFileInput};
