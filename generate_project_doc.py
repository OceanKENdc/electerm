# -*- coding: utf-8 -*-
"""
生成参赛项目介绍 Word 文档：智维·AI网络运维数字员工
运行： py generate_project_doc.py
"""
from docx import Document
from docx.shared import Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml.ns import qn

CN_HEAD = '微软雅黑'
CN_BODY = '宋体'

doc = Document()

# ---------- 基础样式 ----------
normal = doc.styles['Normal']
normal.font.name = CN_BODY
normal.font.size = Pt(11)
rpr = normal.element.get_or_add_rPr()
rfonts = rpr.get_or_add_rFonts()
rfonts.set(qn('w:eastAsia'), CN_BODY)
normal.paragraph_format.line_spacing = 1.5
normal.paragraph_format.space_after = Pt(6)


def _ea(run, font=CN_BODY):
    """设置 run 的中文字体（东亚字体）"""
    rpr = run._element.get_or_add_rPr()
    rfonts = rpr.get_or_add_rFonts()
    rfonts.set(qn('w:eastAsia'), font)
    run.font.name = font


def h(text, level=1):
    p = doc.add_heading(level=level)
    run = p.add_run(text)
    _ea(run, CN_HEAD)
    if level == 1:
        run.font.size = Pt(16)
    elif level == 2:
        run.font.size = Pt(13)
    run.font.color.rgb = RGBColor(0x1F, 0x3B, 0x73)
    return p


def para(text, size=11, bold=False, align=None, indent=None):
    p = doc.add_paragraph()
    run = p.add_run(text)
    _ea(run, CN_BODY)
    run.font.size = Pt(size)
    run.font.bold = bold
    if align is not None:
        p.alignment = align
    if indent is not None:
        p.paragraph_format.first_line_indent = Pt(indent)
    return p


def rich(parts, size=11):
    """parts: [(text, bold), ...]"""
    p = doc.add_paragraph()
    for text, bold in parts:
        run = p.add_run(text)
        _ea(run, CN_BODY)
        run.font.size = Pt(size)
        run.font.bold = bold
    return p


def bullet(prefix, body=''):
    p = doc.add_paragraph(style='List Bullet')
    if prefix:
        r1 = p.add_run(prefix)
        _ea(r1, CN_BODY)
        r1.font.bold = True
        r1.font.size = Pt(11)
    if body:
        r2 = p.add_run(body)
        _ea(r2, CN_BODY)
        r2.font.size = Pt(11)
    return p


def table(headers, rows, widths=None):
    t = doc.add_table(rows=1, cols=len(headers))
    t.style = 'Table Grid'
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    hdr = t.rows[0].cells
    for i, text in enumerate(headers):
        hdr[i].text = ''
        run = hdr[i].paragraphs[0].add_run(text)
        _ea(run, CN_HEAD)
        run.font.bold = True
        run.font.size = Pt(10.5)
        run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
        # 表头底色
        tcPr = hdr[i]._tc.get_or_add_tcPr()
        shd = tcPr.makeelement(qn('w:shd'), {
            qn('w:val'): 'clear', qn('w:color'): 'auto', qn('w:fill'): '1F3B73'
        })
        tcPr.append(shd)
    for row in rows:
        cells = t.add_row().cells
        for i, val in enumerate(row):
            cells[i].text = ''
            run = cells[i].paragraphs[0].add_run(val)
            _ea(run, CN_BODY)
            run.font.size = Pt(10.5)
    if widths:
        for i, w in enumerate(widths):
            for row in t.rows:
                row.cells[i].width = w
    return t


# ============================ 封面 ============================
title = doc.add_paragraph()
title.alignment = WD_ALIGN_PARAGRAPH.CENTER
tr = title.add_run('智维 · AI 网络运维数字员工')
_ea(tr, CN_HEAD)
tr.font.size = Pt(26)
tr.font.bold = True
tr.font.color.rgb = RGBColor(0x1F, 0x3B, 0x73)

sub = doc.add_paragraph()
sub.alignment = WD_ALIGN_PARAGRAPH.CENTER
sr = sub.add_run('—— 面向电信云网运营的 AI 智能运维终端（参赛项目介绍）')
_ea(sr, CN_HEAD)
sr.font.size = Pt(13)
sr.font.color.rgb = RGBColor(0x55, 0x55, 0x55)

