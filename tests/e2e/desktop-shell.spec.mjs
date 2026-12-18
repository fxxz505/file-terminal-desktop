import { test, expect } from '@playwright/test';

async function installTauriMock(page) {
  await page.addInitScript(() => {
    const empty = [];
    const defaults = {
      get_startup_mode: { recoveryRequired: false, dataDirectory: '', recoveryDirectory: '' },
      get_data_directory_status: { path: '', source: 'portable', portableAvailable: true, restartRequired: false },
      get_runtime_status: { modelInstalled: false, runtimeInstalled: false, modelPath: '', activeModelName: 'Test' },
      list_folder_refs: empty, list_conversations: empty, list_sensitive_rules: empty,
      list_local_models: [{ id: 'local-1', displayName: 'Qwen 本地测试模型', path: 'D:/models/qwen.gguf', active: true }],
      list_index_jobs: empty, list_embedding_models: empty, list_media_tasks: empty, list_managed_download_resources: empty,
      list_index_diagnostics: empty, list_background_tasks: empty,
      list_download_tasks: empty, list_folder_watch_status: empty,
      list_cloud_providers: [{ providerId: 'cloud-1', displayName: '测试云端', baseUrl: 'https://example.test', model: 'test-model', autoCollaboration: false, reviewEachRequest: false, configured: true }],
      get_cloud_provider_config: { providerId: 'cloud-1', displayName: '测试云端', baseUrl: 'https://example.test', model: 'test-model', autoCollaboration: false, reviewEachRequest: false, configured: true }, get_agent_preferences: { autoApplyLowRisk: false },
      get_privacy_status: { databaseEncrypted: true, message: 'test', recommendation: '' },
      get_startup_recovery_notice: null, get_runtime_settings: { executionMode: 'auto', threads: 4, contextSize: 4096 },
      get_media_settings: { whisperModelPath: '', ocrLanguage: 'chi_sim+eng' },
      get_local_tool_status: { pdfText: true, ffmpeg: false, ocr: false, transcription: false, officeConverter: false },
    };
    let callbackId = 10;
    window.isTauri = true;
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' } },
      transformCallback: () => callbackId++,
      unregisterCallback: () => {},
      convertFileSrc: path => path,
      invoke: async (command, args) => {
        if (command === 'list_background_tasks') return [{ id: 'job', taskType: 'index', target: '演示', status: defaults.jobStatus || 'failed', progress: '1/2', startedAt: '10:00', supportsRetry: true }];
        if (command === 'resume_index_job' && args.input.id === 'job') defaults.jobStatus = 'queued';
        if (command === 'export_index_diagnostics') return { items: [{ name: 'private', path: 'D:/private', contentStatus: args.input.contentStatus }] };
        if (command === 'search_documents') {
          const { query, page } = args.input;
          const item = { id: 'a', name: `资料${page}`, path: 'D:/a', score: 1, cloudPolicy: 'local_only', displayPath: 'a', tags: [], note: '', contentStatus: 'indexed' };
          const total = query === '资料' ? 2 : 0;
          return { items: total ? [item] : [], total, page, pageSize: 1, searchMode: 'fts' };
        }
        const name = String(command).includes('|') ? String(command).split('|').pop() : command;
        if (name === 'register_listener' || name === 'listen') return callbackId++;
        if (Object.prototype.hasOwnProperty.call(defaults, name)) return defaults[name];
        return null;
      },
    };
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
  });
}

test.beforeEach(async ({ page }) => {
  await installTauriMock(page);
  await page.goto('/');
  await expect(page.locator('[data-testid="nav-workspace"]')).toBeVisible();
});

test('search respects page size and clears stale results and filters', async ({ page }) => {
  await page.getByTestId('nav-search').click();
  const input = page.getByTestId('search-question');
  await page.locator('.filter-options summary').click();
  await page.locator('#search-filter').fill('标签');
  await input.fill('资料');
  await input.press('Enter');
  await expect(page.locator('.result > b')).toHaveText('资料0');
  await page.locator('#search-page-next').click();
  await expect(page.locator('.result > b')).toHaveText('资料1');
  await expect(page.locator('#search-page-next')).toBeDisabled();
  await input.fill('  ');
  await input.press('Enter');
  await expect(page.locator('.result')).toHaveCount(0);
  await expect(page.locator('#search-page-previous')).toBeDisabled();
  await input.fill('无匹配');
  await input.press('Enter');
  await expect(page.locator('.result-placeholder')).toContainText('没有匹配');
  await page.locator('#reset-search').click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('');
  await expect(page.locator('#search-filter')).toHaveValue('');
});

