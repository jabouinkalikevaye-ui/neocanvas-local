import React,{useEffect,useRef,useState} from 'react';

// Only load visible previews: a library can contain hundreds of videos.
export function HoverVideo({src,className='',controls=false}) {
 const ref=useRef(null),hover=useRef(false),[visible,setVisible]=useState(false);
 useEffect(()=>{const el=ref.current;if(!el)return; if(!window.IntersectionObserver){setVisible(true);return;} const observer=new IntersectionObserver(entries=>setVisible(entries.some(entry=>entry.isIntersecting)),{rootMargin:'150px'});observer.observe(el);return()=>observer.disconnect();},[]);
 useEffect(()=>{const el=ref.current;if(!visible&&el){hover.current=false;el.pause();}},[visible]);
 return <video ref={ref} className={className} src={visible?src:undefined} controls={controls} muted loop playsInline preload="metadata"
  onLoadedMetadata={e=>{const el=e.currentTarget;if(!hover.current&&Number.isFinite(el.duration)&&el.duration>0)try{el.currentTime=Math.min(0.1,el.duration/2);}catch{}}}
  onMouseEnter={e=>{hover.current=true;const el=e.currentTarget;el.muted=true;const play=el.play();if(play?.then)play.then(()=>{if(!hover.current)el.pause();}).catch(()=>{});}}
  onMouseLeave={e=>{hover.current=false;e.currentTarget.pause();}} />;
}
