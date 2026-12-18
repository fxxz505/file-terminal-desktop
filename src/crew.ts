import { invoke } from '@tauri-apps/api/core';
import './crew.css';
const labels={queued:'等待中',reading:'整理资料',writing:'撰写草稿',checking:'复核中',revising:'修订中',ready:'报告就绪',extracts:'仅摘录',failed:'需处理',stopped:'已停止'};
type Job={id:string;goal:string;phase:keyof typeof labels;progress:string;report:string;updated:string};
let jobs:Job[]=[], selected='', seq=0;
const stages=['queued','reading','writing','checking','revising','ready'];
const live=(job:Job)=>stages.slice(0,-1).includes(job.phase);
const esc=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
export function crewPanel(){
 const job=jobs.find(j=>j.id===selected)??jobs[0];
 const count=jobs.filter(live).length;
 const rows=jobs.map(j=>`<button data-job="${esc(j.id)}" aria-pressed="${job===j}"><small data-phase="${j.phase}">${labels[j.phase]}</small><b>${esc(j.goal)}</b></button>`).join('');
 const top=`<div class="crew-head"><strong>本机协作</strong><span>${count} 进行中 · ${jobs.length} 个目标</span><button class="quiet" data-view="workspace">＋ 选择资料</button></div>`;
 if(!job)return `<section class="crew">${top}<p>在资料空间勾选文本 → 整理上下文 → 交给本机助手，输入目标后选择「后台协作」。</p></section>`;
 const phase=stages.indexOf(job.phase);
 const steps=['整理摘录','生成草稿','独立复核','修订交付'].map((s,i)=>`<span class="${i+1<phase||phase===5?'done':i+1===phase?'now':''}">${s}</span>`).join('');
 const action=(id:string,name:string)=>`<button class="quiet" data-control="${id}">${name}</button>`;
 const report=job.report.split('\n').map(line=>line.startsWith('## ')?`<h4>${esc(line.slice(3))}</h4>`:line?`<p>${esc(line)}</p>`:'').join('');
 return `<section class="crew">${top}<div class="crew-grid"><div class="crew-list">${rows}</div><article>
 <small>${labels[job.phase]} · ${esc(job.updated)} UTC</small><h3>${esc(job.goal)}</h3>
 ${phase>=0?`<div class="crew-steps">${steps}</div>`:''}<p role="status">${esc(job.progress||'将在本机自动执行，切换页面不影响任务。')}</p>
 <div class="crew-tools">${live(job)?action('stop','停止'): `${job.phase!=='ready'?action('retry','重新执行'):''}${action('delete','移除')}`}${job.report?action('copy','复制 Markdown'):''}</div>
 <div class="crew-report">${report}</div></article></div></section>`;
}
export async function refreshCrew(render:()=>void,focus?:string){
 const request=++seq;
 const next=await invoke<Job[]>('list_crew')??[];
 if(request!==seq)return;
 if(focus)selected=focus;
 else if(!selected&&next.length)selected=next[0].id;
 const changed=JSON.stringify(next)!==JSON.stringify(jobs);
 jobs=next;
 if((changed||focus)&&document.querySelector('.crew'))render();
}
export function bindCrew(render:()=>void,fail:(reason:unknown)=>void){
 document.querySelectorAll<HTMLButtonElement>('[data-job]').forEach(button=>button.onclick=()=>{selected=button.dataset.job!;render();});
 const job=jobs.find(j=>j.id===selected)??jobs[0];
 document.querySelectorAll<HTMLButtonElement>('[data-control]').forEach(button=>button.onclick=async()=>{
 const action=button.dataset.control;
 if(!job||button.disabled)return;
 if(action==='delete'&&!confirm('移除此目标和本机报告？原文件会保留。'))return;
 button.disabled=true;
 try{
 if(action==='copy'){await navigator.clipboard.writeText(`# ${job.goal}\n\n${job.report}`);button.textContent='已复制';return;}
 await invoke('control_crew',{id:job.id,action});await refreshCrew(render);
 }catch(reason){fail(reason);}finally{button.disabled=false;}
 });
}
export function watchCrew(render:()=>void){
 window.setInterval(()=>{if(document.querySelector('.crew')&&jobs.some(live))void refreshCrew(render).catch(()=>{});},1500);
}