test('navigates across core desktop views', async ({ page }) => {
  await page.locator('[data-testid="nav-search"]').click();
  await expect(page.locator('[data-testid="search-question"]')).toBeVisible();
  await page.locator('[data-testid="nav-diagnostics"]').click();
  await expect(page.locator('.diagnostics-page')).toBeVisible();
  await page.locator('[data-testid="nav-assistant"]').click();
  await expect(page.locator('.assistant-workbench')).toBeVisible();
  await page.locator('[data-testid="nav-settings"]').click();
  await expect(page.locator('[data-testid="nav-settings"]')).toHaveClass(/active/);
});

test('exposes upload drop zone and file chooser entry point', async ({ page }) => {
  await expect(page.locator('#file-upload-drop')).toBeVisible();
  await expect(page.locator('[data-import-files]')).toBeVisible();
});

test('shows a centered AI workbench with local and cloud model choices and a right inspector', async ({ page }) => {
  await page.locator('[data-testid="nav-assistant"]').click();
  await expect(page.locator('.assistant-shell')).toBeVisible();
  await expect(page.locator('.assistant-history')).toBeVisible();
  await expect(page.locator('.assistant-history-new')).toContainText('新建对话');
  await expect(page.locator('.assistant-history-section')).toContainText('对话');
  await expect(page.locator('#assistant-model-choice')).toBeVisible();
  await expect(page.locator('#assistant-model-choice optgroup[label="本地模型"]')).toBeAttached();
  await expect(page.locator('#assistant-model-choice optgroup[label="云端模型"]')).toBeAttached();
  await expect(page.locator('.right-inspector')).toContainText('在此查看文件');
});

test('diagnostics exports only safe fields and retries failed indexing', async ({ page }) => {
  await page.getByTestId('nav-diagnostics').click();
  await page.locator('#diagnostic-status').selectOption('failed');
  await expect(page.getByText('当前筛选下没有记录。')).toBeVisible();
  const pending = page.waitForEvent('download');
  await page.locator('#export-diagnostics').click();
  const download = await pending;
  const { readFile } = await import('node:fs/promises');
  const report = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(report.items).toEqual([{ contentStatus: 'failed' }]);
  await page.getByTestId('nav-tasks').click();
  await page.locator('.retry-task').click();
  await expect(page.getByTestId('task-list')).toContainText('queued');
  await page.getByText('返回诊断').click();
  await expect(page.locator('#diagnostic-status')).toHaveValue('failed');
});

