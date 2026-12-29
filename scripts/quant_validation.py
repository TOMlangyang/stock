"""Immutable cohorts from the same JavaScript as Pages. Read forward marks only."""
import hashlib
import json
import subprocess
from datetime import datetime
from pathlib import Path
from statistics import fmean,median
from collections import defaultdict,Counter

from quant_archive import load_marks
from quant_market import CN

PERIODS=(5,20,60)
ENGINE=Path('data/quant/strategy.js')


def write(path,obj):
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(obj,ensure_ascii=False,separators=(',',':'),allow_nan=False)+'\n',encoding='utf-8')


def outcome(path,signal=None):
    if not path or not path[0]:
        return '缺行情',None
    ref,entry,_,up,down=path[0]
    if not down<entry<up:
        return '开盘封板',None
    if signal:
        if abs(ref-signal['price'])>.005:
            return '除权或基准变化',None
        plan=signal['plan']
        if not plan['trigger']<=entry<=plan['cap']:
            return '开盘未触发',None
    if any(v is None for v in path):
        return '缺行情',None
    if path[-1][2]<=path[-1][4]:
        return '跌停难退出',None
    net=path[0][2]/entry
    worst=min(1,net)
    for prev,_,close,_,_ in path[1:]:
        net*=close/prev
        worst=min(worst,net)
    return '有效',((net-1-.002)*100,(worst-1)*100)


def summarize(samples,period,cal):
    reasons=Counter(row[1] for row in samples)
    valid=[row for row in samples if row[2] is not None]
    dates=set(x[0] for x in valid)
    out=dict(total=len(samples),n=len(valid),days=len(dates),states=dict(reasons))
    if len(valid)<30 or len(dates)<10:
        return out
    values=[row[2][0] for row in valid]
    out.update(win=100*fmean(v>0 for v in values),median=median(values),mean=fmean(values),
               worst=min(row[2][1] for row in valid))
    for pos,key in ((3,'excess'),(4,'relative')):
        diffs=[row[2][0]-row[pos] for row in valid if row[pos] is not None]
        if len(diffs)==len(valid):
            out[key]=fmean(diffs)
    recent=[row for row in valid if row[0] in cal[-(period+20):]]
    out['recentN']=len(recent)
    if len(recent)>=30 and len(set(row[0] for row in recent))>=10 and all(row[3] is not None for row in recent):
        out['recent']=fmean(row[2][0]-row[3] for row in recent)
    return out


def record(s,stamp,root,calendar):
    if not calendar or calendar!=sorted(set(calendar)) or calendar[-1]!=s['date']:
        return
    stamp=stamp.astimezone(CN)
    day=s['date']
    digest=hashlib.sha256(ENGINE.read_bytes()).hexdigest()
    folder=root/'strategies'/digest[:12]
    dest=folder/(day+'.json')
    script="""const api=require('./data/quant/strategy.js');
    const obj=JSON.parse(require('fs').readFileSync(0,'utf8'));
    console.log(JSON.stringify({version:api.VERSION,ids:api.ids,record:obj?api.freeze(obj):null}));"""
    # Do not recreate signals if a job is replayed after the close window.
    asof=datetime.fromisoformat(s['updated'])
    eligible=(not s.get('partial') and not dest.exists() and stamp.date().isoformat()==day
              and asof.tzinfo is not None and asof.astimezone(CN).date()==stamp.date()
              and asof.astimezone(CN).strftime('%H:%M')>='15:01' and asof<=stamp
              and stamp.strftime('%H:%M')>='16:31' and s.get('riskChecked'))
    engine=json.loads(subprocess.check_output(['node','-e',script],timeout=45,
                    input=json.dumps(s if eligible else None,allow_nan=False).encode()))
    obs=engine['record']
    if obs and len(obs['universe'])>=500:
        obs.update(date=day,asOf=stamp.isoformat(timespec='seconds'),updated=s['updated'],model=digest)
        write(dest,obs)
    groups=defaultdict(list)
    marks={}
    hs={}
    dates=[]
    counts=Counter()
    planned=Counter()
    for i,d in enumerate(calendar):
        file=folder/(d+'.json')
        if not file.exists():
            continue
        data=json.loads(file.read_text())
        if data.get('model')!=digest or data['date']!=d:
            continue
        dates.append(d)
        for signal in data['signals']:
            counts[signal['id']]+=1
            if signal['ready']:
                planned[signal['id']]+=1
        for n in PERIODS:
            if i+n>=len(calendar) or not data['signals']:
                continue
            window=calendar[i+1:i+n+1]
            for t in window:
                if t in marks:
                    continue
                marks[t]=load_marks(root/'prices'/(t+'.json'),t)
                path=root/'evidence'/(t+'.json')
                hs[t]=json.loads(path.read_text()).get('hs300') if path.exists() else None
            benchmark=None
            if hs[window[0]] and hs[window[-1]]:
                benchmark=100*(hs[window[-1]][1]/hs[window[0]][0]-1)
            def evaluate(code,rule=None):
                return outcome([marks[t].get(code) for t in window],rule)
            performance={k:evaluate(k) for k in data['universe']}
            safe=[v[0] for _,v in performance.values() if v]
            equal=fmean(safe) if len(safe)>=.9*len(performance) and safe else None
            for r in data['signals']:
                reason,v=performance[r['code']]
                groups[r['id'],'signal',n].append((d,reason,v,benchmark,equal))
                if r['ready']:
                    reason,v=evaluate(r['code'],r)
                    groups[r['id'],'entry',n].append((d,reason,v,benchmark,equal))
    report=dict(version=engine['version'],model=digest,asOf=day,dates=dates,window=calendar[0],
                counts=dict(counts),planned=dict(planned),rows=[
                    dict(id=k,kind=kind,period=n,**summarize(groups[k,kind,n],n,calendar))
                    for k in engine['ids'] for kind in ('signal','entry') for n in PERIODS])
    write(root/'validation.json',report)
