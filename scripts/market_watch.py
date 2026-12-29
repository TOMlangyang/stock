"""Check only prior-close candidates. Intraday observations are never orders or backtest fills."""
import hashlib
import json
import math
import os
from datetime import datetime, timedelta
from pathlib import Path
import subprocess
import time

from quant_market import CN, Market, QUOTE, history, main_board, risk_name, now, symbol
from quant_news import pages,parse

ROOT=Path('data/quant/snapshots')
ENGINE=Path('data/quant/strategy.js')


def session(t):
    hm=t.strftime('%H:%M')
    return t.weekday()<5 and ('09:25'<=hm<='11:30' or '13:00'<=hm<'15:00')


def check(q,s,t):
    k=s['code']
    reject=dict(status='行情未核实')
    try:
        if not session(t) or not main_board(k) or q[2]!=k or risk_name(q[1],k):
            return reject
        stamp=datetime.strptime(q[30][:14],'%Y%m%d%H%M%S').replace(tzinfo=CN)
        if not session(stamp) or not 0<=(t-stamp).total_seconds()<=90:
            return dict(status='时间戳过期或不符')
        price,prev,o,v,up,down=(float(q[i]) for i in (3,4,5,6,47,48))
        if not all(math.isfinite(x) and x>0 for x in (price,prev,o,v,up,down)) or not down<prev<up:
            return reject
        quote=dict(asOf=stamp.isoformat(),price=price,open=o)
        p=s['plan']
        if abs(prev-s['price'])>.005:
            reason='昨收基准变化'
        elif not down<o<up or not down<price<up:
            reason='触及涨跌停或越界'
        elif not p['trigger']<=o<=p['cap']:
            reason='开盘未触发'
        elif price<p['trigger'] or price>p['cap']:
            reason='现价已离开区间'
        elif stamp.strftime('%H:%M')<'09:30':
            reason='仅有竞价记录'
        elif stamp.strftime('%H:%M')>'09:35':
            reason='仅作后续跟踪'
        else:
            reason='开盘及现价在区间'
        return dict(status=reason,**quote)
    except (ValueError,IndexError,KeyError,TypeError,OverflowError):
        return reject


def run():
    t=now()
    if not session(t):
        print('非核验时段')
        return
    stamp=json.loads((ROOT.parent/'stamp.json').read_text())
    if stamp.get('partial'):
        return
    day=stamp['date']
    s=json.loads((ROOT/(day+'.json')).read_text())
    if (s['date']!=day or s['updated']!=stamp['updated'] or s.get('partial') or
            s.get('rulesDigest')!=hashlib.sha256(ENGINE.read_bytes()).hexdigest()):
        raise ValueError('收盘快照与规则版本不同步')
    script="let Q=require('./data/quant/strategy.js');console.log(JSON.stringify(Q.freeze(JSON.parse(require('fs').readFileSync(0,'utf8'))).signals.filter(x=>x.ready)))"
    plans=json.loads(subprocess.check_output(['node','-e',script],timeout=35,input=json.dumps(s).encode()))
    if not plans:
        print('上一收盘无条件候选，不请求盘中报价')
        return
    source=Market('.qcache',.55)
    idx=history(source.fetch(QUOTE.format('sh000001',8)),'sh000001')
    today=t.date().isoformat()
    if [x[0] for x in idx[-2:]]!=[day,today]:
        print('交易日连续性暂无法确认')
        return
    codes=sorted({p['code'] for p in plans})
    updates=set()
    def consume(items):
        for k,a in parse(items,today,t,watch=True):
            if k in codes and a['time']>s['updated'][:19].replace('T',' '):
                updates.add(k)
    # A failed, delayed or partial check may show quotes but cannot clear disclosures.
    news=pages(source,day,(t.date()+timedelta(days=7)).isoformat(),consume,deadline=time.monotonic()+65)
    for i in range(0,len(codes),40):
        source.load_closes(codes[i:i+40])
    clock=now()
    if not session(clock):
        return
    rows=[dict(id=p['id'],code=p['code'],news=p['code'] in updates,
               **check(source.closes.get(symbol(p['code'])),p,clock)) for p in plans]
    blob=dict(base=day,updated=s['updated'],date=today,news=news['complete'],checkedAt=t.isoformat(),
              fetched=clock.isoformat(),rows=rows)
    Path('monitor.json').write_text(json.dumps(blob,ensure_ascii=False,allow_nan=False)+'\n')
    print('当次盘中采样',len(rows),'价格可读',sum('price' in a for a in rows))
    if os.getenv('GITHUB_OUTPUT'):
        with open(os.environ['GITHUB_OUTPUT'],'a') as f:
            print('fresh=yes',file=f)


if __name__=='__main__':
    run()