test('hybrid collaboration preserves drafts, confirms the exact preview and isolates conversations', async ({page}) => {
  await page.evaluate(() => {
    const original = window.__TAURI_INTERNALS__.invoke;
    const run = { id:'one', conversationId:'a', route:'cloud_needs_confirmation', status:'awaiting_confirmation', requestPreview:'public only', sourceCount:1, restrictedSourceCount:2, redactionCount:1, reason:'审阅',feedback:'等待确认',sourceCitations:[] };
    window.sent = [];
    window.__TAURI_INTERNALS__.invoke = async (command,args) => {
      if(command==='prepare_agent_run') { window.request=args.input; return run; }
      if(command==='list_task_cards') return [{id:'one',question:'生成网页',updatedAt:'2026-01-01 00:00',status:run.status}];
      if(command==='open_task_card') return run;
      if(['ask_assistant','list_conversation_messages','list_agent_events'].includes(command))return [];
      if(command==='prepare_ai_output')return {workspaceId:'w',displayPath:'demo'};
      if(command==='run_cloud_collaboration'){
        window.sent.push(args.confirmedPreview);
        run.status='awaiting_approval';
        run.cloudAdvice={answer:'完成',files:[{pathHint:'index.html',content:'<h1>仅预览</h1>',purpose:'首页'}],uncertainties:[]};
        return run;
      }
      return original(command,args);
    };
  });
  await page.getByTestId('nav-assistant').click();
  await page.locator('#question').fill('生成网页');
  await page.locator('#assistant-model-choice').selectOption('hybrid');
  await expect(page.locator('#question')).toHaveValue('生成网页');
  await page.locator('#question').press('Control+Enter');
  await expect(page.locator('#cloud-confirm')).toBeEnabled();
  expect(await page.evaluate(()=>window.request)).toMatchObject({executionPreference:'hybrid',includeHistory:false});
  expect(await page.evaluate(()=>window.sent)).toEqual([]);
  await page.locator('#cloud-confirm').click();
  await expect(page.locator('#approve-agent-step')).toBeEnabled();
  expect(await page.evaluate(()=>window.sent)).toEqual(['public only']);
  await page.locator('.candidate-files summary').click();
  await expect(page.locator('.candidate-files pre')).toHaveText('<h1>仅预览</h1>');
  await page.locator('[data-new-conversation]').click();
  await expect(page.locator('#approve-agent-step')).toHaveCount(0);
  await page.locator('[data-history=tasks]').click();
  await page.locator('[data-card=one]').click();
  await expect(page.locator('#approve-agent-step')).toBeEnabled();
  expect(await page.evaluate(()=>window.sent)).toHaveLength(1);
});

test('desktop composer remains readable and reachable on a laptop',async({page})=>{
  await page.getByTestId('nav-assistant').click();
  await expect(page.locator('.sidebar .assistant-history')).toBeVisible();
  for (const [width,height] of [[1440,900],[1024,768],[980,680]]) {
    await page.setViewportSize({width,height});
    await expect(page.locator('.prompt-list')).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const area=await page.locator('#question').boundingBox();
    expect(area.width).toBeGreaterThan(360);
    await expect(page.locator('#ask-form button[type=submit]')).toBeInViewport();
    await expect(page.locator('.topbar .import')).toBeInViewport();
  }
});

test('switching threads restores private drafts without carrying share consent or clearing search results', async ({page}) => {
  await page.evaluate(() => {
    const original = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = async (command,args) => {
      if (command === 'list_conversations') return ['合同','设计'].map(id=>({id,title:id,updatedAt:'2026-12-01 10:00'}));
      if (command === 'list_conversation_messages') return [];
      if (command === 'list_task_cards') return ['awaiting_confirmation','local_complete','failed'].map((status,i)=>({id:String(i),question:['合同摘要','合同检查','设计稿'][i],status,updatedAt:'2026-12-01 10:00'}));
      return original(command,args);
    };
  });
  await page.locator('#refresh').click();
  await page.getByTestId('nav-search').click();
  await page.locator('#search-question').fill('资料');
  await page.locator('#search-question').press('Enter');
  await expect(page.locator('.result > b')).toHaveText('资料0');
  await page.getByTestId('nav-assistant').click();
  const input = page.locator('#question');
  await input.fill('暂存');
  await page.locator('.conversation-item').first().click();
  await expect(input).toHaveValue('');
  await input.fill('合同草稿');
  await page.locator('#share-history').check();
  await page.locator('.conversation-item').last().click();
  await expect(input).toHaveValue('');
  await expect(page.locator('#share-history')).not.toBeChecked();
  await page.locator('#history-filter').fill('合同');
  await page.locator('.conversation-item:visible').click();
  await expect(input).toHaveValue('合同草稿');
  await page.locator('[data-new-conversation]').click();
  await expect(input).toHaveValue('暂存');
  await page.locator('[data-history=tasks]').click();
  await page.locator('#pending-only').check();
  await expect(page.locator('.task-card:visible')).toHaveCount(2);
  await page.locator('#history-filter').fill('合同');
  await expect(page.locator('.task-card:visible')).toContainText('合同摘要');
  await page.getByTestId('nav-search').click();
  await expect(page.locator('.result > b')).toHaveText('资料0');
});