赛道 = doc.add_paragraph()
赛道.alignment = WD_ALIGN_PARAGRAPH.CENTER
赛道r = 赛道.add_run('参赛方向：AI+内部赋能 / 云网运营智能化（AI for Network）')
_ea(赛道r, CN_BODY)
赛道r.font.size = Pt(11)

doc.add_paragraph()  # 空行

# ============================ 一、项目简介 ============================
h('一、项目简介', 1)
rich([
    ('“智维”', True),
    ('是一款面向电信运营商云网运营的 AI 智能运维终端，以 AI “数字员工”重塑网络设备运维的工作方式。'
     '针对一线运维人员经公司单点系统（堡垒机）运维网络设备时，短信验证码反复输入、设备提示符人工核对易错、'
     '高危命令误操作、新人经验难传承等痛点，本项目在成熟开源终端 Electerm 基础上二次开发，'
     '构建了堡垒机会话状态机、设备半自动登录、命令风险三级闸门、厂商自适应识别等核心能力，'
     '让 AI 代替人完成重复、易错的操作，运维人员从“操作工”升级为“监督者”。'
     '项目推动云网运营从“网络端到端”向“业务端到端、客户端到端”扩展，'
     '加速 AI 运维成果的标准化、产品化，实现内部赋能与对外推广。', False),
])

# ============================ 二、项目背景 ============================
h('二、项目背景', 1)

h('2.1 行业现状', 2)
para('电信运营商拥有海量网络设备（核心路由器、汇聚/接入交换机、OLT、防火墙等），广泛分布于全省各地，'
     '日常巡检、故障排查、配置变更是高频运维活动。出于安全合规与审计要求，所有设备运维必须经公司'
     '“单点系统”（堡垒机 / 4A 系统）统一接入。', indent=22)
para('堡垒机本质上是一个运行在 SSH 连接内的文本菜单程序：运维人员需先登录堡垒机，'
     '在文本菜单中按 IP 或名称搜索设备、回车登录、执行运维命令、最后输入 q 退出回到菜单。'
     '这一交互模式在保障安全的同时，也带来了显著的效率与风险问题。', indent=22)

h('2.2 四大核心痛点', 2)
table(
    ['痛点', '具体表现', '影响'],
    [
        ['验证码反复输入', '堡垒机登录、改密等环节频繁要求短信/动态验证码，需反复掏手机看码、手动输入',
         '耗时、打断思路、体验差'],
        ['提示符人工核对易错', '登录后须人工核对终端提示符（如 <…-NE40E-02.CT>）与目标设备名是否一致',
         '看错即在错误设备上执行命令，酿成事故'],
        ['高危命令误操作', 'reload / reboot / shutdown / erase 等命令一旦误敲',
         '可能导致大面积断网，缺乏强制拦截'],
        ['新人上手难、经验难传承', '华为 VRP、山石 StoneOS、思科、H3C 命令语法差异大，故障排查依赖老员工经验',
         '知识难以标准化沉淀，培养周期长'],
    ],
)

h('2.3 行业趋势', 2)
para('AI for Network、AIOps、数字员工已成为电信行业共识。本次大赛明确提出：“深化 AI for Network，'
     '推动运营从网络端到端向业务端到端与客户端到端扩展”“加快 AI 内部应用成果标准化、产品化，'
     '实现内用外拓”。本项目正是对这一方向的直接响应——把 AI 嵌入一线运维的最小操作单元，'
     '让“数字员工”真正上岗。', indent=22)

# ============================ 三、项目目标 ============================
h('三、项目目标', 1)
para('围绕“让 AI 数字员工安全、可靠地承担网络设备运维操作”这一核心，分三个阶段递进：', indent=22)
bullet('近期目标（已落地 / 收尾）：',
       '实现 AI 对堡垒机设备的半自动运维闭环——搜索定位设备、自动登录并核对提示符、'
       '执行运维命令并清洗输出、安全退出；全程安全可控（验证码不落盘、高危命令强拦截、错设备零容忍）。')
bullet('中期目标（规划中）：',
       '故障智能诊断（AI 依据设备输出主动给出排查建议）、运维知识库（厂商命令与典型故障案例标准化沉淀）、'
       '批量巡检自动化。')
