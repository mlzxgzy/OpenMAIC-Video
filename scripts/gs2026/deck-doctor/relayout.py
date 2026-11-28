import json,sys,urllib.request
BASE='http://127.0.0.1:3000'; CK={'Cookie':'anonymous_id=b4b00be5-bdec-478f-8d14-3541262bf619'}
CANVAS_W,CANVAS_H=1000,562.5
def api(path,method='GET',body=None):
    data=json.dumps(body,ensure_ascii=False).encode() if body is not None else None
    req=urllib.request.Request(BASE+path,data=data,method=method,headers={**CK,'content-type':'application/json'})
    with urllib.request.urlopen(req,timeout=60) as r: return json.loads(r.read().decode())
def inside(pt,r): return r['left']<=pt[0]<=r['left']+r['width'] and r['top']<=pt[1]<=r['top']+r['height']
def ov(a,b):
    x=max(0,min(a['left']+a['width'],b['left']+b['width'])-max(a['left'],b['left']))
    y=max(0,min(a['top']+a['height'],b['top']+b['height'])-max(a['top'],b['top']))
    return x*y

d=json.load(open('.tmp/doctor/scan-pass4.json'))
changed=0
for dk in d['decks']:
    sid=dk['stageId']; j=api(f'/api/stages/{sid}')
    scenes=j['scenes']; dirty=False
    for p in dk['pages']:
        els=p['elements']; idx=p['sceneIndex']
        texts=[e for e in els if e['type']=='text' and e.get('ink')]
        shapes=[e for e in els if e['type']=='shape' and e.get('width',0)*e.get('height',0)>20000]
        codes=[e for e in els if e['type']=='code']
        if not codes or not shapes: continue
        nbad=0
        for s in shapes:
            att=[t for t in texts if inside((t['ink']['left']+t['ink']['width']/2,t['ink']['top']+t['ink']['height']/2),s)]
            if not att: continue
            for c in codes:
                if ov(c,s)>0.25*s['width']*s['height']: nbad+=1; break
        if nbad<1: continue
        # work on current scene elements
        se=scenes[idx]['content']['canvas']['elements']; byid={e['id']:e for e in se}
        title=None
        for e in se:
            if e['type']=='text' and e.get('top',999)<90 and e.get('width',0)>=500: title=e
        codes2=[e for e in se if e['type']=='code']
        shapes2=[e for e in se if e['type']=='shape' and e.get('width',0)*e.get('height',0)>20000]
        cards=[]
        used=set()
        for s in shapes2:
            att=[]
            for e in se:
                if e['type']!='text' or e['id'] in used: continue
                cx=e.get('left',0)+e.get('width',0)/2; cy=e.get('top',0)+e.get('height',0)/2
                if (s['left']-25<=cx<=s['left']+s['width']+25 and s['top']-45<=cy<=s['top']+s['height']+25):
                    att.append(e); used.add(e['id'])
            if att: cards.append((s,att))
        if not codes2 or not cards: continue
        y=max((title['top']+title['height'] if title else 60)+16,120)
        code_h=90 if len(codes2)<=3 else 74
        card_h=86
        need=len(codes2)*(code_h+14)+((len(cards)+1)//2)*(card_h+12)+8
        avail=540-y
        if need>avail:
            code_h=max(58,code_h-18); card_h=max(70,card_h-14)
            need=len(codes2)*(code_h+12)+((len(cards)+1)//2)*(card_h+10)+6
        scale=min(1.0,avail/need)
        ch=round(code_h*scale); kh=round(card_h*scale)
        for c in codes2:
            c['left'],c['width'],c['top'],c['height']=60,880,y,ch; y+=ch+10
        y+=4
        for i,(s,att) in enumerate(cards):
            col=i%2; row=i//2
            x=60+col*450; top=y+row*(kh+10)
            s['left'],s['top'],s['width'],s['height']=x,top,430,kh
            for t in att:
                t['left']=x+10; t['width']=410; t['top']=top+8; t['height']=min(60,kh-14)
        dirty=True; changed+=1
    if dirty:
        api(f'/api/stages/{sid}','PUT',{'stage':j['stage'],'scenes':scenes})
print('relayout pages:',changed)
