import React from 'react';
import {createRoot} from 'react-dom/client';
import {Excalidraw,exportToBlob} from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';

window.EXCALIDRAW_ASSET_PATH = new URL('./fonts/', import.meta.url).href;
export function mountSketch(node, scene){
  const root=createRoot(node);
  const initial=JSON.parse(scene||'{}');
  let editor;
  const render = () => root.render(React.createElement(Excalidraw,{
    langCode:'tr-TR',theme:document.documentElement.dataset.themeMode || 'dark',
    initialData:initial,excalidrawAPI:value=>{editor=value},
    UIOptions:{canvasActions:{loadScene:false,saveToActiveFile:false,toggleTheme:false}}
  }));
  render();
  document.addEventListener('katman-theme-change',render);
  return {
    scene(){
      if(!editor)throw Error('Çizim alanı hazırlanıyor.');
      return {elements:editor.getSceneElements(),files:editor.getFiles()};
    },
    async png(){
      const scene=this.scene();
      if(!scene.elements.length)return '';
      const blob=await exportToBlob({...scene,mimeType:'image/png',appState:{exportBackground:true},maxWidthOrHeight:1600});
      return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob)});
    },
    close(){document.removeEventListener('katman-theme-change',render);root.unmount();}
  };
}
