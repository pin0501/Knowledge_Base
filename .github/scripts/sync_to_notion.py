#!/usr/bin/env python3
"""
sync_to_notion.py
=================
GitHub Actions 使用的同步腳本。
透過 Notion API 將 Knowledge_Base Markdown 內容同步至 Notion 資料庫。

必要環境變數：
  NOTION_API_KEY          - Notion Integration Token
  NOTION_DATABASE_MAP     - JSON 字串，主題資料夾名稱 → Notion database_id 的對應
                            例：{"SEO&GEO": "8110f198-eecf-47f2-8f23-30aed5473d95"}

選填環境變數：
  CHANGED_FILES           - 空格分隔的變更檔案路徑（增量同步用）
"""

import os
import sys
import json
import re
import logging
import time
from pathlib import Path
from typing import Optional

import requests

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
logger = logging.getLogger(__name__)

# ── Notion API 設定 ──────────────────────────────────────────────────────────
NOTION_API_BASE = "https://api.notion.com/v1"
NOTION_VERSION  = "2022-06-28"

# ── 子資料夾名稱 → Folder 標籤對應 ───────────────────────────────────────────
FOLDER_TAG_MAP = {
    "01_機器眼中的網頁":       "01-Web-Crawler",
    "02_傳統SEO與語意化結構":  "02-Traditional-SEO",
    "03_GEO與機器可讀資料":    "03-GEO-Schema",
    "04_渲染機制與陷阱":       "04-Rendering",
    "99_總複習與檢查清單":     "99-Review",
}

EXCLUDE_DIRS = {"_reader", ".git", ".github"}

NOTION_CODE_LANGS = {
    "bash", "c", "c++", "c#", "css", "dart", "diff", "docker", "go",
    "graphql", "html", "java", "javascript", "json", "kotlin", "latex",
    "less", "lua", "makefile", "markdown", "mermaid", "objective-c",
    "pascal", "perl", "php", "plain text", "powershell", "python", "r",
    "ruby", "rust", "sass", "scala", "scss", "shell", "sql", "swift",
    "typescript", "verilog", "vhdl", "xml", "yaml",
}


def notion_headers(api_key: str) -> dict:
    return {
        "Authorization": f"Bearer {api_key}",
        "Notion-Version": NOTION_VERSION,
        "Content-Type": "application/json",
    }


def api_call(method: str, url: str, api_key: str,
             payload: dict = None, retries: int = 3) -> Optional[dict]:
    """發送 Notion API 請求，含重試邏輯。"""
    for attempt in range(retries):
        try:
            if method == "GET":
                resp = requests.get(url, headers=notion_headers(api_key), timeout=30)
            elif method == "POST":
                resp = requests.post(url, headers=notion_headers(api_key),
                                     json=payload, timeout=30)
            elif method == "PATCH":
                resp = requests.patch(url, headers=notion_headers(api_key),
                                      json=payload, timeout=30)
            elif method == "DELETE":
                resp = requests.delete(url, headers=notion_headers(api_key), timeout=30)
                return {}

            # 處理速率限制
            if resp.status_code == 429:
                retry_after = int(resp.headers.get("Retry-After", 5))
                logger.warning(f"Rate limited，等待 {retry_after}s...")
                time.sleep(retry_after)
                continue

            if resp.ok:
                return resp.json()
            else:
                logger.warning(f"API 錯誤 {resp.status_code}: {resp.text[:200]}")
                if attempt < retries - 1:
                    time.sleep(2 ** attempt)
        except requests.RequestException as e:
            logger.warning(f"請求失敗: {e}")
            if attempt < retries - 1:
                time.sleep(2 ** attempt)
    return None


def search_page_in_db(api_key: str, database_id: str, file_path: str) -> Optional[str]:
    """在資料庫中依 File Path 屬性搜尋頁面，回傳 page_id 或 None。"""
    url = f"{NOTION_API_BASE}/databases/{database_id}/query"
    payload = {
        "filter": {
            "property": "File Path",
            "rich_text": {"equals": file_path}
        }
    }
    result = api_call("POST", url, api_key, payload)
    if result and result.get("results"):
        return result["results"][0]["id"]
    return None


