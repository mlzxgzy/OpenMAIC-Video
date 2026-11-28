#!/usr/bin/env python3
"""Second-pass deck doctor: geometry-only fixes driven by the rendered scan.

Reads .tmp/doctor/scan-*.json produced by scan.mjs, applies conservative
geometry fixes (no text edits), writes scenes back through the stage API.
"""
import json, sys, urllib.request, time

BASE='http://127.0.0.1:3000'
COOKIE={'Cookie':'anonymous_id=b4b00be5-bdec-478f-8d14-3541262bf619'}
CANVAS_W, CANVAS_H, MARGIN = 1000.0, 562.5, 12.0

def api(stage_id, body=None):
    url=f'{BASE}/api/stages/{stage_id}'
    req=urllib.request.Request(url, method='GET' if body is None else 'PUT',
        data=None if body is None else json.dumps(body).encode(),
        headers={**COOKIE, 'content-type':'application/json'})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)

def inside(pt, r):
    return r['left']<=pt[0]<=r['left']+r['width'] and r['top']<=pt[1]<=r['top']+r['height']

def overlap(a,b):
    x=max(0,min(a['left']+a['width'],b['left']+b['width'])-max(a['left'],b['left']))
    y=max(0,min(a['top']+a['height'],b['top']+b['height'])-max(a['top'],b['top']))
    return x*y

def center(e):
    ink=e.get('ink')
    if ink: return (ink['left']+ink['width']/2, ink['top']+ink['height']/2)
    return (e['left']+e['width']/2, e['top']+e['height']/2)

def apply(deck, page, els, stats):
    changed=False
    byid={e['id']:e for e in els}
    texts=[e for e in els if e['type']=='text' and e.get('ink')]
    shapes=[e for e in els if e['type']=='shape']
    codes=[e for e in els if e['type']=='code']
    order={e['id']:i for i,e in enumerate(els)}
    # attached text per shape
    attach={s['id']:[t for t in texts if inside(center(t), s)] for s in shapes}
    # 1. empty content cards (wide bars only; decorative squares kept)
    for s in shapes:
        if attach[s['id']]: continue
        if s['width']>=800 and 100<=s['height']<=200 and s['top']>90:
            s['__delete__']=True; changed=True; stats['empty-card']+=1
    # 2. text overflow -> grow box (or shift up if bottom edge)
    for t in texts:
        if t.get('__delete__'): continue
        ink=t['ink']; bottom=ink['top']+ink['height']+8
        if bottom>t['top']+t['height']+4:
            need=bottom-t['top']
            if t['top']+need<=CANVAS_H-MARGIN:
                t['height']=round(need,1); changed=True; stats['text-grow']+=1
            elif t['top']-(need-t['height'])>60:
                dy=need-t['height']
                t['top']=round(t['top']-dy,1); t['height']=round(need,1); changed=True; stats['text-grow']+=1
    # 2b. horizontal text spill -> widen box (or shift left)
    for t in texts:
        if t.get('__delete__'): continue
        ink=t['ink']; right=ink['left']+ink['width']+8
        boxr=t['left']+t['width']
        if right>boxr+2:
            need=right-t['left']
            if t['left']+need<=CANVAS_W-MARGIN:
                t['width']=round(need,1); changed=True; stats['text-grow-w']+=1
            elif t['width']>=right-5:
                pass
    # 3. code crop -> grow height or wrap long lines
    for c in codes:
        sh=c.get('codeScrollH'); ch=c.get('codeClientH')
        if sh and ch and sh>ch+2:
            need=c['height']+(sh-ch)
            if c['top']+need<=CANVAS_H-MARGIN:
                c['height']=round(need,1); changed=True; stats['code-grow']+=1
    # 3b. code horizontal overflow -> wrap long lines at spaces
    for c in codes:
        sw, cw = c.get('codeScrollW'), c.get('codeClientW')
        if not sw or not cw or sw<=cw+2: continue
        el=byid.get(c['id'])
        lines=el.get('lines') if el else None
        if not lines: continue
        ratio=cw/float(sw)
        newlines=[]; wrapped=False
        for ln in lines:
            txt=ln.get('content','')
            maxc=max(8,int(len(txt)*ratio)-1)
            if len(txt)<=maxc*1.35: newlines.append(ln); continue
            wrapped=True; parts=[]; cur=''
            for w in txt.split(' '):
                if cur and len(cur)+1+len(w)>maxc:
                    parts.append(cur); cur=w
                else:
                    cur=(cur+' '+w).strip()
            if cur: parts.append(cur)
            for i,pt in enumerate(parts):
                newlines.append({'id':f"{ln.get('id','l1')}-{i}", 'content':pt})
        if wrapped:
            el['lines']=newlines; changed=True; stats['code-wrap']+=1
    # 4. occlusions: card (shape with text) overlapped by a code block
    for s in shapes:
        if s.get('__delete__') or not attach[s['id']]: continue
        for c in codes:
            ov=overlap(c,s)
            if ov < 0.30*s['width']*s['height']: continue
            texts_s=attach[s['id']]
            if s['top'] >= c['top']:
                # shrink code so it ends before card when the code stays legible
                min_h=max(60.0, 30.0 + float(c.get('codeScrollH') or 20) + 12.0)
                cand=round(s['top']-c['top']-10,1)
                if cand>=min_h:
                    c['height']=min(c['height'],cand)
                elif cand<min_h and c['height']>min_h:
                    c['height']=round(min_h,1)
                dy=(c['top']+c['height']+10)-s['top']
                if dy>0 and s['top']+dy+s['height']<=CANVAS_H-MARGIN:
                    s['top']=round(s['top']+dy,1)
                    for t in texts_s: t['top']=round(t['top']+dy,1)
                    changed=True; stats['move-card-down']+=1; break
                # shrink card to fit remaining space
                room=CANVAS_H-MARGIN-s['top']
                if room>=60 and s['height']>room:
                    s['height']=round(room,1); changed=True; stats['shrink-card']+=1; break
                # last resort: narrow the code block and keep the card beside it
                neww=round(s['left']-c['left']-20,1)
                if neww>=360 and c['width']>neww:
                    c['width']=neww; changed=True; stats['shrink-code-w']+=1; break
            else:
                # code starts inside card: move code below card if fits
                dy=(s['top']+s['height']+10)-c['top']
                if c['top']+dy+c['height']<=CANVAS_H-MARGIN:
                    c['top']=round(c['top']+dy,1); changed=True; stats['move-code-down']+=1; break
                newh=round(s['top']-c['top']-10,1)
                if newh>=80:
                    c['height']=newh; changed=True; stats['shrink-code']+=1; break
    # 4b. card overflow: grow the card to cover its attached text ink
    for s in shapes:
        if s.get('__delete__') or not attach[s['id']]: continue
        need=max((t['ink']['top']+t['ink']['height']+10) for t in attach[s['id']])-s['top']
        if need>s['height']+4:
            if s['top']+need<=CANVAS_H-MARGIN:
                s['height']=round(need,1); changed=True; stats['card-grow']+=1
    # 5. loose boxes: tighten unhoused text to its ink + padding (keep visual center)
    for t in texts:
        if t.get('__delete__'): continue
        if any(inside(center(t), s) for s in shapes if not s.get('__delete__')): continue
        ink=t['ink']
        if not ink or ink['width']<=0: continue
        if t['width']<300 and t['height']<90: continue  # small titles: leave padding
        pad=14.0
        cx=t['left']+t['width']/2; cy=t['top']+t['height']/2
        w=max(ink['width']+pad*2, 40); h=max(ink['height']+pad*2, 26)
        nx=max(5, min(cx-w/2, CANVAS_W-w-5)); ny=max(5, min(cy-h/2, CANVAS_H-h-5))
        if abs(nx-t['left'])>1 or abs(ny-t['top'])>1 or abs(w-t['width'])>1 or abs(h-t['height'])>1:
            t['left']=round(nx,1); t['top']=round(ny,1); t['width']=round(w,1); t['height']=round(h,1)
            changed=True; stats['loose']+=1
    return changed

