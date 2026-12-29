"""公告只作为核查线索。依据公告日、可见时间和证券代码，禁止提取未来公告。"""
import re
import time
from http.client import HTTPException
from datetime import date,datetime,timedelta
from quant_market import CN,main_board

URL=('https://np-anotice-stock.eastmoney.com/api/security/ann?sr=-1&page_size=100'
     '&page_index={}&ann_type=A&begin_time={}&end_time={}')
RISK=r'立案|行政处罚|违规担保|重大诉讼|退市风险|债务逾期|风险警示|终止上市|重大违法|停牌公告|非经营性资金占用|公开谴责|纪律处分'
EVENT=r'中标|重大合同|签[订署].*合同|取得.*注册证|获得.*批准|获批|通过.*一致性评价|药品注册|投产|产能|价格调整|业绩预告|业绩快报|投资建设|重组|增持|减持|回购|股权激励|收购|订单|战略合作|终止|澄清|风险提示|撤回|更正|取消'


# A separate feed for explanations. Adding a title here must not change the
# event model or move a company in or out of a frozen signal cohort.
WATCH=(RISK+'|'+r'减持|定增|定向增发|向特定对象发行|非公开发行|简易程序发行|配套资金|配股|限售|解禁|上市流通|'
       r'质押|冻结|拍卖|强制平仓|司法划转|监管|处罚|处分|警示函|问询函|调查|诉讼|仲裁|违约|贷款逾期|借款逾期|'
       r'亏损|预亏|预减|续亏|业绩下滑|业绩预告|业绩快报|修正|减值|计提|破产|重整|清算|'
       r'政府补助|产业政策|退税|关税|出口管制|医保目录|集采|政府采购|补贴|税收优惠|'
       r'异常波动|风险提示|澄清|会计差错|非标准审计|保留意见|无法表示意见|停产|停工|安全事故|终止|取消|撤回')


def parse(items,day,clock,*,watch=False):
    for a in items:
        title=a.get('title','').strip()
        ref=a.get('art_code','')
        stamp=max(str(a.get('display_time',''))[:19],str(a.get('eiTime',''))[:19])
        notice=str(a.get('notice_date',''))[:10]
        if (not re.fullmatch('AN[0-9]{12,28}',ref) or (not watch and notice!=day)
                or len(stamp)!=19 or stamp[:10]>day):
            continue
        try:
            if watch and not -6<=(date.fromisoformat(notice)-date.fromisoformat(day)).days<=7:
                continue
            if datetime.strptime(stamp,'%Y-%m-%d %H:%M:%S').replace(tzinfo=CN)>clock:
                continue
        except ValueError:
            continue
        risk=bool(re.search(RISK,title))
        if not (risk or re.search(EVENT,title) or (watch and re.search(WATCH,title))):
            continue
        for item in a.get('codes',[]):
            k=item.get('stock_code','')
            if main_board(k):
                record=dict(title=title[:160],ref=ref,time=stamp,risk=risk)
                if watch:
                    record['notice']=notice
                yield k,record


def pages(source,start,end,consume,*,allow_empty=False,deadline=None):
    refs=set()
    done=False
    total=None
    def read(page):
        nonlocal total
        if deadline is not None and time.monotonic()>=deadline:
            raise TimeoutError('公告补查到达本轮时限')
        data=source.fetch(URL.format(page,start,end))['data']
        total=int(data['total_hits'])
        items=data['list']
        if total<0 or not isinstance(items,list) or len(items)>100:
            raise ValueError('公告分页格式异常')
        consume(items)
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
        if not head and total==0 and (start!=end or allow_empty):
            return dict(read=0,total=0,complete=True)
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
    return dict(read=len(refs),total=total,complete=done)


def live_pages(source,start,end,consume,retry):
    state=pages(source,start,end,consume)
    # If the live list shifted, never sum separate partial counts. A second
    # pass must reconcile every ID on its own before releasing the gate.
    if retry and not state['complete'] and state['read']>0:
        print('公告变动，重新核对分页',start,end)
        again=pages(source,start,end,consume,deadline=time.monotonic()+90)
        if again['complete'] and again['read']>=(state['total'] or 0):
            return again
    return state


def add_news(source,result,clock,previous=None,*,extended=False,backfill=False,retry=False):
    day=result['date']
    dt=date.fromisoformat(day)
    start=(dt-timedelta(days=6)).isoformat()
    seen={}
    prior=previous or {}
    if prior.get('date')==day:
        for r in prior.get('rows',[]):
            for a in r.get('news',[]):
                seen.setdefault(r['code'],{})[a['ref']]=a
    # Dedupe across retries and the publication date printed on the document.
    book={}
    codes={row['code'] for row in result['rows']}
    cached=prior.get('watch',{}) if start<=prior.get('date','')<=day else {}
    for a in cached.get('items',[]):
        if a['code'] in codes and start<=a['time'][:10]<=day:
            book[a['code'],a['ref']]=a
    def watch(items):
        for code,item in parse(items,day,clock,watch=True):
            if code in codes and start<=item['time'][:10]<=day:
                book[code,item['ref']]=dict(code=code,**item)
    def daily(items):
        for code,item in parse(items,day,clock):
            seen.setdefault(code,{})[item['ref']]=item
        if extended:
            watch(items)
    result['announcements']=live_pages(source,day,day,daily,retry)
    if extended:
        # Tomorrow-dated exchange filings can already be public after the close.
        # Only accept a verified publication timestamp at or before this run.
        early=live_pages(source,(dt+timedelta(days=1)).isoformat(),(dt+timedelta(days=7)).isoformat(),watch,retry)
        # Keep complete, closed calendar-day lists separate from partial sessions.
        # Reload the preceding day once after midnight to catch late postings.
        covered={d for d in cached.get('closed',[]) if start<=d<day}
        # The live list can change mid-scan. Closed dates have independent page
        # checks and must never satisfy (or depend on) the live trading gate.
        if backfill:
            deadline=time.monotonic()+240
            for offset in range(1,7):
                prior_day=(dt-timedelta(days=offset)).isoformat()
                if prior_day in covered or time.monotonic()>=deadline:
                    continue
                batch=pages(source,prior_day,prior_day,watch,allow_empty=True,deadline=deadline)
                print('公告补查',prior_day,batch)
                if batch['complete']:
                    covered.add(prior_day)
        dates=sorted({d for d in cached.get('sessions',[]) if start<=d<day}|{day})
        result['watch']=dict(sessions=dates,closed=sorted(covered),early=early,items=sorted(book.values(),
                              key=lambda a:(a['time'],a['ref'],a['code']),reverse=True))
        print('公告观察',early,'标题记录',len(book),'涉及股票',len({k for k,_ in book}))
    result['riskCodes']=sorted(k for k,items in seen.items() if any(a['risk'] for a in items.values()))
    for row in result['rows']:
        if row['code'] in seen:
            row['news']=sorted(seen[row['code']].values(),key=lambda a:(a['risk'],a['time']),reverse=True)
    print('公告分页核验',result['announcements'])
