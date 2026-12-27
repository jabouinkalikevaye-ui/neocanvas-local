export function snapNodeToNeighbors(node,nodes,threshold=8){
 if(!node?.position)return node?.position;
 const dimension=(n,k)=>n.measured?.[k]??n[k]??n.style?.[k]??0;
 const ownW=dimension(node,'width'),ownH=dimension(node,'height');if(!ownW||!ownH)return node.position;
 let bestX=threshold+1,bestY=threshold+1,dx=0,dy=0;
 const ax=[node.position.x,node.position.x+ownW/2,node.position.x+ownW],ay=[node.position.y,node.position.y+ownH/2,node.position.y+ownH];
 for(const other of nodes){if(other.id===node.id||(other.parentId||null)!==(node.parentId||null)||!other.position)continue;const w=dimension(other,'width'),h=dimension(other,'height');if(!w||!h)continue;for(const a of ax)for(const b of [other.position.x,other.position.x+w/2,other.position.x+w]){const d=b-a;if(Math.abs(d)<=threshold&&Math.abs(d)<bestX){bestX=Math.abs(d);dx=d;}}for(const a of ay)for(const b of [other.position.y,other.position.y+h/2,other.position.y+h]){const d=b-a;if(Math.abs(d)<=threshold&&Math.abs(d)<bestY){bestY=Math.abs(d);dy=d;}}}
 return {x:node.position.x+dx,y:node.position.y+dy};
}
