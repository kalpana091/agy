import os
import re
import html
import requests
import feedparser
from flask import Flask, jsonify, render_template, request
import xml.etree.ElementTree as ET
from datetime import datetime

app = Flask(__name__)

FEED_URL = "https://docs.cloud.google.com/feeds/bigquery-release-notes.xml"

def strip_html_tags(html_content):
    """Strip HTML tags and return clean text suitable for a Tweet."""
    if not html_content:
        return ""
    # Replace link tags with text and preserve href if helpful, 
    # but for twitter it is cleaner to just keep the link text.
    # Convert common block elements to newlines
    text = html_content
    text = re.sub(r'<br\s*/?>', '\n', text, flags=re.IGNORECASE)
    text = re.sub(r'</p\s*>', '\n\n', text, flags=re.IGNORECASE)
    text = re.sub(r'</li\s*>', '\n', text, flags=re.IGNORECASE)
    text = re.sub(r'</h\d\s*>', '\n', text, flags=re.IGNORECASE)
    
    # Remove all other HTML tags
    text = re.sub(r'<[^>]+>', '', text)
    
    # Decode HTML entities (e.g. &amp;, &lt;, &gt;, &quot;, &#39;)
    text = html.unescape(text)
    
    # Normalize whitespaces and newlines
    text = re.sub(r'[ \t]+', ' ', text)
    text = re.sub(r'\r\n', '\n', text)
    text = re.sub(r'\n{3,}', '\n\n', text)
    
    return text.strip()

def split_content_into_updates(entry_title, entry_link, entry_updated, content_html, base_id):
    """Split a single day's combined feed entry into separate, categorized updates."""
    if not content_html:
        return []
        
    # Standardize header tags
    content_html = re.sub(r'<h3', '<h3', content_html, flags=re.IGNORECASE)
    content_html = re.sub(r'</h3>', '</h3>', content_html, flags=re.IGNORECASE)
    
    # Split by h3 header tag: <h3[^>]*>(.*?)</h3>
    parts = re.split(r'<h3>(.*?)</h3>', content_html, flags=re.DOTALL)
    
    updates = []
    
    # If there is content before the first h3, add it as General
    preamble = parts[0].strip()
    if preamble and len(preamble) > 10:  # Avoid tiny fragments
        clean_txt = strip_html_tags(preamble)
        if clean_txt:
            updates.append({
                "id": f"{base_id}_pre",
                "date": entry_title,  # The title of the entry is the date, e.g. June 15, 2026
                "category": "General",
                "content": preamble,
                "clean_text": clean_txt,
                "link": entry_link,
                "updated": entry_updated
            })
            
    # Iterate through the split sections (heading, content, heading, content...)
    index = 0
    for i in range(1, len(parts), 2):
        if i + 1 < len(parts):
            category = parts[i].strip()
            update_html = parts[i+1].strip()
            clean_txt = strip_html_tags(update_html)
            
            if clean_txt:
                updates.append({
                    "id": f"{base_id}_{index}",
                    "date": entry_title,
                    "category": category,
                    "content": update_html,
                    "clean_text": clean_txt,
                    "link": entry_link,
                    "updated": entry_updated
                })
                index += 1
                
    # If no updates were split (no h3 tags found), return the whole content as one general update
    if not updates and strip_html_tags(content_html):
        updates.append({
            "id": f"{base_id}_all",
            "date": entry_title,
            "category": "Update",
            "content": content_html,
            "clean_text": strip_html_tags(content_html),
            "link": entry_link,
            "updated": entry_updated
        })
        
    return updates

def parse_with_xml_fallback(xml_content):
    """Fallback XML parser in case feedparser fails or is not installed."""
    try:
        namespaces = {
            'atom': 'http://www.w3.org/2005/Atom'
        }
        root = ET.fromstring(xml_content)
        
        feed_title_el = root.find('atom:title', namespaces)
        feed_title = feed_title_el.text if feed_title_el is not None else "BigQuery Release Notes"
        
        feed_updated_el = root.find('atom:updated', namespaces)
        feed_updated = feed_updated_el.text if feed_updated_el is not None else ""
        
        all_updates = []
        for entry_node in root.findall('atom:entry', namespaces):
            entry_id_el = entry_node.find('atom:id', namespaces)
            entry_id = entry_id_el.text if entry_id_el is not None else "id"
            
            title_el = entry_node.find('atom:title', namespaces)
            # Entry title is the date, e.g. June 15, 2026
            title = title_el.text if title_el is not None else "Release Note"
            
            link_el = entry_node.find('atom:link', namespaces)
            link = link_el.attrib.get('href', '') if link_el is not None else ""
            
            updated_el = entry_node.find('atom:updated', namespaces) or entry_node.find('atom:published', namespaces)
            updated = updated_el.text if updated_el is not None else ""
            
            content_el = entry_node.find('atom:content', namespaces) or entry_node.find('atom:summary', namespaces)
            content = content_el.text if content_el is not None else ""
            
            # Generate updates from this entry
            base_id = entry_id.split('#')[-1] if '#' in entry_id else entry_id.split('/')[-1]
            base_id = re.sub(r'[^a-zA-Z0-9_]', '_', base_id)
            
            entry_updates = split_content_into_updates(title, link, updated, content, base_id)
            all_updates.extend(entry_updates)
            
        return {
            "title": feed_title,
            "updated": feed_updated,
            "updates": all_updates
        }
    except Exception as e:
        print(f"Fallback XML parser failed: {e}")
        return None

def fetch_and_parse_feed():
    """Fetch the BigQuery release notes XML feed and parse it."""
    try:
        headers = {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
        }
        response = requests.get(FEED_URL, headers=headers, timeout=15)
        response.raise_for_status()
        
        # Try feedparser first
        try:
            feed = feedparser.parse(response.content)
            if feed.bozo == 0 and len(feed.entries) > 0:
                all_updates = []
                for entry in feed.entries:
                    entry_title = getattr(entry, 'title', 'Release Note')
                    entry_link = getattr(entry, 'link', '')
                    entry_updated = getattr(entry, 'updated', getattr(entry, 'published', ''))
                    entry_id = getattr(entry, 'id', '')
                    
                    # Extract raw HTML content
                    content_html = ""
                    if hasattr(entry, 'content') and len(entry.content) > 0:
                        content_html = entry.content[0].value
                    elif hasattr(entry, 'summary'):
                        content_html = entry.summary
                        
                    base_id = entry_id.split('#')[-1] if '#' in entry_id else entry_id.split('/')[-1]
                    base_id = re.sub(r'[^a-zA-Z0-9_]', '_', base_id)
                    
                    entry_updates = split_content_into_updates(entry_title, entry_link, entry_updated, content_html, base_id)
                    all_updates.extend(entry_updates)
                
                feed_title = getattr(feed.feed, 'title', 'BigQuery - Release notes')
                feed_updated = getattr(feed.feed, 'updated', '')
                
                return {
                    "title": feed_title,
                    "updated": feed_updated,
                    "updates": all_updates
                }
        except Exception as e:
            print(f"Feedparser failed: {e}. Trying XML fallback...")
            
        # Fallback XML parsing
        fallback_res = parse_with_xml_fallback(response.content)
        if fallback_res:
            return fallback_res
            
        raise Exception("Failed to parse feed with both feedparser and XML fallback")
            
    except Exception as e:
        print(f"Error fetching/parsing feed: {e}")
        return {"error": str(e), "updates": []}

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/releases')
def get_releases():
    data = fetch_and_parse_feed()
    return jsonify(data)

if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5000, debug=True)
