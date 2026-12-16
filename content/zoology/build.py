import random, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pilot_content import CH  # python3 content/zoology/build.py <папка>
from docx import Document
from docx.shared import Pt
LV = {1: 'Лёгкий', 2: 'Средний', 3: 'Сложный'}
outd = sys.argv[1]; os.makedirs(outd, exist_ok=True)
cards = ['#separator:tab', '#html:false', '#deck column:3']
for n, (title, qs, cs) in CH.items():
    assert len(qs) == 20 and len(cs) == 30, (n, len(qs), len(cs))
    rnd = random.Random(n * 7919)
    d = Document(); d.styles['Normal'].font.size = Pt(11)
    d.add_heading(f'Зоология, 7 класс. Глава {n}. {title}', 1)
    d.add_paragraph('Источник: Никишов А.И., Шарова И.Х. «Биология. Животные. 7 класс». Черновик для проверки.')
    letters = []
    for i, q in enumerate(qs, 1):
        text, right, wrong, topic, lvl = q[:5]; keep = len(q) > 5 and q[5]
        if keep: assert sorted(keep) == sorted([right] + wrong); opts = list(keep)
        else:
            opts = [right] + wrong; rnd.shuffle(opts)
        L = 'ABCD'[opts.index(right)]; letters.append(L)
        d.add_paragraph(f'{i}. {text}')
        for k, o in enumerate(opts): d.add_paragraph(f'{"ABCD"[k]}) {o}')
        d.add_paragraph(f'Ответ: {L}'); d.add_paragraph(f'Тема: {topic}'); d.add_paragraph(f'Уровень: {LV[lvl]}')
    d.save(os.path.join(outd, f'{n} {title}.docx'))
    print(n, ''.join(letters), {c: letters.count(c) for c in 'ABCD'})
    deck = f'Зоология {n}. {title}'
    for f, b in cs: cards.append(f'{f}\t{b}\t{deck}')
open(os.path.join(outd, 'Зоология — карточки гл. 3–5.txt'), 'w', encoding='utf-8').write('\n'.join(cards) + '\n')
