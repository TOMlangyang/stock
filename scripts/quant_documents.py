"""Supplemental disclosure facts. Only already visible IDs, no trade signals."""
import re
from datetime import datetime
from html import unescape
import time
import unicodedata

from quant_market import CN, main_board, now

DETAIL = 'https://np-cnotice-stock.eastmoney.com/api/content/ann?art_code={}&client_source=web&page_index={}'
NUM = r'(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]+)?'
MONEY = NUM + r'(?:亿元|万元|元)'
SHARES = NUM + r'(?:亿股|万股|股)'
OFFER = r'向特定对象发行|非公开发行|定向增发|定增'
SALE = r'减持'
ORDER = r'中标|重大合同|签[订署].*合同|订单'
RESULT = r'业绩预告|业绩快报|预计亏损|预亏'
BAD = r'立案|行政处罚|冻结|重大诉讼|债务逾期|贷款逾期|违约'
OMIT = r'法律意见|核查意见|审计报告|可行性|保荐书|募集说明书|论证分析|补充法律|内控制度|管理制度|独立董事|债券|可转债|减持.*承诺函'
VERSION=2


def priority(title):
    if re.search(OMIT,title):
        return None
    if re.search(SALE,title):
        return 3 if re.search('未减持|不减持|未实施减持',title) else 0
    if re.search(OFFER,title) and re.search('预案|发行情况|方案|发行结果|上市公告书',title):
        return 1
    if re.search(ORDER+'|'+RESULT,title):
        return 2
    if re.search(BAD,title):
        return 4
    return None


def extract(title,raw):
    s=unicodedata.normalize('NFKC',unescape(re.sub(r'<[^>]{1,120}>',' ',raw)))
    s=re.sub(r'[\s\u200b\ufeff]+','',s)
    out=[]
    def grab(label,pattern):
        m=re.search(pattern,s)
        if m and m[1] and len(m[1])<=60:
            out.append([label,m[1]])
    if re.search(SALE,title):
        if re.search(r'不减持|未减持|未实施减持',title) and not re.search('暨.*预披露',title):
            grab('承诺期限',r'((?:未来|自本公告披露之日起|自承诺之日起)[0-9一二三四六十两]{1,3}个月内)(?:不|将不)')
            grab('执行说明',r'((?:未通过任何方式减持|未减持|未实施减持|未进行减持)(?:本公司|公司)?股份)')
        elif re.search(r'拟减持|预披露|减持计划公告|计划减持|减持股份计划',title) and not re.search('届满|实施完毕|结果公告|终止|进展公告',title):
            grab('计划股数上限',r'(?:拟|计划|合计)?减持(?:本公司|公司)?(?:股份|股票)?(?:的数量|数量|总数)?(?:合计)?(?:不超过|不高于|最多为)('+SHARES+')')
            grab('拟减持占比上限',r'减持[^。;]{0,42}?(?:不超过公司(?:当前|目前|现有)?总股本(?:的)?|占公司(?:当前|目前|现有)?总股本(?:比例)?不超过)('+NUM+r'%)')
            grab('实施区间',r'(\d{4}年\d{1,2}月\d{1,2}日(?:起)?(?:至|到|—|-)\d{4}年\d{1,2}月\d{1,2}日)(?:止)?(?:期间|内|通过)')
            grab('减持方式',r'(?:拟|计划|将)通过((?:集中竞价|大宗交易|协议转让)(?:交易)?(?:(?:及|或|和|、|及/或)(?:大宗交易|集中竞价)(?:交易)?)?)')
        else:
            grab('已减持股数',r'(?:累计|合计|已)减持(?:公司)?(?:股份|股票)?(?:合计)?('+SHARES+')')
    if re.search(OFFER,title):
        grab('发行数量上限',r'(?:发行(?:股票|股份)?(?:的)?数量|发行(?:A股)?股票)(?:为|合计)?(?:不超过|不高于)('+SHARES+')')
        grab('募资总额上限',r'募集资金总额(?:为|预计|拟|为人民币|\(含发行费用\))?(?:不超过|不高于)(?:人民币)?('+MONEY+')')
        grab('发行价格',r'(?:本次发行(?:的)?价格|本次向特定对象发行股票的发行价格|最终发行价格)(?:为|确定为|:)(?:人民币)?('+NUM+r'元/股)')
        grab('定价约束',r'发行价格不低于([^。;]{2,36}?(?:均价|平均价格)(?:的)?'+NUM+r'%)')
        grab('实际发行数量',r'(?:本次实际发行(?:股票|股份)?数量|实际发行股数)(?:为|:)?('+SHARES+')')
        grab('限售期',r'(?:限售期为|发行结束之日起|发行完成之日起)([0-9]+个月)(?:内不得转让|内不得上市|[。;,])')
    if re.search(ORDER,title):
        grab('合同或中标金额',r'(?:合同总价|合同金额|中标金额|中标价|合同总金额)(?:约为|为|:|约)?(?:人民币)?('+MONEY+')')
        grab('占营收比例',r'占公司(?:上年度|最近一期|最近一个会计年度|[0-9]{4}年度)(?:经审计的?)?营业收入(?:的|比例为)?('+NUM+r'%)')
    if re.search(RESULT,title):
        grab('预计净利润区间',r'归属于上市公司股东的净利润[:为]?(?:预计)?((?:亏损|盈利|负|-)?'+MONEY+'(?:至|到|—|-)(?:亏损|盈利|负|-)?'+MONEY+')')
    if re.search(BAD,title):
        grab('涉案或冻结金额',r'(?:涉案金额|冻结金额|逾期金额|罚款金额)(?:合计|约为|为|:)?(?:人民币)?('+MONEY+')')
    return out


