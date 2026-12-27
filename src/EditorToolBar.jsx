import React from 'react';
import {MousePointer2,Undo2,Redo2,Scissors,Trash2,PanelLeftClose,PanelRightClose} from 'lucide-react';
import './editor-toolbar.css';

export function EditorToolBar({busy,selected,canUndo,canRedo,onUndo,onRedo,onEditAction}){
 const disabled=busy||!selected;
 return <div className="editor-edit-tools" role="toolbar" aria-label="时间线编辑工具">
  <button type="button" aria-label="选择工具" title="选择工具：选择并拖动片段" aria-pressed="true"><MousePointer2 size={16}/></button><i/>
  <button type="button" aria-label="撤销剪辑" title="撤销" disabled={busy||!canUndo} onClick={onUndo}><Undo2 size={16}/></button>
  <button type="button" aria-label="重做剪辑" title="重做" disabled={busy||!canRedo} onClick={onRedo}><Redo2 size={16}/></button><i/>
  <button type="button" aria-label="播放头分割" title="播放头分割所选片段" disabled={disabled} onClick={()=>onEditAction('split')}><Scissors size={16}/></button>
  <button type="button" aria-label="删除播放头左侧" title="裁掉所选片段播放头前的部分" disabled={disabled} onClick={()=>onEditAction('trim-left')}><PanelLeftClose size={16}/></button>
  <button type="button" aria-label="删除播放头右侧" title="裁掉所选片段播放头后的部分" disabled={disabled} onClick={()=>onEditAction('trim-right')}><PanelRightClose size={16}/></button>
  <button type="button" aria-label="删除所选片段" title="删除所选片段" disabled={disabled} onClick={()=>onEditAction('delete')}><Trash2 size={16}/></button>
 </div>;
}
