use super::*;

pub(super) fn file_task(question: &str) -> bool {
    let q = question.to_lowercase();
    ![
        "不要写入",
        "只分析",
        "只读",
        "不要生成文件",
        "不写入",
        "仅分析",
        "read only",
    ]
    .iter()
    .any(|x| q.contains(x))
        && [
            "生成",
            "创建",
            "制作",
            "新建",
            "开发",
            "实现",
            "重构",
            "修改",
            "编写",
            "写入",
            "导出",
            "修复",
            "create",
            "build",
            "implement",
            "refactor",
            "write ",
            "fix ",
        ]
        .iter()
        .any(|x| q.contains(x))
}

pub(super) fn local_route(
    provider: Option<&CloudProviderConfig>,
    ask: bool,
    hybrid: bool,
) -> &'static str {
    match provider.filter(|c| c.configured) {
        Some(c) if hybrid || ask || c.review_each_request => "cloud_needs_confirmation",
        Some(c) if c.auto_collaboration => "cloud_auto",
        _ => "local",
    }
}

pub(super) fn validate_batch(files: &[GeneratedFile]) -> Result<(), String> {
    if files.len() > MAX_GENERATED_FILES {
        return Err("文件数量超过上限".into());
    }
    let mut paths = std::collections::HashSet::new();
    for file in files {
        let path = safe_relative_path(&file.relative_path)?;
        if !paths.insert(path.to_string_lossy().to_lowercase()) {
            return Err("方案包含重复目标路径".into());
        }
        if file.content.len() > MAX_GENERATED_FILE_BYTES {
            return Err("生成文件过大".into());
        }
        scan_generated_content(&file.content)?;
    }
    Ok(())
}

pub(super) fn review(answer: &str, wants_files: bool, local: bool) -> (&'static str, &'static str) {
    let files = extract_generated_files(answer);
    if !files.is_empty() {
        return if validate_batch(&files).is_ok() {
            (
                "awaiting_approval",
                "文件方案已通过本地路径与内容预检。请核对文件内容，尚未写入。",
            )
        } else {
            (
                "review_failed",
                "文件方案未通过本地预检，已阻止写入。请重新生成。",
            )
        };
    }
    let text = serde_json::from_str::<serde_json::Value>(answer)
        .map(|v| v["answer"].as_str().is_some_and(|s| !s.trim().is_empty()))
        .unwrap_or_else(|_| !answer.trim().is_empty() && !answer.trim_start().starts_with('{'));
    if !wants_files && text {
        if local {
            ("local_complete", "本地分析已完成，无需写入或外发。")
        } else {
            ("cloud_complete", "云端回答已返回，无需文件操作。")
        }
    } else if local {
        (
            "needs_cloud_assistance",
            "本地未生成可用成果，尚未写入文件。",
        )
    } else {
        (
            "review_failed",
            "未得到完整的文件方案或回答，请缩小任务范围后重试。",
        )
    }
}

pub(super) fn policy_stamp(
    db: &Connection,
    id: &str,
    config: &CloudProviderConfig,
) -> Result<String, String> {
    let mut hash = Sha256::new();
    hash.update(serde_json::to_vec(config).map_err(|e| e.to_string())?);
    let mut stmt=db.prepare("SELECT i.cloud_policy, f.cloud_policy, i.path FROM agent_source_bindings b LEFT JOIN index_items i ON b.source_item_id=i.id LEFT JOIN folder_refs f ON i.folder_id=f.id WHERE b.run_id=?1 ORDER BY b.id").map_err(|e|e.to_string())?;
    let rows = stmt
        .query_map([id], |r| {
            Ok((
                r.get::<_, Option<String>>(0)?,
                r.get::<_, Option<String>>(1)?,
                r.get::<_, Option<String>>(2)?,
            ))
        })
        .map_err(|e| e.to_string())?;
    for row in rows {
        hash.update(
            serde_json::to_vec(&row.map_err(|e| e.to_string())?).map_err(|e| e.to_string())?,
        );
    }
    let mut rules = db
        .prepare("SELECT pattern FROM sensitive_rules WHERE enabled=1 ORDER BY id")
        .map_err(|e| e.to_string())?;
    for rule in rules
        .query_map([], |r| r.get::<_, String>(0))
        .map_err(|e| e.to_string())?
    {
        hash.update(rule.map_err(|e| e.to_string())?);
        hash.update([0]);
    }
    Ok(format!("{:x}", hash.finalize()))
}

