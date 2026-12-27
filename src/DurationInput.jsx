import React,{useEffect,useRef} from 'react';
export function DurationInput(props){const ref=useRef();useEffect(()=>{const el=ref.current;const prevent=e=>{e.preventDefault();e.stopPropagation();};el.addEventListener('wheel',prevent,{passive:false});return()=>el.removeEventListener('wheel',prevent);},[]);return <input {...props} ref={ref} type="number"/>;}