def details(source,a,deadline):
    ref=a['ref']
    pages=[]
    for index in range(1,4):
        if time.monotonic()>=deadline:
            break
        data=source.fetch(DETAIL.format(ref,index))['data']
        if data.get('art_code')!=ref or not isinstance(data.get('notice_content'),str):
            raise ValueError('缺正文或编号不一致')
        content=data['notice_content']
        if len(content)<30 or content in pages:
            break
        pages.append(content[:120000])
        total=int(data.get('page_count') or data.get('pages') or 1)
        if index>=total:
            break
    if not pages:
        raise ValueError('正文缺失')
    return dict(fields=extract(a['title'],'\n'.join(pages)),pages=len(pages),version=VERSION,
                readAt=now().isoformat(timespec='seconds'))


def supplement(source,s,prior,clock,budget=60,limit=32):
    if clock.date().isoformat()!=s['date']:
        if prior and prior.get('date')==s['date'] and prior.get('documents'):
            s['documents']=prior['documents']
        return
    choices={}
    for a in s.get('watch',{}).get('items',[]):
        ref=a.get('ref','')
        if not re.fullmatch('AN[0-9]{12,28}',ref) or not main_board(a['code']):
            continue
        try:
            if datetime.strptime(a['time'],'%Y-%m-%d %H:%M:%S').replace(tzinfo=CN)>clock:
                continue
        except (ValueError,TypeError):
            continue
        if priority(a['title']) is not None:
            choices[ref]=a
    previous=(prior or {}).get('documents',{})
    items={k:v for k,v in previous.get('items',{}).items() if k in choices and v.get('version')==VERSION}
    failures={k:v for k,v in previous.get('failures',{}).items() if k in choices and k not in items}
    queue=sorted((a for ref,a in choices.items() if ref not in items),key=lambda a:a['time'],reverse=True)
    queue.sort(key=lambda a:(failures.get(a['ref'],0),priority(a['title'])))
    deadline=time.monotonic()+budget
    errors=0
    for a in queue[:limit]:
        if time.monotonic()>=deadline or errors>=4:
            break
        ref=a['ref']
        try:
            item=details(source,a,deadline)
            if item['readAt'][:10]!=s['date']:
                break
            items[ref]=item
            failures.pop(ref,None)
            errors=0
        except (RuntimeError,OSError,KeyError,TypeError,ValueError,AttributeError,OverflowError) as e:
            print('正文待核',type(e).__name__,ref,str(e)[:65])
            errors+=1
            failures[ref]=min(4,failures.get(ref,0)+1)
    s['documents']=dict(items=items,eligible=len(choices),failures=failures)
    print('公告正文 目标 / 已读 / 提取到字段',len(choices),len(items),sum(bool(i['fields']) for i in items.values()))