test('filter folders by note and jump to search with the keyboard', async ({page})=>{
  await page.evaluate(()=>{
    const original=window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke=async(command,args)=>command==='list_folder_refs'
      ? ['设计稿','交付包'].map((name,i)=>({id:String(i),name,displayPath:`D:/${name}`,tags:[],note:i?'上线':'初稿',itemCount:10,cloudPolicy:'local_only'}))
      : original(command,args);
  });
  await page.locator('#refresh').click();
  await page.locator('#library-filter').fill('上线');
  await expect(page.locator('.folder-reference-row:visible')).toHaveCount(1);
  await expect(page.locator('[data-refresh-folder-id]:visible')).toContainText('交付包');
  await page.keyboard.press('Control+k');
  await expect(page.locator('#launcher input')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('#quick-results [aria-selected=true]')).toContainText('本地搜索');
  await page.keyboard.press('Enter');
  await expect(page.locator('#search-question')).toBeFocused();
  await page.locator('#search-question').fill('保留搜索草稿');
  await page.locator('#quick-open').click();
  await page.locator('#launcher input').fill('设计稿');
  await expect(page.locator('#quick-results button')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('#launcher')).toHaveCount(0);
  await expect(page.locator('#search-question')).toHaveValue('保留搜索草稿');
});

test('browse folders, navigate history and restore focus after preview on a laptop', async ({page})=>{
  await page.setViewportSize({width:980,height:680});
  await page.evaluate(()=>{
    const original=window.__TAURI_INTERNALS__.invoke;
    const item=(name,path,itemType='file')=>({name,path,displayPath:path,id:path,itemType,tags:[],note:'',cloudPolicy:'local_only',itemCount:3});
    window.__TAURI_INTERNALS__.invoke=async(command,args)=>{
      if(command==='list_folder_refs') return [{id:'1',name:'项目',path:'D:/项目',displayPath:'D:/项目',note:'',tags:[],itemCount:3,cloudPolicy:'local_only'}];
      if(command==='list_folder_children') return args.path==='D:/项目'?[item('设计','D:/项目/设计','folder')]:['10.txt','2.txt'].map(name=>item(name,args.path+'/'+name));
      if(command==='preview_file') return {name:'2.txt',path:args.path,displayPath:args.path,kind:'text',content:'预览正文'};
      return original(command,args);
    };
  });
  await page.locator('#refresh').click();
  await page.locator('.folder-ref-button').click();
  await expect(page.locator('.drive-folder')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.drive-item').first()).toContainText('2.txt');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.drive-item').last()).toBeFocused();
  await page.getByRole('button',{name:'列表视图'}).click();
  await expect(page.locator('.drive-list')).toHaveCSS('display','block');
  await page.locator('[data-root]').click();
  await expect(page.locator('.drive-folder')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-layout=list]')).toHaveAttribute('aria-pressed','true');
  await page.keyboard.press('Control+f');
  await expect(page.locator('#library-filter')).toBeFocused();
  await page.keyboard.type('2');
  await expect(page.locator('.drive-row:visible')).toHaveCount(1);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('.preview-body')).toHaveText('预览正文');
  await page.keyboard.press('Escape');
  await expect(page.locator('.drive-item').first()).toBeFocused();
  await page.locator('[data-depth="0"]').click();
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(page.locator('.crumbs [aria-current=page]')).toHaveText('设计');
  await page.keyboard.press('Alt+ArrowRight');
  await expect(page.locator('.crumbs [aria-current=page]')).toHaveText('我的资料');
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(page.locator('.crumbs [aria-current=page]')).toHaveText('设计');
  await page.keyboard.press('Alt+ArrowUp');
  await expect(page.locator('.crumbs [aria-current=page]')).toHaveText('项目');
  await page.getByTestId('nav-settings').click();
  await page.locator('[data-pref=local]').click();
  await expect(page.locator('#register-local-model')).toBeVisible();
  await page.locator('[data-pref=cloud]').click();
  await expect(page.locator('.cloud-provider-settings')).toBeVisible();
  await page.getByTestId('nav-workspace').click();
  await expect(page.locator('.crumbs [aria-current=page]')).toHaveText('项目');
  await expect(page.locator('.right-inspector.is-open')).toHaveCount(0);
});

