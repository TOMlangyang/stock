"""公告只作为核查线索。依据公告日、可见时间和证券代码，禁止提取未来公告。"""
import re
from http.client import HTTPException
from datetime import datetime
from quant_market import CN,main_board

URL=('https://np-anotice-stock.eastmoney.com/api/security/ann?sr=-1&page_size=100'
     '&page_index={}&ann_type=A&begin_time={}&end_time={}')
RISK=r'立案|行政处罚|违规担保|重大诉讼|退市风险|债务逾期|风险警示|终止上市|重大违法|停牌公告|非经营性资金占用|公开谴责|纪律处分'
EVENT=r'中标|重大合同|签[订署].*合同|取得.*注册证|获得.*批准|获批|通过.*一致性评价|药品注册|投产|产能|价格调整|业绩预告|业绩快报|投资建设|重组|增持|减持|回购|股权激励|收购|订单|战略合作|终止|澄清|风险提示|撤回|更正|取消'


def parse(items,day,clock):
    for a in items:
        title=a.get('title','').strip()
        ref=a.get('art_code','')
        stamp=max(str(a.get('display_time',''))[:19],str(a.get('eiTime',''))[:19])
        if (not re.fullmatch('AN[0-9]{12,28}',ref) or str(a.get('notice_date',''))[:10]!=day
                or len(stamp)!=19 or stamp[:10]>day):
            continue
        try:
            if datetime.strptime(stamp,'%Y-%m-%d %H:%M:%S').replace(tzinfo=CN)>clock:
                continue
        except ValueError:
            continue
        risk=bool(re.search(RISK,title))
        if not (risk or re.search(EVENT,title)):
            continue
        for item in a.get('codes',[]):
            k=item.get('stock_code','')
            if main_board(k):
                yield k,dict(title=title[:160],ref=ref,time=stamp,risk=risk)


def add_news(source,result,clock,previous=None):
    day=result['date']
    seen={}
    for r in (previous or {}).get('rows',[]):
        if previous.get('date')==day:
            for a in r.get('news',[]):
                seen.setdefault(r['code'],{})[a['ref']]=a
    refs=set()
    done=False
    total=None
    def read(page):
        nonlocal total
        data=source.fetch(URL.format(page,day,day))['data']
        total=int(data['total_hits'])
        items=data['list']
        if total<0 or not isinstance(items,list) or len(items)>100:
            raise ValueError('公告分页格式异常')
        for code,item in parse(items,day,clock):
            seen.setdefault(code,{})[item['ref']]=item
        ids=[a.get('art_code') for a in items]
        if any(not isinstance(v,str) or not re.fullmatch(r'AN[0-9]{12,28}',v) for v in ids):
            raise ValueError('公告编号缺失')
        refs.update(ids)
        if len(ids)!=len(set(ids)):
            raise ValueError('页内公告重复')
        return ids
    try:
        # New disclosures can shift an already read page down one position.
        # Count unique document IDs, then reconcile newly inserted head entries.
        head=read(1)
        initial=total
        if not head or total>6000:
            raise ValueError('公告为空或超出分页范围')
        i=1
        while i*100<total and i<60:
            last=total
            i+=1
            if not read(i) or total<last:
                raise ValueError('公告分页缺失或总数回退')
        if total!=initial or len(refs)!=total:
            last=total
            fresh=read(1)
            if not fresh or total<last or head[0] not in fresh:
                raise ValueError('公告首页变动过大')
            shift=fresh.index(head[0])
            if shift!=total-initial or fresh[shift:]!=head[:len(fresh)-shift]:
                raise ValueError('公告排序已变更')
        done=len(refs)==total and total>0
        if not done:
            print('公告编号未齐',len(refs),total)
    except (HTTPException,OSError,ValueError,RuntimeError,KeyError,TypeError,AttributeError,IndexError,OverflowError) as e:
        print('公告待补',type(e).__name__)
    result['riskCodes']=sorted(k for k,items in seen.items() if any(a['risk'] for a in items.values()))
    for row in result['rows']:
        if row['code'] in seen:
            row['news']=sorted(seen[row['code']].values(),key=lambda a:(a['risk'],a['time']),reverse=True)
    result['announcements']=dict(read=len(refs),total=total,complete=done)
    print('公告分页核验',result['announcements'])
