"""Additional evidence known when the close snapshot was built, never backfilled."""
from datetime import date
from pathlib import Path
from urllib.parse import urlencode
import json
import math

from quant_info import REPORT
from quant_market import main_board, now


def number(v):
    try:
        x=float(v)
        if math.isfinite(x):
            return x
    except (TypeError, ValueError):
        return None


def estimates(source):
    out={}
    total=None
    for i in range(1,21):
        args=dict(reportName='RPT_WEB_RESPREDICT', columns='WEB_RESPREDICT',
                  pageNumber=i, pageSize=500, sortColumns='SECURITY_CODE', sortTypes='1')
        result=source.fetch(REPORT+urlencode(args))['result']
        if total is None:
            total=int(result['count'])
        if total!=int(result['count']) or not 0<total<=10000:
            raise ValueError('预测表分页变动')
        for row in result['data']:
            k=row['SECURITY_CODE']
            if k in out:
                raise ValueError('预测表重复')
            eps={}
            for j in '1234':
                year=number(row.get('YEAR'+j))
                if year is None or not 2000<=year<=2100:
                    continue
                for prefix in ('EPS','PREDICT_EPS','PREDICT_EPS_','EPS_','EPS_AVG','FORECAST_EPS','PREDICT_EPS_AVG'):
                    val=number(row.get(prefix+j))
                    if val is not None:
                        eps[str(int(year))]=val
                        break
            out[k]=dict(count=int(number(row.get('RATING_ORG_NUM')) or 0),eps=eps)
        if i==int(result['pages']):
            if len(out)!=total or not any(v['eps'] for v in out.values()):
                print('预测字段待核验',list(row.keys()))
                raise ValueError('预测表不完整')
            return {k:v for k,v in out.items() if main_board(k) and v['eps']}
    raise ValueError('预测分页超出范围')


def revision(day,cur,base):
    year=int(day[:4])+1
    value=cur['eps'].get(str(year))
    if value is None:
        return None
    old=base.get('eps',{}).get(str(year))
    result=dict(year=year,eps=value,count=cur['count'],prior=old,priorCount=base.get('count'))
    if old and old>0:
        result['change']=round((value/old-1)*100,3)
    return result


def evidence(source,s,root,marks,calendar,previous):
    day=s['date']
    prev=source.prev_date
    old={}
    if prev and prev<day and (root/(prev+'.json')).exists():
        before=json.loads((root/(prev+'.json')).read_text())
        if before['date']==prev and not before.get('partial') and before['updated'][:10]==prev:
            s['priorDate']=prev
            old={r['code']:r['news'] for r in before['rows'] if r.get('news')}
            # Only consider the exact prior session's archived, public headlines.
            prior_codes={r['code'] for r in before['rows']}
            for a in before.get('watch',{}).get('items',[]):
                if a['time'][:10]==prev and a['code'] in prior_codes:
                    table=old.setdefault(a['code'],[])
                    if not any(z['ref']==a['ref'] for z in table):
                        table.append(a)
    flagged=set(s.get('riskCodes',[]))
    flagged.update(a['code'] for a in s.get('watch',{}).get('items',[]) if a['time'][:10]==day and a.get('risk'))
    s['riskCodes']=sorted(flagged)
    for path in sorted((root/'evidence').glob('????-??-??.json'),reverse=True):
        if path.stem>=day:
            continue
        if (date.fromisoformat(day)-date.fromisoformat(path.stem)).days>60:
            break
        flagged.update(json.loads(path.read_text()).get('risks',[]))
    # Only snapshots archived in real time at the exact reference session qualify.
    base_day=calendar[-21] if len(calendar)>=21 and calendar[-1]==day else None
    base_file=root/'evidence'/(str(base_day)+'.json')
    base=json.loads(base_file.read_text()).get('estimates',{}) if base_file.exists() else {}
    current={}
    if now().date().isoformat()==day:
        try:
            current=estimates(source)
        except Exception as exc:
            print('预测表待核验',type(exc).__name__)
        if now().date().isoformat()!=day:
            current={}
    cached=root/'evidence'/(day+'.json')
    if not current and cached.exists():
        current=json.loads(cached.read_text()).get('estimates',{})
    s['forecastBase']=base_day
    s['riskChecked']=bool(s['announcements']['complete'] and s['announcements'].get('read',0)>0)
    s['riskBlocked']=sorted(flagged)
    for row in s['rows']:
        k=row['code']
        for key in ('priorNews','forecast','tradable'):
            row.pop(key,None)
        if k in old:
            row['priorNews']=old[k]
        if k in current:
            q=revision(day,current[k],base.get(k,{}))
            if q:
                row['forecast']=q
        m=marks.get(k)
        if m and abs(m[2]-row['price'])<.005:
            row['tradable']='normal' if m[4]<m[2]<m[3] else 'limit'
    s['forecastCount']=sum('forecast' in r for r in s['rows'])
    s['comparableCount']=sum('change' in r.get('forecast',{}) for r in s['rows'])
    return dict(date=day,risks=s.get('riskCodes',[]),estimates=current,
                hs300=getattr(source,'hs300',{}).get(day))