test('folder selection imports immediately and late directory reads cannot reopen a previous page',async({page})=>{
  await page.evaluate(()=>{
    const original=window.__TAURI_INTERNALS__.invoke;
    let imported=false;
    window.__TAURI_INTERNALS__.invoke=async(command,args)=>{
      if(command==='plugin:dialog|open') return 'D:/Docs';
      if(command==='import_folder') { imported=args.input.path==='D:/Docs'; return 1; }
      if(command==='list_folder_refs' && imported) return [{id:'docs',name:'Docs',path:'D:/Docs',displayPath:'D:/Docs',note:'',tags:[],itemCount:1,cloudPolicy:'local_only'}];
      if(command==='list_folder_children') return new Promise(resolve=>{window.finishDirectory=()=>resolve([])});
      return original(command,args);
    };
  });
  const dialogs=[];
  page.on('dialog',async dialog=>{dialogs.push(dialog.type());await dialog.dismiss()});
  await page.locator('#choose-folder').click();
  await expect(page.locator('#import-status')).toContainText('已接入');
  expect(dialogs).toEqual([]);
  await page.locator('.folder-ref-button').click();
  await page.getByTestId('nav-assistant').click();
  await page.evaluate(()=>window.finishDirectory());
  await expect(page.locator('#question')).toBeVisible();
  await page.getByTestId('nav-workspace').click();
  await expect(page.locator('.crumbs [aria-current=page]')).toHaveText('我的资料');
});

test('context pack checks policy again before showing the exact clipboard payload',async({page,context})=>{
  await context.grantPermissions(['clipboard-read','clipboard-write']);
  await page.evaluate(()=>{
    const original=window.__TAURI_INTERNALS__.invoke;
    const root={id:'root',name:'Docs',path:'D:/Docs',displayPath:'D:/Docs',itemCount:2,note:'',tags:[],cloudPolicy:'local_only'};
    window.allowed=true;
    window.__TAURI_INTERNALS__.invoke=async(command,args)=>{
      if(command==='list_folder_refs')return [root];
      if(command==='list_folder_children')return ['brief.md','private.txt'].map((name,i)=>({...root,id:name,itemType:'file',name,path:root.path+'/'+name,cloudPolicy:!i&&window.allowed?'cloud_allowed':'local_only'}));
      if(command==='preview_file')return {kind:'text',content:'Ship Friday. Email lin@example.org'};
      return original(command,args);
    };
  });
  await page.locator('#refresh').click();
  await page.locator('.folder-ref-button').click();
  await expect(page.getByLabel('加入上下文包：private.txt')).toBeDisabled();
  await page.getByLabel('加入上下文包：brief.md').check();
  await page.evaluate(()=>{window.allowed=false});
  await page.locator('#pack-build').click();
  await expect(page.locator('#import-status')).toContainText('权限已变化');
  await expect(page.locator('#pack')).toHaveCount(0);
  await page.evaluate(()=>{window.allowed=true});
  await page.locator('#pack-build').click();
  await page.locator('#pack-goal').fill('Summarize');
  await page.locator('[data-copy]').click();
  await expect(page.locator('#pack output')).toContainText('已复制');
  const text=await page.evaluate(()=>navigator.clipboard.readText());
  expect(text.replaceAll('\r\n','\n')).toBe(await page.locator('#pack pre').textContent());
  expect(text).toContain('Ship Friday. Email [REDACTED]');
  expect(text).not.toContain('D:/Docs');
  await page.evaluate(()=>{
    const original=window.__TAURI_INTERNALS__.invoke;
    window.requests=[];
    window.__TAURI_INTERNALS__.invoke=async(command,args)=>{
      if(command==='review_excerpts')return ['Ship Friday. Email [已脱敏]'];
      if(command==='prepare_agent_run'){window.requests.push(args.input);throw '文件或权限已变化'}
      return original(command,args);
    };
  });
  await page.locator('[data-handoff]').click();
  await expect(page.locator('#question')).toHaveValue('Summarize');
  await expect(page.locator('#share-history,#assistant-model-choice')).toHaveCount(0);
  await page.locator('[data-excerpt]').click();
  await expect(page.locator('.reviewed-files pre')).toHaveText('Ship Friday. Email [已脱敏]');
  expect(await page.evaluate(()=>window.requests)).toEqual([]);
  await page.locator('#question').press('Control+Enter');
  await expect(page.locator('#question')).toHaveValue('Summarize');
  expect(await page.evaluate(()=>window.requests)).toMatchObject([{executionPreference:'local',includeHistory:false,question:'Summarize',reviewed:[{id:'brief.md',excerpt:'Ship Friday. Email [已脱敏]'}]}]);
  await page.locator('[data-detach]').click();
  await expect(page.locator('.reviewed-files')).toHaveCount(0);
  await expect(page.locator('#assistant-model-choice')).toBeVisible();
});