def parse_inline(text: str) -> list:
    """解析行內 Markdown 格式，回傳 Notion rich_text 陣列。"""
    result = []
    pattern = re.compile(
        r'(`[^`\n]+`)'
        r'|(\*\*[^*\n]+\*\*)'
        r'|(\*[^*\n]+\*)'
        r'|(\[([^\]\n]+)\]\(([^)\n]+)\))'
    )
    last_end = 0
    for m in pattern.finditer(text):
        if m.start() > last_end:
            plain = text[last_end:m.start()]
            if plain:
                result.append({"type": "text", "text": {"content": plain}})

        matched = m.group(0)
        if matched.startswith("`"):
            result.append({
                "type": "text",
                "text": {"content": matched[1:-1]},
                "annotations": {"code": True},
            })
        elif matched.startswith("**"):
            result.append({
                "type": "text",
                "text": {"content": matched[2:-2]},
                "annotations": {"bold": True},
            })
        elif matched.startswith("*"):
            result.append({
                "type": "text",
                "text": {"content": matched[1:-1]},
                "annotations": {"italic": True},
            })
        elif matched.startswith("["):
            result.append({
                "type": "text",
                "text": {"content": m.group(5), "link": {"url": m.group(6)}},
            })
        last_end = m.end()

    if last_end < len(text):
        tail = text[last_end:]
        if tail:
            result.append({"type": "text", "text": {"content": tail}})

    return result or [{"type": "text", "text": {"content": text}}]


def md_to_notion_blocks(md_content: str) -> list:
    """將 Markdown 轉換為 Notion API blocks 列表。"""
    blocks = []
    lines = md_content.split("\n")
    i = 0

    while i < len(lines):
        line = lines[i]

        # 程式碼區塊
        if line.strip().startswith("```"):
            lang = line.strip()[3:].strip().lower() or "plain text"
            if lang not in NOTION_CODE_LANGS:
                lang = "plain text"
            code_lines = []
            i += 1
            while i < len(lines) and not lines[i].strip().startswith("```"):
                code_lines.append(lines[i])
                i += 1
            code_content = "\n".join(code_lines)
            if len(code_content) > 1900:
                code_content = code_content[:1900] + "\n... (truncated)"
            blocks.append({
                "object": "block", "type": "code",
                "code": {
                    "rich_text": [{"type": "text", "text": {"content": code_content}}],
                    "language": lang,
                }
            })
            i += 1
            continue

        # 標題
        hm = re.match(r'^(#{1,3})\s+(.*)', line)
        if hm:
            level = min(len(hm.group(1)), 3)
            htype = f"heading_{level}"
            blocks.append({
                "object": "block", "type": htype,
                htype: {"rich_text": parse_inline(hm.group(2).strip()), "is_toggleable": False}
            })
            i += 1
            continue

        # 無序清單
        bm = re.match(r'^[-*+]\s+(.*)', line)
        if bm:
            blocks.append({
                "object": "block", "type": "bulleted_list_item",
                "bulleted_list_item": {"rich_text": parse_inline(bm.group(1).strip())}
            })
            i += 1
            continue

        # 有序清單
        om = re.match(r'^\d+\.\s+(.*)', line)
        if om:
            blocks.append({
                "object": "block", "type": "numbered_list_item",
                "numbered_list_item": {"rich_text": parse_inline(om.group(1).strip())}
            })
            i += 1
            continue

        # 引言
        if line.strip().startswith("> "):
            blocks.append({
                "object": "block", "type": "quote",
                "quote": {"rich_text": parse_inline(line.strip()[2:].strip())}
            })
            i += 1
            continue

        # 分隔線
        if re.match(r'^[-*_]{3,}\s*$', line.strip()):
            blocks.append({"object": "block", "type": "divider", "divider": {}})
            i += 1
            continue

        # 空行
        if not line.strip():
            i += 1
            continue

        # 段落
        blocks.append({
            "object": "block", "type": "paragraph",
            "paragraph": {"rich_text": parse_inline(line.strip())}
        })
        i += 1

    return blocks


def clear_page_blocks(api_key: str, page_id: str) -> None:
    """刪除頁面中所有 blocks。"""
    url = f"{NOTION_API_BASE}/blocks/{page_id}/children"
    result = api_call("GET", url, api_key)
    if result:
        for block in result.get("results", []):
            api_call("DELETE", f"{NOTION_API_BASE}/blocks/{block['id']}", api_key)


def append_blocks(api_key: str, page_id: str, blocks: list) -> None:
    """分批將 blocks 附加到頁面。"""
    url = f"{NOTION_API_BASE}/blocks/{page_id}/children"
    for i in range(0, len(blocks), 100):
        batch = blocks[i:i+100]
        api_call("PATCH", url, api_key, {"children": batch})
        time.sleep(0.3)


