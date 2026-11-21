const fs=require('fs'),path=require('path');
require('esbuild').buildSync({entryPoints:['ui/sketch-entry.js'],bundle:true,format:'esm',conditions:['production'],outdir:'ui/sketch',entryNames:'editor',loader:{'.woff2':'file'},minify:true,define:{'process.env.NODE_ENV':'"production"'}});
const source='node_modules/@excalidraw/excalidraw/dist/prod/fonts';
// The SDK appends its own fonts directory to the asset base.
fs.cpSync(source,path.join('ui/sketch/fonts','fonts'),{recursive:true});