def main(path):
    data=json.load(open(path)); stats={k:0 for k in ['empty-card','text-grow','code-grow','move-card-down','move-code-down','shrink-code','shrink-card','shrink-code-w','text-grow-w','code-wrap','card-grow','loose']}
    decks={d['stageId']:d for d in data['decks']}
    # group pages per stage
    per={}
    for d in data['decks']:
        per.setdefault(d['stageId'], []).append(d)
    for sid, pages in per.items():
        try:
            doc=api(sid); stage=doc['stage']; scenes=doc['scenes']
        except Exception as e:
            print('skip',sid,e); continue
        dirty=False
        for d in data['decks']:
            if d['stageId']!=sid: continue
            for p in d['pages']:
                els=p['elements']
                sc=scenes[p['sceneIndex']]
                target=sc['content']['canvas']['elements']
                if target is None: continue
                tmap={e.get('id'):e for e in target}
                for e in els:
                    te=tmap.get(e.get('id'))
                    if te and e['type']=='code':
                        e['lines']=te.get('lines'); e['fontSize']=te.get('fontSize')
                ch=apply(d,p,els,stats)
                if ch:
                    dirty=True
                    for e in els:
                        for t in target:
                            if t.get('id')==e['id']:
                                if e.get('__delete__'):
                                    t['__delete__']=True
                                else:
                                    t['left']=e['left']; t['top']=e['top']; t['width']=e['width']; t['height']=e['height']
                                    if 'lines' in e: t['lines']=e['lines']
        if dirty:
            for sc in scenes:
                els=sc['content']['canvas'].get('elements')
                if els: sc['content']['canvas']['elements']=[e for e in els if not e.get('__delete__')]
            api(sid, {'stage':stage,'scenes':scenes})
            print('fixed',sid,stats); stats={k:0 for k in stats}
    print('done',stats)

if __name__=='__main__':
    main(sys.argv[1] if len(sys.argv)>1 else '.tmp/doctor/scan-final.json')