def create_page(api_key: str, database_id: str, name: str,
                folder_tag: str, file_path: str, blocks: list) -> Optional[str]:
    """在資料庫中建立新頁面。"""
    url = f"{NOTION_API_BASE}/pages"
    payload = {
        "parent": {"database_id": database_id},
        "properties": {
            "Name":      {"title": [{"text": {"content": name}}]},
            "Folder":    {"select": {"name": folder_tag}},
            "File Path": {"rich_text": [{"text": {"content": file_path}}]},
        },
        "children": blocks[:100],
    }
    result = api_call("POST", url, api_key, payload)
    if result:
        page_id = result["id"]
        if len(blocks) > 100:
            append_blocks(api_key, page_id, blocks[100:])
        return page_id
    return None


def update_page(api_key: str, page_id: str, name: str,
                folder_tag: str, blocks: list) -> bool:
    """更新現有頁面。"""
    url = f"{NOTION_API_BASE}/pages/{page_id}"
    payload = {
        "properties": {
            "Name":   {"title": [{"text": {"content": name}}]},
            "Folder": {"select": {"name": folder_tag}},
        }
    }
    result = api_call("PATCH", url, api_key, payload)
    if result:
        clear_page_blocks(api_key, page_id)
        append_blocks(api_key, page_id, blocks)
        return True
    return False


def sync_file(api_key: str, database_id: str, md_path: Path,
              topic_name: str, sub_folder: str) -> None:
    """同步單一 Markdown 檔案至 Notion。"""
    relative_path = f"{topic_name}/{sub_folder}/{md_path.name}"
    page_name     = md_path.stem
    folder_tag    = FOLDER_TAG_MAP.get(sub_folder, sub_folder[:20])

    logger.info(f"同步: {relative_path}")

    try:
        content = md_path.read_text(encoding="utf-8")
    except Exception as e:
        logger.error(f"無法讀取 {md_path}: {e}")
        return

    blocks = md_to_notion_blocks(content)
    existing_id = search_page_in_db(api_key, database_id, relative_path)

    if existing_id:
        logger.info(f"  → 更新現有頁面 {existing_id}")
        success = update_page(api_key, existing_id, page_name, folder_tag, blocks)
        logger.info(f"  → {'更新成功' if success else '更新失敗'}")
    else:
        logger.info(f"  → 建立新頁面")
        page_id = create_page(api_key, database_id, page_name,
                              folder_tag, relative_path, blocks)
        if page_id:
            logger.info(f"  → 已建立 {page_id}")
        else:
            logger.warning(f"  → 建立失敗")

    time.sleep(0.5)


def main():
    api_key = os.environ.get("NOTION_API_KEY", "")
    if not api_key:
        logger.error("缺少環境變數 NOTION_API_KEY")
        sys.exit(1)

    db_map_str = os.environ.get("NOTION_DATABASE_MAP", "")
    if not db_map_str:
        logger.error("缺少環境變數 NOTION_DATABASE_MAP")
        sys.exit(1)

    try:
        db_map = json.loads(db_map_str)
    except json.JSONDecodeError as e:
        logger.error(f"NOTION_DATABASE_MAP JSON 格式錯誤: {e}")
        sys.exit(1)

    # 支援增量同步
    changed_files_str = os.environ.get("CHANGED_FILES", "")
    changed_files = [f.strip() for f in changed_files_str.split() if f.strip()] or None

    repo_path = Path(os.environ.get("REPO_PATH", ".")).resolve()
    logger.info(f"Repo 路徑: {repo_path}")

    if changed_files:
        logger.info(f"增量同步模式，變更檔案: {changed_files}")
    else:
        logger.info("全量同步模式")

    for topic_dir in sorted(repo_path.iterdir()):
        if not topic_dir.is_dir():
            continue
        if topic_dir.name in EXCLUDE_DIRS or topic_dir.name.startswith("."):
            continue

        topic_name = topic_dir.name
        database_id = db_map.get(topic_name)
        if not database_id:
            logger.warning(f"找不到主題 '{topic_name}' 的資料庫 ID，跳過")
            continue

        logger.info(f"=== 同步主題: {topic_name} → DB {database_id} ===")

        for sub_dir in sorted(topic_dir.iterdir()):
            if not sub_dir.is_dir():
                continue
            for md_file in sorted(sub_dir.glob("*.md")):
                relative = f"{topic_name}/{sub_dir.name}/{md_file.name}"
                if changed_files is not None:
                    if not any(
                        relative == cf or relative.endswith(cf) or cf.endswith(md_file.name)
                        for cf in changed_files
                    ):
                        continue
                sync_file(api_key, database_id, md_file, topic_name, sub_dir.name)

    logger.info("✅ 同步完成")


if __name__ == "__main__":
    main()