bullet('远期目标（展望）：',
       '数字员工自治化，从单设备运维走向端到端业务与客户影响分析，实现“预见式主动运维”，'
       '运维人员主要承担监督与决策。')

# ============================ 四、创新亮点 ============================
h('四、创新亮点', 1)

bullet('① 文本菜单 → 可编程状态机：',
       '业界少有把堡垒机的文本菜单交互抽象为显式状态机（菜单态 / 设备命令行态 / 改密态 / 验证码交互态）。'
       '本项目据此让 AI 精准感知“当前处于哪一步”并依状态决策，而非盲目猜测屏幕内容。')
bullet('② 验证码“只输一次” + 绝不落盘（安全红线）：',
       '验证码 / 密码只存活于内存会话，不写数据库、不写日志、不进设备上下文对象，'
       '从架构层面杜绝凭据泄露。')
bullet('③ 命令风险三级闸门：',
       '将运维命令分为只读类（display / show，直接执行）、修改类（需确认）、'
       '高危类（reload / reboot / shutdown / erase 等，强制人工二次确认），AI 无法绕过。')
bullet('④ 厂商自适应：',
       '内置华为 / 思科 / H3C / 山石等厂商命令知识库与自动识别，同一套交互流程适配多厂商设备。')
bullet('⑤ 站在巨人肩膀上：',
       '基于成熟开源终端 Electerm（Electron + React，跨平台，已具备 SSH 跳板链、2FA 识别、'
       '安全存储、MCP、AI 客户端），专注运维智能化增量，而非重复造轮子，工程可信、可维护。')

# ============================ 五、技术方案 ============================
h('五、技术方案', 1)

h('5.1 整体架构', 2)
para('项目基于 Electron 41 + React 19 构建，采用三进程模型，保证网络 I/O 不阻塞界面：', indent=22)
bullet('主进程', '：窗口、菜单、IPC、数据库、AI 客户端、MCP server 与凭据安全存储；')
bullet('会话服务器（子进程）', '：持有所有 terminal / sftp / SSH 连接，承接网络 I/O；')
bullet('渲染进程', '：React 19 + antd 6 前端，经 Web Worker 与会话服务器通信。')

h('5.2 netops 模块分层（纯逻辑、可单测）', 2)
table(
    ['层次', '模块', '职责'],
    [
        ['会话状态机', 'fortress-session', '识别菜单态、搜索结果、设备提示符、改密 / 验证码交互态'],
        ['输出清洗', 'device-output-handler', '剥离 ANSI 控制符、分页符，按命令回显截断，输出干净可读'],
        ['厂商层', 'vendor-profiles / vendor-detector', '厂商命令知识库 + 多来源自动识别'],
        ['命令闸门', 'command-gate', '命令风险三级分类与拦截'],
        ['设备会话驱动', 'device-session', '组合上述能力，封装为登录 / 执行 / 退出三个 AI 可调用工具'],
    ],
)

h('5.3 AI 与工具链', 2)
para('AI 采用 OpenAI 兼容协议并支持流式输出；通过 MCP（streamable-HTTP）把设备操作暴露为标准化工具，'
     '由 AI Agent 编排调用。运维人员用自然语言下达意图（如“查看某设备的接口状态”），'
     'Agent 自动完成搜索、登录、核对、执行、清洗、退出的全链路。', indent=22)

h('5.4 安全设计', 2)
bullet('凭据加密：', '账号密码经 Electron safeStorage 加密（Windows = DPAPI / macOS = Keychain / Linux = libsecret）；')
bullet('通信校验：', 'WebSocket 通信全程按 token 校验；')
bullet('验证码不落盘：', '验证码仅存活于内存会话，不写库、不写日志、不进上下文对象；')
bullet('提示符强制核对：', '登录后必须核对设备提示符与目标，不匹配立即 q 退出并中止，绝不在错设备上执行命令。')