pub(super) fn verify_destination(
    state: &AppState,
    p: &PreparedCloudRun,
    c: &CloudProviderConfig,
) -> Result<(), String> {
    let db = state.database.lock().map_err(|_| "数据库被占用")?;
    if p.run.provider_id.as_ref() != Some(&c.provider_id)
        || p.stamp != policy_stamp(&db, &p.run.id, c)?
    {
        return Err("模型、资料权限或脱敏规则已变更，请重新准备任务。".into());
    }
    Ok(())
}

pub(super) fn interrupt_stale_runs(db: &Connection) -> Result<(), String> {
    db.execute("UPDATE agent_runs SET status='interrupted',feedback='上次执行已中断。请检查已有成果，再决定是否重新准备。' WHERE status IN ('running_local','running_cloud','repairing_cloud','prepared','awaiting_confirmation','awaiting_local_execution','needs_cloud_assistance','approved','running_check')",[]).map_err(|e|e.to_string())?;
    Ok(())
}

pub(super) fn link_answer(
    state: &AppState,
    id: &str,
    msg: &ConversationMessage,
) -> Result<(), String> {
    let db = state.database.lock().map_err(|_| "数据库被占用")?;
    db.execute(
        "UPDATE agent_links SET answer_id=?1 WHERE run_id=?2 AND conversation_id=?3",
        params![msg.id, id, msg.conversation_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct TaskCard {
    id: String,
    question: String,
    status: String,
    updated_at: String,
    conversation_id: String,
    can_review: bool,
}

#[tauri::command]
pub(super) fn list_task_cards(state: State<'_, AppState>) -> Result<Vec<TaskCard>, String> {
    let db = state.database.lock().map_err(|_| "数据库被占用")?;
    let mut q=db.prepare("SELECT r.id,m.content,r.status,r.updated_at,l.conversation_id,l.answer_id IS NOT NULL FROM agent_runs r JOIN agent_links l ON r.id=l.run_id JOIN conversation_messages m ON m.id=l.question_id ORDER BY r.updated_at DESC,r.rowid DESC LIMIT 60").map_err(|e|e.to_string())?;
    let rows = q
        .query_map([], |r| {
            Ok(TaskCard {
                id: r.get(0)?,
                question: r.get(1)?,
                status: r.get(2)?,
                updated_at: r.get(3)?,
                conversation_id: r.get(4)?,
                can_review: r.get(5)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(super) fn open_task_card(
    input: AgentRunIdInput,
    state: State<'_, AppState>,
) -> Result<AgentRun, String> {
    let mut runs = state.prepared_runs.lock().map_err(|_| "任务被占用")?;
    let db = state.database.lock().map_err(|_| "数据库被占用")?;
    let mut task=db.query_row("SELECT r.route,r.reason,r.provider_id,r.source_count,r.restricted_source_count,r.redaction_count,r.status,r.feedback,l.conversation_id,a.content FROM agent_runs r JOIN agent_links l ON r.id=l.run_id LEFT JOIN conversation_messages a ON a.id=l.answer_id AND a.conversation_id=l.conversation_id AND a.role='assistant' WHERE r.id=?1",[&input.run_id],|r|Ok(AgentRun{local_candidate:None,matches:vec![],id:input.run_id.clone(),route:r.get(0)?,reason:r.get(1)?,provider_id:r.get(2)?,source_count:r.get(3)?,restricted_source_count:r.get(4)?,redaction_count:r.get(5)?,status:r.get(6)?,feedback:r.get(7)?,conversation_id:r.get(8)?,advice:r.get(9)?,cloud_sent_automatically:false,source_citations:vec![],request_preview:String::new(),package_preview:String::new(),cloud_advice:None})).map_err(|_|"该任务已清理或不存在")?;
    if let Some(current) = runs.get(&input.run_id) {
        return Ok(current.run.clone());
    }
    if matches!(
        task.status.as_str(),
        "awaiting_choice" | "cloud_failed" | "interrupted" | "review_failed"
    ) {
        if let Ok((_, text)) = candidate(&db, &task.id, true) {
            task.local_candidate = Some(parse_cloud_advice(&text));
            task.advice = if task.status == "awaiting_choice" {
                candidate(&db, &task.id, false).ok().map(|(_, text)| text)
            } else {
                None
            };
            if task.advice.is_none() {
                task.status = "interrupted".into();
                task.feedback = "可继续采用本机方案。".into();
            }
            task.cloud_advice = task.advice.as_deref().map(parse_cloud_advice);
            task.reason = "已恢复本机保存的方案，不会重新发送请求。".into();
            task.route = "local".into();
            runs.insert(
                task.id.clone(),
                PreparedCloudRun {
                    run: task.clone(),
                    stamp: String::new(),
                    hybrid: true,
                    wants_files: false,
                    request_body: String::new(),
                    local_request_body: String::new(),
                    last_diagnostic: None,
                    repair_attempts: 0,
                },
            );
            return Ok(task);
        }
        if task.status == "awaiting_choice" {
            return Err("方案记录不完整，请重新准备任务。".into());
        }
    }
    task.route = "local".into();
    if task.reason == REVIEWED_REASON {
        task.feedback = "手选附件已过期。请回到资料空间重新选择并审阅。".into();
    } else {
        task.reason = "已从本机历史恢复，不会重发云端请求。".into();
    }
    if let Some(text) = task.advice.as_deref() {
        task.cloud_advice = Some(parse_cloud_advice(text));
        if matches!(task.status.as_str(), "interrupted" | "awaiting_approval")
            && review(text, true, true).0 == "awaiting_approval"
        {
            task.status = "awaiting_approval".into();
            task.feedback = "已恢复文件草案，请重新核对输出目录和内容并批准。".into();
            runs.insert(
                task.id.clone(),
                PreparedCloudRun {
                    run: task.clone(),
                    stamp: String::new(),
                    hybrid: false,
                    wants_files: true,
                    request_body: String::new(),
                    local_request_body: String::new(),
                    last_diagnostic: None,
                    repair_attempts: 0,
                },
            );
        }
    }
    Ok(task)
}

pub(super) fn authorize_send(p: &PreparedCloudRun, confirmed: Option<&str>) -> Result<(), String> {
    check_send(&p.run.route, &p.run.status, &p.request_body, confirmed)
}
fn check_send(
    route: &str,
    status: &str,
    body: &str,
    confirmed: Option<&str>,
) -> Result<(), String> {
    if body.is_empty() || body.len() > MAX_CLOUD_REQUEST_BYTES {
        return Err("云端请求为空或超过安全上限".into());
    }
    match (route, status) {
        ("cloud_auto", "prepared" | "needs_cloud_assistance") => Ok(()),
        ("cloud_needs_confirmation", "awaiting_confirmation" | "needs_cloud_assistance")
            if confirmed == Some(body) =>
        {
            Ok(())
        }
        _ => Err("请先核对本次外发内容；运行中、已完成或已取消的请求不能重复发送。".into()),
    }
}

pub(super) fn local_excerpts(
    state: &AppState,
    sources: &[IndexItem],
) -> Result<HashMap<String, String>, String> {
    let db = state.database.lock().map_err(|_| "数据库被占用")?;
    let mut result = HashMap::new();
    let mut stmt=db.prepare("SELECT item_id,substr(content,1,500) FROM index_content_fts WHERE item_id IN (SELECT value FROM json_each(?1))").map_err(|e|e.to_string())?;
    let ids = sources
        .iter()
        .filter(|s| s.extracted_chars > 0)
        .take(6)
        .map(|s| &s.id)
        .collect::<Vec<_>>();
    if ids.is_empty() {
        return Ok(result);
    }
    let rows = stmt
        .query_map([serde_json::json!(ids).to_string()], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        })
        .map_err(|e| e.to_string())?;
    for row in rows {
        let (id, text) = row.map_err(|e| e.to_string())?;
        if !contains_prompt_injection(&text) {
            result.insert(id, text);
        }
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn confirmation_is_bound_to_exact_package_and_phase() {
        let check =
            |phase, approval| check_send("cloud_needs_confirmation", phase, "reviewed", approval);
        assert!(check("awaiting_confirmation", None).is_err());
        assert!(check("needs_cloud_assistance", Some("old")).is_err());
        assert!(check("awaiting_confirmation", Some("reviewed")).is_ok());
        for stage in ["cancelled", "approved", "running_cloud", "cloud_complete"] {
            assert!(check(stage, Some("reviewed")).is_err())
        }
    }
    #[test]
    fn output_is_drained_but_not_kept_unbounded() {
        let data = vec![7u8; 1_000_000];
        assert_eq!(
            drain_pipe(Cursor::new(data), 200).join().unwrap(),
            vec![7u8; 200]
        );
    }
    fn config() -> CloudProviderConfig {
        CloudProviderConfig {
            provider_id: "test".into(),
            display_name: "demo".into(),
            base_url: "https://example.test".into(),
            model: "one".into(),
            configured: true,
            review_each_request: false,
            auto_collaboration: true,
        }
    }
    #[test]
    fn manual_review_beats_auto() {
        let mut c = config();
        assert_eq!(local_route(Some(&c), false, false), "cloud_auto");
        assert_eq!(
            local_route(Some(&c), true, false),
            "cloud_needs_confirmation"
        );
        assert_eq!(
            local_route(Some(&c), false, true),
            "cloud_needs_confirmation"
        );
        c.review_each_request = true;
        assert_eq!(
            local_route(Some(&c), false, false),
            "cloud_needs_confirmation"
        );
        assert_eq!(local_route(None, false, true), "local");
    }
    #[test]
    fn answers_are_not_writes() {
        assert!(!file_task("只分析代码，不要写入"));
        assert!(file_task("生成图表网页"));
        assert_eq!(review("本地答案", false, true).0, "local_complete");
        assert_eq!(review("本地答案", true, true).0, "needs_cloud_assistance");
        assert_eq!(review("{}", false, false).0, "review_failed");
        let files = serde_json::json!({"files":[{"path":"A.txt","content":"a"},{"path":"a.txt","content":"b"}]});
        assert_eq!(review(&files.to_string(), true, true).0, "review_failed");
        let files = serde_json::json!({"files":[{"path":"index.html","content":"<p>hi</p>"}]});
        assert_eq!(
            review(&files.to_string(), true, false).0,
            "awaiting_approval"
        );
        assert_eq!(
            parse_cloud_advice(&files.to_string()).files[0].path_hint,
            "index.html"
        );
    }
    #[test]
    fn changed_destination_and_rules_invalidate_preview() {
        let db = Connection::open_in_memory().unwrap();
        initialize_database(&db).unwrap();
        let mut c = config();
        let initial = policy_stamp(&db, "r", &c).unwrap();
        c.model = "different".into();
        assert_ne!(initial, policy_stamp(&db, "r", &c).unwrap());
        c.model = "one".into();
        db.execute("INSERT INTO sensitive_rules (id,name,pattern,enabled,created_at,updated_at) VALUES ('rule','x','abc',1,'now','now')",[]).unwrap();
        assert_ne!(initial, policy_stamp(&db, "r", &c).unwrap());
    }
    #[test]
    fn restart_never_resends_or_preserves_write_authority() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch("CREATE TABLE agent_runs(status TEXT,feedback TEXT); INSERT INTO agent_runs(status) VALUES('running_cloud'),('approved'),('check_complete'),('cancelled');").unwrap();
        interrupt_stale_runs(&db).unwrap();
        interrupt_stale_runs(&db).unwrap();
        assert_eq!(
            db.query_row("SELECT group_concat(status) FROM agent_runs", [], |r| {
                r.get::<_, String>(0)
            })
            .unwrap(),
            "interrupted,interrupted,check_complete,cancelled"
        );
    }
}

#[tauri::command]
pub(super) fn use_local_draft(
    input: AgentRunIdInput,
    state: State<'_, AppState>,
) -> Result<AgentRun, String> {
    choose_candidate(input, true, state)
}

// Drain while the process runs: a full pipe must never block completion.
pub(super) fn drain_pipe(
    mut pipe: impl Read + Send + 'static,
    limit: usize,
) -> thread::JoinHandle<Vec<u8>> {
    thread::spawn(move || {
        let mut buf = [0; 8192];
        let mut data = Vec::new();
        while let Ok(n) = pipe.read(&mut buf) {
            if n == 0 {
                break;
            }
            data.extend_from_slice(&buf[..n.min(limit.saturating_sub(data.len()))]);
        }
        data
    })
}

#[tauri::command]
pub(super) fn task_workspace(
    input: AgentRunIdInput,
    state: State<'_, AppState>,
) -> Result<Option<AiOutputTarget>, String> {
    let db = state.database.lock().map_err(|_| "数据库被占用")?;
    let mut q=db.prepare("SELECT w.id,w.root_path,w.is_app_workspace FROM agent_links l JOIN agent_workspaces w ON w.id=l.workspace_id WHERE l.run_id=?1").map_err(|e|e.to_string())?;
    let mut rows = q.query([input.run_id]).map_err(|e| e.to_string())?;
    let Some(row) = rows.next().map_err(|e| e.to_string())? else {
        return Ok(None);
    };
    let path: String = row.get(1).map_err(|e| e.to_string())?;
    if !Path::new(&path).is_dir() {
        return Ok(None);
    }
    Ok(Some(AiOutputTarget {
        workspace_id: row.get(0).map_err(|e| e.to_string())?,
        display_path: display_path(Path::new(&path)),
        path,
        is_app_workspace: row.get(2).map_err(|e| e.to_string())?,
    }))
}

fn candidate(db: &Connection, run_id: &str, local: bool) -> Result<(String, String), String> {
    db.query_row("SELECT m.id,m.content FROM agent_links l JOIN conversation_messages m ON m.conversation_id=l.conversation_id AND m.id=CASE WHEN ?2 THEN l.local_answer_id ELSE l.answer_id END WHERE l.run_id=?1 AND m.source=?3 AND m.role='assistant'",params![run_id,local,if local {"local"} else {"cloud"}],|r|Ok((r.get(0)?,r.get(1)?))).map_err(|_|"方案已被清理，请重新发起。".into())
}

fn selectable(phase: &str, local: bool) -> bool {
    phase == "awaiting_choice"
        || (local
            && matches!(
                phase,
                "cloud_failed"
                    | "review_failed"
                    | "interrupted"
                    | "awaiting_confirmation"
                    | "needs_cloud_assistance"
            ))
}

#[tauri::command]
pub(super) fn choose_candidate(
    input: AgentRunIdInput,
    local: bool,
    state: State<'_, AppState>,
) -> Result<AgentRun, String> {
    let mut runs = state.prepared_runs.lock().map_err(|_| "任务被占用")?;
    let p = runs.get_mut(&input.run_id).ok_or("任务已失效")?;
    if !p.hybrid || p.run.local_candidate.is_none() || !selectable(&p.run.status, local) {
        return Err("当前任务不能更换方案。".into());
    }
    let mut db = state.database.lock().map_err(|_| "数据库被占用")?;
    let tx = db.transaction().map_err(|e| e.to_string())?;
    let (id, text) = candidate(&tx, &input.run_id, local)?;
    let (status, _) = review(&text, p.wants_files, local);
    if !matches!(
        status,
        "local_complete" | "cloud_complete" | "awaiting_approval"
    ) {
        return Err("所选方案未通过预检。".into());
    }
    let label = if local {
        "已采用本机方案"
    } else {
        "已采用云端方案"
    };
    let feedback = if status == "awaiting_approval" {
        format!("{label}，请核对文件并批准写入。")
    } else {
        format!("{label}，无需写入文件。")
    };
    tx.execute(
        "UPDATE agent_links SET answer_id=?1,local_answer_id=NULL WHERE run_id=?2",
        params![id, input.run_id],
    )
    .map_err(|e| e.to_string())?;
    tx.execute("UPDATE agent_runs SET status=?1,feedback=?2,reason=?3,route='local',updated_at=datetime('now') WHERE id=?4",params![status,feedback,label,input.run_id]).map_err(|e|e.to_string())?;
    tx.execute("INSERT INTO agent_events (id,run_id,status,message,created_at) VALUES (?1,?2,?3,?4,datetime('now'))",params![Uuid::new_v4().to_string(),input.run_id,status,feedback]).map_err(|e|e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    p.run.status = status.into();
    p.run.reason = label.into();
    p.run.feedback = feedback;
    p.run.route = "local".into();
    p.run.local_candidate = None;
    p.run.cloud_advice = Some(parse_cloud_advice(&text));
    p.run.advice = Some(text);
    p.run.request_preview.clear();
    p.request_body.clear();
    p.local_request_body.clear();
    p.hybrid = false;
    Ok(p.run.clone())
}

#[test]
fn candidate_is_scoped_and_failures_only_allow_local() {
    let db = Connection::open_in_memory().unwrap();
    db.execute_batch("CREATE TABLE agent_links(run_id,conversation_id,answer_id,local_answer_id);
 CREATE TABLE conversation_messages(id,conversation_id,role,source,content);
 INSERT INTO agent_links VALUES('r','c','a','b');
 INSERT INTO conversation_messages VALUES('a','c','assistant','cloud','remote'),('b','c','assistant','local','draft');").unwrap();
    assert_eq!(candidate(&db, "r", true).unwrap().1, "draft");
    assert_eq!(candidate(&db, "r", false).unwrap().1, "remote");
    db.execute_batch("UPDATE conversation_messages SET conversation_id='other' WHERE id='a'; UPDATE conversation_messages SET source='cloud' WHERE id='b';").unwrap();
    assert!(candidate(&db, "r", false).is_err());
    assert!(candidate(&db, "r", true).is_err());
    for phase in ["cloud_failed", "review_failed", "interrupted"] {
        assert!(selectable(phase, true));
        assert!(!selectable(phase, false));
    }
    for local in [true, false] {
        assert!(selectable("awaiting_choice", local));
        assert!(!selectable("approved", local));
        assert!(!selectable("running_cloud", local));
    }
}
