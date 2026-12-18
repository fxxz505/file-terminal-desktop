import { invoke } from '@tauri-apps/api/core';
import './crew.css';
const labels={queued:'等待中',reading:'整理资料',writing:'撰写草稿',checking:'复核中',revising:'修订中',ready:'报告就绪',extracts:'仅摘录',failed:'需处理',stopped:'已停止'};
type Job={due?:number;nodes?:{title:string;result?:string}[];revision:number;original?:string;id:string;goal:string;phase:keyof typeof labels;progress:string;report:string;updated:string};
const expanded=new Map<string,Set<number>>();
const edits=new Map<string,{text:string;revision:number}>();
let jobs:Job[]=[], selected='', seq=0;
const stages=['queued','reading','writing','checking','revising','ready'];
const live=(job:Job)=>stages.slice(0,-1).includes(job.phase);
const esc=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const scheduled=(j:Job)=>j.phase==='queued'&&!!j.due&&j.due*1000>Date.now();
const statusLabel=(j:Job)=>scheduled(j)?'已预约':j.phase==='ready'&&j.report.startsWith('## 原文对照')?'待确认':labels[j.phase];
export function crewPanel(){
 const job=jobs.find(j=>j.id===selected)??jobs[0];
 const count=jobs.filter(j=>live(j)&&!scheduled(j)).length;
 const rows=jobs.map(j=>`<button data-job="${esc(j.id)}" aria-pressed="${job===j}"><small data-phase="${j.phase}">${statusLabel(j)}</small><b>${esc(j.goal)}</b></button>`).join('');
 const top=`<div class="crew-head"><strong>本机协作</strong><span>${count} 进行中 · ${jobs.filter(scheduled).length} 已预约 · ${jobs.length} 个目标</span><button class="quiet" data-view="workspace">＋ 选择资料</button></div>`;
 if(!job)return `<section class="crew">${top}<p>在资料空间勾选文本 → 整理上下文 → 交给本机助手，输入目标后选择「后台协作」。</p></section>`;
 const phase=stages.indexOf(job.phase);
 const steps=['整理摘录','生成草稿','独立复核','修订交付'].map((s,i)=>`<span class="${i+1<phase||phase===5?'done':i+1===phase?'now':''}">${s}</span>`).join('');
 const action=(id:string,name:string)=>`<button class="quiet" data-control="${id}">${name}</button>`;
 const editing=edits.get(job.id);
 const nodes=job.nodes??[];
 const opened=(index:number)=>expanded.get(job.id)?.has(index)?'open':'';
 const plan=nodes.length?`<details class="crew-plan" ${opened(0)}><summary>任务分工 · ${nodes.filter(n=>n.result).length}/${nodes.length} 完成</summary>${nodes.map((node,i)=>`<details ${opened(i+1)}><summary>${node.result?'✓':'○'} ${i<nodes.length-2?'研究 '+(i+1)+' · ':''}${esc(node.title)}</summary><p>${esc(node.result??'等待上游结果或模型执行')}</p></details>`).join('')}</details>`:'';
 const report=job.report.split('\n').map(line=>line.startsWith('## ')?`<h4>${esc(line.slice(3))}</h4>`:line?`<p>${esc(line)}</p>`:'').join('');
 return `<section class="crew">${top}<div class="crew-grid"><div class="crew-list">${rows}</div><article>
 <small>${statusLabel(job)} · ${esc(new Date(job.updated.replace(' ','T')+'Z').toLocaleString('zh-CN'))}</small><h3>${esc(job.goal)}</h3>
 ${phase>=0?`<div class="crew-steps">${steps}</div>`:''}<p role="status">${scheduled(job)?`计划于 ${new Date(job.due!*1000).toLocaleString('zh-CN')} 开始 · 应用关闭时顺延到下次启动`:esc(job.progress||(job.phase==='stopped'?'已保留完成的步骤，可以继续执行。':'将在本机自动执行，切换页面不影响任务。'))}</p>
 ${plan}
 <div class="crew-tools">${editing?`${action('save','保存修改')}${action('discard','放弃修改')}`:live(job)?(scheduled(job)?action('now','立即排队'):'')+action('stop','停止'):`${job.phase==='ready'?action('edit','编辑报告'):action('retry','继续执行')}${job.original&&job.original!==job.report?action('restore','恢复原稿'):''}${action('delete','移除')}`}${job.report&&!editing?action('export','下载 .md')+action('copy','复制 Markdown'):''}</div>
 ${editing?`<textarea aria-label="编辑报告" id="crew-edit">${esc(editing.text)}</textarea>`:`<div class="crew-report">${report}</div>`}</article></div></section>`;
}
export async function refreshCrew(render:()=>void,focus?:string){
 const request=++seq;
 const next=await invoke<Job[]>('list_crew')??[];
 if(request!==seq)return;
 if(focus)selected=focus;
 else if(!selected&&next.length)selected=next[0].id;
 const changed=JSON.stringify(next)!==JSON.stringify(jobs);
 jobs=next;
 for(const id of edits.keys())if(!jobs.some(j=>j.id===id))edits.delete(id);
 if((changed||focus)&&document.querySelector('.crew')){
   if(!focus&&document.activeElement?.id==='crew-edit')return;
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
 await invoke('control_crew',{id:job.id,action});await refreshCrew(render);
 }catch(reason){fail(reason);}finally{button.disabled=false;}
 });
}
export function watchCrew(render:()=>void){
 window.setInterval(()=>{if(document.querySelector('.crew')&&jobs.some(live))void refreshCrew(render).catch(()=>{});},1500);
}
