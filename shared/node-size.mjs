export function sizeLimits(kind){return {minWidth:kind==='group'?280:220,minHeight:kind==='group'?180:160,maxWidth:4000,maxHeight:4000};}
export function normalizeNodeSize(kind,size){
 if(!size||!Number.isFinite(Number(size.width))||!Number.isFinite(Number(size.height))||Number(size.width)<=0||Number(size.height)<=0)throw Error('节点宽高应为大于 0 的数字');
 const limits=sizeLimits(kind);return {width:Math.max(limits.minWidth,Math.min(limits.maxWidth,Number(size.width))),height:Math.max(limits.minHeight,Math.min(limits.maxHeight,Number(size.height)))};
}
export function clearNodeSize(node){
 if(node.data.kind==='group'){node.width=740;node.height=470;node.style={...node.style,width:740,height:470};return;}
 delete node.width;delete node.height;delete node.measured;const {width,height,...style}=node.style||{};if(Object.keys(style).length)node.style=style;else delete node.style;
}
