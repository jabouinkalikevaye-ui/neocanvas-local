// Categories reflect only presets implemented by the local renderer; they are not Jianying resources.
export const transitionGroups={
  '基础':['cut','fade','crossfade','fadeblack','fadewhite'],
  '擦除':['wipeleft','wiperight','wipeup','wipedown'],
  '运镜':['slideleft','slideright','slideup','slidedown','smoothleft','smoothright','zoomin'],
  '形状':['circleopen','circleclose','radial'],
  '质感':['hblur','pixelize','dissolve'],
};
export const effectGroups={
  '基础调色':['none','mono','warm','cool','contrast','bright','vivid','sepia','night'],
  '画面质感':['vintage','soft','sharpen','film','pixel'],
};
export const inGroup=(groups,id,group)=>group==='全部'||(groups[group]||[]).includes(id);
export const matches=(label,query)=>String(label||'').toLocaleLowerCase().includes(String(query||'').trim().toLocaleLowerCase());