for (const failed of [false,true]) test(`compare hybrid drafts without writing or resending (failure=${failed})`,async({page})=>{
  await page.evaluate(failed=>{
    const original=window.__TAURI_INTERNALS__.invoke;
    const plan=answer=>({answer,files:[{pathHint:'index.html',content:`<h1>${answer}</h1>`,purpose:'首页'}],uncertainties:[]});
    const run={id:'r',route:'cloud_needs_confirmation',status:'awaiting_confirmation',localCandidate:plan('本机草案'),requestPreview:'safe',sourceCount:1,restrictedSourceCount:0,redactionCount:0,reason:'确认',feedback:'等待确认',sourceCitations:[]};
    window.calls=[];
    window.__TAURI_INTERNALS__.invoke=async(command,args)=>{
      window.calls.push(command);
      if(command==='prepare_agent_run'||command==='open_task_card')return {...run};
      if(command==='list_task_cards')return [{id:'r',question:'生成网页',updatedAt:'2026-01-01 00:00',status:run.status}];
      if(command==='prepare_ai_output')return {workspaceId:'w',displayPath:'demo'};
      if(command==='run_cloud_collaboration'){
        if(failed){run.status='cloud_failed';throw Error('连接中断');}
        run.status='awaiting_choice';run.cloudAdvice=plan('云端草案');return {...run};
      }
      if(command==='choose_candidate')return {...run,status:'awaiting_approval',localCandidate:null,cloudAdvice:args.local?run.localCandidate:run.cloudAdvice};
      if(['ask_assistant','list_conversation_messages','list_agent_events'].includes(command))return [];
      return original(command,args);
    };
  },failed);
  await page.getByTestId('nav-assistant').click();
  await page.locator('#question').fill('生成网页');
  await page.locator('#assistant-model-choice').selectOption('hybrid');
  await page.locator('#question').press('Control+Enter');
  await page.locator('#cloud-confirm').click();
  await expect(page.locator('[data-choose=local]')).toBeEnabled();
  await page.locator('[data-history=tasks]').click();
  await page.locator('[data-card=r]').click();
  await expect(page.locator('#approve-agent-step')).toHaveCount(0);
  await expect(page.locator('[data-choose=cloud]')).toHaveCount(failed?0:1);
  if(!failed)await expect(page.locator('.compare-plans summary')).toHaveText(['index.html · 内容不同','index.html · 内容不同']);
  await page.locator(failed?'[data-choose=local]':'[data-choose=cloud]').click();
  await expect(page.locator('#approve-agent-step')).toBeEnabled();
  await expect(page.locator('.candidate-files pre')).toHaveText(failed?'<h1>本机草案</h1>':'<h1>云端草案</h1>');
  expect(await page.evaluate(()=>window.calls.filter(x=>/apply_|run_cloud_collaboration|approve_agent_step/.test(x)))).toEqual(['run_cloud_collaboration']);
});

