import re, sys, os, json, time, urllib.robotparser, urllib.request
from concurrent.futures import ThreadPoolExecutor
from bs4 import BeautifulSoup
OUT = sys.argv[1]
UA = 'Mozilla/5.0 (compatible; research-crawler)'
def get(u, t=30):
    r = urllib.request.Request(u, headers={'User-Agent': UA})
    with urllib.request.urlopen(r, timeout=t) as f: return f.read().decode('utf-8', 'ignore')
def locs(u): return re.findall(r'<loc>([^<]+)</loc>', get(u))
SITES = {
 'mercor': ['https://www.mercor.com/sitemap.xml', 'https://work.mercor.com/sitemap.xml'],
 'handshake': ['https://joinhandshake.com/sitemap-0.xml', 'https://joinhandshake.com/sitemap-1.xml'],
 'alignerr': ['https://www.alignerr.com/sitemap.xml', 'https://labelbox.com/sitemap.xml'],
 'outlier': ['https://outlier.ai/sitemap.xml'],
}
HS = re.compile(r'/ai/|(^|[-/])ai([-/]|$)|artificial-intelligence|fellow|/about|/press|/newsroom|/company|/careers/?$|/research/|/network-trends/', re.I)
rp_cache = {}
def allowed(u):
    host = re.match(r'https?://[^/]+', u).group(0)
    if host not in rp_cache:
        rp = urllib.robotparser.RobotFileParser()
        try: rp.parse(get(host + '/robots.txt').splitlines())
        except Exception: rp = None
        rp_cache[host] = rp
    rp = rp_cache[host]
    return True if rp is None else rp.can_fetch('*', u)
def text(html):
    s = BeautifulSoup(html, 'html.parser')
    title = (s.title.string or '').strip() if s.title else ''
    meta = s.find('meta', attrs={'name': 'description'})
    desc = meta.get('content', '') if meta else ''
    # Next.js SSR payloads often hold content in __NEXT_DATA__; keep visible text primarily
    for t in s(['script', 'style', 'noscript', 'svg']): t.decompose()
    body = re.sub(r'\n\s*\n+', '\n\n', s.get_text('\n')).strip()
    return title, desc, body
def fetch(args):
    site, u = args
    slug = re.sub(r'[^a-zA-Z0-9]+', '_', re.sub(r'https?://', '', u)).strip('_')[:180]
    path = f'{OUT}/{site}/{slug}.md'
    if os.path.exists(path): return (u, 'cached')
    if not allowed(u): return (u, 'robots-disallowed')
    for i in range(3):
        try:
            title, desc, body = text(get(u)); break
        except Exception as e:
            err = str(e); time.sleep(2 * (i + 1))
    else: return (u, 'error ' + err)
    with open(path, 'w') as f: f.write(f'# {title}\n\nURL: {u}\nDescription: {desc}\n\n{body}\n')
    return (u, f'ok {len(body)}')
jobs = []
for site, maps in SITES.items():
    os.makedirs(f'{OUT}/{site}', exist_ok=True)
    urls = []
    for m in maps:
        try: urls += locs(m)
        except Exception as e: print('sitemap fail', m, e)
    if site == 'handshake': urls = [u for u in urls if HS.search(u) and '/salaries/' not in u and '/early-talent-awards/' not in u]
    urls = sorted(set(urls))
    print(site, len(urls)); jobs += [(site, u) for u in urls]
with ThreadPoolExecutor(8) as ex: res = list(ex.map(fetch, jobs))
log = {}
for u, st in res: log.setdefault(st.split()[0], []).append((u, st))
json.dump(res, open(f'{OUT}/_crawl_log.json', 'w'), indent=0)
print({k: len(v) for k, v in log.items()})
for k in ('error', 'robots-disallowed'): [print(k, u, s) for u, s in log.get(k, [])[:30]]
