from datetime import datetime
from unittest import TestCase
from unittest.mock import Mock,patch
from quant_market import CN
from quant_documents import supplement,extract


class Disclosures(TestCase):
    def test_sale(self):
        title='关于股东股份减持计划预披露公告'
        data=dict(extract(title,'拟通过集中竞价减持股份不超过200万股，合计不超过公司总股本的2%。'))
        self.assertEqual(data['计划股数上限'],'200万股')
        self.assertEqual(data['拟减持占比上限'],'2%')
        self.assertEqual(extract('公司控股股东承诺不减持','股东持有股票共500万股'),[])
        self.assertEqual(extract('减持计划期限届满未减持','原减持计划中拟减持不超过50万股'),[])

    def test_offer_and_order(self):
        offer=dict(extract('向特定对象发行股票预案','本次发行股票数量不超过10,500万股，募集资金总额不超过人民币8.2亿元，发行价格不低于定价基准日前20个交易日股票交易均价的80%。'))
        self.assertEqual(offer['发行数量上限'],'10,500万股')
        self.assertEqual(offer['募资总额上限'],'8.2亿元')
        self.assertNotIn('发行价格',offer)
        self.assertEqual(dict(extract('重大合同','合同金额为人民币7.5亿元'))['合同或中标金额'],'7.5亿元')

    def test_time_and_identity(self):
        stamp=datetime(2026,12,29,18,tzinfo=CN)
        one=dict(code='000001',ref='AN2026122900001234',title='重大合同',time='2026-12-29 16:01:00')
        s=dict(date='2026-12-29',watch=dict(items=[one,dict(one,ref='AN2026122900004567',time='2026-12-29 19:00:00')]))
        src=Mock()
        text='该项目已经签约，合同总价为人民币40万元。项目合同尚须履行，风险请核实。'
        src.fetch.return_value={'data':{'art_code':'wrong','notice_content':text}}
        supplement(src,s,{},stamp)
        self.assertEqual(s['documents']['items'],{})
        self.assertEqual(src.fetch.call_count,1)
        src.fetch.return_value['data']['art_code']=one['ref']
        with patch('quant_documents.now',return_value=stamp):
            supplement(src,s,{},stamp)
        self.assertEqual(len(s['documents']['items']),1)
        supplement(src,s,s,stamp)
        self.assertEqual(src.fetch.call_count,2)
