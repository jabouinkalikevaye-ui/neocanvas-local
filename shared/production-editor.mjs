// Preserve episode order and avoid adding the same shot twice.
export function productionShotAssets(episode,nodes,assets,clips){
 const nodeMap=new Map(nodes.map(n=>[n.id,n])),assetMap=new Map(assets.map(a=>[a.id,a])),existing=new Set(clips.map(c=>c.id)),items=[];let missing=0,already=0;
 for(const shot of episode.shots||[]){if(existing.has('shot-'+shot.id)){already++;continue}let asset;for(const role of ['video','image']){const result=nodeMap.get(shot.nodeIds?.[role])?.data?.result,candidate=assetMap.get(result?.assetId);if(candidate&&candidate.available!==false&&candidate.mime?.startsWith(role+'/')){asset=candidate;break}}if(asset)items.push({shot,asset});else missing++;}
 return {items,missing,already};
}
