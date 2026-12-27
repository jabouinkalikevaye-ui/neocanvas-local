import React,{useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {X} from 'lucide-react';
import './media-lightbox.css';

export function openMediaPreview(media){window.dispatchEvent(new CustomEvent('neo-media-preview',{detail:media}))}
export function MediaLightbox(){
 const [media,setMedia]=useState(null),close=useRef(null),mediaRef=useRef(null);mediaRef.current=media;
 useEffect(()=>{
  const open=e=>{const d=e.detail;if(!d?.url)return;let u;try{u=new URL(d.url,window.location.href)}catch{return}if(!['http:','https:','blob:'].includes(u.protocol))return;setMedia({url:u.href,mime:d.mime||'',title:d.title||'素材预览',kind:d.kind||''})};
  const fromCanvas=e=>{if(e.target.closest?.('button,input,textarea,select,a'))return;const container=e.target.closest?.('.node-media, .node-card.visual-node');if(!container)return;const target=e.target.closest?.('img,video,audio')||container.querySelector('img,video,audio');if(!target?.currentSrc&&!target?.src)return;e.preventDefault();e.stopPropagation();open({detail:{url:target.currentSrc||target.src,kind:target.tagName.toLowerCase()==='img'?'image':target.tagName.toLowerCase(),title:target.alt||'画布素材'}})};
  const key=e=>{if(e.key==='Escape'&&mediaRef.current){e.preventDefault();e.stopImmediatePropagation();setMedia(null)}};
  window.addEventListener('neo-media-preview',open);window.addEventListener('dblclick',fromCanvas,true);window.addEventListener('keydown',key,true);return()=>{window.removeEventListener('neo-media-preview',open);window.removeEventListener('dblclick',fromCanvas,true);window.removeEventListener('keydown',key,true)};
 },[]);
 useEffect(()=>{if(media)close.current?.focus()},[media]);
 if(!media)return null;
 const isVideo=media.kind==='video'||media.mime.startsWith('video/'),isAudio=media.kind==='audio'||media.mime.startsWith('audio/');
 return createPortal(<div className="media-lightbox" role="dialog" aria-modal="true" aria-label="素材放大预览" onClick={()=>setMedia(null)} onDoubleClick={e=>e.stopPropagation()}><div className="media-lightbox-head"><strong>{media.title}</strong><button ref={close} type="button" aria-label="关闭素材预览" onClick={()=>setMedia(null)}><X size={22}/></button></div><div className="media-lightbox-body" onClick={e=>e.stopPropagation()}>{isVideo?<video src={media.url} controls autoPlay playsInline/>:isAudio?<audio src={media.url} controls autoPlay/>:<img src={media.url} alt={media.title}/>}</div></div>,document.body);
}
