import React,{useState,useEffect} from 'react';
import {BaseEdge,useReactFlow} from '@xyflow/react';
import {command,getState} from './store';
// ReactFlow can remount an edge when node measurements refresh mid-gesture.
// Keep the pointer gesture alive until release/cancel rather than losing it.
let activeDrag;
export function CurveEdge({id,sourceX,sourceY,targetX,targetY,data,style,markerEnd}){
 const flow=useReactFlow(),[draft,setDraft]=useState(null),editing=!!data?.editing;
 useEffect(()=>setDraft(null),[data?.curve]);
 const distance=Math.max(65,Math.abs(targetX-sourceX)*0.4);
 const curve=draft||data?.curve||{out:{x:distance,y:0},in:{x:-distance,y:0}};
 const points=[{x:sourceX+curve.out.x,y:sourceY+curve.out.y},{x:targetX+curve.in.x,y:targetY+curve.in.y}];
 const save=value=>command([{type:'update-edge',id,data:{curve:value}}]);
 const handle=(event,index)=>{event.preventDefault();event.stopPropagation();activeDrag?.();let latest=structuredClone(curve);const key=index?'in':'out',projectId=getState().project.id;
  const move=e=>{e.preventDefault();e.stopPropagation();const p=flow.screenToFlowPosition({x:e.clientX,y:e.clientY});latest={...latest,[key]:{x:p.x-(index?targetX:sourceX),y:p.y-(index?targetY:sourceY)}};setDraft(latest);};
  const stop=(reason)=>{window.removeEventListener('pointermove',move,true);window.removeEventListener('pointerup',finish,true);window.removeEventListener('pointercancel',stop,true);window.removeEventListener('blur',stop);activeDrag=null;};
  const finish=e=>{e.preventDefault();stop();if(getState().project?.id===projectId&&getState().project.edges.some(e=>e.id===id))save(latest);};activeDrag=stop;window.addEventListener('pointermove',move,true);window.addEventListener('pointerup',finish,true);window.addEventListener('pointercancel',stop,true);window.addEventListener('blur',stop);
 };
 return <g><title>单击调整曲线，双击断开连接</title>
  <BaseEdge id={id} path={`M ${sourceX},${sourceY} C ${points[0].x},${points[0].y} ${points[1].x},${points[1].y} ${targetX},${targetY}`} style={style} markerEnd={markerEnd} interactionWidth={22}/>
  {editing&&<>{points.map((p,i)=><circle key={i} className="curve-handle nodrag nopan" cx={p.x} cy={p.y} r={6} tabIndex={0} role="button" aria-label={i?'调整连接线终点曲率':'调整连接线起点曲率'} onMouseDown={e=>{e.preventDefault();e.stopPropagation();}} onClick={e=>e.stopPropagation()} onPointerDown={e=>handle(e,i)} onDoubleClick={e=>{e.stopPropagation();save({out:{x:distance,y:0},in:{x:-distance,y:0}});}} onKeyDown={e=>{const change={ArrowLeft:[-8,0],ArrowRight:[8,0],ArrowUp:[0,-8],ArrowDown:[0,8]}[e.key];if(change){e.preventDefault();e.stopPropagation();const k=i?'in':'out';save({...curve,[k]:{x:curve[k].x+change[0],y:curve[k].y+change[1]}});}if(e.key==='Escape')data?.onExitEditing?.();}}/>)}</>}
 </g>;
}
