# -*- coding: utf-8 -*-
"""C3 联合门禁 + C4 验收结论。"""
import json, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def load(p): return json.load(open(os.path.join(ROOT, p), encoding='utf-8'))

a3 = load('reports/A3-geometry-report.json')
a6 = load('reports/A6-postprocess-report.json')
b4 = load('reports/B4-ui-gate.json')
c2 = load('reports/C-runtime-report.json')
contract = load('contract/geometry-contract.json')

runtime = c2['runtime']
pb = contract['performance_budget']
joint = [
    {'metric':'几何精度门禁 (A4)','target':'9/9','actual':f"{sum(1 for g in a3['a4']['gates'] if g['pass'])}/{len(a3['a4']['gates'])}",'pass':a3['a4']['pass']},
    {'metric':'A6 后处理','target':'pass','actual':'pass' if a6['pass'] else 'fail','pass':a6['pass']},
    {'metric':'界面视觉门禁 (B4)','target':'6/6','actual':f"{sum(1 for g in b4['gates'] if g['pass'])}/{len(b4['gates'])}",'pass':b4['pass']},
    {'metric':'加载时间','target':f"≤{pb['load_ms_max']}ms",'actual':f"{c2['loadMs']}ms",'pass':c2['loadMs']<=pb['load_ms_max']},
    {'metric':'运行时面数','target':f"≤{pb['faces_max']}",'actual':runtime['faces'],'pass':runtime['faces']<=pb['faces_max']},
    {'metric':'显存估算','target':f"≤{pb['vram_max_mb']}MB",'actual':f"{runtime['vramMB']}MB",'pass':runtime['vramMB']<=pb['vram_max_mb']},
    {'metric':'稳定帧率','target':f"≥{pb['min_fps']}fps",'actual':f"{runtime['fpsSteady']}fps",'pass':runtime['fpsSteady']>=pb['min_fps']},
    {'metric':'运行时错误','target':'0','actual':len(c2['errors']),'pass':len(c2['errors'])==0},
    {'metric':'移动端横向溢出','target':'false','actual':c2['mobile']['horizontalOverflow'],'pass':not c2['mobile']['horizontalOverflow']},
]
allpass = all(g['pass'] for g in joint)
report = {
    'stage':'C3-C4',
    'baseline_disclosure':'基准为 AI 自建（几何基准=契约解析式；视觉基准=design tokens 解析 + 参数化模型渲染），几何/视觉门禁均为自一致性校验，非用户提供基准。',
    'gates':joint,
    'conclusion':'通过：可交付' if allpass else '未通过：附失败项、回退记录、需用户决策项',
    'pass':allpass,
    'rollback_records':{
        'A5':[
            '轮1：法线检查向量归零、盲孔哨兵误判、基准未扣孔、异面孔间隙误算 → 修正 4 处检查器',
            '轮2：矩形孔外接圆高估间隙、点云最近邻度量受采样密度影响 → 改 AABB 精确间隙 + 外轮廓对齐',
            '轮3：最近邻距离度量不适用自一致性 → 改为点到 AI 自建解析基准面的解析距离',
        ],
        'B5':[
            '轮1：AI 基准视口为手绘占位色块，与真实渲染不符 → 改为参数化模型四视图渲染作为基准内容',
            '轮2：基准缺组件结构，分区 SSIM 偏低 → 基准加入卡片边框/文字条占位（由 tokens 解析）',
            'B4轮1：位置检测器扫描偏差误判、5 处硬编码值 → 修正检测器 + 硬编码改 token',
        ],
    },
    'pending_confirmation':[
        '关键尺寸/公差/壁厚/性能预算/目标设备：全部 [默认值]',
        '孔位/必保特征：[推导值]/[AI判定]',
        '几何基准与视觉效果图：[AI自建基准]，门禁为自一致性校验',
        '设计 tokens 全套：[AI提案]',
        '视觉门禁阈值：[默认值]',
    ],
}
json.dump(report, open(os.path.join(ROOT, 'reports/C-joint-report.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
print(json.dumps({'pass':allpass,'conclusion':report['conclusion'],'gates':joint}, ensure_ascii=False, indent=2))