h('5.5 端到端工作流程（示例）', 2)
para('以“查看 IP 为 133.58.62.2 的设备接口状态”为例，AI 数字员工自动完成全链路：', indent=22)
bullet('意图理解：', '解析自然语言，提取目标 IP 与运维意图；')
bullet('堡垒机搜索：', '在菜单态发起模糊搜索，解析搜索结果行；')
bullet('唯一命中自动登录：', '仅 1 条结果时自动回车登录，多结果歧义时暂停请人手选；')
bullet('提示符核对：', '登录后提取设备提示符并与目标比对，不符立即 q 退出中止；')
bullet('命令闸门放行：', '判定为只读命令直接执行，修改 / 高危类则拦截并确认；')
bullet('输出清洗：', '剥离 ANSI / 分页符，按回显截断，返回干净结果；')
bullet('安全退出：', '执行完毕发 q 退出设备，上下文重置回菜单态。')
para('运维会话状态流转与安全检查的对应关系：', indent=22)
table(
    ['会话状态', '典型触发', 'AI 动作', '安全检查'],
    [
        ['菜单态', '提示符 [用户]请输入 :', '发起搜索', '—'],
        ['搜索结果态', '状态栏 共 N 行 1/N', '解析结果行、判定唯一性', '结果歧义则暂停'],
        ['设备命令行态', '设备提示符 <设备名>', '核对提示符 → 执行命令', '提示符不符即退出'],
        ['退出回菜单', '命令执行完毕', '发 q 退出设备', '上下文重置'],
    ],
)

# ============================ 六、实施计划 ============================
h('六、实施计划', 1)
table(
    ['阶段', '主要内容', '状态'],
    [
        ['阶段一', '核心纯逻辑层：堡垒机会话状态机、输出清洗、厂商库与识别、命令闸门，全部配单元测试', '已完成'],
        ['阶段二', '驱动层与 AI 集成：设备会话 mixin、三个 MCP 工具、命令确认弹窗、Agent 接入命令闸门', '已完成 / 收尾'],
        ['阶段三', '故障智能诊断、运维知识库、批量巡检自动化', '规划中'],
        ['阶段四', '试点推广、效果度量、数字员工自治增强、内用外拓', '规划中'],
    ],
)

# ============================ 七、已达成果 ============================
h('七、已达成果', 1)
para('以下成果均对应仓库已提交代码与配套单元测试（node --test），非规划描述：', indent=22)
bullet('堡垒机会话状态机与解析：', '菜单态 / 搜索结果 / 设备提示符 / 改密态 / 验证码交互态的精准识别；')
bullet('设备半自动运维三件套：', '半自动登录、执行命令、安全退出三个 AI 工具落地；')
bullet('命令风险三级闸门 + 确认弹窗：', '只读 / 修改 / 高危分类拦截，高危强制人工确认；')
bullet('厂商识别与命令知识库：', '覆盖华为 / 思科 / H3C / 山石等多厂商；')
bullet('设备输出清洗：', '按本次命令回显截断历史，输出干净；')
bullet('安全红线落地：', '验证码绝不落盘、提示符强制核对、高危命令强确认，均有代码与测试保障；')
bullet('工程化：', '核心逻辑为纯函数 .mjs 模块，配套单元测试，可持续演进。')

# ============================ 八、预期成果 ============================
h('八、预期成果', 1)
bullet('效率提升：', '单设备“登录 + 执行”耗时显著下降；验证码输入次数大幅减少（“只输一次”）；'
       '新人上手周期缩短。')
bullet('质量与安全：', '误登错设备、误执行高危命令的风险大幅降低，操作可审计、可回溯。')
bullet('标准化与产品化：', '运维操作与经验沉淀为可复用、可审计的 AI 工具链，加速“AI 内部应用成果'
       '标准化、产品化”，契合“内用外拓”。')
bullet('组织演进愿景：', '运维人员从重复操作中解放，向高价值的设计、监督与决策角色迁移；'
       '推动云网运营从“网络端到端”向“业务端到端、客户端到端”演进，培育真正上岗的“网络运维数字员工”。')

doc.add_paragraph()
para('可度量目标方向（待试点验证）：单设备“登录 + 执行”平均耗时下降 50% 以上、'
     '验证码手工输入次数趋近于 1、高危命令误操作风险趋近于 0。', indent=22, bold=True)

end = doc.add_paragraph()
end.alignment = WD_ALIGN_PARAGRAPH.CENTER
endr = end.add_run('（本项目持续迭代中，部分能力为路线图规划，将随版本逐步交付）')
_ea(endr, CN_BODY)
endr.font.size = Pt(9)
endr.font.color.rgb = RGBColor(0x88, 0x88, 0x88)

# ============================ 保存 ============================
out = r'e:\python\Electerm\项目介绍_AI网络运维数字员工.docx'
doc.save(out)
print('已生成：', out)
