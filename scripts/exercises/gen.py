import json, re, os, sys, io, urllib.request, concurrent.futures as cf
from PIL import Image
# Uso: python3 scripts/exercises/gen.py   (desde la raíz del repo; necesita Pillow)
# Lee spec.txt (qué ejercicios, en español), descarga free-exercise-db y sus fotos a una caché fuera del repo,
# y escribe src/lib/exerciseDb.ts y public/ex/<id>/0.webp y 1.webp (360 px).
here = os.path.dirname(os.path.abspath(__file__))
repo = os.path.abspath(os.path.join(here, '..', '..'))
cache = os.path.join(os.environ.get('TMPDIR', '/tmp'), 'free-exercise-db')
os.makedirs(os.path.join(cache, 'raw'), exist_ok=True)
FEDB = 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main'
if not os.path.exists(os.path.join(cache, 'exercises.json')):
    urllib.request.urlretrieve(f'{FEDB}/dist/exercises.json', os.path.join(cache, 'exercises.json'))
db = {x['id']: x for x in json.load(open(os.path.join(cache, 'exercises.json')))}
EQ = {'machine':'maquina','cable':'polea','dumbbell':'mancuernas','barbell':'barra','e-z curl bar':'barra','body only':'corporal',None:'corporal','bands':'banda','kettlebells':'kettlebell','exercise ball':'fitball','other':'otro','medicine ball':'otro','foam roll':'otro'}
MU = {'abdominals':'abdomen','abductors':'abductores','adductors':'aductores','biceps':'biceps','calves':'gemelos','chest':'pecho','forearms':'antebrazos','glutes':'gluteos','hamstrings':'isquios','lats':'dorsales','lower back':'lumbares','middle back':'espalda','neck':'cuello','quadriceps':'cuadriceps','shoulders':'hombros','traps':'trapecio','triceps':'triceps'}
MEAS = {'r':'reps','t':'time','c':'cardio'}
out = []; jobs = []; seen=set()
for line in open(os.path.join(here, 'spec.txt'), encoding='utf-8'):
    line = line.strip()
    if not line or line.startswith('#'): continue
    fid, name, group, aliases, meas, tip = [p.strip() for p in line.split('|')]
    if fid == '-':
        slug = 'x-' + re.sub(r'[^a-z0-9]+', '-', name.lower().encode('ascii','ignore').decode()).strip('-')
        e = dict(id=slug, name=name, group=group, equipment='otro' if group!='cardio' else 'cardio', muscles=[], secondary=[], measure=MEAS[meas], level='beginner', img=False)
    else:
        x = db[fid]
        slug = re.sub(r'[^a-z0-9]+', '-', fid.lower()).strip('-')
        eq = 'cardio' if group == 'cardio' else EQ[x.get('equipment')]
        if fid in ('Band_Assisted_Pull-Up',): eq = 'maquina'
        e = dict(id=slug, name=name, group=group, equipment=eq, muscles=[MU[m] for m in x['primaryMuscles']], secondary=[MU[m] for m in x['secondaryMuscles'] if m in MU], measure=MEAS[meas], level=x['level'], img=True)
        for i in (0, 1): jobs.append((fid, slug, i))
    assert slug not in seen, slug; seen.add(slug)
    if aliases: e['aliases'] = [a.strip() for a in aliases.split(';') if a.strip()]
    if tip: e['tip'] = tip
    out.append(e)

# El resto de la base: solo el nombre en español; lo demás se deduce.
AUTO_GROUP = {'abdominals':'core','abductors':'gluteo','adductors':'pierna','biceps':'biceps','calves':'pierna','chest':'pecho','forearms':'biceps','glutes':'gluteo','hamstrings':'pierna','lats':'espalda','lower back':'espalda','middle back':'espalda','neck':'otro','quadriceps':'pierna','shoulders':'hombro','traps':'espalda','triceps':'triceps'}
EQ_LABEL = {'maquina':'máquina','polea':'polea','mancuernas':'mancuernas','barra':'barra','corporal':'sin peso','banda':'goma','kettlebell':'kettlebell','fitball':'fitball','cardio':'cardio','otro':'otro'}
taken = set()
for e in out:
    for n in [e['name'], *e.get('aliases', [])]: taken.add(re.sub(r'\s+', ' ', n.lower()))
extra = 0
for line in open(os.path.join(here, 'extra.txt'), encoding='utf-8'):
    line = line.strip()
    if not line or line.startswith('#'): continue
    fid, name = [p.strip() for p in line.split('|')]
    x = db[fid]
    slug = re.sub(r'[^a-z0-9]+', '-', fid.lower()).strip('-')
    assert slug not in seen, slug; seen.add(slug)
    cat = x['category']
    if cat == 'cardio': group, meas = 'cardio', 'cardio'
    elif cat == 'stretching': group, meas = 'otro', 'time'
    else: group, meas = AUTO_GROUP[x['primaryMuscles'][0]], 'reps'
    eq = 'cardio' if group == 'cardio' else EQ[x.get('equipment')]
    if name.lower() in taken: name = f'{name} ({EQ_LABEL[eq]})'
    n2 = 2
    while name.lower() in taken: name = f'{name} {n2}'; n2 += 1
    taken.add(name.lower())
    out.append(dict(id=slug, name=name, group=group, equipment=eq, muscles=[MU[m] for m in x['primaryMuscles']], secondary=[MU[m] for m in x['secondaryMuscles'] if m in MU], measure=meas, level=x['level'], img=len(x['images']) >= 2, more=True))
    if len(x['images']) >= 2:
        for i in (0, 1): jobs.append((fid, slug, i, 300, 45))
    extra += 1

def fetch(job):
    fid, slug, i, side, q = (job + (360, 50))[:5] if len(job) == 3 else job
    dst = os.path.join(repo, 'public', 'ex', slug, f'{i}.webp')
    if os.path.exists(dst): return
    raw = os.path.join(cache, 'raw', f'{fid}-{i}.jpg')
    if not os.path.exists(raw):
        urllib.request.urlretrieve(f"{FEDB}/exercises/{db[fid]['images'][i]}", raw)
    im = Image.open(raw).convert('RGB'); im.thumbnail((side, side))
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    im.save(dst, 'WEBP', quality=q, method=6)
with cf.ThreadPoolExecutor(8) as p: list(p.map(fetch, jobs))

def ts(v): return json.dumps(v, ensure_ascii=False)
lines = ['// Base de ejercicios: generada a partir de free-exercise-db (github.com/yuhonas/free-exercise-db, dominio público),',
 '// traducida y elegida a mano. Fotos en public/ex/<id>/0.webp y 1.webp (inicio y final del movimiento).',
 '// No editar a mano: se cambia scripts/exercises/spec.txt y se ejecuta python3 scripts/exercises/gen.py.',
 "import type { ExerciseInfo } from './exercises.ts'", '', 'export const EXERCISE_DB: ExerciseInfo[] = [']
for e in out:
    lines.append('  ' + ts(e) + ',')
lines.append(']'); lines.append('')
open(os.path.join(repo, 'src', 'lib', 'exerciseDb.ts'), 'w', encoding='utf-8').write('\n'.join(lines))
print(len(out), 'ejercicios (', extra, 'sin consejo),', len(jobs), 'fotos')