test('local crew submits only reviewed sources and survives navigation',async({page})=>{
  await page.setViewportSize({width:980,height:680});
  await page.evaluate(()=>{
    const original=window.__TAURI_INTERNALS__.invoke;
    const root={id:'root',name:'Docs',path:'D:/Docs',displayPath:'D:/Docs',itemCount:2,note:'',tags:[],cloudPolicy:'local_only'};
    window.allowed=true;
    window.__TAURI_INTERNALS__.invoke=async(command,args)=>{
      if(command==='list_folder_refs')return [root];
      if(command==='list_folder_children')return ['brief.md','private.txt'].map((name,i)=>({...root,id:name,itemType:'file',name,path:root.path+'/'+name,cloudPolicy:!i&&window.allowed?'cloud_allowed':'local_only'}));
      if(command==='preview_file')return {kind:'text',content:'Ship Friday. Email lin@example.org'};
      return original(command,args);
    };
  });
  await page.locator('#refresh').click();
  await page.locator('.folder-ref-button').click();
  await expect(page.getByLabel('加入上下文包：private.txt')).toBeDisabled();
  await page.getByLabel('加入上下文包：brief.md').check();

  await page.evaluate(()=>{
    const old=window.__TAURI_INTERNALS__.invoke;
    const jobs=[];
    window.__TAURI_INTERNALS__.invoke=async(c,a)=>{
      if(c==='review_excerpts')return ['Ship Friday.'];
      if(c==='enqueue_crew'){window.submitted=a;jobs.push({id:'a',revision:0,nodes:[{title:'核对时间',result:'周五'}],goal:a.goal,phase:'writing',progress:'整理完成',updated:'12:00',report:''});return 'a';}
      if(c==='list_crew')return jobs.map(j=>({...j}));
      window.crewJobs=jobs;
      if(c==='preview_crew_review')return {provider:'demo',endpoint:'https://example.org',body:'[1] Ship Friday.',ticket:'once'};
      if(c==='send_crew_review'){(window.sentPeer??=[]).push(a);jobs[0].peer='复核 [1] <script>bad()</script>';return;}
      if(c==='edit_crew'){const j=jobs[0];j.original??=j.report;j.revision++;j.report=a.text??j.original;return;}
      if(c==='control_crew'&&a.action==='schedule'){
        const job=jobs.find(j=>j.id===a.id);job.due=a.due;delete job.position;return;
      }
      if(c==='control_crew'&&a.action==='next'){jobs.find(j=>j.id===a.id).position=1;return;}
      if(c==='control_crew'){jobs[0].phase=a.action==='stop'?'stopped':'ready';jobs[0].report='## 分析草稿\n[1] <script>bad()</script>';return;}
      return old(c,a);
    };
  });
  await page.locator('#pack-build').click();await page.locator('#pack-goal').fill('整理发布时间');
  await page.locator('[data-handoff]').click();await page.locator('#crew-due').fill('2020-01-01T10:00');
  await page.locator('#start-crew').click();
  expect(await page.evaluate(()=>window.submitted)).toBeUndefined();
  await page.locator('#crew-due').fill('');await page.locator('#crew-parallel').check();
  await page.getByTestId('nav-tasks').click();await page.getByTestId('nav-assistant').click();
  await expect(page.locator('#crew-parallel')).toBeChecked();
  await page.locator('#start-crew').click();
  await expect(page.locator('.crew-steps .now')).toHaveText('生成草稿');
  expect(await page.evaluate(()=>window.submitted)).toMatchObject({parallel:true,goal:'整理发布时间',files:[{id:'brief.md',excerpt:'Ship Friday.'}]});
  await page.locator('[data-control=stop]').click();await page.getByTestId('nav-assistant').click();
  await page.getByTestId('nav-tasks').click();await page.locator('[data-control=retry]').click();
  await expect(page.locator('.crew-report')).toContainText('<script>bad()</script>');
  await expect(page.locator('.crew-report script')).toHaveCount(0);
  await page.locator('[data-control=preview-peer]').click();
  await expect(page.locator('.peer pre')).toHaveText('[1] Ship Friday.');
  await page.locator('[data-control=dismiss-peer]').click();
  expect(await page.evaluate(()=>window.sentPeer)).toBeUndefined();
  await page.locator('[data-control=preview-peer]').click();
  await page.locator('[data-control=confirm-peer]').click();
  await expect(page.locator('.peer-text')).toContainText('复核 [1]');
  await expect(page.locator('.peer-text script')).toHaveCount(0);
  await page.locator('[data-control=wide]').click();
  await expect(page.locator('.crew-list')).toBeHidden();
  expect(await page.locator('.peer-grid').evaluate(el=>el.children[1].offsetLeft>el.children[0].offsetLeft)).toBe(true);
  await page.locator('[data-control=wide]').click();
  await page.locator('[data-control=merge-peer]').click();
  await expect(page.locator('#crew-edit')).toHaveValue(/云端独立意见/);
  await page.locator('[data-control=discard]').click();
  await expect(page.locator('.crew-report')).not.toContainText('云端独立意见');
  expect(await page.evaluate(()=>window.sentPeer)).toEqual([{id:'a',preview:{provider:'demo',endpoint:'https://example.org',body:'[1] Ship Friday.',ticket:'once'}}]);
  await page.locator('.crew-plan>summary').click();
  await expect(page.locator('.crew-plan details summary')).toContainText('核对时间');
  const download=page.waitForEvent('download');
  await page.locator('[data-control=export]').click();
  expect((await download).suggestedFilename()).toMatch(/\.md$/);
  await page.locator('[data-control=edit]').click();
  await page.locator('#crew-edit').fill('已确认周五');
  await page.locator('[data-control=save]').click();
  await expect(page.locator('.crew-report')).toHaveText('已确认周五');
  page.once('dialog',dialog=>dialog.accept());
  await page.locator('[data-control=restore]').click();
  await expect(page.locator('.crew-report')).toContainText('分析草稿');
  await page.evaluate(()=>window.crewJobs.push({...window.crewJobs[0],id:'b',phase:'extracts',goal:'未配置模型'},{...window.crewJobs[0],id:'c',phase:'queued',position:2,goal:'紧急复核',peer:null}));
  await page.getByTestId('nav-assistant').click();
  await page.getByTestId('nav-tasks').click();
  await page.locator('[data-job=c]').click();
  await page.locator('[data-control=next]').click();
  await expect(page.locator('[data-job=c] small')).toHaveText('下一项');
  await page.locator('[data-group=pending]').click();
  await expect(page.locator('[data-job]')).toHaveCount(1);
  await page.locator('[data-control=set-date]').click();
  await page.locator('#queue-time').fill('2020-01-01T10:00');
  await page.locator('[data-control=schedule]').click();
  await expect(page.locator('#queue-time:invalid')).toBeVisible();
  const tomorrow=await page.evaluate(()=>{
    const t=new Date(Date.now()+86400000);
    return new Date(+t-t.getTimezoneOffset()*60000).toISOString().slice(0,16);
  });
  await page.locator('#queue-time').fill(tomorrow);
  await page.locator('[data-control=schedule]').click();
  await expect(page.locator('[data-job=c] small')).toHaveText('已预约');
  await page.locator('[data-group=later]').click();
  await expect(page.locator('[data-job=c] time')).toHaveText(tomorrow.replace('T',' '));
  await page.locator('#crew-search').pressSequentially('abc');
  await expect(page.locator('.queue-empty')).toBeVisible();
  await page.locator('[data-reset-crew]').click();
  await page.locator('#crew-search').fill('未配置');
  await page.evaluate(()=>{window.crewJobs[2].phase='checking';});
  await expect(page.locator('[data-group=active] b')).toHaveText('1');
  await expect(page.locator('#crew-search')).toBeFocused();
  await expect(page.locator('#crew-search')).toHaveValue('未配置');
  await expect(page.locator('[data-job]')).toHaveCount(1);
  await page.locator('[data-job=b]').click();
  await expect(page.locator('[data-control=merge-peer]')).toHaveCount(0);
  await expect(page.locator('[data-control=copy-peer]')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(980);
});

test('compact rail preserves drafts and remembers the layout',async({page})=>{
  await page.setViewportSize({width:980,height:680});
  await page.getByTestId('nav-assistant').click();
  await page.locator('#question').fill('我的项目');
  const toggle=page.getByRole('button',{name:'切换侧栏'});
  await toggle.click();
  await expect(page.locator('#question')).toHaveValue('我的项目');
  expect((await page.locator('.sidebar').boundingBox()).width).toBeLessThan(90);
  await page.locator('.prompt-list button').first().click();
  await expect(page.locator('#question')).toHaveValue(/仅本地查找[\s\S]*我的项目/);
  await expect(page.locator('#question')).toBeFocused();
  await page.reload();
  await expect(toggle).toHaveAttribute('aria-expanded','false');
  await page.getByRole('button',{name:'后台任务',exact:true}).click();
  await expect(page.getByTestId('nav-tasks')).toHaveAttribute('aria-current','page');
  await toggle.click();
  await expect(page.locator('.brand span')).toBeVisible();
});
