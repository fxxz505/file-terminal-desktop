import { invoke } from '@tauri-apps/api/core';
import './crew.css';
const labels={queued:'等待中',reading:'整理资料',writing:'撰写草稿',checking:'复核中',revising:'修订中',ready:'报告就绪',extracts:'仅摘录',failed:'需处理',stopped:'已停止'};
type Preview={provider:string;endpoint:string;body:string;ticket:string};
let wideId='';
const previews=new Map<string,Preview>();
const busy=new Set<string>();
const errors=new Map<string,string>();
type Job={position?:number;peer?:string;due?:number;nodes?:{title:string;result?:string}[];revision:number;original?:string;id:string;goal:string;phase:keyof typeof labels;progress:string;report:string;updated:string};
const expanded=new Map<string,Set<number>>();
const edits=new Map<string,{text:string;revision:number}>();
let jobs:Job[]=[], selected='', seq=0;
const stages=['queued','reading','writing','checking','revising','ready'];
const live=(job:Job)=>stages.slice(0,-1).includes(job.phase);
const esc=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const scheduled=(j:Job)=>j.phase==='queued'&&!!j.due&&j.due*1000>Date.now();
const statusLabel=(j:Job)=>scheduled(j)?'已预约':j.position===1?'下一项':j.position?`排队第 ${j.position} 位`:j.phase==='ready'&&j.report.startsWith('## 原文对照')?'待确认':labels[j.phase];
export function crewPanel(){
 const job=jobs.find(j=>j.id===selected)??jobs[0];
 const count=jobs.filter(j=>live(j)&&!scheduled(j)).length;
 const rows=jobs.map(j=>`<button data-job="${esc(j.id)}" aria-pressed="${job===j}"><small data-phase="${j.phase}">${statusLabel(j)}</small><b>${esc(j.goal)}</b></button>`).join('');
 const top=`<div class="crew-head"><strong>本机协作</strong><span>${count} 进行中 · ${jobs.filter(scheduled).length} 已预约 · ${jobs.length} 个目标</span><button class="quiet" data-view="workspace">＋ 选择资料</button></div>`;
 if(!job)return `<section class="crew">${top}<p>在资料空间勾选文本 → 整理上下文 → 交给本机助手，输入目标后选择「后台协作」。</p></section>`;
 const wide=wideId===job.id;
 const phase=stages.indexOf(job.phase);
 const steps=['整理摘录','生成草稿','独立复核','修订交付'].map((s,i)=>`<span class="${i+1<phase||phase===5?'done':i+1===phase?'now':''}">${s}</span>`).join('');
 const action=(id:string,name:string)=>`<button class="quiet" data-control="${id}">${name}</button>`;
 const editing=edits.get(job.id);
 const preview=previews.get(job.id);
 const canReview=job.phase==='ready'||job.phase==='extracts';
 const review=canReview&&!editing?`<section class="peer">
 ${errors.has(job.id)?`<p role="alert">${esc(errors.get(job.id)!)}</p>`:''}
 ${busy.has(job.id)?'<span role="status">正在处理复核请求，可切换任务…</span>':preview?`<b>确认发送给 ${esc(preview.provider)}</b><small>${esc(preview.endpoint)}</small><p>仅发送以下目标和编号摘录，不包含手工修改、本机结论或历史对话。</p><pre tabindex="0">${esc(preview.body)}</pre>${action('confirm-peer','确认发送一次')} ${action('dismiss-peer','取消')}`:`<span>独立复核 · 只发送经你确认的摘录与目标</span>${action('preview-peer',job.peer?'重新预览请求':'预览云端请求')}`}
 </section>`:'';
 const nodes=job.nodes??[];
 const opened=(index:number)=>expanded.get(job.id)?.has(index)?'open':'';
 const plan=nodes.length?`<details class="crew-plan" ${opened(0)}><summary>任务分工 · ${nodes.filter(n=>n.result).length}/${nodes.length} 完成</summary>${nodes.map((node,i)=>`<details ${opened(i+1)}><summary>${node.result?'✓':'○'} ${i<nodes.length-2?'研究 '+(i+1)+' · ':''}${esc(node.title)}</summary><p>${esc(node.result??'等待上游结果或模型执行')}</p></details>`).join('')}</details>`:'';
 const report=job.report.split('\n').map(line=>line.startsWith('## ')?`<h4>${esc(line.slice(3))}</h4>`:line?`<p>${esc(line)}</p>`:'').join('');
 return `<section class="crew ${wide&&job.peer?'crew-wide':''}">${top}<div class="crew-grid"><div class="crew-list">${rows}</div><article>
 <small>${statusLabel(job)} · ${esc(new Date(job.updated.replace(' ','T')+'Z').toLocaleString('zh-CN'))}</small><h3>${esc(job.goal)}</h3>
 ${phase>=0?`<div class="crew-steps">${steps}</div>`:''}<p role="status">${scheduled(job)?`计划于 ${new Date(job.due!*1000).toLocaleString('zh-CN')} 开始 · 应用关闭时顺延到下次启动`:esc(job.progress||(job.phase==='stopped'?'已保留完成的步骤，可以继续执行。':'将在本机自动执行，切换页面不影响任务。'))}</p>
 ${plan}
 <div class="crew-tools">${job.peer?action('wide',wide?'返回列表':'专注对照'):''}${editing?`${action('save','保存修改')}${action('discard','放弃修改')}`:live(job)?(scheduled(job)?action('now','立即排队'):(job.position??0)>1?action('next','排到下一位'):'')+action('stop','停止'):`${job.phase==='ready'?action('edit','编辑报告'):busy.has(job.id)?'':action('retry','继续执行')}${job.original&&job.original!==job.report?action('restore','恢复原稿'):''}${busy.has(job.id)?'':action('delete','移除')}`}${job.report&&!editing?action('export','下载 .md')+action('copy','复制 Markdown'):''}</div>
 ${review}
 <div class="${job.peer?'peer-grid':''}"><div>${job.peer?`<b>${job.phase==='ready'?'本机报告':'来源摘录'}</b>`:''}${editing?`<textarea aria-label="编辑报告" id="crew-edit">${esc(editing.text)}</textarea>`:`<div class="crew-report">${report}</div>`}</div>${job.peer?`<div><b>云端独立意见</b><div class="peer-text">${esc(job.peer)}</div>${action('copy-peer','复制意见')} ${!editing&&job.phase==='ready'&&!job.report.includes(job.peer)?action('merge-peer','加入编辑草稿'):''}</div>`:''}</div></article></div></section>`;
}
export async function refreshCrew(render:()=>void,focus?:string){
 const request=++seq;
 const next=await invoke<Job[]>('list_crew')??[];
 if(request!==seq)return;
 if(focus)selected=focus;
 else if(!selected&&next.length)selected=next[0].id;
 const changed=JSON.stringify(next)!==JSON.stringify(jobs);
 jobs=next;
 for(const cache of [expanded,previews,errors])for(const id of cache.keys())if(!jobs.some(j=>j.id===id))cache.delete(id);
 for(const id of edits.keys())if(!jobs.some(j=>j.id===id))edits.delete(id);
 if((changed||focus)&&document.querySelector('.crew')){
   if(!focus&&document.querySelector('#crew-edit'))return;
   const scroll=['.canvas','.crew-list','.crew-report'].map(selector=>[selector,document.querySelector(selector)?.scrollTop] as const);
   render();
   if(!focus)for(const [selector,y] of scroll){const el=document.querySelector(selector);if(el&&y)el.scrollTop=y;}
 }
}
export function bindCrew(render:()=>void,fail:(reason:unknown)=>void){
 document.querySelectorAll<HTMLButtonElement>('[data-job]').forEach(button=>button.onclick=()=>{selected=button.dataset.job!;render();});
 const job=jobs.find(j=>j.id===selected)??jobs[0];
 if(job){
   const open=expanded.get(job.id)??new Set<number>();expanded.set(job.id,open);
   document.querySelectorAll<HTMLDetailsElement>('.crew-plan,.crew-plan details').forEach((el,i)=>el.ontoggle=()=>{if(el.isConnected)el.open?open.add(i):open.delete(i);});
 }
 const field=document.querySelector<HTMLTextAreaElement>('#crew-edit');
 if(field&&job)field.oninput=()=>{const edit=edits.get(job.id);if(edit)edit.text=field.value;};
 document.querySelectorAll<HTMLButtonElement>('[data-control]').forEach(button=>button.onclick=async()=>{
 const action=button.dataset.control;
 if(!job||button.disabled)return;
 if(action==='delete'&&!confirm('移除此目标和本机报告？原文件会保留。'))return;
 button.disabled=true;
 try{
 if(action==='wide'){wideId=wideId===job.id?'':job.id;render();return;}
 if(action==='dismiss-peer'){previews.delete(job.id);render();return;}
 if(action==='preview-peer'||action==='confirm-peer'){
   const id=job.id,preview=previews.get(id);
   if(busy.has(id))return;
   busy.add(id);errors.delete(id);previews.delete(id);render();
   try{
     if(action==='preview-peer')previews.set(id,await invoke<Preview>('preview_crew_review',{id}));
     else if(preview){await invoke('send_crew_review',{id,preview});await refreshCrew(render);}
   }catch(reason){errors.set(id,String(reason));}
   finally{busy.delete(id);if((jobs.find(j=>j.id===selected)??jobs[0])?.id===id&&document.querySelector('.crew')&&!document.querySelector('#crew-edit'))render();}
   return;
 }
 if(action==='copy-peer'&&job.peer){await navigator.clipboard.writeText(job.peer);button.textContent='已复制';return;}
 if(action==='merge-peer'&&job.peer&&job.phase==='ready'){
   edits.set(job.id,{revision:job.revision,text:`${job.report}\n\n## 云端独立意见\n\n${job.peer}`});render();
   const area=document.querySelector<HTMLTextAreaElement>('#crew-edit');if(area){area.focus();area.setSelectionRange(area.value.length,area.value.length);area.scrollTop=area.scrollHeight;}
   return;
 }
 if(action==='edit'){edits.set(job.id,{revision:job.revision,text:job.report});render();document.getElementById('crew-edit')?.focus();return;}
 if(action==='discard'){edits.delete(job.id);render();return;}
 if(action==='save'||action==='restore'){
   const edit=edits.get(job.id);
   if(action==='restore'&&!confirm('用原始报告替换已保存的修改？'))return;
   if(action==='save'&&!edit)return;
   await invoke('edit_crew',{id:job.id,revision:edit?.revision??job.revision,text:edit?.text??null});
   edits.delete(job.id);await refreshCrew(render,job.id);return;
 }
 if(action==='export'){
   const link=document.createElement('a');
   link.href=URL.createObjectURL(new Blob([`# ${job.goal}\n\n${job.report}`],{type:'text/markdown;charset=utf-8'}));
   link.download=`协作报告-${job.id.slice(0,8)}.md`;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);return;
 }
 if(action==='copy'){await navigator.clipboard.writeText(`# ${job.goal}\n\n${job.report}`);button.textContent='已复制';return;}
 await invoke('control_crew',{id:job.id,action});
 previews.delete(job.id);errors.delete(job.id);
 await refreshCrew(render);
 }catch(reason){fail(reason);}finally{button.disabled=false;}
 });
}
export function watchCrew(render:()=>void){
 window.setInterval(()=>{if(document.querySelector('.crew')&&jobs.some(live))void refreshCrew(render).catch(()=>{});},1500);
}
