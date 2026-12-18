use super::*;

#[derive(Debug, Deserialize)]
pub(super) struct ReviewedFile {
    pub(super) id: String,
    text: String,
    pub(super) name: String,
    excerpt: Option<String>,
}

fn checked_path(db: &Connection, file: &ReviewedFile) -> Result<(IndexItem, PathBuf), String> {
    let changed = "文件或权限已变化，请重新选择并审阅。";
    let (item, root) = db.query_row("SELECT i.id,i.item_type,i.name,i.path,'','[]',f.cloud_policy,i.cloud_policy,0,i.content_status,i.content_reason_code,i.extracted_chars,i.content_indexed_at,f.root_path FROM index_items i JOIN folder_refs f ON i.folder_id=f.id WHERE i.id=?1 AND i.item_type='file'", [&file.id], |r| Ok((index_item_row(r)?, r.get::<_,String>(13)?))).map_err(|_|changed)?;
    let path = Path::new(&item.path);
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    if item.cloud_policy != CloudPolicy::CloudAllowed
        || item.name != file.name
        || !matches!(preview_mime(&ext), Some(("text", _)))
    {
        return Err(changed.into());
    }
    let root = Path::new(&root);
    let relative = path.strip_prefix(root).map_err(|_| changed)?;
    let target = fs::canonicalize(path).map_err(|_| changed)?;
    if target != fs::canonicalize(root).map_err(|_| changed)?.join(relative)
        || !target.is_file()
        || fs::metadata(&target).map_err(|_| changed)?.len() > 1048576
    {
        return Err(changed.into());
    }
    Ok((item, target))
}
fn resolve(db: &Connection, file: &ReviewedFile) -> Result<IndexItem, String> {
    let changed = "文件或权限已变化，请重新选择并审阅。";
    let (item, target) = checked_path(db, file)?;
    if file.text.trim().is_empty()
        || file.text.contains('\0')
        || fs::read_to_string(target).map_err(|_| changed)? != file.text
    {
        return Err(changed.into());
    }
    if contains_prompt_injection(&file.text) {
        return Err("资料包含疑似操控模型的指令，请移除后再试。".into());
    }
    Ok(item)
}

pub(super) fn reviewed_sources(
    files: &[ReviewedFile],
    state: &AppState,
    confirm: bool,
) -> Result<(Vec<IndexItem>, Vec<String>, usize), String> {
    if files.is_empty()
        || files.len() > 6
        || files
            .iter()
            .map(|f| f.text.encode_utf16().count())
            .sum::<usize>()
            > 100000
    {
        return Err("请选取 1–6 份文件，合计不超过 10 万字符。".into());
    }
    let mut ids = HashSet::new();
    let mut sources = Vec::new();
    let mut excerpts = Vec::new();
    let mut count = 0;
    for file in files {
        if !ids.insert(&file.id) {
            return Err("来源重复，请重新选择。".into());
        }
        let item = {
            let db = state.database.lock().map_err(|_| "数据库被占用")?;
            resolve(&db, file)?
        };
        let (text, n) = redact_with_custom_rules(&file.text, state)?;
        let excerpt: String = text.trim().chars().take(500).collect();
        if confirm && file.excerpt.as_ref() != Some(&excerpt) {
            return Err("脱敏规则已变化，请重新审阅。".into());
        }
        count += n;
        sources.push(item);
        excerpts.push(excerpt);
    }
    Ok((sources, excerpts, count))
}

#[tauri::command]
pub(super) fn review_excerpts(
    files: Vec<ReviewedFile>,
    state: State<'_, AppState>,
) -> Result<Vec<String>, String> {
    reviewed_sources(&files, &state, false).map(|(_, excerpts, _)| excerpts)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn selected_snapshot_requires_current_text_and_policy() {
        let db = Connection::open_in_memory().unwrap();
        initialize_database(&db).unwrap();
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        fs::create_dir(&dir).unwrap();
        let path = dir.join("note.md");
        fs::write(&path, "原文").unwrap();
        db.execute(
            "INSERT INTO folder_refs VALUES ('f',?1,'demo','','[]','cloud_allowed','')",
            [dir.to_str().unwrap()],
        )
        .unwrap();
        db.execute("INSERT INTO index_items(id,folder_id,item_type,name,path,note,tags_json) VALUES ('i','f','file','note.md',?1,'','[]')",[path.to_str().unwrap()]).unwrap();
        let mut f = ReviewedFile {
            id: "i".into(),
            name: "note.md".into(),
            text: "原文".into(),
            excerpt: None,
        };
        assert_eq!(resolve(&db, &f).unwrap().id, "i");
        fs::write(&path, "更新").unwrap();
        assert!(resolve(&db, &f).is_err());
        f.text = "更新".into();
        assert!(resolve(&db, &f).is_ok());
        db.execute("UPDATE folder_refs SET cloud_policy='local_only'", [])
            .unwrap();
        assert!(resolve(&db, &f).is_err());
        fs::remove_file(path).unwrap();
        fs::remove_dir(dir).unwrap();
    }
}

pub(super) fn reopen(db: &Connection, id: &str) -> Result<ReviewedFile, String> {
    let name: String = db
        .query_row(
            "SELECT name FROM index_items WHERE id=?1 AND item_type='file'",
            [id],
            |r| r.get(0),
        )
        .map_err(|_| "来源已移除")?;
    let mut file = ReviewedFile {
        id: id.into(),
        name,
        text: String::new(),
        excerpt: None,
    };
    file.text = fs::read_to_string(checked_path(db, &file)?.1).map_err(|_| "无法读取来源")?;
    Ok(file)
}
