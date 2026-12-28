# Пересоздаёт иконки сайта (icons/) из design/logo-helix.svg: python3 design/make-icons.py
import pathlib, re
from playwright.sync_api import sync_playwright
R = pathlib.Path('/home/claude/biodaiyndyq')
svg = (R / 'design/logo-helix.svg').read_text()
inner = re.sub(r'^<svg[^>]*>|</svg>\s*$', '', svg.strip())
mpath = re.search(r'<mask[^>]*>.*?(<path d="[^"]+")[^>]*/></mask>', inner).group(1)
inner = re.sub(r'<mask.*?</mask>', '', inner).replace('<g mask="url(#hx)">', '<g>')
inner = inner.replace('</g>', '</g>' + mpath + ' stroke="BG" stroke-width="7.4"/>', 1)
def tile(bg, pad):
    # logo occupies y 5..35 (30 units); scale so it fills (1-2*pad) of the tile
    s = (40 * (1 - 2 * pad)) / 30
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="{bg}"/><g transform="translate(20 20) scale({s:.4f}) translate(-20 -20)" fill="none">{inner.replace('BG', bg)}</g></svg>'
icons = {'apple-touch-icon.png': (180, tile('#eaf6f1', .14)), 'icon-192.png': (192, tile('#eaf6f1', .14)),
         'favicon-32.png': (32, tile('#eaf6f1', .06))}
(R / 'icons/icon.svg').write_text(tile('#eaf6f1', .14))
with sync_playwright() as p:
    b = p.chromium.launch()
    for name, (px, s) in icons.items():
        pg = b.new_page(viewport={'width': px, 'height': px})
        pg.set_content(f'<html><body style="margin:0">{s.replace("<svg ", f"<svg width=\'{px}\' height=\'{px}\' ", 1)}</body></html>')
        pg.screenshot(path=str(R / 'icons' / name), clip={'x': 0, 'y': 0, 'width': px, 'height': px}); pg.close()
    b.close()
