// Original locally rendered text styles. No external template files are needed.
const item=(id,label,group,color,border,shadow,box=false)=>({id,label,group,color,border,shadow,box});
export const textStyles=[
 item('chalk','纯白粗描边','黑白','#ffffff','#121212','#111111'),item('ink','墨黑白边','黑白','#101010','#ffffff','#777777'),item('snow','雪白柔影','黑白','#ffffff','#444444','#333333'),
 item('sun','明亮金黄','黄色','#ffda35','#493000','#8a5600'),item('gold','金色标题','黄色','#ffd36a','#7d4100','#b06900'),item('lemon','柠檬黑边','黄色','#fff36a','#171717','#444444'),
 item('scarlet','热烈红','红色','#ff4343','#ffffff','#7a1111'),item('coral','珊瑚红','红色','#ff8878','#ffffff','#a33c3c'),item('ruby','深红金边','红色','#cc2222','#ffe46b','#631515'),
 item('azure','天蓝白边','蓝色','#65bfff','#ffffff','#154caa'),item('royal','宝蓝黄边','蓝色','#2877ee','#ffdc43','#092d77'),item('ice','冰蓝文字','蓝色','#a9f3ff','#126486','#157a9a'),
 item('rose','甜粉白边','粉色','#ff8fb2','#ffffff','#a73d6b'),item('peach','蜜桃粉','粉色','#ffd2d0','#b55060','#7d3344'),item('pinkpop','粉黄跳色','粉色','#ff72b7','#ffeb53','#b43872'),
 item('leaf','清新绿','绿色','#8de99a','#174c27','#387747'),item('mint','薄荷绿','绿色','#c0ffe3','#256b52','#3b8970'),item('forest','森林深绿','绿色','#204732','#f3f9d8','#1a3421'),
 item('violet','淡紫光','紫色','#d0adff','#ffffff','#7044a3'),item('lilac','浅紫白边','紫色','#e3d3ff','#6b4a8f','#67458e'),
 item('paper','纸白墨影','黑白','#f2ede1','#29251f','#72685e'),item('charcoal','炭黑柔边','黑白','#292b2f','#e1e1e1','#777777'),
 item('amber','琥珀金','黄色','#ffbc36','#743c00','#c26e00'),item('cream','奶油黄','黄色','#fff0a6','#966a32','#6b4830'),
 item('vermilion','朱砂白边','红色','#e93629','#fff0dc','#791813'),item('wine','酒红浅边','红色','#9c1e38','#ffd4c8','#51111e'),
 item('ocean','海蓝亮边','蓝色','#218cc1','#ddfaff','#123f6b'),item('indigo','靛蓝奶白','蓝色','#4254aa','#fff6dd','#1b275a'),
 item('cherry','樱花粉','粉色','#ffb4c8','#8a445d','#ad5978'),item('magenta','莓果粉','粉色','#d52f81','#fff5d1','#6e154b'),
 item('lime','青柠绿','绿色','#c4f566','#335c1c','#568c2f'),item('jade','翡翠绿','绿色','#2ebc8a','#e8ffdd','#176e5e'),
 item('grape','葡萄紫','紫色','#9564ce','#f9e6ff','#4f2478'),item('orchid','兰花紫','紫色','#e8b8f5','#684977','#864b98'),
 item('vlog','生活日记','文字模板','#fff8e4','#65402b','#503a30',true),item('focus','重点标注','文字模板','#fff15b','#b8340d','#7a2100',true),item('knowledge','知识分享','文字模板','#ffffff','#236f90','#1a4860',true),item('story','故事标题','文字模板','#fff0cf','#4d2b1a','#3b2119',true),
 item('softfade','柔光淡入','文字模板','#ffffff','#2b3440','#263340'),item('rising','缓缓升起','文字模板','#fff1b0','#7c4a1a','#654121'),item('sway','轻轻摇摆','文字模板','#a9efff','#23566d','#173b50'),item('pulse','呼吸闪耀','文字模板','#ffed7b','#80400c','#875512')
];
const animations={vlog:'left',focus:'right',knowledge:'up',story:'down',softfade:'fade',rising:'rise',sway:'sway',pulse:'pulse'};
export const textStyleRender=Object.fromEntries(textStyles.map(s=>[s.id,{fontcolor:'0x'+s.color.slice(1),borderw:3,bordercolor:'0x'+s.border.slice(1),shadowcolor:'0x'+s.shadow.slice(1),shadowx:2,shadowy:2,...(s.box?{box:1,boxcolor:'black@0.48',boxborderw:10}:{}),y:s.group==='文字模板'?'(h-text_h)/2':'h*0.83',scale:s.group==='文字模板'?.06:.05,animation:animations[s.id]}]));
export const textStyleCss=s=>({color:s.color,WebkitTextStroke:'1px '+s.border,textShadow:`2px 2px 0 ${s.border},-1px -1px 0 ${s.border},3px 4px 4px ${s.shadow}`,...(s.box?{background:'#222b',padding:'2px 8px',borderRadius:'3px'}:{})});
// Preview and export use the same elapsed-time curves, including scrubbing.
export function textAnimationPosition(id,elapsed){const d=animations[id],t=Math.max(0,elapsed),p=Math.max(0,Math.min(1,1-t/.4)),rise=Math.max(0,1-t/.8)**2;return {x:d==='left'?-30*p:d==='right'?30*p:d==='sway'?1.5*Math.sin(t*Math.PI*2):0,y:d==='up'?-30*p:d==='down'?30*p:d==='rise'?15*rise:0,opacity:d==='fade'?Math.min(1,t/.6):d==='pulse'?.65+.35*Math.sin(t*Math.PI*2):1};}
export function textAnimationExpressions(style,start){const d=style.animation;if(!d)return {x:'(w-text_w)/2',y:style.y};const t=`(t-${start})`,p=`max(0,1-${t}/0.4)`,x=d==='left'?`(w-text_w)/2-w*0.3*${p}`:d==='right'?`(w-text_w)/2+w*0.3*${p}`:d==='sway'?`(w-text_w)/2+w*0.015*sin(${t}*2*PI)`:'(w-text_w)/2',y=d==='up'?`(h-text_h)/2-h*0.3*${p}`:d==='down'?`(h-text_h)/2+h*0.3*${p}`:d==='rise'?`(h-text_h)/2+h*0.15*pow(max(0,1-${t}/0.8),2)`:style.y,alpha=d==='fade'?`min(1,max(0,${t}/0.6))`:d==='pulse'?`0.65+0.35*sin(${t}*2*PI)`:'1';return {x,y,alpha};}
