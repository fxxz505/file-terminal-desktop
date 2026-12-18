import ts from 'typescript';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
const source=readFileSync('src/pack.ts','utf8');
const css=readFileSync('src/pack.css','utf8').replaceAll('\r\n','\n');
const {outputText}=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,newLine:ts.NewLineKind.LineFeed}});
const html=`<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>File Terminal · Context Pack</title><style>body{margin:0;background:#eef2f6}#pack::backdrop{background:transparent}${css}</style>
<body><script type="module">
${outputText}
openPack(undefined,location.hash==='#en'||(location.hash!=='#zh'&&!navigator.language.startsWith('zh')));
</script></body></html>`;
mkdirSync('docs',{recursive:true});
writeFileSync('docs/context-pack.html',html.replaceAll('\r\n','\n'));
