const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('neoClipboard',{readFiles:()=>ipcRenderer.invoke('neocanvas:clipboard-files')});
contextBridge.exposeInMainWorld('neoComposerSizes',{read:(project,node)=>ipcRenderer.invoke('neocanvas:composer-size-read',project,node),write:(project,node,size)=>ipcRenderer.invoke('neocanvas:composer-size-write',project,node,size)});

contextBridge.exposeInMainWorld('neoNativeDrag',{start:url=>ipcRenderer.send('neocanvas:drag-file',url)});
