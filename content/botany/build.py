import random, sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib  # python3 content/botany/build.py <папка> [admin_id для SQL] [модуль, по умолчанию pilot_content]
CH = importlib.import_module(sys.argv[3] if len(sys.argv) > 3 else 'pilot_content').CH
from docx import Document
from docx.shared import Pt
LV = {1: 'Лёгкий', 2: 'Средний', 3: 'Сложный'}
outd = sys.argv[1]; admin = sys.argv[2] if len(sys.argv) > 2 else None; os.makedirs(outd, exist_ok=True)
cards = ['#separator:tab', '#html:false', '#deck column:3']
q = lambda s: "'" + str(s).replace("'", "''") + "'"
for n, (title, qs, cs) in CH.items():
    assert len(qs) == 20 and len(cs) == 30, (n, len(qs), len(cs))
    assert len({f for f, _ in cs}) == 30, n
    rnd = random.Random(n * 7919 + 1)
    d = Document(); d.styles['Normal'].font.size = Pt(11)
    d.add_heading(f'Ботаника, 7 класс. Глава {n}. {title}', 1)
    d.add_paragraph('Источник: Викторов В.П., Никишов А.И. «Биология. Растения. Бактерии. Грибы и лишайники». Черновик для проверки.')
    letters, rows = [], []
    pos = [0, 1, 2, 3] * 5; rnd.shuffle(pos)
    for i, qq in enumerate(qs, 1):
        text, right, wrong, topic, lvl = qq[:5]; keep = len(qq) > 5 and qq[5]
        assert len(wrong) == 3 and right not in wrong
        if keep: assert sorted(keep) == sorted([right] + wrong); opts = list(keep)
        else:
            w = list(wrong); rnd.shuffle(w); opts = w[:pos[i - 1]] + [right] + w[pos[i - 1]:]
        L = 'ABCD'[opts.index(right)]; letters.append(L)
        d.add_paragraph(f'{i}. {text}')
        for k, o in enumerate(opts): d.add_paragraph(f'{"ABCD"[k]}) {o}')
        d.add_paragraph(f'Ответ: {L}'); d.add_paragraph(f'Тема: {topic}'); d.add_paragraph(f'Уровень: {LV[lvl]}')
        rows.append((i, f'<p>{text}</p>', json.dumps([{'l': 'ABCD'[k], 'h': o} for k, o in enumerate(opts)], ensure_ascii=False), topic, lvl, L))
    d.save(os.path.join(outd, f'{n} {title}.docx'))
    print(n, ''.join(letters), {c: letters.count(c) for c in 'ABCD'})
    deck = f'Ботаника {n}. {title}'
    for f, b in cs: cards.append(f'{f}\t{b}\t{deck}')
    if admin:
        cid = 100 + n
        s = f"""insert into public.chapters (id, title, kind, course, draft) values ({cid}, {q(title)}, 'chapter', 'botany', true);
with ins as (insert into public.questions (chapter_id, num, body, options, topic, level) select {cid}, v.n, v.b, v.o::jsonb, v.t, v.l from (values
{','.join(f'({r[0]},{q(r[1])},{q(r[2])},{q(r[3])},{r[4]})' for r in rows)}
) v(n,b,o,t,l) returning id, num)
insert into public.answers (question_id, answer) select ins.id, v.a from ins join (values {','.join(f'({r[0]},{q(r[5])})' for r in rows)}) v(n,a) on v.n = ins.num;
with dk as (insert into public.decks (title, chapter_id, source, created_by, course) values ({q(deck)}, {cid}, 'anki', '{admin}', 'botany') returning id)
insert into public.cards (deck_id, src_key, ord, front, back) select dk.id, v.k, v.o, v.f, v.b from dk, (values
{','.join(f'({q("txt:" + f)},{k},{q(f)},{q(b)})' for k, (f, b) in enumerate(cs))}
) v(k,o,f,b);
"""
        open(os.path.join(outd, f'ch{cid}.sql'), 'w', encoding='utf-8').write(s)
open(os.path.join(outd, f'Ботаника — карточки гл. {min(CH)}–{max(CH)}.txt'), 'w', encoding='utf-8').write('\n'.join(cards) + '\n')
