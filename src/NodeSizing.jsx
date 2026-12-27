import React,{useEffect,useRef,useState} from 'react';
import {NodeResizer,useReactFlow} from '@xyflow/react';
import {command,getState,guard,useApp} from './store';
import {normalizeNodeSize,sizeLimits} from '../shared/node-size.mjs';
export function NodeFrameResizer({id,selected}){
 const n=useApp().project?.nodes.find(n=>n.id===id);if(!n)return null;
 const finish=(_,size)=>{
  const project=getState().project,current=project.nodes.find(n=>n.id===id);if(!current)return;
  const ops=[{type:'update-node',id,position:{x:size.x,y:size.y},size:normalizeNodeSize(current.data.kind,size)}];
  if(current.data.kind==='group'){const dx=current.position.x-size.x,dy=current.position.y-size.y;for(const child of project.nodes.filter(n=>n.parentId===id))ops.push({type:'update-node',id:child.id,position:{x:child.position.x+dx,y:child.position.y+dy}});}
  command(ops);
 };
 return <NodeResizer isVisible={selected} {...sizeLimits(n.data.kind)} keepAspectRatio={false} color="#aaa" handleClassName="node-size-handle" lineClassName="node-size-line" onResizeEnd={finish}/>;
}
export function NodeSizeTools({node}){
 const flow=useReactFlow(),[draft,setDraft]=useState({width:'310',height:''}),dirty=useRef(false),limits=sizeLimits(node.data.kind);
 useEffect(()=>{dirty.current=false;setDraft({width:String(node.width||node.style?.width||(node.data.kind==='group'?740:310)),height:node.height||node.style?.height?String(node.height||node.style.height):''});},[node.id,node.width,node.height,node.style?.width,node.style?.height]);
 const commit=()=>{if(!dirty.current)return;dirty.current=false;guard(()=>{const actual=flow.getNode(node.id),size=normalizeNodeSize(node.data.kind,{width:Number(draft.width),height:draft.height===''?actual?.measured?.height||240:Number(draft.height)});command([{type:'update-node',id:node.id,size}]);setDraft({width:String(size.width),height:String(size.height)});});};
 const input=axis=><input aria-label={axis==='width'?'节点宽度':'节点高度'} type="number" step="1" min={axis==='width'?limits.minWidth:limits.minHeight} max="4000" placeholder="自动" value={draft[axis]} onChange={e=>{dirty.current=true;setDraft({...draft,[axis]:e.target.value});}} onBlur={commit} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();e.stopPropagation();commit();e.currentTarget.blur();}}}/>;
 return <section className="node-size-tools"><strong>节点大小</strong><div><label>宽度{input('width')}</label><label>高度{input('height')}</label></div><p className="helper">选中后拖动四角或边框，可分别调整宽高。</p><button className="secondary full" onClick={()=>{dirty.current=false;command([{type:'reset-size',id:node.id}]);}}>恢复默认大小</button></section>;
}
