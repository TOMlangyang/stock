"""Research-only candidates with a shared cash balance. No broker connection."""
from collections import Counter
from math import floor

VARIANTS=('official','noMarket','lowerR','tighterStop','widerStop')


def eligible_plan(s,variant):
    p=s['plan']
    if variant=='official':
        return p if s['ready'] else None
    if variant!='noMarket' and not s.get('marketFit'):
        return
    stop,target,trigger=p.get('stop'),p.get('target'),p.get('trigger')
    if not stop or not target or not trigger or stop>=trigger:
        return
    if variant in ('tighterStop','widerStop'):
        stop=floor(100*(trigger-(trigger-stop)*(.8 if variant=='tighterStop' else 1.2))+1e-8)/100
    threshold=1.5 if variant=='lowerR' else 1.8
    cap=floor(100*min(stop/(.92*1.002),(target+threshold*stop)/((1+threshold)*1.002))+1e-8)/100
    if cap>=trigger and 0<stop<trigger:
        return dict(p,cap=cap,stop=stop)


def simulate(days,marks,cohorts,period,variant='official',slip=.0005,capital=100000):
    """Daily bars, 100-share entry lots. No lookahead to future fills or exits."""
    if variant not in VARIANTS or days!=sorted(set(days)) or period<2 or not 0<=slip<.05:
        raise ValueError('invalid trial')
    cash=peak=nav=capital
    positions={}
    tally=Counter()
    maxdd=0.
    entry_days=set()
    gross_fee=.001+slip
    missing_days=0
    max_names=0
    for i,d in enumerate(days):
        quotes=marks.get(d,{})
        if i and not quotes:
            missing_days+=1
        # Use previous close capital. Never recycle the proceeds of today's exits for entries.
        frozen=cohorts.get(days[i-1],{}) if i else {}
        signals=frozen.get('signals',[]) if not frozen.get('gates') else []
        picks=sorted(signals,key=lambda s:(s.get('rank',10000),s['id'],s['code']))
        seen=set()
        risk=.0025 if nav<peak*.95 else .005
        industries=Counter()
        for p in positions.values():
            industries[p['industry']]+=p['value']
        for s in picks:
            k=s['code']
            plan=eligible_plan(s,variant)
            if not plan or k in seen: continue
            seen.add(k)
            tally['plans']+=1
            if k in positions or len(positions)>=5:
                tally['capacity']+=1
                continue
            if k not in quotes:
                tally['noEntryMark']+=1
                continue
            prev,o,_,up,down=quotes[k]
            if abs(prev-s['price'])>.005 or not down<o<up or not plan['trigger']<=o<=plan['cap']:
                tally['notTriggered']+=1
                continue
            group=s.get('group') or '未分类'
            budget=min(cash,nav*.2,nav*.30-industries[group])
            buy=o*(1+gross_fee)
            unit_loss=buy-plan['stop']*(1-gross_fee)
            lots=floor(min(budget/buy,nav*risk/unit_loss)/100) if unit_loss>0 else 0
            if lots<1:
                tally['capacity']+=1
                continue
            value=lots*100*o
            cash-=value*(1+gross_fee)
            industries[group]+=value
            tally['entries']+=1
            entry_days.add(d)
            positions[k]=dict(value=value,industry=group,day=i,stop=plan['stop'],target=plan['target'],exit=None,last=o)
        max_names=max(max_names,len(positions))
        for k,p in list(positions.items()):
            if k not in quotes:
                tally['noHoldMark']+=1
                if i-p['day']+1>=period:p['exit']=p['exit'] or 'time'
                continue
            prev,o,c,_,lo=quotes[k]
            if p['day']==i:
                base=o
            else:
                base=prev
                if abs(prev-p['last'])>.005:
                    for name in ('stop','target'):
                        p[name]*=prev/p['last']
            p['last']=c
            if p['exit'] and i>p['day'] and o>lo:
                cash+=p['value']*o/base*(1-gross_fee)
                tally[p['exit']]+=1
                del positions[k]
                continue
            p['value']*=c/base
            if i-p['day']+1>=period:
                if i>p['day'] and c>lo:
                    cash+=p['value']*(1-gross_fee)
                    tally[p['exit'] or 'time']+=1
                    del positions[k]
                    continue
                p['exit']=p['exit'] or 'time'
            if c<=p['stop']:p['exit']=p['exit'] or 'stop'
            if c>=p['target']:p['exit']=p['exit'] or 'target'
            if p['exit'] and c<=lo:
                tally['locked']+=1
        nav=cash+sum(p['value'] for p in positions.values())
        peak=max(peak,nav)
        maxdd=max(maxdd,1-nav/peak)
    out=dict(variant=variant,period=period,sessions=len(days),counts=dict(tally),holding=len(positions),
             maxNames=max_names,entryDays=len(entry_days),missing=missing_days)
    if len(entry_days)>=10 and tally['entries']>=30 and not (missing_days or tally['noEntryMark'] or tally['noHoldMark']):
        out.update(net=round(100*(nav/capital-1),3),drawdown=round(100*maxdd,3))
    return out
